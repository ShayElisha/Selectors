import { randomUUID } from 'node:crypto'
import { getDb } from './db.js'
import { scopeForRequest } from './scope.js'
import { requireWorkerActor } from './workerPortal.js'
import {
  hasOpenWorkerContinuation,
  workerHoursInterval,
} from './workerShiftContinuity.js'

function httpError(message, status) {
  const err = new Error(message)
  err.status = status
  return err
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ENTRY_KINDS = new Set(['work', 'vacation', 'sick'])
const LEAVE_KINDS = new Set(['vacation', 'sick'])
const MAX_RATES = 8
const LEAVE_START = '08:00'
const LEAVE_END = '16:00'

function validDate(iso) {
  if (!DATE_RE.test(iso)) return false
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}
const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/

function normalizeClock(value) {
  const match = CLOCK_RE.exec(String(value || ''))
  if (!match) return null
  return `${match[1]}:${match[2]}`
}

let indexReady = null

async function payCollection() {
  const db = await getDb('inspectors')
  const collection = db.collection('worker_pay')
  if (!indexReady) {
    indexReady = collection.createIndex(
      { orgId: 1, workerId: 1 },
      { unique: true },
    )
  }
  await indexReady
  return collection
}

function assertInspectors(scope) {
  if (scope.module !== 'inspectors') {
    throw httpError('דף השכר פתוח לבודקים בלבד', 403)
  }
}

function emptyDoc(orgId, workerId) {
  return {
    orgId,
    workerId,
    basis: null,
    amount: 0,
    rates: [],
    entries: [],
  }
}

function normalizePhone(value) {
  return String(value || '').replace(/\D/g, '')
}

async function payOwnerIdsByWorkerId(orgId, workers) {
  const ownerByWorkerId = new Map(
    (workers ?? []).map((worker) => [String(worker.id), String(worker.id)]),
  )
  const workerByPhone = new Map()
  for (const worker of workers ?? []) {
    const phone = normalizePhone(worker.phone)
    if (worker.id && phone) workerByPhone.set(phone, String(worker.id))
  }
  if (workerByPhone.size === 0) return ownerByWorkerId

  const accountDb = await getDb('selectors')
  const accounts = await accountDb
    .collection('accounts')
    .find(
      {
        orgId: String(orgId),
        phone: { $in: [...workerByPhone.keys()] },
      },
      { projection: { _id: 1, phone: 1 } },
    )
    .toArray()

  for (const account of accounts) {
    const workerId = workerByPhone.get(normalizePhone(account.phone))
    if (workerId && account._id != null) {
      ownerByWorkerId.set(workerId, String(account._id))
    }
  }
  return ownerByWorkerId
}

function isPayEligibleWorker(worker) {
  if (!worker) return false
  if (worker.isManager) return true
  return (
    worker.isInspector !== false &&
    (!worker.staffKind || worker.staffKind === 'inspector')
  )
}

function payrollWorkerIdsForShift(shift) {
  return [
    ...new Set(
      [
        ...(Array.isArray(shift?.presentWorkerIds) ? shift.presentWorkerIds : []),
        shift?.gateManagerWorkerId,
      ]
        .map((id) => String(id || '').trim())
        .filter(Boolean),
    ),
  ]
}

function normalizeStoredRate(item) {
  if (!item || typeof item !== 'object') return null
  const basis =
    item.basis === 'monthly' ? 'monthly' : item.basis === 'hourly' ? 'hourly' : null
  if (!basis) return null
  const amount = Math.round(Number(item.amount) * 100) / 100
  if (!Number.isFinite(amount) || amount < 1 || amount > 1_000_000) return null
  const name = String(item.name || '').trim().slice(0, 40)
  if (name.length < 1) return null
  const id = String(item.id || '').trim() || randomUUID()
  return { id, name, basis, amount }
}

function effectiveRates(doc) {
  const stored = Array.isArray(doc.rates)
    ? doc.rates.map(normalizeStoredRate).filter(Boolean)
    : []
  if (stored.length > 0) return stored
  if (
    (doc.basis === 'hourly' || doc.basis === 'monthly') &&
    Number(doc.amount) > 0
  ) {
    return [
      {
        id: 'default',
        name: 'רגיל',
        basis: doc.basis,
        amount: Number(doc.amount),
      },
    ]
  }
  return []
}

function normalizeRatesInput(list) {
  if (!Array.isArray(list)) {
    throw httpError('רשימת תעריפים לא תקינה', 400)
  }
  if (list.length < 1) {
    throw httpError('נדרש לפחות תעריף אחד', 400)
  }
  if (list.length > MAX_RATES) {
    throw httpError(`אפשר עד ${MAX_RATES} תעריפים`, 400)
  }
  const rates = list.map((item) => normalizeStoredRate(item)).filter(Boolean)
  if (rates.length !== list.length) {
    throw httpError('פרטי תעריף לא תקינים', 400)
  }
  const names = new Set()
  for (const rate of rates) {
    if (names.has(rate.name)) {
      throw httpError('שם תעריף חייב להיות ייחודי', 400)
    }
    names.add(rate.name)
  }
  return rates
}

function primaryRate(rates) {
  if (!rates.length) return { basis: null, amount: 0 }
  const regular = rates.find((item) => item.name === 'רגיל') ?? rates[0]
  return { basis: regular.basis, amount: regular.amount }
}

async function loadDoc(orgId, workerId) {
  const collection = await payCollection()
  const found = await collection.findOne({ orgId, workerId })
  if (!found) return emptyDoc(orgId, workerId)
  return {
    orgId,
    workerId,
    basis: found.basis === 'hourly' || found.basis === 'monthly' ? found.basis : null,
    amount: Number(found.amount) || 0,
    rates: Array.isArray(found.rates)
      ? found.rates.map(normalizeStoredRate).filter(Boolean)
      : [],
    entries: Array.isArray(found.entries) ? found.entries : [],
  }
}

function publicEntry(entry) {
  const kind = ENTRY_KINDS.has(entry.kind) ? entry.kind : 'work'
  return {
    id: String(entry.id),
    date: String(entry.date),
    start: String(entry.start),
    end: String(entry.end),
    ...(kind !== 'work' ? { kind } : {}),
    ...(entry.rateId ? { rateId: String(entry.rateId) } : {}),
  }
}

function publicDoc(doc, from, to) {
  const rates = effectiveRates(doc)
  const entries = doc.entries
    .filter((entry) => entryOverlaps(entry, from, to))
    .map(publicEntry)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))
  const primary = primaryRate(rates)
  return {
    basis: primary.basis ?? doc.basis,
    amount: primary.basis ? primary.amount : doc.amount,
    rates,
    entries,
  }
}

function dayNumber(iso) {
  const [year, month, day] = iso.split('-').map(Number)
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000)
}

function clockMinutes(value) {
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}

function intervalOf(entry) {
  const start = dayNumber(entry.date) * 1440 + clockMinutes(entry.start)
  const endClock = clockMinutes(entry.end)
  const startClock = clockMinutes(entry.start)
  const end =
    endClock <= startClock
      ? start - startClock + 1440 + endClock
      : start - startClock + endClock
  return { start, end }
}

function entryOverlaps(entry, from, to) {
  if (!from || !to) return true
  if (!validDate(entry.date) || !normalizeClock(entry.start) || !normalizeClock(entry.end)) {
    return false
  }
  const span = intervalOf(entry)
  const rangeStart = dayNumber(from) * 1440
  const rangeEnd = (dayNumber(to) + 1) * 1440
  return span.start < rangeEnd && span.end > rangeStart
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end
}

function normalizeRateId(rateId, doc) {
  const id = String(rateId || '').trim()
  if (!id) return undefined
  const rates = effectiveRates(doc)
  if (!rates.some((rate) => rate.id === id)) {
    throw httpError('תעריף לא תקין', 400)
  }
  return id
}

function normalizeEntry(body, doc) {
  const kind = ENTRY_KINDS.has(body.kind) ? body.kind : 'work'
  const rateId = normalizeRateId(body.rateId, doc)

  if (LEAVE_KINDS.has(kind)) {
    const date = String(body.date || '')
    if (!validDate(date)) {
      throw httpError('תאריך לא תקין', 400)
    }
    const start = LEAVE_START
    const end = LEAVE_END
    const span = intervalOf({ date, start, end })
    return { date, start, end, span, kind, rateId }
  }

  const date = String(body.date || '')
  const start = normalizeClock(body.start)
  const end = normalizeClock(body.end)
  if (!validDate(date)) {
    throw httpError('תאריך לא תקין', 400)
  }
  if (!start || !end) {
    throw httpError('שעות לא תקינות', 400)
  }
  if (start === end) throw httpError('שעת הסיום צריכה להיות שונה מההתחלה', 400)
  const span = intervalOf({ date, start, end })
  const duration = span.end - span.start
  if (duration < 15 || duration > 16 * 60) {
    throw httpError('אפשר לרשום בין רבע שעה ל־16 שעות', 400)
  }
  return { date, start, end, span, kind: 'work', rateId }
}

async function ownerOf(req, kind) {
  if (kind === 'manager') {
    const { actor, scope } = await scopeForRequest(req)
    assertInspectors(scope)
    return { orgId: String(scope.orgId), workerId: String(actor.id) }
  }
  const { actor, scope } = await requireWorkerActor(req)
  assertInspectors(scope)
  return { orgId: String(scope.orgId), workerId: String(actor.id) }
}

export async function getWorkerPay(req, query = {}, kind = 'worker') {
  const { orgId, workerId } = await ownerOf(req, kind)
  const from = String(query.from || '')
  const to = String(query.to || '')
  if ((from && !validDate(from)) || (to && !validDate(to))) {
    throw httpError('טווח תאריכים לא תקין', 400)
  }
  const doc = await loadDoc(orgId, workerId)
  const entries = await entriesWithValidPersonalShiftSources(
    orgId,
    workerId,
    doc.entries,
  )
  return publicDoc({ ...doc, entries }, from, to)
}

async function entriesWithValidPersonalShiftSources(orgId, workerId, entries) {
  const sourceIds = [
    ...new Set(
      entries
        .map((entry) => String(entry.sourceShiftId || ''))
        .filter(Boolean),
    ),
  ]
  if (sourceIds.length === 0) return entries

  const db = await getDb('inspectors')
  const shifts = await db
    .collection('shifts')
    .find(
      {
        orgId,
        module: 'inspectors',
        id: { $in: sourceIds },
      },
      { projection: { id: 1, presentWorkerIds: 1, workerWindows: 1 } },
    )
    .toArray()
  const shiftsById = new Map(
    shifts.map((shift) => [String(shift.id), shift]),
  )
  const sourceWorkerIds = new Set(
    entries.map((entry) => String(entry.sourceWorkerId || workerId)),
  )
  const windowIds = [
    ...new Set(
      shifts.flatMap((shift) =>
        [...sourceWorkerIds]
          .filter((sourceWorkerId) =>
            (shift.presentWorkerIds || []).some(
              (id) => String(id) === sourceWorkerId,
            ),
          )
          .map((sourceWorkerId) =>
            String(shift.workerWindows?.[sourceWorkerId] || ''),
          )
          .filter(Boolean),
      ),
    ),
  ]
  if (windowIds.length === 0) {
    return entries.filter((entry) => !entry.sourceShiftId)
  }

  const presets = await db
    .collection('worker_window_presets')
    .find(
      {
        orgId,
        module: 'inspectors',
        id: { $in: windowIds },
      },
      { projection: { id: 1 } },
    )
    .toArray()
  const presetIds = new Set(presets.map((preset) => String(preset.id)))

  return entries.filter((entry) => {
    if (!entry.sourceShiftId) return true
    const shift = shiftsById.get(String(entry.sourceShiftId))
    const sourceWorkerId = String(entry.sourceWorkerId || workerId)
    if (
      !shift ||
      !(shift.presentWorkerIds || []).some(
        (id) => String(id) === sourceWorkerId,
      )
    ) {
      return false
    }
    const windowId = String(shift.workerWindows?.[sourceWorkerId] || '')
    return Boolean(windowId && presetIds.has(windowId))
  })
}

export function getManagerPay(req, query) {
  return getWorkerPay(req, query, 'manager')
}

export async function saveWorkerPayRate(req, body = {}, kind = 'worker') {
  const { orgId, workerId } = await ownerOf(req, kind)
  const collection = await payCollection()
  const existing = await loadDoc(orgId, workerId)

  let rates
  let basis
  let amount

  if (Array.isArray(body.rates)) {
    rates = normalizeRatesInput(body.rates)
    const primary = primaryRate(rates)
    basis = primary.basis
    amount = primary.amount
  } else {
    const nextBasis =
      body.basis === 'monthly' ? 'monthly' : body.basis === 'hourly' ? 'hourly' : null
    if (!nextBasis) throw httpError('בחרו שכר שעתי או שכר חודשי', 400)
    const nextAmount = Math.round(Number(body.amount) * 100) / 100
    if (!Number.isFinite(nextAmount) || nextAmount < 1 || nextAmount > 1_000_000) {
      throw httpError('הסכום צריך להיות בין 1 ל־1,000,000', 400)
    }
    const prior = effectiveRates(existing)
    const regularId =
      prior.find((item) => item.name === 'רגיל')?.id ??
      prior[0]?.id ??
      randomUUID()
    if (prior.length > 1) {
      rates = prior.map((item) =>
        item.name === 'רגיל' || item.id === regularId
          ? { ...item, id: regularId, name: 'רגיל', basis: nextBasis, amount: nextAmount }
          : item,
      )
      if (!rates.some((item) => item.name === 'רגיל')) {
        rates = [
          { id: regularId, name: 'רגיל', basis: nextBasis, amount: nextAmount },
          ...rates,
        ].slice(0, MAX_RATES)
      }
    } else {
      rates = [{ id: regularId, name: 'רגיל', basis: nextBasis, amount: nextAmount }]
    }
    basis = nextBasis
    amount = nextAmount
  }

  await collection.updateOne(
    { orgId, workerId },
    {
      $set: {
        basis,
        amount,
        rates,
        updatedAt: new Date().toISOString(),
      },
      $setOnInsert: { orgId, workerId, entries: [] },
    },
    { upsert: true },
  )
  const doc = await loadDoc(orgId, workerId)
  return publicDoc(doc)
}

export function saveManagerPayRate(req, body) {
  return saveWorkerPayRate(req, body, 'manager')
}

export async function addWorkerPayEntry(req, body = {}, kind = 'worker') {
  const { orgId, workerId } = await ownerOf(req, kind)
  const doc = await loadDoc(orgId, workerId)
  const next = normalizeEntry(body, doc)
  if (doc.entries.length >= 500) {
    throw httpError('אפשר לשמור עד 500 רשומות', 400)
  }
  if (
    doc.entries.some(
      (entry) =>
        validDate(entry.date) &&
        normalizeClock(entry.start) &&
        normalizeClock(entry.end) &&
        overlaps(intervalOf(entry), next.span),
    )
  ) {
    throw httpError('יש כבר רשומה שחופפת לשעות האלה', 400)
  }
  const entry = {
    id: randomUUID(),
    date: next.date,
    start: next.start,
    end: next.end,
    kind: next.kind,
    ...(next.rateId ? { rateId: next.rateId } : {}),
    createdAt: new Date().toISOString(),
  }
  const collection = await payCollection()
  const rates = effectiveRates(doc)
  const primary = primaryRate(rates)
  const update = {
    $push: { entries: entry },
    $set: { updatedAt: new Date().toISOString() },
  }
  try {
    await collection.updateOne(
      { orgId, workerId },
      {
        ...update,
        $setOnInsert: {
          orgId,
          workerId,
          basis: doc.basis ?? primary.basis,
          amount: doc.amount || primary.amount,
          rates: doc.rates.length ? doc.rates : rates,
        },
      },
      { upsert: true },
    )
  } catch (err) {
    if (err?.code !== 11000) throw err
    await collection.updateOne({ orgId, workerId }, update)
  }
  return publicEntry(entry)
}

export function addManagerPayEntry(req, body) {
  return addWorkerPayEntry(req, body, 'manager')
}

export async function deleteWorkerPayEntry(req, entryId, kind = 'worker') {
  const { orgId, workerId } = await ownerOf(req, kind)
  const id = String(entryId || '')
  if (!id) throw httpError('הרשומה לא נמצאה', 404)
  const collection = await payCollection()
  const result = await collection.updateOne(
    { orgId, workerId },
    { $pull: { entries: { id } }, $set: { updatedAt: new Date().toISOString() } },
  )
  if (!result.matchedCount) throw httpError('הרשומה לא נמצאה', 404)
  return { ok: true }
}

export function deleteManagerPayEntry(req, entryId) {
  return deleteWorkerPayEntry(req, entryId, 'manager')
}

/**
 * Create pay entries for eligible staff in a signed-off inspector shift,
 * including managers. Entries require a saved personal-hours preset.
 */
export async function createPayEntriesForShift(
  shift,
  workerWindowPresets,
  scope,
  shiftModels = [],
  payOwnerIds = new Map(),
  docCache = new Map(),
) {
  if (!scope || scope.module !== 'inspectors') {
    // Pay entries are only for inspectors module
    return
  }

  const orgId = String(scope.orgId)
  const presentWorkers = payrollWorkerIdsForShift(shift)
  const workerWindows = shift.workerWindows || {}
  // Helper to format minutes as HH:MM
  const formatClock = (minutes) => {
    const day = 24 * 60
    const m = ((minutes % day) + day) % day
    const h = Math.floor(m / 60)
    const min = m % 60
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
  }

  const collection = await payCollection()
  const shiftDate = String(shift.date || '')

  if (!validDate(shiftDate)) {
    console.error('Invalid shift date:', shiftDate)
    return
  }

  for (const workerId of presentWorkers) {
    const windowId = String(workerWindows[workerId] || '')
    if (!windowId) continue
    const preset = workerWindowPresets?.find(
      (item) => String(item.id) === windowId,
    )
    if (!preset) {
      console.warn(`Worker ${workerId} has window ${windowId} but preset not found`)
      continue
    }

    const interval = workerHoursInterval(
      shift,
      workerId,
      workerWindowPresets,
      shiftModels,
    )
    if (!interval) {
      console.warn(`Worker ${workerId} has invalid work hours, skipping`)
      continue
    }
    const { start: actualStart, end: actualEnd } = interval

    const startClock = formatClock(actualStart)
    const endClock = formatClock(actualEnd)

    // Create the pay entry
    const entry = {
      id: randomUUID(),
      sourceShiftId: String(shift.id || ''),
      sourceWorkerId: String(workerId),
      date: shiftDate,
      start: startClock,
      end: endClock,
      kind: 'work',
      span: intervalOf({ date: shiftDate, start: startClock, end: endClock }),
    }

    try {
      // Load or create worker's pay document
      const payOwnerId = String(payOwnerIds.get(String(workerId)) || workerId)
      let doc = docCache.get(payOwnerId)
      if (!doc) {
        doc = await loadDoc(orgId, payOwnerId)
        docCache.set(payOwnerId, doc)
      }

      // An auto entry from this shift for this worker is refreshed in
      // place on every lock, so changed personal hours (preset edits,
      // continuation sync) always reach the pay records.
      const existingIndex = doc.entries.findIndex(
        (e) =>
          e.sourceShiftId === entry.sourceShiftId &&
          String(e.sourceWorkerId || '') === entry.sourceWorkerId,
      )
      const existing = existingIndex >= 0 ? doc.entries[existingIndex] : null
      if (
        existing &&
        existing.date === entry.date &&
        existing.start === entry.start &&
        existing.end === entry.end
      ) {
        continue
      }

      // Overlap with a *different* entry (manual or another shift) still
      // blocks, but the shift's own previous entry never blocks itself.
      const hasOverlap = doc.entries.some((other, index) => {
        if (index === existingIndex) return false
        if (other.date !== entry.date) return false
        return overlaps(entry.span, intervalOf(other))
      })

      if (hasOverlap) {
        console.warn(`Pay entry overlaps for worker ${workerId} on ${shiftDate}`)
        continue
      }

      const updatedEntries = existing
        ? doc.entries.map((e, index) =>
            index === existingIndex ? { ...e, ...entry, id: e.id } : e,
          )
        : [...doc.entries, entry]
      doc.entries = updatedEntries
      await collection.updateOne(
        { orgId, workerId: payOwnerId },
        {
          $set: {
            entries: updatedEntries,
            updatedAt: new Date().toISOString(),
          },
          $setOnInsert: {
            orgId,
            workerId: payOwnerId,
            basis: null,
            amount: 0,
            rates: [],
          },
        },
        { upsert: true },
      )

      console.log(
        `${existing ? 'Updated' : 'Created'} pay entry for worker ${workerId}: ${startClock}-${endClock}`,
      )
    } catch (err) {
      console.error(`Failed to create pay entry for worker ${workerId}:`, err)
    }
  }
}

/**
 * Defer an employee's pay row while they continue into a later open shift.
 * Rechecking all closed shifts means closing the final shift also releases
 * the earlier shift's pending payroll row.
 */
export async function createPayEntriesForCompletedShifts(
  history,
  workerWindowPresets,
  shiftModels,
  scope,
  workers = [],
) {
  if (!scope || scope.module !== 'inspectors') return
  const workerById = new Map(
    (workers ?? []).map((worker) => [String(worker.id), worker]),
  )
  const completedShifts = (history ?? []).filter(
    (shift) => shift?.signOff?.signedAt,
  )
  const payrollWorkers = [
    ...new Set(completedShifts.flatMap(payrollWorkerIdsForShift)),
  ]
    .map((workerId) => workerById.get(workerId))
    .filter(isPayEligibleWorker)
  if (payrollWorkers.length === 0) return

  const payOwnerIds = await payOwnerIdsByWorkerId(scope.orgId, payrollWorkers)

  const collection = await payCollection()
  // Preload every pay doc once. Reloading a doc per shift/worker pair
  // turned each save into hundreds of sequential Mongo round trips and
  // timed the request out at 60s on Vercel.
  const docCache = new Map()
  for (const raw of await collection
    .find({ orgId: String(scope.orgId) })
    .toArray()) {
    docCache.set(String(raw.workerId), {
      orgId: String(scope.orgId),
      workerId: String(raw.workerId),
      basis: raw.basis === 'hourly' || raw.basis === 'monthly' ? raw.basis : null,
      amount: Number(raw.amount) || 0,
      rates: Array.isArray(raw.rates)
        ? raw.rates.map(normalizeStoredRate).filter(Boolean)
        : [],
      entries: Array.isArray(raw.entries) ? raw.entries : [],
    })
  }
  const cachedDoc = async (payOwnerId) => {
    let doc = docCache.get(payOwnerId)
    if (!doc) {
      doc = await loadDoc(String(scope.orgId), payOwnerId)
      docCache.set(payOwnerId, doc)
    }
    return doc
  }
  for (const shift of completedShifts) {
    for (const workerId of payrollWorkerIdsForShift(shift)) {
      const worker = workerById.get(String(workerId))
      if (
        !isPayEligibleWorker(worker) ||
        !hasOpenWorkerContinuation(
          shift,
          workerId,
          history,
          workerWindowPresets,
          shiftModels,
        )
      ) {
        continue
      }

      const payOwnerId = String(payOwnerIds.get(String(workerId)) || workerId)
      const doc = await cachedDoc(payOwnerId)
      const sourceShiftId = String(shift.id || '')
      const entries = doc.entries.filter(
        (entry) => entry.sourceShiftId !== sourceShiftId,
      )
      if (entries.length === doc.entries.length) continue
      doc.entries = entries
      await collection.updateOne(
        { orgId: String(scope.orgId), workerId: payOwnerId },
        { $set: { entries, updatedAt: new Date().toISOString() } },
      )
    }
  }

  // Remove auto entries whose worker no longer has personal hours on the
  // locked shift (removed from present list, window cleared, ineligible),
  // so every lock reflects the current personal shifts.
  {
    const completedById = new Map(
      completedShifts.map((shift) => [String(shift.id || ''), shift]),
    )
    for (const doc of docCache.values()) {
      const entries = (doc.entries || []).filter((entry) => {
        const shift = completedById.get(String(entry.sourceShiftId || ''))
        if (!shift) return true
        const workerId = String(entry.sourceWorkerId || '')
        const worker = workerById.get(workerId)
        const stillEarns =
          payrollWorkerIdsForShift(shift).includes(workerId) &&
          isPayEligibleWorker(worker) &&
          Boolean(shift.workerWindows?.[workerId]) &&
          (workerWindowPresets ?? []).some(
            (preset) =>
              String(preset.id) === String(shift.workerWindows[workerId]),
          ) &&
          !hasOpenWorkerContinuation(
            shift,
            workerId,
            history,
            workerWindowPresets,
            shiftModels,
          )
        return stillEarns
      })
      if (entries.length !== (doc.entries || []).length) {
        doc.entries = entries
        await collection.updateOne(
          { orgId: String(scope.orgId), workerId: doc.workerId },
          { $set: { entries, updatedAt: new Date().toISOString() } },
        )
      }
    }
  }

  for (const shift of completedShifts) {
    const readyWorkerIds = payrollWorkerIdsForShift(shift).filter(
      (workerId) => {
        const worker = workerById.get(String(workerId))
        return (
          isPayEligibleWorker(worker) &&
          !hasOpenWorkerContinuation(
            shift,
            workerId,
            history,
            workerWindowPresets,
            shiftModels,
          )
        )
      },
    )
    if (readyWorkerIds.length === 0) continue
    await createPayEntriesForShift(
      { ...shift, presentWorkerIds: readyWorkerIds },
      workerWindowPresets,
      scope,
      shiftModels,
      payOwnerIds,
      docCache,
    )
  }
}
