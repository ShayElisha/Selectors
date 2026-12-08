import { randomUUID } from 'node:crypto'
import { getDb, getMetaCollection, mapDbError } from './db.js'
import { readState } from './data.js'
import { generateRoster } from './rosteringAlgorithm.js'

const COLLECTIONS = {
  periods: 'roster_periods',
  assignments: 'roster_assignments',
  coverage: 'coverage_rules',
  availability: 'availability',
  swaps: 'roster_swaps',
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

function normalizePeriod(raw) {
  const fromDate = String(raw?.fromDate || '').trim()
  const toDate = String(raw?.toDate || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    throw httpError('טווח תאריכים לא תקין')
  }
  if (fromDate > toDate) throw httpError('תאריך ההתחלה אחרי תאריך הסיום')
  const name = String(raw?.name || '').trim() || `${fromDate} – ${toDate}`
  const status = ['draft', 'computing', 'ready', 'published', 'archived'].includes(
    raw?.status,
  )
    ? raw.status
    : 'draft'
  return {
    id: String(raw?.id || randomUUID()),
    name,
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

function normalizeCoverage(raw) {
  const shiftModelId = String(raw?.shiftModelId || '').trim()
  if (!shiftModelId) throw httpError('חסרה משמרת לכלל כיסוי')
  const requiredCount = Math.max(0, Math.round(Number(raw?.requiredCount) || 0))
  const date = raw?.date ? String(raw.date).trim() : null
  const weekday =
    date == null && Number.isFinite(Number(raw?.weekday))
      ? Number(raw.weekday)
      : null
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw httpError('תאריך לכלל כיסוי לא תקין')
  }
  if (date == null && (weekday < 0 || weekday > 6)) {
    throw httpError('יום בשבוע לכלל כיסוי לא תקין')
  }
  return {
    id: String(raw?.id || randomUUID()),
    shiftModelId,
    requiredCount,
    date,
    weekday,
    requiredRoleIds: Array.isArray(raw?.requiredRoleIds)
      ? raw.requiredRoleIds.map(String).filter(Boolean)
      : [],
  }
}

function normalizeAvailability(raw) {
  const workerId = String(raw?.workerId || '').trim()
  const date = String(raw?.date || '').trim()
  const kind = String(raw?.kind || '').trim()
  if (!workerId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw httpError('זמינות לא תקינה')
  }
  if (!['off', 'prefer_off', 'prefer_on', 'must_work'].includes(kind)) {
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

export async function upsertRosterPeriod(scope, body, actor) {
  assertRosteringScope(scope)
  try {
    const period = normalizePeriod(body)
    period.updatedBy = actor?.fullName || actor?.id || 'מנהל'
    const db = await getDb('rostering')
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
    if (period.status === 'published') {
      throw httpError('לא ניתן לערוך סידור שפורסם — צרו טיוטה חדשה', 409)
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
    await db.collection(COLLECTIONS.periods).updateOne(
      { _id: period._id },
      {
        $set: {
          status: 'ready',
          updatedAt: new Date().toISOString(),
        },
      },
    )
    const revision = await bumpRevision(scope)
    return {
      revision,
      period: strip({ ...period, status: 'ready' }),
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
    const items = (Array.isArray(body?.items) ? body.items : []).map(
      normalizeCoverage,
    )
    const db = await getDb('rostering')
    const col = db.collection(COLLECTIONS.coverage)
    await col.deleteMany(scopeFilter(scope))
    if (items.length > 0) {
      await col.insertMany(
        items.map((row) => stamp(row, scope)),
        { ordered: false },
      )
    }
    const revision = await bumpRevision(scope)
    return { revision, items }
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

    const state = await readState(scope)
    const coverage = await db
      .collection(COLLECTIONS.coverage)
      .find(scopeFilter(scope))
      .toArray()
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

    const result = generateRoster({
      fromDate: periodDoc.fromDate,
      toDate: periodDoc.toDate,
      workers: state.workers || [],
      shiftModels:
        Array.isArray(state.shiftModels) && state.shiftModels.length > 0
          ? state.shiftModels
          : [
              {
                id: 'morning',
                name: 'בוקר',
                startMinutes: 360,
                endMinutes: 870,
                order: 0,
              },
              {
                id: 'afternoon',
                name: 'צהריים',
                startMinutes: 870,
                endMinutes: 1290,
                order: 1,
              },
              {
                id: 'night',
                name: 'לילה',
                startMinutes: 1290,
                endMinutes: 360,
                order: 2,
              },
            ],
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
