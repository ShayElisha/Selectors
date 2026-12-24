import { randomUUID } from 'node:crypto'
import { getDb, getMetaCollection, mapDbError } from './db.js'
import { readState } from './data.js'
import { getOrganization } from './orgs.js'
import { generateRoster } from './rosteringAlgorithm.js'
import { sendMail } from './mail.js'
import { escapeHtml } from './emailLayout.js'

const COLLECTIONS = {
  periods: 'roster_periods',
  assignments: 'roster_assignments',
  coverage: 'coverage_rules',
  availability: 'availability',
  swaps: 'roster_swaps',
  roles: 'roster_roles',
  versions: 'roster_versions',
  audit: 'audit_logs',
  settings: 'roster_settings',
  attendance: 'roster_attendance',
}

const DEFAULT_ALGORITHM_SETTINGS = {
  maxShiftsPerWeek: 5,
  minRestHours: 8,
  maxConsecutiveNights: 3,
  balanceWeight: 3,
  preferenceWeight: 2,
  keepLockedDefault: true,
  /** Optional: block workers already scheduled in another module that day. */
  checkCrossModuleConflicts: false,
  /** Allow contiguous overtime/extension shifts on the same day up to maxDailyHours. */
  allowContiguousOvertime: true,
  maxDailyHours: 12,
  /** Optional weekly deadline for workers to submit/edit availability constraints (0=Sun..6=Sat, null=off). */
  constraintsDeadlineWeekday: null,
  constraintsDeadlineHour: 18,
  /** Optional max number of 'off' blocks a worker can submit per week (null=unlimited). */
  maxBlocksPerWeek: null,
  /** Max consecutive working days before a mandatory rest day (default 6). */
  maxConsecutiveDays: 6,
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
  // Separate doc from the app-data revision (`${orgId}:rostering`), which data.js owns.
  const id = `${scope.orgId}:rostering-ops`
  const current = await meta.findOne({ _id: id })
  const revision = Number(current?.revision ?? 0) + 1
  await meta.updateOne(
    { _id: id },
    {
      $set: {
        schema: 'rostering-ops',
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
  const row = await meta.findOne({ _id: `${scope.orgId}:rostering-ops` })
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
  const requiredRoles = normalizeRequiredRoles(raw)
  const minRestRaw = Number(raw?.minRestHours)
  const minRestHours = Number.isFinite(minRestRaw)
    ? Math.max(0, Math.min(48, Math.round(minRestRaw)))
    : null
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
    minRestHours,
    requiredRoles,
    // Legacy flat list — kept for older clients / algorithm helpers.
    requiredRoleIds: requiredRoles.map((row) => row.name),
  }
}

/** Per-role minimums: [{ name, minCount }] (also accepts legacy requiredRoleIds). */
function normalizeRequiredRoles(raw) {
  const out = []
  const seen = new Set()
  if (Array.isArray(raw?.requiredRoles)) {
    for (const row of raw.requiredRoles) {
      const name = String(row?.name || row?.roleId || row?.id || '').trim()
      if (!name || seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      const minCount = Math.max(1, Math.round(Number(row?.minCount) || 1))
      out.push({ name, minCount })
    }
  }
  if (out.length === 0 && Array.isArray(raw?.requiredRoleIds)) {
    for (const id of raw.requiredRoleIds) {
      const name = String(id || '').trim()
      if (!name || seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      out.push({ name, minCount: 1 })
    }
  }
  return out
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
export async function listRosterPoolWorkers(scope, query = {}, options = {}) {
  // Worker-facing view (swap picker) must not carry coworkers' private
  // contact/address details or manager notes. Managers keep the full card.
  const workerView = options.workerView === true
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
    try {
      const rosteringState = await readState({
        orgId: scope.orgId,
        module: 'rostering',
      })
      if (Array.isArray(rosteringState?.shiftModels) && rosteringState.shiftModels.length > 0) {
        shiftModels = rosteringState.shiftModels
      }
    } catch {
      // fall back to department shiftModels below
    }

    for (const mod of modules) {
      if (!enabled[mod] && mod !== requested) continue
      let state
      try {
        state = await readState({ orgId: scope.orgId, module: mod })
      } catch (err) {
        console.error(`[rostering] failed reading workers from ${mod}`, err)
        continue
      }
      if (shiftModels.length === 0 && (modules.length === 1 || requested)) {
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
        if (workerView) {
          workers.push({
            id,
            fullName: String(worker.fullName || '').trim(),
            phone: String(worker.phone || '').trim(),
            city: String(worker.city || '').trim() || undefined,
            sourceModule: mod,
            certifications,
            isInspector,
            isManager,
            status: worker.status || 'active',
          })
        } else {
          workers.push({
            ...worker,
            id,
            fullName: String(worker.fullName || '').trim(),
            phone: String(worker.phone || '').trim(),
            email: String(worker.email || '').trim() || undefined,
            city: String(worker.city || '').trim() || undefined,
            address: String(worker.address || '').trim() || undefined,
            apartment: String(worker.apartment || '').trim() || undefined,
            managerNotes:
              String(worker.managerNotes || '').trim() || undefined,
            sourceModule: mod,
            certifications,
            isInspector,
            isManager,
            status: worker.status || 'active',
          })
        }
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
  const certifications = Array.isArray(raw?.certifications)
    ? [
        ...new Set(
          raw.certifications.map((c) => String(c || '').trim()).filter(Boolean),
        ),
      ]
    : undefined
  const overrideStartTime = /^\d{2}:\d{2}$/.test(String(raw?.overrideStartTime || '').trim())
    ? String(raw.overrideStartTime).trim()
    : undefined
  const overrideEndTime = /^\d{2}:\d{2}$/.test(String(raw?.overrideEndTime || '').trim())
    ? String(raw.overrideEndTime).trim()
    : undefined
  return {
    id: String(raw?.id || `${date}:${shiftModelId}:${workerId}`),
    periodId: String(raw?.periodId || ''),
    date,
    shiftModelId,
    workerId,
    workerName: raw?.workerName ? String(raw.workerName).trim() : undefined,
    ...(certifications ? { certifications } : {}),
    ...(overrideStartTime ? { overrideStartTime } : {}),
    ...(overrideEndTime ? { overrideEndTime } : {}),
    roleId: raw?.roleId ? String(raw.roleId) : undefined,
    source: ['algorithm', 'manual', 'locked'].includes(raw?.source)
      ? raw.source
      : 'manual',
    locked: Boolean(raw?.locked) || raw?.source === 'locked',
    scoreNote: raw?.scoreNote ? String(raw.scoreNote) : undefined,
  }
}

function normalizeAlgorithmSettings(raw = {}) {
  const num = (value, fallback, min, max) => {
    const n = Number(value)
    if (!Number.isFinite(n)) return fallback
    return Math.max(min, Math.min(max, Math.round(n)))
  }
  const weight = (value, fallback) => {
    const n = Number(value)
    if (!Number.isFinite(n)) return fallback
    return Math.max(0, Math.min(10, n))
  }
  return {
    maxShiftsPerWeek: num(
      raw.maxShiftsPerWeek,
      DEFAULT_ALGORITHM_SETTINGS.maxShiftsPerWeek,
      1,
      14,
    ),
    minRestHours: num(
      raw.minRestHours,
      DEFAULT_ALGORITHM_SETTINGS.minRestHours,
      0,
      48,
    ),
    maxConsecutiveNights: num(
      raw.maxConsecutiveNights,
      DEFAULT_ALGORITHM_SETTINGS.maxConsecutiveNights,
      1,
      7,
    ),
    balanceWeight: weight(
      raw.balanceWeight,
      DEFAULT_ALGORITHM_SETTINGS.balanceWeight,
    ),
    preferenceWeight: weight(
      raw.preferenceWeight,
      DEFAULT_ALGORITHM_SETTINGS.preferenceWeight,
    ),
    keepLockedDefault:
      raw.keepLockedDefault === undefined
        ? DEFAULT_ALGORITHM_SETTINGS.keepLockedDefault
        : Boolean(raw.keepLockedDefault),
    checkCrossModuleConflicts: Boolean(
      raw.checkCrossModuleConflicts ??
        DEFAULT_ALGORITHM_SETTINGS.checkCrossModuleConflicts,
    ),
    allowContiguousOvertime:
      raw.allowContiguousOvertime === undefined
        ? DEFAULT_ALGORITHM_SETTINGS.allowContiguousOvertime
        : Boolean(raw.allowContiguousOvertime),
    maxDailyHours: num(
      raw.maxDailyHours,
      DEFAULT_ALGORITHM_SETTINGS.maxDailyHours,
      4,
      24,
    ),
    constraintsDeadlineWeekday:
      raw.constraintsDeadlineWeekday === null ||
      raw.constraintsDeadlineWeekday === undefined ||
      raw.constraintsDeadlineWeekday === ''
        ? null
        : num(raw.constraintsDeadlineWeekday, 3, 0, 6),
    constraintsDeadlineHour: num(
      raw.constraintsDeadlineHour,
      DEFAULT_ALGORITHM_SETTINGS.constraintsDeadlineHour,
      0,
      23,
    ),
    maxBlocksPerWeek:
      raw.maxBlocksPerWeek === null ||
      raw.maxBlocksPerWeek === undefined ||
      raw.maxBlocksPerWeek === ''
        ? null
        : num(raw.maxBlocksPerWeek, 3, 0, 21),
    maxConsecutiveDays: num(
      raw.maxConsecutiveDays,
      DEFAULT_ALGORITHM_SETTINGS.maxConsecutiveDays,
      1,
      14,
    ),
  }
}

const HEB_WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']

export function evaluateConstraintsDeadline(settings, now = new Date()) {
  const wd = settings?.constraintsDeadlineWeekday
  if (wd === null || wd === undefined || !Number.isInteger(Number(wd))) {
    return { locked: false, deadlineLabel: null }
  }
  const dayNum = Math.max(0, Math.min(6, Number(wd)))
  const hr = Math.max(0, Math.min(23, Number(settings?.constraintsDeadlineHour ?? 18)))
  const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  sunday.setDate(sunday.getDate() - sunday.getDay())
  const deadline = new Date(
    sunday.getFullYear(),
    sunday.getMonth(),
    sunday.getDate() + dayNum,
    hr,
    0,
    0,
    0,
  )
  const hh = String(hr).padStart(2, '0')
  return {
    locked: now.getTime() >= deadline.getTime(),
    deadlineLabel: `יום ${HEB_WEEKDAYS[dayNum]} בשעה ${hh}:00`,
  }
}

function settingsDocId(scope) {
  return `${scope.orgId}:rostering:settings`
}

export async function getRosterSettings(scope) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const row = await db
      .collection(COLLECTIONS.settings)
      .findOne({ _id: settingsDocId(scope) })
    return {
      revision: await currentRevision(scope),
      settings: normalizeAlgorithmSettings(row || {}),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function saveRosterSettings(scope, body, actor) {
  assertRosteringScope(scope)
  try {
    const settings = normalizeAlgorithmSettings(body || {})
    const db = await getDb('rostering')
    const doc = {
      ...settings,
      updatedAt: new Date().toISOString(),
      updatedBy: actor?.fullName || actor?.id || 'מנהל',
    }
    await db.collection(COLLECTIONS.settings).replaceOne(
      { _id: settingsDocId(scope) },
      stamp({ id: 'settings', ...doc }, scope),
      { upsert: true },
    )
    await writeAudit(scope, {
      action: 'settings',
      actor,
      details: { settings },
    })
    const revision = await bumpRevision(scope)
    return { revision, settings }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

async function writeAudit(scope, { action, actor, periodId, details }) {
  try {
    const db = await getDb('rostering')
    const id = randomUUID()
    const row = {
      id,
      at: new Date().toISOString(),
      action: String(action || ''),
      periodId: periodId ? String(periodId) : undefined,
      actorId: actor?.id || undefined,
      actorName: actor?.fullName || actor?.id || 'מנהל',
      details: details || undefined,
    }
    await db.collection(COLLECTIONS.audit).insertOne(stamp(row, scope))
  } catch (err) {
    console.error('[rostering] audit write failed', err)
  }
}

export async function listRosterAudit(scope, query = {}) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const filter = { ...scopeFilter(scope) }
    if (query.periodId) filter.periodId = String(query.periodId)
    const rows = await db
      .collection(COLLECTIONS.audit)
      .find(filter)
      .sort({ at: -1 })
      .limit(Math.min(200, Number(query.limit) || 80))
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

async function snapshotVersion(scope, periodId, assignments, reason, actor, note) {
  const db = await getDb('rostering')
  const id = randomUUID()
  const row = {
    id,
    periodId: String(periodId),
    reason: String(reason || 'manual'),
    note: note ? String(note).trim() : undefined,
    createdAt: new Date().toISOString(),
    createdBy: actor?.fullName || actor?.id || 'מנהל',
    assignmentCount: Array.isArray(assignments) ? assignments.length : 0,
    assignments: Array.isArray(assignments) ? assignments : [],
  }
  await db
    .collection(COLLECTIONS.versions)
    .replaceOne(
      { _id: `${scope.orgId}:rostering:${id}` },
      stamp(row, scope),
      { upsert: true },
    )
  // Keep last 30 versions per period.
  const old = await db
    .collection(COLLECTIONS.versions)
    .find({ ...scopeFilter(scope), periodId: String(periodId) })
    .sort({ createdAt: -1 })
    .skip(30)
    .project({ _id: 1 })
    .toArray()
  if (old.length > 0) {
    await db.collection(COLLECTIONS.versions).deleteMany({
      _id: { $in: old.map((r) => r._id) },
    })
  }
  return strip(row)
}

export async function listRosterVersions(scope, periodId) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const rows = await db
      .collection(COLLECTIONS.versions)
      .find({ ...scopeFilter(scope), periodId: String(periodId) })
      .sort({ createdAt: -1 })
      .limit(30)
      .project({ assignments: 0 })
      .toArray()
    return {
      revision: await currentRevision(scope),
      items: rows.map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

export async function restoreRosterVersion(scope, periodId, versionId, actor) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const period = await db.collection(COLLECTIONS.periods).findOne({
      _id: `${scope.orgId}:rostering:${periodId}`,
      ...scopeFilter(scope),
    })
    if (!period) throw httpError('תקופת הסידור לא נמצאה', 404)
    if (period.status === 'archived') {
      throw httpError('לא ניתן לשחזר סידור בארכיון', 409)
    }
    const version = await db.collection(COLLECTIONS.versions).findOne({
      _id: `${scope.orgId}:rostering:${versionId}`,
      ...scopeFilter(scope),
      periodId: String(periodId),
    })
    if (!version) throw httpError('הגרסה לא נמצאה', 404)
    const normalized = (version.assignments || []).map((row) =>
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
    const nextStatus =
      period.status === 'published' ? 'published' : 'ready'
    await db.collection(COLLECTIONS.periods).updateOne(
      { _id: period._id },
      {
        $set: {
          status: nextStatus,
          updatedAt: new Date().toISOString(),
          updatedBy: actor?.fullName || actor?.id || 'מנהל',
        },
      },
    )
    await snapshotVersion(
      scope,
      periodId,
      normalized,
      'restore',
      actor,
      `שחזור מגרסה ${version.createdAt}`,
    )
    await writeAudit(scope, {
      action: 'restore',
      actor,
      periodId,
      details: { versionId, assignmentCount: normalized.length },
    })
    const revision = await bumpRevision(scope)
    return {
      revision,
      period: strip({ ...period, status: nextStatus }),
      assignments: normalized,
      version: strip({ ...version, assignments: undefined }),
    }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

/**
 * Workers already placed on a date in another operational module's history.
 * Returns synthetic availability rows (kind: off) for the algorithm.
 */
async function crossModuleBusyAvailability(scope, department, fromDate, toDate) {
  const busy = []
  const otherMods = ROSTER_DEPARTMENTS.filter((mod) => mod !== department)
  for (const mod of otherMods) {
    let state
    try {
      state = await readState({ orgId: scope.orgId, module: mod })
    } catch {
      continue
    }
    for (const shift of state.history || []) {
      const date = String(shift?.date || '')
      if (!date || date < fromDate || date > toDate) continue
      const ids = new Set()
      for (const row of shift.assignments || []) {
        for (const id of row.workerIds || []) {
          if (id) ids.add(String(id))
        }
      }
      if (shift.gateManagerWorkerId) {
        ids.add(String(shift.gateManagerWorkerId))
      }
      for (const workerId of ids) {
        busy.push({
          id: `xmod:${mod}:${date}:${workerId}`,
          workerId,
          date,
          kind: 'off',
          note: `משובץ במחלקה אחרת (${departmentLabel(mod)})`,
        })
      }
    }
  }
  return busy
}

async function notifyRosterPublish(scope, period, assignments, actor, previousIds) {
  try {
    const { upsertTargetedWorkerNotice } = await import('./workerNotices.js')
    const department = normalizeDepartment(period.department)
    const nextIds = new Set(
      (assignments || []).map((row) => String(row.workerId)).filter(Boolean),
    )
    const before = previousIds instanceof Set ? previousIds : new Set(previousIds || [])
    const touched = new Set([...before, ...nextIds])
    const stampKey = String(period.publishedAt || Date.now()).replace(/\W/g, '')
    let sent = 0
    for (const workerId of touched) {
      const was = before.has(workerId)
      const now = nextIds.has(workerId)
      if (was === now && was) {
        // Still assigned — still notify on re-publish / change.
      } else if (was === now) {
        continue
      }
      let title = 'עדכון בסידור העבודה'
      let body = `הסידור «${period.name}» עודכן (${period.fromDate}–${period.toDate}).`
      if (!was && now) {
        title = 'שובצתם בסידור עבודה'
        body = `שובצתם בסידור «${period.name}» (${period.fromDate}–${period.toDate}). היכנסו ל«המשמרות שלי».`
      } else if (was && !now) {
        title = 'הוסרתם מסידור עבודה'
        body = `הוסרתם מהסידור «${period.name}» (${period.fromDate}–${period.toDate}).`
      }
      const created = await upsertTargetedWorkerNotice(
        {
          id: `roster:${scope.orgId}:${department}:${period.id}:${workerId}:${stampKey}`,
          title,
          body,
          kind: 'assignment',
          targetWorkerIds: [workerId],
          authorId: actor?.id || 'system',
          authorName: actor?.fullName || 'סידור עבודה',
        },
        { orgId: scope.orgId, module: department },
      )
      if (created) sent += 1
    }
    return sent
  } catch (err) {
    console.error('[rostering] publish notify failed', err)
    return 0
  }
}

export function buildRosterCsv({ period, assignments, workersById, shiftModels }) {
  const modelName = (id) => {
    const m = (shiftModels || []).find((row) => row.id === id)
    return m?.name || id
  }
  const workerName = (row) => {
    const live = workersById?.get?.(row.workerId)
    return live?.fullName || row.workerName || row.workerId
  }
  const header = [
    'תאריך',
    'משמרת',
    'עובד',
    'הסמכות',
    'מקור',
    'נעול',
    'תקופה',
    'מחלקה',
  ]
  const lines = [header.map(csvEscape).join(',')]
  const sorted = [...(assignments || [])].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date)
    return String(a.shiftModelId).localeCompare(String(b.shiftModelId))
  })
  for (const row of sorted) {
    const certs = Array.isArray(row.certifications)
      ? row.certifications.join('; ')
      : ''
    lines.push(
      [
        row.date,
        modelName(row.shiftModelId),
        workerName(row),
        certs,
        row.source || '',
        row.locked ? 'כן' : 'לא',
        period?.name || '',
        departmentLabel(period?.department),
      ]
        .map(csvEscape)
        .join(','),
    )
  }
  return `\uFEFF${lines.join('\n')}`
}

function csvEscape(value) {
  let s = String(value ?? '')
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR).
  if (/^[\s\t\r]*[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s.trim())) {
    s = `'${s}`
  }
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export async function exportRosterPeriodCsv(scope, periodId) {
  assertRosteringScope(scope)
  try {
    const bundle = await getRosterPeriodBundle(scope, periodId)
    const department = normalizeDepartment(bundle.period.department)
    const pool = await listRosterPoolWorkers(scope, { department })
    const workersById = new Map(
      (pool.items || []).map((w) => [w.id, { fullName: w.fullName }]),
    )
    const csv = buildRosterCsv({
      period: bundle.period,
      assignments: bundle.assignments,
      workersById,
      shiftModels: pool.shiftModels,
    })
    return { csv, period: bundle.period }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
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
    const [period, assignments, revision] = await Promise.all([
      db
        .collection(COLLECTIONS.periods)
        .findOne({ _id: `${scope.orgId}:rostering:${periodId}` }),
      db
        .collection(COLLECTIONS.assignments)
        .find({ ...scopeFilter(scope), periodId: String(periodId) })
        .toArray(),
      currentRevision(scope),
    ])
    if (!period) throw httpError('תקופת הסידור לא נמצאה', 404)
    return {
      revision,
      period: strip(period),
      assignments: assignments.map(strip),
    }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function saveRosterAssignments(scope, periodId, body, actor) {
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
    const previous = await db
      .collection(COLLECTIONS.assignments)
      .find({ ...scopeFilter(scope), periodId: String(periodId) })
      .toArray()
    const previousIds = new Set(previous.map((row) => String(row.workerId)))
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
    const nextPeriod = {
      ...strip(period),
      status: nextStatus,
      updatedAt: new Date().toISOString(),
      updatedBy: actor?.fullName || actor?.id || 'מנהל',
    }
    if (nextStatus === 'published') {
      nextPeriod.publishedAt = new Date().toISOString()
      nextPeriod.publishedBy = actor?.fullName || actor?.id || 'מנהל'
    }
    await db.collection(COLLECTIONS.periods).updateOne(
      { _id: period._id },
      { $set: nextPeriod },
    )
    await snapshotVersion(scope, periodId, normalized, 'manual', actor)
    await writeAudit(scope, {
      action: 'manual_edit',
      actor,
      periodId,
      details: { assignmentCount: normalized.length },
    })
    let notified = 0
    if (nextStatus === 'published') {
      notified = await notifyRosterPublish(
        scope,
        nextPeriod,
        normalized,
        actor,
        previousIds,
      )
    }
    const revision = await bumpRevision(scope)
    return {
      revision,
      period: nextPeriod,
      assignments: normalized,
      notified,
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
    // Load past 28 days of assignments for multi-week fairness (weekends & nights).
    const lookbackDate = (() => {
      const d = new Date(`${periodDoc.fromDate}T12:00:00`)
      d.setDate(d.getDate() - 28)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    })()

    const [allCoverage, availability, existing, recentAssignments, orgSettingsRes, pool] =
      await Promise.all([
        db.collection(COLLECTIONS.coverage).find(scopeFilter(scope)).toArray(),
        db
          .collection(COLLECTIONS.availability)
          .find({
            ...scopeFilter(scope),
            date: { $gte: periodDoc.fromDate, $lte: periodDoc.toDate },
          })
          .toArray(),
        db
          .collection(COLLECTIONS.assignments)
          .find({ ...scopeFilter(scope), periodId: String(periodId) })
          .toArray(),
        db
          .collection(COLLECTIONS.assignments)
          .find({
            ...scopeFilter(scope),
            date: { $gte: lookbackDate, $lt: periodDoc.fromDate },
          })
          .toArray(),
        getRosterSettings(scope),
        listRosterPoolWorkers(scope, { department }),
      ])

    const coverage = allCoverage.filter((row) =>
      coverageMatchesDepartment(row, department),
    )
    const orgSettings = orgSettingsRes.settings
    const keepLocked =
      body.keepLocked !== undefined
        ? body.keepLocked !== false
        : orgSettings.keepLockedDefault !== false
    const locked = keepLocked
      ? existing.filter((row) => row.locked).map(strip)
      : []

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

    const params = {
      ...orgSettings,
      ...(periodDoc.algorithmParams || {}),
      ...(body.params || {}),
    }

    let availabilityRows = availability.map(strip)
    if (params.checkCrossModuleConflicts) {
      const cross = await crossModuleBusyAvailability(
        scope,
        department,
        periodDoc.fromDate,
        periodDoc.toDate,
      )
      availabilityRows = [...availabilityRows, ...cross]
    }

    const result = generateRoster({
      fromDate: periodDoc.fromDate,
      toDate: periodDoc.toDate,
      workers,
      shiftModels,
      coverageRules: coverage.map(strip),
      availability: availabilityRows,
      lockedAssignments: locked,
      recentAssignments: recentAssignments.map(strip),
      params,
    })

    // Populate cross-department borrow suggestions when shortages remain.
    const unfilledWarnings = (result.report.warnings || []).filter(
      (w) => w.type === 'unfilled' && w.date,
    )
    if (unfilledWarnings.length > 0 && result.report.recommendations) {
      try {
        const allPool = await listRosterPoolWorkers(scope, {})
        const otherDeptWorkers = (allPool.items || []).filter(
          (w) => w.department && w.department !== department,
        )
        const periodAssignments = await db
          .collection(COLLECTIONS.assignments)
          .find({
            ...scopeFilter(scope),
            date: { $gte: periodDoc.fromDate, $lte: periodDoc.toDate },
          })
          .toArray()
        const busyByDate = new Map()
        for (const a of [...periodAssignments, ...result.assignments]) {
          if (!busyByDate.has(a.date)) busyByDate.set(a.date, new Set())
          busyByDate.get(a.date).add(String(a.workerId))
        }
        const borrowSuggestions = []
        for (const w of unfilledWarnings.slice(0, 6)) {
          const busySet = busyByDate.get(w.date) || new Set()
          const free = otherDeptWorkers
            .filter((ow) => !busySet.has(String(ow.id)))
            .slice(0, 3)
          for (const ow of free) {
            borrowSuggestions.push({
              workerId: ow.id,
              fullName: ow.fullName || ow.id,
              department: ow.department,
              date: w.date,
              shiftModelId: w.shiftModelId,
            })
          }
        }
        result.report.recommendations.borrowSuggestions = borrowSuggestions.slice(0, 8)
      } catch {
        // Non-fatal: keep base recommendations.
      }
    }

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
      algorithmParams: params,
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

    await snapshotVersion(scope, periodId, assignments, 'generate', actor)
    await writeAudit(scope, {
      action: 'generate',
      actor,
      periodId,
      details: {
        assignmentCount: assignments.length,
        coveragePct: result.report?.coveragePct,
      },
    })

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
    const assignments = await db
      .collection(COLLECTIONS.assignments)
      .find({ ...scopeFilter(scope), periodId: String(periodId) })
      .toArray()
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
    await snapshotVersion(
      scope,
      periodId,
      assignments.map(strip),
      'publish',
      actor,
    )
    await writeAudit(scope, {
      action: 'publish',
      actor,
      periodId,
      details: { assignmentCount: assignments.length },
    })
    const notified = await notifyRosterPublish(
      scope,
      next,
      assignments.map(strip),
      actor,
      new Set(),
    )
    const revision = await bumpRevision(scope)
    return { revision, period: next, notified }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

function normalizeSwap(raw) {
  const kind = raw?.kind === 'join' ? 'join' : 'swap'
  const fromWorkerId = String(raw?.fromWorkerId || '').trim()
  const toWorkerId = String(raw?.toWorkerId || '').trim()
  const date = String(raw?.date || '').trim()
  if (!fromWorkerId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw httpError('בקשת החלפה לא תקינה')
  }
  if (kind === 'swap') {
    if (!toWorkerId) throw httpError('חסר עובד להחלפה')
    if (fromWorkerId === toWorkerId) {
      throw httpError('לא ניתן להחליף עובד עם עצמו')
    }
  }
  const status = [
    'awaiting_peer',
    'pending',
    'approved',
    'rejected',
    'cancelled',
  ].includes(raw?.status)
    ? raw.status
    : 'pending'
  return {
    // Server-owned fields: a client-supplied id/messages/createdAt would
    // let a worker overwrite an existing swap and forge its chat history.
    id: randomUUID(),
    kind,
    fromWorkerId,
    toWorkerId: kind === 'join' ? null : toWorkerId,
    date,
    shiftModelId: raw?.shiftModelId ? String(raw.shiftModelId) : null,
    note: String(raw?.note || '').trim() || undefined,
    messages: [],
    status,
    createdAt: new Date().toISOString(),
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
    // Insert-only: creation must never replace an existing request.
    await db.collection(COLLECTIONS.swaps).insertOne(stamp(row, scope))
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
    const status = [
      'awaiting_peer',
      'pending',
      'approved',
      'rejected',
      'cancelled',
    ].includes(body?.status)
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

/**
 * Permanently delete a period of any status (archive danger zone).
 * Removes assignments + versions for that period.
 */
export async function purgeRosterPeriod(scope, periodId, actor) {
  assertRosteringScope(scope)
  try {
    const db = await getDb('rostering')
    const period = await db.collection(COLLECTIONS.periods).findOne({
      _id: `${scope.orgId}:rostering:${periodId}`,
      ...scopeFilter(scope),
    })
    if (!period) throw httpError('תקופת הסידור לא נמצאה', 404)
    const id = String(periodId)
    await db.collection(COLLECTIONS.assignments).deleteMany({
      ...scopeFilter(scope),
      periodId: id,
    })
    await db.collection(COLLECTIONS.versions).deleteMany({
      ...scopeFilter(scope),
      periodId: id,
    })
    await db.collection(COLLECTIONS.periods).deleteOne({ _id: period._id })
    await writeAudit(scope, {
      action: 'purge_period',
      actor,
      periodId: id,
      details: { name: period.name, status: period.status },
    })
    const revision = await bumpRevision(scope)
    return { revision, ok: true, id }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

/**
 * Wipe all roster shift data for the org (periods / assignments / versions / swaps).
 * Keeps coverage rules, roles, availability and algorithm settings.
 */
export async function resetRosterShifts(scope, actor, body = {}) {
  assertRosteringScope(scope)
  const confirm = String(body?.confirm || '').trim()
  if (confirm !== 'איפוס') {
    throw httpError('נא להקליד «איפוס» לאישור', 400)
  }
  try {
    const db = await getDb('rostering')
    const filter = scopeFilter(scope)
    const [periods, assignments, versions, swaps] = await Promise.all([
      db.collection(COLLECTIONS.periods).countDocuments(filter),
      db.collection(COLLECTIONS.assignments).countDocuments(filter),
      db.collection(COLLECTIONS.versions).countDocuments(filter),
      db.collection(COLLECTIONS.swaps).countDocuments(filter),
    ])
    await Promise.all([
      db.collection(COLLECTIONS.assignments).deleteMany(filter),
      db.collection(COLLECTIONS.versions).deleteMany(filter),
      db.collection(COLLECTIONS.swaps).deleteMany(filter),
      db.collection(COLLECTIONS.periods).deleteMany(filter),
    ])
    await writeAudit(scope, {
      action: 'reset_shifts',
      actor,
      details: { periods, assignments, versions, swaps },
    })
    const revision = await bumpRevision(scope)
    return {
      revision,
      ok: true,
      deleted: { periods, assignments, versions, swaps },
    }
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
  const [res, settingsRes] = await Promise.all([
    listAvailability(scope, { ...query, workerId }),
    getRosterSettings(scope),
  ])
  return {
    ...res,
    constraintsLock: evaluateConstraintsDeadline(settingsRes.settings),
    maxBlocksPerWeek: settingsRes.settings.maxBlocksPerWeek ?? null,
  }
}

function weekStartIso(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return dateStr
  d.setUTCDate(d.getUTCDate() - d.getUTCDay())
  return d.toISOString().slice(0, 10)
}

export async function bulkUpsertMyAvailability(scope, actor, body) {
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  if (body?.kind !== 'vacation') {
    const { settings } = await getRosterSettings(scope)
    const lock = evaluateConstraintsDeadline(settings)
    if (lock.locked) {
      throw httpError(
        `מועד הגשת האילוצים הסתיים (${lock.deadlineLabel}). לשינויים פנו למנהל.`,
        403,
      )
    }
    if (body?.kind === 'off' && settings.maxBlocksPerWeek != null) {
      const cap = Number(settings.maxBlocksPerWeek)
      const from = String(body?.dateFrom || body?.date || '').trim()
      const to = String(body?.dateTo || body?.dateFrom || body?.date || '').trim()
      const targetDates = []
      if (/^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
        const cur = new Date(`${from}T00:00:00Z`)
        const end = new Date(`${to}T00:00:00Z`)
        while (cur <= end && targetDates.length < 62) {
          targetDates.push(cur.toISOString().slice(0, 10))
          cur.setUTCDate(cur.getUTCDate() + 1)
        }
      }
      if (targetDates.length > 0) {
        const existing = await listAvailability(scope, { workerId })
        const byWeek = new Map()
        for (const item of existing.items || []) {
          if (item.kind !== 'off') continue
          const wk = weekStartIso(item.date)
          const set = byWeek.get(wk) || new Set()
          set.add(`${item.date}::${item.shiftModelId || '*'}`)
          byWeek.set(wk, set)
        }
        const shiftKey = body?.shiftModelId ? String(body.shiftModelId) : '*'
        for (const d of targetDates) {
          const wk = weekStartIso(d)
          const set = byWeek.get(wk) || new Set()
          set.add(`${d}::${shiftKey}`)
          byWeek.set(wk, set)
          if (set.size > cap) {
            throw httpError(`ניתן לסמן עד ${cap} חסימות בשבוע`, 400)
          }
        }
      }
    }
  }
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
    if (existing.kind !== 'vacation') {
      const { settings } = await getRosterSettings(scope)
      const lock = evaluateConstraintsDeadline(settings)
      if (lock.locked) {
        throw httpError(
          `מועד הגשת האילוצים הסתיים (${lock.deadlineLabel}). לשינויים פנו למנהל.`,
          403,
        )
      }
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
  const kind = body?.kind === 'join' ? 'join' : 'swap'
  if (kind === 'join') {
    return createRosterSwap(
      scope,
      {
        ...body,
        kind: 'join',
        fromWorkerId: workerId,
        toWorkerId: null,
        status: 'pending',
      },
      actor,
    )
  }
  const toWorkerId = String(body?.toWorkerId || '').trim()
  if (!toWorkerId) throw httpError('חסר עובד להחלפה', 400)
  const pool = await listMyRosterPool(scope, actor)
  const sameDept = (pool.items || []).some((w) => String(w.id) === toWorkerId)
  if (!sameDept) {
    throw httpError('ניתן להחליף משמרת רק עם חבר מהמחלקה שלך', 403)
  }
  return createRosterSwap(
    scope,
    {
      ...body,
      kind: 'swap',
      fromWorkerId: workerId,
      status: 'awaiting_peer',
    },
    actor,
  )
}

export async function respondMySwap(scope, actor, id, decision) {
  assertRosteringScope(scope)
  const workerId = actorWorkerId(actor)
  if (!workerId) throw httpError('לא זוהה עובד', 400)
  const nextStatus =
    decision === 'accept'
      ? 'pending'
      : decision === 'reject'
        ? 'rejected'
        : null
  if (!nextStatus) throw httpError('פעולה לא תקינה', 400)
  try {
    const db = await getDb('rostering')
    const existing = await db.collection(COLLECTIONS.swaps).findOne({
      _id: `${scope.orgId}:rostering:${id}`,
      ...scopeFilter(scope),
    })
    if (!existing) throw httpError('בקשת ההחלפה לא נמצאה', 404)
    if (String(existing.toWorkerId) !== workerId) {
      throw httpError('רק העובד המחליף יכול לאשר או לדחות בשלב זה', 403)
    }
    if (existing.status !== 'awaiting_peer') {
      throw httpError('הבקשה כבר טופלה', 409)
    }
    return updateRosterSwap(scope, id, { status: nextStatus }, actor)
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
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
    if (existing.status !== 'pending' && existing.status !== 'awaiting_peer') {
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
  return listRosterPoolWorkers(scope, { department }, { workerView: true })
}

/**
 * Full worker card from a department DB (for rostering worker file).
 */
export async function getRosterWorker(scope, workerId, departmentRaw) {
  assertRosteringScope(scope)
  const department = normalizeDepartment(departmentRaw)
  const id = String(workerId || '').trim()
  if (!id) throw httpError('חסר מזהה עובד', 400)
  try {
    const org = await getOrganization(scope.orgId)
    if (!org) throw httpError('הארגון לא נמצא', 404)
    const enabled = orgEnabledModules(org.modules)
    if (!enabled[department]) {
      throw httpError(`מחלקת ${departmentLabel(department)} אינה פעילה בארגון`, 400)
    }
    const state = await readState({ orgId: scope.orgId, module: department })
    const worker = (state.workers || []).find((w) => String(w.id) === id)
    if (!worker) throw httpError('העובד לא נמצא במחלקה זו', 404)
    return {
      revision: await currentRevision(scope),
      department,
      worker: {
        id: String(worker.id),
        fullName: String(worker.fullName || '').trim(),
        phone: String(worker.phone || '').trim(),
        email: String(worker.email || '').trim() || undefined,
        city: String(worker.city || '').trim() || undefined,
        address: String(worker.address || '').trim() || undefined,
        apartment: String(worker.apartment || '').trim() || undefined,
        managerNotes: String(worker.managerNotes || '').trim() || undefined,
        certifications: Array.isArray(worker.certifications)
          ? worker.certifications.map((c) => String(c || '').trim()).filter(Boolean)
          : [],
        status: worker.status || 'active',
        isInspector: isRosterWorker(worker),
        isManager: Boolean(worker.isManager || worker.isOrgManager),
        isOrgManager: Boolean(worker.isOrgManager),
        canLogin: Boolean(worker.canLogin),
        staffKind: worker.staffKind,
        trainingRole: worker.trainingRole,
        sourceModule: department,
      },
      certificationsCatalog: Array.isArray(state.certificationsCatalog)
        ? state.certificationsCatalog
        : [],
    }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

/**
 * Update contact / address fields on a worker in their home department DB.
 * Does not change login/manager flags — those stay in the department Workers screen.
 */
export async function updateRosterWorkerProfile(scope, workerId, body, actor) {
  assertRosteringScope(scope)
  const department = normalizeDepartment(body?.department)
  const id = String(workerId || '').trim()
  if (!id) throw httpError('חסר מזהה עובד', 400)
  try {
    const { upsertWorkerRecord } = await import('./data.js')
    const deptScope = { orgId: scope.orgId, module: department }
    const state = await readState(deptScope)
    const existing = (state.workers || []).find((w) => String(w.id) === id)
    if (!existing) throw httpError('העובד לא נמצא במחלקה זו', 404)

    const next = {
      ...existing,
      id,
      fullName:
        body?.fullName !== undefined
          ? String(body.fullName || '').trim()
          : existing.fullName,
      phone:
        body?.phone !== undefined
          ? String(body.phone || '').trim()
          : existing.phone,
      email:
        body?.email !== undefined
          ? String(body.email || '').trim()
          : existing.email,
      city:
        body?.city !== undefined
          ? String(body.city || '').trim()
          : existing.city,
      address:
        body?.address !== undefined
          ? String(body.address || '').trim()
          : existing.address,
      apartment:
        body?.apartment !== undefined
          ? String(body.apartment || '').trim()
          : existing.apartment,
      managerNotes:
        body?.managerNotes !== undefined
          ? String(body.managerNotes || '').trim()
          : existing.managerNotes,
    }
    if (!next.fullName) throw httpError('שם מלא חסר')

    await upsertWorkerRecord(next, actor, { scope: deptScope })
    await writeAudit(scope, {
      action: 'worker_profile',
      actor,
      details: { workerId: id, department },
    })
    return getRosterWorker(scope, id, department)
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

/** Add a short chat message to a swap request (peer workers or manager). */
export async function addSwapMessage(scope, actor, id, textRaw) {
  assertRosteringScope(scope)
  const text = String(textRaw || '').trim()
  if (!text) throw httpError('הודעה ריקה')
  if (text.length > 500) throw httpError('ההודעה ארוכה מדי')
  try {
    const db = await getDb('rostering')
    const existing = await db.collection(COLLECTIONS.swaps).findOne({
      _id: `${scope.orgId}:rostering:${id}`,
      ...scopeFilter(scope),
    })
    if (!existing) throw httpError('בקשת ההחלפה לא נמצאה', 404)
    const workerId = actorWorkerId(actor)
    const isManager = actor?.role === 'org_manager'
    if (
      !isManager &&
      String(existing.fromWorkerId) !== workerId &&
      String(existing.toWorkerId) !== workerId
    ) {
      throw httpError('אין הרשאה להגיב בבקשה זו', 403)
    }
    const msg = {
      id: randomUUID(),
      senderId: String(workerId || actor?.id || 'manager'),
      senderName: String(actor?.fullName || (isManager ? 'מנהל' : 'עובד')),
      text,
      createdAt: new Date().toISOString(),
    }
    const prevMessages = Array.isArray(existing.messages) ? existing.messages : []
    const next = {
      ...strip(existing),
      messages: [...prevMessages.slice(-49), msg],
      updatedAt: new Date().toISOString(),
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

/**
 * Group assigned workers for a date + shift by city for shuttle dispatch.
 */
export async function getRosterShuttles(scope, query = {}) {
  assertRosteringScope(scope)
  const date = String(query.date || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw httpError('נא לבחור תאריך תקין')
  }
  const department = query.department && query.department !== 'all'
    ? normalizeDepartment(query.department)
    : 'all'
  const shiftModelId = String(query.shiftModelId || '').trim() || null
  try {
    const db = await getDb('rostering')
    const periodFilter = {
      ...scopeFilter(scope),
      status: { $ne: 'archived' },
      fromDate: { $lte: date },
      toDate: { $gte: date },
      ...(department !== 'all' ? { department } : {}),
    }
    const periods = await db.collection(COLLECTIONS.periods).find(periodFilter).toArray()
    const periodIds = periods.map((p) => p.id)
    const periodDeptById = new Map(periods.map((p) => [p.id, p.department]))

    const assignRows = periodIds.length
      ? await db
          .collection(COLLECTIONS.assignments)
          .find({
            ...scopeFilter(scope),
            periodId: { $in: periodIds },
            date,
            ...(shiftModelId ? { shiftModelId } : {}),
          })
          .toArray()
      : []

    // Enrich with worker city/address/apartment/phone from enabled department DBs.
    const org = await getOrganization(scope.orgId)
    const enabled = orgEnabledModules(org?.modules)
    const deptsToLoad =
      department !== 'all'
        ? [department]
        : ROSTER_DEPARTMENTS.filter((d) => enabled[d])

    const workerCardMap = new Map()
    for (const dept of deptsToLoad) {
      if (!enabled[dept]) continue
      const st = await readState({ orgId: scope.orgId, module: dept }).catch(() => null)
      for (const w of st?.workers || []) {
        workerCardMap.set(String(w.id), {
          fullName: String(w.fullName || '').trim(),
          phone: String(w.phone || '').trim(),
          city: String(w.city || '').trim() || 'ללא עיר',
          address: String(w.address || '').trim(),
          apartment: String(w.apartment || '').trim(),
          department: dept,
        })
      }
    }

    const byCity = new Map()
    const seen = new Set()
    for (const row of assignRows) {
      const wid = String(row.workerId || '')
      if (!wid || seen.has(`${wid}:${row.shiftModelId}`)) continue
      seen.add(`${wid}:${row.shiftModelId}`)
      const card = workerCardMap.get(wid)
      const city = card?.city || 'ללא עיר'
      const entry = {
        workerId: wid,
        fullName: card?.fullName || String(row.workerName || wid),
        phone: card?.phone || '',
        city,
        address: card?.address || '',
        apartment: card?.apartment || '',
        department: card?.department || periodDeptById.get(row.periodId) || department,
        shiftModelId: row.shiftModelId,
      }
      const list = byCity.get(city) || []
      list.push(entry)
      byCity.set(city, list)
    }

    const groups = [...byCity.entries()]
      .sort(([a], [b]) => (a === 'ללא עיר' ? 1 : b === 'ללא עיר' ? -1 : a.localeCompare(b, 'he')))
      .map(([city, workers]) => ({
        city,
        workers: workers.sort((a, b) => a.fullName.localeCompare(b.fullName, 'he')),
      }))

    return {
      date,
      department,
      shiftModelId,
      totalWorkers: groups.reduce((s, g) => s + g.workers.length, 0),
      groups,
    }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function sendRosterShuttlesEmail(scope, body, actor) {
  assertRosteringScope(scope)
  const to = String(body?.to || '').trim()
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw httpError('כתובת מייל לא תקינה לחברת ההסעות')
  }
  const data = await getRosterShuttles(scope, {
    date: body?.date,
    department: body?.department,
    shiftModelId: body?.shiftModelId,
  })
  const lines = [
    `רשימת הסעות לתאריך ${data.date}${data.shiftModelId ? ` · משמרת ${data.shiftModelId}` : ''}`,
    `סה״כ נוסעים: ${data.totalWorkers}`,
    '',
  ]
  const htmlTables = data.groups
    .map(
      (g) =>
        `<h3 style="margin:14px 0 6px">${escapeHtml(g.city)} (${g.workers.length})</h3>
         <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%;font-family:sans-serif;font-size:13px">
           <thead><tr style="background:#f5f2eb"><th>שם</th><th>טלפון</th><th>כתובת</th><th>דירה</th></tr></thead>
           <tbody>${g.workers
             .map(
               (w) =>
                 `<tr><td>${escapeHtml(w.fullName)}</td><td>${escapeHtml(w.phone || '—')}</td><td>${escapeHtml(w.address || '—')}</td><td>${escapeHtml(w.apartment || '—')}</td></tr>`,
             )
             .join('')}</tbody>
         </table>`,
    )
    .join('')

  for (const g of data.groups) {
    lines.push(`=== ${g.city} (${g.workers.length}) ===`)
    for (const w of g.workers) {
      lines.push(
        `- ${w.fullName} | ${w.phone || '-'} | ${w.address || '-'}${w.apartment ? ` דירה ${w.apartment}` : ''}`,
      )
    }
    lines.push('')
  }

  await sendMail({
    to,
    subject: `רשימת הסעות — ${data.date}${data.shiftModelId ? ` (${data.shiftModelId})` : ''}`,
    text: lines.join('\n'),
    html: `<div dir="rtl" style="font-family:sans-serif">
      <h2>רשימת הסעות לתאריך ${escapeHtml(data.date)}</h2>
      <p>סה״כ נוסעים: <strong>${data.totalWorkers}</strong>${body?.note ? ` · ${escapeHtml(String(body.note).trim())}` : ''}</p>
      ${htmlTables || '<p>אין נוסעים משובצים לתאריך זה.</p>'}
    </div>`,
  })
  await writeAudit(scope, {
    action: 'shuttles_email',
    actor,
    details: { to, date: data.date, totalWorkers: data.totalWorkers },
  })
  return { ok: true, sentTo: to, totalWorkers: data.totalWorkers }
}

/**
 * Attendance tracking across all departments for a date, with manager approval.
 */
export async function getRosterAttendance(scope, query = {}) {
  assertRosteringScope(scope)
  const date = String(query.date || new Date().toISOString().slice(0, 10)).trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError('תאריך לא תקין')
  const department = query.department && query.department !== 'all'
    ? normalizeDepartment(query.department)
    : 'all'
  try {
    const db = await getDb('rostering')
    const periods = await db
      .collection(COLLECTIONS.periods)
      .find({
        ...scopeFilter(scope),
        status: { $ne: 'archived' },
        fromDate: { $lte: date },
        toDate: { $gte: date },
        ...(department !== 'all' ? { department } : {}),
      })
      .toArray()
    const periodIds = periods.map((p) => p.id)
    const periodDeptById = new Map(periods.map((p) => [p.id, p.department]))

    const assignments = periodIds.length
      ? await db
          .collection(COLLECTIONS.assignments)
          .find({
            ...scopeFilter(scope),
            periodId: { $in: periodIds },
            date,
          })
          .toArray()
      : []

    const existingRows = await db
      .collection(COLLECTIONS.attendance)
      .find({
        ...scopeFilter(scope),
        date,
        ...(department !== 'all' ? { department } : {}),
      })
      .toArray()
    const byKey = new Map(
      existingRows.map((r) => [`${r.workerId}::${r.shiftModelId}`, strip(r)]),
    )

    const items = assignments.map((a) => {
      const key = `${a.workerId}::${a.shiftModelId}`
      const saved = byKey.get(key)
      const dept = periodDeptById.get(a.periodId) || department
      return {
        id: saved?.id || `${date}:${a.shiftModelId}:${a.workerId}`,
        date,
        department: dept,
        shiftModelId: a.shiftModelId,
        workerId: a.workerId,
        workerName: a.workerName || a.workerId,
        status: saved?.status || 'pending',
        note: saved?.note || '',
        approvedBy: saved?.approvedBy || null,
        approvedAt: saved?.approvedAt || null,
      }
    })

    return { date, department, items }
  } catch (err) {
    if (err.status) throw err
    throw mapDbError(err, 'rostering')
  }
}

export async function saveRosterAttendance(scope, body, actor) {
  assertRosteringScope(scope)
  const date = String(body?.date || '').trim()
  const workerId = String(body?.workerId || '').trim()
  const shiftModelId = String(body?.shiftModelId || '').trim()
  const department = normalizeDepartment(body?.department || 'selectors')
  const status = ['present', 'late', 'absent', 'cancelled', 'pending'].includes(
    body?.status,
  )
    ? body.status
    : 'present'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !workerId || !shiftModelId) {
    throw httpError('נתוני נוכחות חסרים')
  }
  const id = `${date}:${shiftModelId}:${workerId}`
  const doc = {
    id,
    date,
    department,
    shiftModelId,
    workerId,
    workerName: String(body?.workerName || workerId),
    status,
    note: String(body?.note || '').trim() || undefined,
    approvedBy: actor?.fullName || actor?.id || 'מנהל',
    approvedAt: new Date().toISOString(),
  }
  try {
    const db = await getDb('rostering')
    await db
      .collection(COLLECTIONS.attendance)
      .replaceOne({ _id: `${scope.orgId}:rostering:${id}` }, stamp(doc, scope), {
        upsert: true,
      })
    const revision = await bumpRevision(scope)
    return { revision, item: doc }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

/**
 * Cancellations & absences report by shift and weekday.
 */
export async function getRosterCancellationsReport(scope, query = {}) {
  assertRosteringScope(scope)
  const fromDate = String(query.fromDate || '').trim()
  const toDate = String(query.toDate || '').trim()
  const department = query.department && query.department !== 'all'
    ? normalizeDepartment(query.department)
    : 'all'
  try {
    const db = await getDb('rostering')
    const filter = {
      ...scopeFilter(scope),
      status: { $in: ['absent', 'cancelled', 'late'] },
      ...(department !== 'all' ? { department } : {}),
      ...(fromDate && toDate ? { date: { $gte: fromDate, $lte: toDate } } : {}),
    }
    const rows = await db.collection(COLLECTIONS.attendance).find(filter).toArray()
    const byShift = new Map()
    const byWeekday = Array.from({ length: 7 }, (_, i) => ({
      weekday: i,
      label: HEB_WEEKDAYS[i],
      absent: 0,
      cancelled: 0,
      late: 0,
      total: 0,
    }))
    let totalAbsent = 0
    let totalCancelled = 0
    let totalLate = 0

    for (const r of rows) {
      const s = r.status
      if (s === 'absent') totalAbsent += 1
      if (s === 'cancelled') totalCancelled += 1
      if (s === 'late') totalLate += 1

      const sh = byShift.get(r.shiftModelId) || {
        shiftModelId: r.shiftModelId,
        absent: 0,
        cancelled: 0,
        late: 0,
        total: 0,
      }
      sh[s] = (sh[s] || 0) + 1
      sh.total += 1
      byShift.set(r.shiftModelId, sh)

      const d = new Date(`${r.date}T12:00:00Z`)
      if (!Number.isNaN(d.getTime())) {
        const wd = byWeekday[d.getUTCDay()]
        wd[s] = (wd[s] || 0) + 1
        wd.total += 1
      }
    }

    return {
      total: rows.length,
      totalAbsent,
      totalCancelled,
      totalLate,
      byShift: [...byShift.values()].sort((a, b) => b.total - a.total),
      byWeekday,
      recent: rows.slice(0, 50).map(strip),
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

/**
 * Monthly availability block history per worker (total, weekend, night).
 */
export async function getRosterAvailabilityHistory(scope, query = {}) {
  assertRosteringScope(scope)
  const month = String(query.month || new Date().toISOString().slice(0, 7)).trim()
  if (!/^\d{4}-\d{2}$/.test(month)) throw httpError('חודש לא תקין (YYYY-MM)')
  const fromDate = `${month}-01`
  const toDate = `${month}-31`
  try {
    const db = await getDb('rostering')
    const rows = await db
      .collection(COLLECTIONS.availability)
      .find({
        ...scopeFilter(scope),
        kind: { $in: ['off', 'prefer_off'] },
        date: { $gte: fromDate, $lte: toDate },
      })
      .toArray()

    const byWorker = new Map()
    for (const r of rows) {
      const wid = String(r.workerId || '')
      if (!wid) continue
      const entry = byWorker.get(wid) || {
        workerId: wid,
        totalBlocks: 0,
        weekendBlocks: 0,
        nightBlocks: 0,
      }
      entry.totalBlocks += 1
      const d = new Date(`${r.date}T12:00:00Z`)
      if (!Number.isNaN(d.getTime())) {
        const dow = d.getUTCDay()
        if (dow === 5 || dow === 6) entry.weekendBlocks += 1
      }
      if (
        r.shiftModelId === 'night' ||
        String(r.shiftModelId || '').toLowerCase().includes('night')
      ) {
        entry.nightBlocks += 1
      }
      byWorker.set(wid, entry)
    }

    // Resolve worker names from enabled departments
    const org = await getOrganization(scope.orgId)
    const enabled = orgEnabledModules(org?.modules)
    const nameMap = new Map()
    for (const dept of ROSTER_DEPARTMENTS) {
      if (!enabled[dept]) continue
      const st = await readState({ orgId: scope.orgId, module: dept }).catch(() => null)
      for (const w of st?.workers || []) {
        nameMap.set(String(w.id), {
          fullName: String(w.fullName || w.id),
          department: dept,
        })
      }
    }

    const items = [...byWorker.values()]
      .map((row) => ({
        ...row,
        fullName: nameMap.get(row.workerId)?.fullName || row.workerId,
        department: nameMap.get(row.workerId)?.department || 'selectors',
      }))
      .sort((a, b) => b.totalBlocks - a.totalBlocks)

    return { month, items }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}

function parseHhMmToMin(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim())
  if (!m) return null
  const hh = Number(m[1])
  const mm = Number(m[2])
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null
  }
  return hh * 60 + mm
}

function formatMinToHhMm(totalMin) {
  const norm = ((totalMin % 1440) + 1440) % 1440
  const hh = String(Math.floor(norm / 60)).padStart(2, '0')
  const mm = String(norm % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

function spanFromHhMm(startStr, endStr) {
  const s = parseHhMmToMin(startStr)
  const e = parseHhMmToMin(endStr)
  if (s === null || e === null) return null
  return { start: s, end: e <= s ? e + 1440 : e }
}

function spanFromModel(model) {
  if (!model) return null
  if (
    Number.isFinite(Number(model.startMinutes)) &&
    Number.isFinite(Number(model.endMinutes))
  ) {
    const s = Number(model.startMinutes)
    const e = Number(model.endMinutes)
    return { start: s, end: e <= s ? e + 1440 : e }
  }
  return spanFromHhMm(model.startTime, model.endTime)
}

/**
 * Return all workers assigned in the rostering module for `date` & `department`
 * whose shift hours overlap with `[startTime, endTime]`, plus hourly headcount.
 */
export async function getRosterShiftOverlap(scope, query = {}) {
  assertRosteringScope(scope)
  const date = String(query.date || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError('תאריך לא תקין')
  const department = normalizeDepartment(query.department)
  const targetSpan = spanFromHhMm(query.startTime, query.endTime)
  if (!targetSpan) throw httpError('שעות משמרת לא תקינות')
  const targetShiftModelId = query.shiftModelId ? String(query.shiftModelId).trim() : null

  try {
    const db = await getDb('rostering')
    const [rosterState, deptState, periods] = await Promise.all([
      readState({ orgId: scope.orgId, module: 'rostering' }).catch(() => null),
      readState({ orgId: scope.orgId, module: department }).catch(() => null),
      db
        .collection(COLLECTIONS.periods)
        .find({
          ...scopeFilter(scope),
          department,
          status: { $ne: 'archived' },
          fromDate: { $lte: date },
          toDate: { $gte: date },
        })
        .toArray(),
    ])

    const modelById = new Map()
    for (const m of deptState?.shiftModels || []) {
      if (m?.id) modelById.set(String(m.id), m)
    }
    for (const m of rosterState?.shiftModels || []) {
      if (m?.id) modelById.set(String(m.id), m)
    }

    const periodIds = periods.map((p) => p.id)
    const assignments = periodIds.length
      ? await db
          .collection(COLLECTIONS.assignments)
          .find({
            ...scopeFilter(scope),
            periodId: { $in: periodIds },
            date,
          })
          .toArray()
      : []

    const workersById = new Map()
    for (const a of assignments) {
      const model = modelById.get(String(a.shiftModelId))
      const baseSpan = spanFromModel(model)
      const startOverride = a.overrideStartTime
        ? parseHhMmToMin(a.overrideStartTime)
        : null
      const endOverride = a.overrideEndTime
        ? parseHhMmToMin(a.overrideEndTime)
        : null
      let aSpan = baseSpan
      if (baseSpan && (startOverride !== null || endOverride !== null)) {
        const s = startOverride !== null ? startOverride : baseSpan.start
        const rawE = endOverride !== null ? endOverride : baseSpan.end % 1440
        aSpan = { start: s, end: rawE <= s ? rawE + 1440 : rawE }
      }
      if (!aSpan) continue

      const overlapStart = Math.max(targetSpan.start, aSpan.start)
      const overlapEnd = Math.min(targetSpan.end, aSpan.end)
      if (overlapEnd <= overlapStart) continue

      const overlapMinutes = overlapEnd - overlapStart
      const exactMatch =
        (targetShiftModelId && String(a.shiftModelId) === targetShiftModelId) ||
        (aSpan.start === targetSpan.start && aSpan.end === targetSpan.end)

      let relation = 'exact'
      let badge = 'בסידור'
      if (exactMatch) {
        relation = 'exact'
        badge = 'בסידור'
      } else if (aSpan.start < targetSpan.start && aSpan.end >= targetSpan.end) {
        relation = 'extended'
        badge = 'משמרת ארוכה'
      } else if (aSpan.start < targetSpan.start && aSpan.end < targetSpan.end) {
        relation = 'continuing'
        badge = `ממשיך עד ${formatMinToHhMm(overlapEnd)}`
      } else if (aSpan.start > targetSpan.start && aSpan.end >= targetSpan.end) {
        relation = 'late_join'
        badge = `מצטרף ב-${formatMinToHhMm(overlapStart)}`
      } else if (aSpan.start === targetSpan.start && aSpan.end < targetSpan.end) {
        relation = 'partial'
        badge = `עד ${formatMinToHhMm(overlapEnd)}`
      } else {
        relation = 'partial'
        badge = `${formatMinToHhMm(overlapStart)}–${formatMinToHhMm(overlapEnd)}`
      }

      const candidate = {
        workerId: String(a.workerId),
        workerName: String(a.workerName || a.workerId),
        shiftModelId: String(a.shiftModelId),
        shiftModelName: String(model?.name || a.shiftModelId),
        assignedStart: formatMinToHhMm(aSpan.start),
        assignedEnd: formatMinToHhMm(aSpan.end),
        overlapStart: formatMinToHhMm(overlapStart),
        overlapEnd: formatMinToHhMm(overlapEnd),
        overlapStartMin: overlapStart,
        overlapEndMin: overlapEnd,
        overlapMinutes,
        relation,
        badge,
      }

      const prev = workersById.get(candidate.workerId)
      if (!prev || candidate.overlapMinutes > prev.overlapMinutes) {
        workersById.set(candidate.workerId, candidate)
      }
    }

    const workers = [...workersById.values()].sort((a, b) => {
      const order = { exact: 0, extended: 1, continuing: 2, late_join: 3, partial: 4 }
      const diff = (order[a.relation] ?? 9) - (order[b.relation] ?? 9)
      return diff !== 0 ? diff : a.workerName.localeCompare(b.workerName, 'he')
    })

    // Build hourly headcount across [targetSpan.start, targetSpan.end)
    const hourlyHeadcount = []
    const firstHour = Math.floor(targetSpan.start / 60) * 60
    for (let t = firstHour; t < targetSpan.end; t += 60) {
      const slotStart = Math.max(t, targetSpan.start)
      const slotEnd = Math.min(t + 60, targetSpan.end)
      if (slotEnd <= slotStart) continue
      let count = 0
      let continuingCount = 0
      for (const w of workers) {
        if (w.overlapStartMin < slotEnd && w.overlapEndMin > slotStart) {
          count += 1
          if (w.relation === 'continuing' || w.relation === 'extended') {
            continuingCount += 1
          }
        }
      }
      hourlyHeadcount.push({
        hour: formatMinToHhMm(slotStart),
        count,
        continuingCount,
      })
    }

    return {
      date,
      department,
      startTime: formatMinToHhMm(targetSpan.start),
      endTime: formatMinToHhMm(targetSpan.end),
      workers: workers.map(({ overlapStartMin: _s, overlapEndMin: _e, ...rest }) => rest),
      hourlyHeadcount,
    }
  } catch (err) {
    throw mapDbError(err, 'rostering')
  }
}
