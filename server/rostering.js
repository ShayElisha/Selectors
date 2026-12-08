import { randomUUID } from 'node:crypto'
import { getDb, getMetaCollection, mapDbError } from './db.js'
import { readState } from './data.js'
import { getOrganization } from './orgs.js'
import { generateRoster } from './rosteringAlgorithm.js'

const COLLECTIONS = {
  periods: 'roster_periods',
  assignments: 'roster_assignments',
  coverage: 'coverage_rules',
  availability: 'availability',
  swaps: 'roster_swaps',
  roles: 'roster_roles',
}

function httpError(message, status = 400) {
  const err = new Error(message)
  err.status = status
  return err
}

function scopeFilter(scope) {
  return { orgId: scope.orgId, module: 'rostering' }
}

function assertRosteringScope(scope) {
  if (!scope?.orgId || scope.module !== 'rostering') {
    throw httpError('המודול פעיל רק תחת סידור עבודה', 403)
  }
}

function stamp(doc, scope) {
  return {
    ...doc,
    orgId: scope.orgId,
    module: 'rostering',
    _id: `${scope.orgId}:rostering:${doc.id}`,
  }
}

function strip(doc) {
  if (!doc) return doc
  const { _id, orgId, module, ...rest } = doc
  return rest
}

async function bumpRevision(scope) {
  const meta = await getMetaCollection('rostering')
  const id = `${scope.orgId}:rostering`
  const current = await meta.findOne({ _id: id })
  const revision = Number(current?.revision ?? 0) + 1
  await meta.updateOne(
    { _id: id },
    {
      $set: {
        schema: 'rostering',
        revision,
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  )
  return revision
}

async function currentRevision(scope) {
  const meta = await getMetaCollection('rostering')
  const row = await meta.findOne({ _id: `${scope.orgId}:rostering` })
  return Number(row?.revision ?? 0)
}

/** Schedulable departments only — not the rostering module itself. */
const ROSTER_DEPARTMENTS = ['selectors', 'inspectors', 'security']

function normalizeDepartment(raw, fallback = 'selectors') {
  const value = String(raw || '').trim()
  return ROSTER_DEPARTMENTS.includes(value) ? value : fallback
}

function normalizePeriod(raw) {
  const fromDate = String(raw?.fromDate || '').trim()
  const toDate = String(raw?.toDate || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    throw httpError('טווח תאריכים לא תקין')
  }
  if (fromDate > toDate) throw httpError('תאריך ההתחלה אחרי תאריך הסיום')
  const department = normalizeDepartment(raw?.department)
  const name =
    String(raw?.name || '').trim() ||
    `${departmentLabel(department)} · ${fromDate} – ${toDate}`
  const status = ['draft', 'computing', 'ready', 'published', 'archived'].includes(
    raw?.status,
  )
    ? raw.status
    : 'draft'
  return {
    id: String(raw?.id || randomUUID()),
    name,
    department,
    fromDate,
    toDate,
    status,
    publishedAt: raw?.publishedAt || null,
    publishedBy: raw?.publishedBy || null,
    algorithmParams: raw?.algorithmParams || null,
    lastReport: raw?.lastReport || null,
    updatedAt: new Date().toISOString(),
  }
}

function departmentLabel(department) {
  if (department === 'selectors') return 'סלקטורים'
  if (department === 'inspectors') return 'בודקים'
  if (department === 'security') return 'מאבטחים'
  return 'מחלקה'
}

/** Keep in sync with src/lib/shiftModels.ts defaultShiftModels. */
function defaultShiftModelsForDepartment(department) {
  if (department === 'inspectors') {
    return [
      {
        id: 'morning',
        name: 'בוקר',
        startMinutes: 6 * 60,
        endMinutes: 14 * 60 + 30,
        order: 0,
      },
      {
        id: 'afternoon',
        name: 'צהריים',
        startMinutes: 14 * 60 + 30,
        endMinutes: 21 * 60 + 30,
        order: 1,
      },
      {
        id: 'night',
        name: 'לילה',
        startMinutes: 21 * 60 + 30,
        endMinutes: 6 * 60,
        order: 2,
      },
    ]
  }
  return [
    {
      id: 'morning',
      name: 'בוקר',
      startMinutes: 6 * 60,
      endMinutes: 15 * 60,
      order: 0,
    },
    {
      id: 'afternoonA',
      name: 'צהריים א',
      startMinutes: 14 * 60 + 30,
      endMinutes: 18 * 60 + 30,
      order: 1,
    },
    {
      id: 'afternoonB',
      name: 'צהריים ב',
      startMinutes: 18 * 60,
      endMinutes: 21 * 60 + 30,
      order: 2,
    },
    {
      id: 'night',
      name: 'לילה',
      startMinutes: 21 * 60,
      endMinutes: 6 * 60 + 30,
      order: 3,
    },
  ]
}

function normalizeIsoDate(value, label) {
  const date = String(value || '').trim()
  if (!date) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw httpError(`${label} לא תקין`)
  }
  return date
}

function normalizeWeekdays(raw) {
  const fromArray = Array.isArray(raw?.weekdays)
    ? raw.weekdays
    : raw?.weekday != null && raw?.weekday !== ''
      ? [raw.weekday]
      : []
  const days = [
    ...new Set(
      fromArray
        .map((d) => Number(d))
        .filter((d) => Number.isFinite(d) && d >= 0 && d <= 6),
    ),
  ].sort((a, b) => a - b)
  return days
}

function normalizeCoverage(raw) {
  const shiftModelId = String(raw?.shiftModelId || '').trim()
  if (!shiftModelId) throw httpError('חסרה משמרת לכלל כיסוי')
  const requiredCount = Math.max(0, Math.round(Number(raw?.requiredCount) || 0))
  const preferredCountRaw = Number(raw?.preferredCount)
  const preferredCount = Number.isFinite(preferredCountRaw)
    ? Math.max(requiredCount, Math.round(preferredCountRaw))
    : null
  const date = normalizeIsoDate(raw?.date, 'תאריך לכלל כיסוי')
  const dateFrom = normalizeIsoDate(raw?.dateFrom, 'מתאריך לכלל כיסוי')
  const dateTo = normalizeIsoDate(raw?.dateTo, 'עד תאריך לכלל כיסוי')
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw httpError('טווח התאריכים לכלל כיסוי לא תקין')
  }
  const weekdays = normalizeWeekdays(raw)
  // Legacy single-day fields stay in sync when possible.
  const weekday =
    weekdays.length === 1 && !date && !dateFrom && !dateTo
      ? weekdays[0]
      : null
  if (!date && !dateFrom && !dateTo && weekdays.length === 0) {
    throw httpError('נא לבחור ימים בשבוע או טווח תאריכים')
  }
  return {
    id: String(raw?.id || randomUUID()),
    department: normalizeDepartment(raw?.department),
    shiftModelId,
    requiredCount,
    preferredCount,
    date,
    dateFrom,
    dateTo,
    weekdays,
    weekday,
    note: String(raw?.note || '').trim() || undefined,
    requiredRoleIds: Array.isArray(raw?.requiredRoleIds)
      ? raw.requiredRoleIds.map(String).filter(Boolean)
      : [],
  }
}

function coverageMatchesDepartment(row, department) {
  const rowDept = normalizeDepartment(row?.department)
  return rowDept === department
}

function orgEnabledModules(modules) {
  return {
    selectors: Boolean(modules?.selectors),
    inspectors: Boolean(modules?.inspectors),
    security: Boolean(modules?.security),
    rostering: Boolean(modules?.rostering),
  }
}

const MANAGER_ROLE_LABELS = ['מנהל', 'מנהל משמרת']

function isManagerRoleLabel(value) {
  const name = String(value || '')
    .trim()
    .toLowerCase()
  return (
    name === 'מנהל' ||
    name === 'מנהל משמרת' ||
    name === 'manager' ||
    name === 'shift manager'
  )
}

/**
 * Workers (isInspector) always enter the pool.
 * Manager-only staff also enter so coverage can require manager roles.
 */
function isRosterPoolMember(worker) {
  const isManager = Boolean(worker?.isManager || worker?.isOrgManager)
  if (Object.prototype.hasOwnProperty.call(worker || {}, 'isInspector')) {
    return Boolean(worker.isInspector) || isManager
  }
  return true
}

function isRosterWorker(worker) {
  if (Object.prototype.hasOwnProperty.call(worker || {}, 'isInspector')) {
    return Boolean(worker.isInspector)
  }
  return !Boolean(worker?.isManager || worker?.isOrgManager)
}

/**
 * Pull active workers (+ shift models) from the department's own Mongo DB.
 * When department is omitted, unions all enabled department databases.
 */
export async function listRosterPoolWorkers(scope, query = {}) {
  assertRosteringScope(scope)
  try {
    const org = await getOrganization(scope.orgId)
    if (!org) throw httpError('הארגון לא נמצא', 404)
    const enabled = orgEnabledModules(org.modules)
    const requested = query.department
      ? normalizeDepartment(query.department)
      : null
    const modules = requested
      ? [requested]
      : ROSTER_DEPARTMENTS.filter((mod) => enabled[mod])

    const workers = []
    const seen = new Set()
    const certSet = new Set()
    /** @type {Record<string, string[]>} */
    const certificationsByModule = {}
    let shiftModels = []

    for (const mod of modules) {
      if (!enabled[mod] && mod !== requested) continue
      let state
      try {
        state = await readState({ orgId: scope.orgId, module: mod })
      } catch (err) {
        console.error(`[rostering] failed reading workers from ${mod}`, err)
        continue
      }
      if (modules.length === 1 || requested) {
        shiftModels = Array.isArray(state.shiftModels) ? state.shiftModels : []
      }
      const moduleCerts = new Set()
      for (const name of state.certificationsCatalog || []) {
        const label = String(name || '').trim()
        if (label) {
          certSet.add(label)
          moduleCerts.add(label)
        }
      }
      for (const label of MANAGER_ROLE_LABELS) {
        certSet.add(label)
        moduleCerts.add(label)
      }
      for (const worker of state.workers || []) {
        if (worker.status === 'inactive' || worker.status === 'archived') continue
        if (!isRosterPoolMember(worker)) continue
        const id = String(worker.id || '').trim()
        if (!id || seen.has(id)) continue
        seen.add(id)
        const isManager = Boolean(worker.isManager || worker.isOrgManager)
        const isInspector = isRosterWorker(worker)
        const certifications = Array.isArray(worker.certifications)
          ? [
              ...new Set(
                worker.certifications
                  .map((c) => String(c || '').trim())
                  .filter(Boolean),
              ),
            ]
          : []
        for (const label of certifications) {
          certSet.add(label)
          moduleCerts.add(label)
        }
        workers.push({
          ...worker,
          id,
          fullName: String(worker.fullName || '').trim(),
          phone: String(worker.phone || '').trim(),
          sourceModule: mod,
          certifications,
          isInspector,
          isManager,
        })
      }
      certificationsByModule[mod] = [...moduleCerts].sort((a, b) =>
        a.localeCompare(b, 'he'),
      )
    }

    workers.sort((a, b) =>
      String(a.fullName || '').localeCompare(String(b.fullName || ''), 'he'),
    )
    const certificationsCatalog = [...certSet].sort((a, b) =>
      a.localeCompare(b, 'he'),
    )

    return {
      revision: await currentRevision(scope),
      department: requested,
      shiftModels:
        shiftModels.length > 0
          ? shiftModels
          : requested
            ? defaultShiftModelsForDepartment(requested)
            : [],
      certificationsCatalog,
      certificationsByModule,
      managerRoles: [...MANAGER_ROLE_LABELS],
      items: workers,
    }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

function normalizeAvailability(raw) {
  const workerId = String(raw?.workerId || '').trim()
  const date = String(raw?.date || '').trim()
  const kind = String(raw?.kind || '').trim()
  if (!workerId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw httpError('זמינות לא תקינה')
  }
  if (
    !['off', 'prefer_off', 'prefer_on', 'must_work', 'vacation'].includes(kind)
  ) {
    throw httpError('סוג זמינות לא תקין')
  }
  return {
    id: String(raw?.id || randomUUID()),
    workerId,
    date,
    kind,
    shiftModelId: raw?.shiftModelId ? String(raw.shiftModelId) : null,
    note: String(raw?.note || '').trim() || undefined,
  }
}

function normalizeAssignment(raw) {
  const date = String(raw?.date || '').trim()
  const shiftModelId = String(raw?.shiftModelId || '').trim()
  const workerId = String(raw?.workerId || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !shiftModelId || !workerId) {
    throw httpError('שיבוץ סידור לא תקין')
  }
  return {
    id: String(raw?.id || `${date}:${shiftModelId}:${workerId}`),
    periodId: String(raw?.periodId || ''),
    date,
    shiftModelId,
    workerId,
    roleId: raw?.roleId ? String(raw.roleId) : undefined,
    source: ['algorithm', 'manual', 'locked'].includes(raw?.source)
      ? raw.source
      : 'manual',
    locked: Boolean(raw?.locked) || raw?.source === 'locked',
    scoreNote: raw?.scoreNote ? String(raw.scoreNote) : undefined,
  }
}

export async function listRosterPeriods(scope) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const rows = await db
      .collection(COLLECTIONS.periods)
      .find(scopeFilter(scope))
      .sort({ fromDate: -1 })
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

function rangesOverlap(aFrom, aTo, bFrom, bTo) {
  return aFrom <= bTo && bFrom <= aTo
}

async function assertPeriodConstraints(scope, period, isNew) {
  const db = await getDb('rostering')
  const department = normalizeDepartment(period.department)
  const others = await db
    .collection(COLLECTIONS.periods)
    .find({
      ...scopeFilter(scope),
      status: { $in: ['draft', 'computing', 'ready', 'published'] },
      _id: { $ne: `${scope.orgId}:rostering:${period.id}` },
      department,
    })
    .toArray()

  if (isNew || period.status === 'draft' || period.status === 'computing') {
    const openDraft = others.find(
      (row) => row.status === 'draft' || row.status === 'computing',
    )
    if (openDraft && isNew) {
      const err = httpError(
        `כבר קיימת טיוטה למחלקת ${departmentLabel(department)} (${openDraft.fromDate}–${openDraft.toDate}). בטלו אותה או המשיכו ממנה.`,
        409,
      )
      err.existingPeriodId = openDraft.id
      throw err
    }
  }

  for (const row of others) {
    if (
      rangesOverlap(
        period.fromDate,
        period.toDate,
        row.fromDate,
        row.toDate,
      )
    ) {
      throw httpError(
        `כבר קיים סידור למחלקת ${departmentLabel(department)} בטווח חופף (${row.fromDate}–${row.toDate}, ${row.name})`,
        409,
      )
    }
  }
}

export async function upsertRosterPeriod(scope, body, actor) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const existingId = body?.id ? String(body.id) : ''
    const existing = existingId
      ? await db
          .collection(COLLECTIONS.periods)
          .findOne({ _id: `${scope.orgId}:rostering:${existingId}` })
      : null
    const period = normalizePeriod({
      ...strip(existing || {}),
      ...body,
      department: body?.department ?? existing?.department,
    })
    await assertPeriodConstraints(scope, period, !existing)
    period.updatedBy = actor?.fullName || actor?.id || 'מנהל'
    await db
      .collection(COLLECTIONS.periods)
      .replaceOne(
        { _id: `${scope.orgId}:rostering:${period.id}` },
        stamp(period, scope),
        { upsert: true },
      )
    const revision = await bumpRevision(scope)
    return { revision, period }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

/**
 * Delete a period that is not locked/published.
 * Published = locked for deletion (use archive instead).
 */
export async function deleteRosterPeriod(scope, periodId) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const period = await db.collection(COLLECTIONS.periods).findOne({
      _id: `${scope.orgId}:rostering:${periodId}`,
      ...scopeFilter(scope),
    })
    if (!period) throw httpError('תקופת הסידור לא נמצאה', 404)
    if (period.status === 'published') {
      throw httpError(
        'הסידור נעול (פורסם) — לא ניתן למחוק. העבירו לארכיון אם צריך',
        409,
      )
    }
    if (period.status === 'archived') {
      throw httpError('סידור בארכיון לא נמחק מכאן', 409)
    }
    await db.collection(COLLECTIONS.assignments).deleteMany({
      ...scopeFilter(scope),
      periodId: String(periodId),
    })
    await db.collection(COLLECTIONS.periods).deleteOne({ _id: period._id })
    const revision = await bumpRevision(scope)
    return { revision, ok: true, id: String(periodId) }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function getRosterPeriodBundle(scope, periodId) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const period = await db
      .collection(COLLECTIONS.periods)
      .findOne({ _id: `${scope.orgId}:rostering:${periodId}` })
    if (!period) throw httpError('תקופת הסידור לא נמצאה', 404)
    const assignments = await db
      .collection(COLLECTIONS.assignments)
      .find({ ...scopeFilter(scope), periodId: String(periodId) })
      .toArray()
    return {
      revision: await currentRevision(scope),
      period: strip(period),
      assignments: assignments.map(strip),
    }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function saveRosterAssignments(scope, periodId, body) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const period = await db
      .collection(COLLECTIONS.periods)
      .findOne({ _id: `${scope.orgId}:rostering:${periodId}` })
    if (!period) throw httpError('תקופת הסידור לא נמצאה', 404)
    if (period.status === 'archived') {
      throw httpError('לא ניתן לערוך סידור בארכיון', 409)
    }
    if (period.status === 'computing') {
      throw httpError('הסידור בתהליך חישוב — נסו שוב בעוד רגע', 409)
    }
    const items = Array.isArray(body?.assignments) ? body.assignments : []
    const normalized = items.map((row) =>
      normalizeAssignment({ ...row, periodId: String(periodId) }),
    )
    const col = db.collection(COLLECTIONS.assignments)
    await col.deleteMany({
      ...scopeFilter(scope),
      periodId: String(periodId),
    })
    if (normalized.length > 0) {
      await col.insertMany(
        normalized.map((row) => stamp(row, scope)),
        { ordered: false },
      )
    }
    // Keep published status when editing a live roster; otherwise mark ready.
    const nextStatus =
      period.status === 'published' ? 'published' : 'ready'
    await db.collection(COLLECTIONS.periods).updateOne(
      { _id: period._id },
      {
        $set: {
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        },
      },
    )
    const revision = await bumpRevision(scope)
    return {
      revision,
      period: strip({ ...period, status: nextStatus }),
      assignments: normalized,
    }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function listCoverageRules(scope) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const rows = await db
      .collection(COLLECTIONS.coverage)
      .find(scopeFilter(scope))
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function saveCoverageRules(scope, body) {
  assertRosteringScope(scope)
  try {
    const department = normalizeDepartment(body?.department)
    const items = (Array.isArray(body?.items) ? body.items : []).map((row) =>
      normalizeCoverage({ ...row, department }),
    )
    const db = await getDb('rostering')
    const col = db.collection(COLLECTIONS.coverage)
    // Replace only this department's rules; keep other departments intact.
    await col.deleteMany({
      ...scopeFilter(scope),
      department,
    })
    if (items.length > 0) {
      await col.insertMany(
        items.map((row) => stamp(row, scope)),
        { ordered: false },
      )
    }
    const revision = await bumpRevision(scope)
    const all = await col.find(scopeFilter(scope)).toArray()
    return { revision, items: all.map(strip), department }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function listAvailability(scope, query = {}) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const filter = { ...scopeFilter(scope) }
    if (query.from) filter.date = { ...(filter.date || {}), $gte: String(query.from) }
    if (query.to) filter.date = { ...(filter.date || {}), $lte: String(query.to) }
    if (query.workerId) filter.workerId = String(query.workerId)
    if (query.kind) filter.kind = String(query.kind)
    const rows = await db
      .collection(COLLECTIONS.availability)
      .find(filter)
      .sort({ date: 1 })
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function upsertAvailability(scope, body) {
  assertRosteringScope(scope)
  try {
    const row = normalizeAvailability(body)
    const db = await getDb('rostering')
    await db
      .collection(COLLECTIONS.availability)
      .replaceOne(
        { _id: `${scope.orgId}:rostering:${row.id}` },
        stamp(row, scope),
        { upsert: true },
      )
    const revision = await bumpRevision(scope)
    return { revision, item: row }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

function listDatesInRange(fromDate, toDate, weekdays) {
  const out = []
  const cur = new Date(`${fromDate}T12:00:00`)
  const end = new Date(`${toDate}T12:00:00`)
  if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime()) || cur > end) {
    return out
  }
  const dayFilter =
    Array.isArray(weekdays) && weekdays.length > 0 && weekdays.length < 7
      ? new Set(weekdays.map(Number))
      : null
  while (cur <= end) {
    const day = cur.getDay()
    if (!dayFilter || dayFilter.has(day)) {
      const y = cur.getFullYear()
      const m = String(cur.getMonth() + 1).padStart(2, '0')
      const d = String(cur.getDate()).padStart(2, '0')
      out.push(`${y}-${m}-${d}`)
    }
    cur.setDate(cur.getDate() + 1)
  }
  return out
}

/**
 * Manual constraints for one worker across a day or date range.
 * Body: { workerId, kind, note?, shiftModelId?, date? } OR
 *       { workerId, kind, dateFrom, dateTo, weekdays?, shiftModelId?, note? }
 */
export async function bulkUpsertAvailability(scope, body) {
  assertRosteringScope(scope)
  try {
    const workerId = String(body?.workerId || '').trim()
    const kind = String(body?.kind || '').trim()
    if (!workerId) throw httpError('חסר עובד לאילוץ')
    if (
      !['off', 'prefer_off', 'prefer_on', 'must_work', 'vacation'].includes(kind)
    ) {
      throw httpError('סוג אילוץ לא תקין')
    }
    const shiftModelId = body?.shiftModelId
      ? String(body.shiftModelId)
      : null
    const note = String(body?.note || '').trim() || undefined
    const single = normalizeIsoDate(body?.date, 'תאריך אילוץ')
    const dateFrom = normalizeIsoDate(body?.dateFrom, 'מתאריך אילוץ')
    const dateTo = normalizeIsoDate(body?.dateTo, 'עד תאריך אילוץ')
    let dates = []
    if (single) {
      dates = [single]
    } else if (dateFrom && dateTo) {
      if (dateFrom > dateTo) throw httpError('טווח התאריכים לאילוץ לא תקין')
      dates = listDatesInRange(dateFrom, dateTo, normalizeWeekdays(body))
      if (dates.length === 0) {
        throw httpError('לא נמצאו ימים בטווח לפי הסינון שנבחר')
      }
      if (dates.length > 93) {
        throw httpError('טווח האילוץ ארוך מדי (מקסימום ~3 חודשים)')
      }
    } else {
      throw httpError('נא לבחור תאריך או טווח תאריכים')
    }

    const items = dates.map((date) =>
      normalizeAvailability({
        workerId,
        date,
        kind,
        shiftModelId,
        note,
      }),
    )
    const db = await getDb('rostering')
    const col = db.collection(COLLECTIONS.availability)
    // Replace matching worker/date/(shift) rows to avoid duplicates.
    for (const row of items) {
      const match = {
        ...scopeFilter(scope),
        workerId: row.workerId,
        date: row.date,
        shiftModelId: row.shiftModelId ?? null,
      }
      await col.deleteMany(match)
      await col.replaceOne(
        { _id: `${scope.orgId}:rostering:${row.id}` },
        stamp(row, scope),
        { upsert: true },
      )
    }
    const revision = await bumpRevision(scope)
    return { revision, items, count: items.length }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function deleteAvailability(scope, id) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    await db.collection(COLLECTIONS.availability).deleteOne({
      _id: `${scope.orgId}:rostering:${id}`,
      ...scopeFilter(scope),
    })
    const revision = await bumpRevision(scope)
    return { revision, ok: true }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function generateRosterPeriod(scope, periodId, body = {}, actor) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const periodDoc = await db
      .collection(COLLECTIONS.periods)
      .findOne({ _id: `${scope.orgId}:rostering:${periodId}` })
    if (!periodDoc) throw httpError('תקופת הסידור לא נמצאה', 404)
    if (periodDoc.status === 'published') {
      throw httpError('לא ניתן להריץ אלגוריתם על סידור שפורסם', 409)
    }

    await db.collection(COLLECTIONS.periods).updateOne(
      { _id: periodDoc._id },
      { $set: { status: 'computing', updatedAt: new Date().toISOString() } },
    )

    const department = normalizeDepartment(periodDoc.department)
    const coverage = (
      await db.collection(COLLECTIONS.coverage).find(scopeFilter(scope)).toArray()
    ).filter((row) => coverageMatchesDepartment(row, department))
    const availability = await db
      .collection(COLLECTIONS.availability)
      .find({
        ...scopeFilter(scope),
        date: { $gte: periodDoc.fromDate, $lte: periodDoc.toDate },
      })
      .toArray()
    const existing = await db
      .collection(COLLECTIONS.assignments)
      .find({ ...scopeFilter(scope), periodId: String(periodId) })
      .toArray()

    const keepLocked = body.keepLocked !== false
    const locked = keepLocked
      ? existing.filter((row) => row.locked).map(strip)
      : []

    // Workers + shift models come from that department's Mongo (not rostering DB).
    const pool = await listRosterPoolWorkers(scope, { department })
    const workers = pool.items
    if (workers.length === 0) {
      throw httpError(
        `אין עובדים פעילים במחלקת ${departmentLabel(department)} לסידור`,
      )
    }

    const shiftModels =
      Array.isArray(pool.shiftModels) && pool.shiftModels.length > 0
        ? pool.shiftModels
        : defaultShiftModelsForDepartment(department)

    const result = generateRoster({
      fromDate: periodDoc.fromDate,
      toDate: periodDoc.toDate,
      workers,
      shiftModels,
      coverageRules: coverage.map(strip),
      availability: availability.map(strip),
      lockedAssignments: locked,
      params: body.params || periodDoc.algorithmParams || {},
    })

    const assignments = result.assignments.map((row) =>
      normalizeAssignment({ ...row, periodId: String(periodId) }),
    )

    const col = db.collection(COLLECTIONS.assignments)
    await col.deleteMany({
      ...scopeFilter(scope),
      periodId: String(periodId),
    })
    if (assignments.length > 0) {
      await col.insertMany(
        assignments.map((row) => stamp(row, scope)),
        { ordered: false },
      )
    }

    const nextPeriod = {
      ...strip(periodDoc),
      status: 'ready',
      algorithmParams: body.params || periodDoc.algorithmParams || {},
      lastReport: result.report,
      updatedAt: new Date().toISOString(),
      updatedBy: actor?.fullName || actor?.id || 'מנהל',
    }
    await db
      .collection(COLLECTIONS.periods)
      .replaceOne(
        { _id: periodDoc._id },
        stamp(nextPeriod, scope),
        { upsert: true },
      )

    const revision = await bumpRevision(scope)
    return {
      revision,
      period: nextPeriod,
      assignments,
      report: result.report,
    }
  } catch (err) {
    try {
      const db = await getDb('rostering')
      await db.collection(COLLECTIONS.periods).updateOne(
        { _id: `${scope.orgId}:rostering:${periodId}` },
        { $set: { status: 'draft', updatedAt: new Date().toISOString() } },
      )
    } catch {
      /* ignore rollback errors */
    }
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function publishRosterPeriod(scope, periodId, actor) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const period = await db
      .collection(COLLECTIONS.periods)
      .findOne({ _id: `${scope.orgId}:rostering:${periodId}` })
    if (!period) throw httpError('תקופת הסידור לא נמצאה', 404)
    const next = {
      ...strip(period),
      status: 'published',
      publishedAt: new Date().toISOString(),
      publishedBy: actor?.fullName || actor?.id || 'מנהל',
      updatedAt: new Date().toISOString(),
    }
    await db
      .collection(COLLECTIONS.periods)
      .replaceOne({ _id: period._id }, stamp(next, scope))
    const revision = await bumpRevision(scope)
    return { revision, period: next }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

function normalizeSwap(raw) {
  const fromWorkerId = String(raw?.fromWorkerId || '').trim()
  const toWorkerId = String(raw?.toWorkerId || '').trim()
  const date = String(raw?.date || '').trim()
  if (!fromWorkerId || !toWorkerId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw httpError('בקשת החלפה לא תקינה')
  }
  if (fromWorkerId === toWorkerId) {
    throw httpError('לא ניתן להחליף עובד עם עצמו')
  }
  const status = ['pending', 'approved', 'rejected', 'cancelled'].includes(
    raw?.status,
  )
    ? raw.status
    : 'pending'
  return {
    id: String(raw?.id || randomUUID()),
    fromWorkerId,
    toWorkerId,
    date,
    shiftModelId: raw?.shiftModelId ? String(raw.shiftModelId) : null,
    note: String(raw?.note || '').trim() || undefined,
    status,
    createdAt: raw?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

export async function listRosterSwaps(scope) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const rows = await db
      .collection(COLLECTIONS.swaps)
      .find(scopeFilter(scope))
      .sort({ createdAt: -1 })
      .limit(200)
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function createRosterSwap(scope, body, actor) {
  assertRosteringScope(scope)
  try {
    const row = normalizeSwap(body)
    row.createdBy = actor?.fullName || actor?.id || 'מנהל'
    const db = await getDb('rostering')
    await db
      .collection(COLLECTIONS.swaps)
      .replaceOne(
        { _id: `${scope.orgId}:rostering:${row.id}` },
        stamp(row, scope),
        { upsert: true },
      )
    const revision = await bumpRevision(scope)
    return { revision, item: row }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function updateRosterSwap(scope, id, body, actor) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const existing = await db.collection(COLLECTIONS.swaps).findOne({
      _id: `${scope.orgId}:rostering:${id}`,
      ...scopeFilter(scope),
    })
    if (!existing) throw httpError('בקשת ההחלפה לא נמצאה', 404)
    const status = ['pending', 'approved', 'rejected', 'cancelled'].includes(
      body?.status,
    )
      ? body.status
      : existing.status
    const next = {
      ...strip(existing),
      status,
      note:
        body?.note !== undefined
          ? String(body.note || '').trim() || undefined
          : existing.note,
      updatedAt: new Date().toISOString(),
      updatedBy: actor?.fullName || actor?.id || 'מנהל',
    }
    await db
      .collection(COLLECTIONS.swaps)
      .replaceOne({ _id: existing._id }, stamp(next, scope))
    const revision = await bumpRevision(scope)
    return { revision, item: next }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

function normalizeRole(raw) {
  const name = String(raw?.name || '').trim()
  if (!name) throw httpError('שם תפקיד חסר')
  if (name.length > 80) throw httpError('שם תפקיד ארוך מדי')
  return {
    id: String(raw?.id || randomUUID()),
    department: normalizeDepartment(raw?.department),
    name,
    note: String(raw?.note || '').trim() || undefined,
    updatedAt: new Date().toISOString(),
  }
}

export async function listRosterRoles(scope, query = {}) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const filter = { ...scopeFilter(scope) }
    if (query.department) {
      filter.department = normalizeDepartment(query.department)
    }
    const rows = await db
      .collection(COLLECTIONS.roles)
      .find(filter)
      .sort({ name: 1 })
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function saveRosterRoles(scope, body) {
  assertRosteringScope(scope)
  try {
    const department = normalizeDepartment(body?.department)
    const items = (Array.isArray(body?.items) ? body.items : []).map((row) =>
      normalizeRole({ ...row, department }),
    )
    // Role names must be unique within a department.
    const names = new Set()
    for (const row of items) {
      const key = row.name.toLowerCase()
      if (names.has(key)) {
        throw httpError(`תפקיד כפול במחלקה: ${row.name}`)
      }
      names.add(key)
    }
    const db = await getDb('rostering')
    const col = db.collection(COLLECTIONS.roles)
    await col.deleteMany({ ...scopeFilter(scope), department })
    if (items.length > 0) {
      await col.insertMany(
        items.map((row) => stamp(row, scope)),
        { ordered: false },
      )
    }
    const revision = await bumpRevision(scope)
    const all = await col.find(scopeFilter(scope)).sort({ name: 1 }).toArray()
    return { revision, items: all.map(strip), department }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

/** Published / archived periods for the history screen. */
export async function listRosterHistory(scope, query = {}) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const filter = {
      ...scopeFilter(scope),
      status: { $in: ['published', 'archived', 'ready'] },
    }
    if (query.department) {
      filter.department = normalizeDepartment(query.department)
    }
    const rows = await db
      .collection(COLLECTIONS.periods)
      .find(filter)
      .sort({ toDate: -1, publishedAt: -1 })
      .limit(100)
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function archiveRosterPeriod(scope, periodId, actor) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const period = await db
      .collection(COLLECTIONS.periods)
      .findOne({ _id: `${scope.orgId}:rostering:${periodId}` })
    if (!period) throw httpError('תקופת הסידור לא נמצאה', 404)
    if (!['published', 'ready'].includes(period.status)) {
      throw httpError('ניתן להעביר לארכיון רק סידור מוכן או שפורסם')
    }
    const next = {
      ...strip(period),
      status: 'archived',
      archivedAt: new Date().toISOString(),
      archivedBy: actor?.fullName || actor?.id || 'מנהל',
      updatedAt: new Date().toISOString(),
    }
    await db
      .collection(COLLECTIONS.periods)
      .replaceOne({ _id: period._id }, stamp(next, scope))
    const revision = await bumpRevision(scope)
    return { revision, period: next }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

function actorWorkerId(actor) {
  return String(actor?.id || actor?.workerId || '').trim()
}

/** Published assignments for the signed-in worker (portal / manager self-view). */
export async function listMyPublishedShifts(scope, actor) {
  assertRosteringScope(scope)
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  try {
    const db = await getDb('rostering')
    const periods = await db
      .collection(COLLECTIONS.periods)
      .find({
        ...scopeFilter(scope),
        status: { $in: ['published', 'archived'] },
      })
      .toArray()
    const periodById = new Map(periods.map((p) => [String(p.id), p]))
    const periodIds = [...periodById.keys()]
    if (periodIds.length === 0) {
      return { revision: await currentRevision(scope), items: [] }
    }
    const rows = await db
      .collection(COLLECTIONS.assignments)
      .find({
        ...scopeFilter(scope),
        workerId,
        periodId: { $in: periodIds },
      })
      .sort({ date: 1 })
      .toArray()
    const items = rows.map((row) => {
      const period = periodById.get(String(row.periodId))
      return {
        ...strip(row),
        periodName: period?.name || null,
        department: period?.department || null,
        periodStatus: period?.status || null,
      }
    })
    return { revision: await currentRevision(scope), items }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function listMyAvailability(scope, actor, query = {}) {
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  return listAvailability(scope, { ...query, workerId })
}

export async function bulkUpsertMyAvailability(scope, actor, body) {
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  return bulkUpsertAvailability(scope, { ...body, workerId })
}

export async function deleteMyAvailability(scope, actor, id) {
  assertRosteringScope(scope)
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  try {
    const db = await getDb('rostering')
    const existing = await db.collection(COLLECTIONS.availability).findOne({
      _id: `${scope.orgId}:rostering:${id}`,
      ...scopeFilter(scope),
    })
    if (!existing) throw httpError('האילוץ לא נמצא', 404)
    if (String(existing.workerId) !== workerId) {
      throw httpError('אין הרשאה למחוק אילוץ של עובד אחר', 403)
    }
    return deleteAvailability(scope, id)
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function listMySwaps(scope, actor) {
  assertRosteringScope(scope)
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  try {
    const db = await getDb('rostering')
    const rows = await db
      .collection(COLLECTIONS.swaps)
      .find({
        ...scopeFilter(scope),
        $or: [{ fromWorkerId: workerId }, { toWorkerId: workerId }],
      })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function createMySwap(scope, actor, body) {
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  return createRosterSwap(
    scope,
    {
      ...body,
      fromWorkerId: workerId,
      status: 'pending',
    },
    actor,
  )
}

export async function cancelMySwap(scope, actor, id) {
  assertRosteringScope(scope)
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  try {
    const db = await getDb('rostering')
    const existing = await db.collection(COLLECTIONS.swaps).findOne({
      _id: `${scope.orgId}:rostering:${id}`,
      ...scopeFilter(scope),
    })
    if (!existing) throw httpError('בקשת ההחלפה לא נמצאה', 404)
    if (String(existing.fromWorkerId) !== workerId) {
      throw httpError('ניתן לבטל רק בקשה שפתחתם', 403)
    }
    if (existing.status !== 'pending') {
      throw httpError('ניתן לבטל רק בקשה ממתינה', 409)
    }
    return updateRosterSwap(scope, id, { status: 'cancelled' }, actor)
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

/** Coworkers from the worker's home department (for swap requests). */
export async function listMyRosterPool(scope, actor) {
  assertRosteringScope(scope)
  const department = normalizeDepartment(
    actor?.module || actor?.staffKind || 'selectors',
  )
  return listRosterPoolWorkers(scope, { department })
}
