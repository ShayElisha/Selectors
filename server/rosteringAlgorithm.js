/**
 * Heuristic rostering engine — fills date×shift slots under hard constraints
 * and soft preference scores. Locked assignments are never overwritten.
 *
 * Strategy:
 * 1) Always fill the most constrained open slot next (MRV).
 * 2) Prefer candidates that keep roles / rest / weekly caps.
 * 3) If holes remain, relax soft caps (weekly max, rest) then role matching.
 * 4) Local repair: move unlocked assignments to unblock stuck slots.
 */

function toDateList(fromDate, toDate) {
  const out = []
  const cur = new Date(`${fromDate}T12:00:00`)
  const end = new Date(`${toDate}T12:00:00`)
  if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime()) || cur > end) {
    return out
  }
  while (cur <= end) {
    const y = cur.getFullYear()
    const m = String(cur.getMonth() + 1).padStart(2, '0')
    const d = String(cur.getDate()).padStart(2, '0')
    out.push(`${y}-${m}-${d}`)
    cur.setDate(cur.getDate() + 1)
  }
  return out
}

function weekdaySun0(isoDate) {
  return new Date(`${isoDate}T12:00:00`).getDay()
}

const shiftSpanCache = new WeakMap()
function shiftSpan(model) {
  let span = shiftSpanCache.get(model)
  if (!span) {
    const start = Number(model.startMinutes)
    const end = Number(model.endMinutes)
    const absEnd = end <= start ? end + 24 * 60 : end
    span = { start, end: absEnd, overnight: end <= start }
    shiftSpanCache.set(model, span)
  }
  return span
}

const weekKeyCache = new Map()
function weekKey(isoDate) {
  const cached = weekKeyCache.get(isoDate)
  if (cached) return cached
  const d = new Date(`${isoDate}T12:00:00`)
  // Israeli work week: Sunday (0) through Saturday (6).
  d.setDate(d.getDate() - d.getDay())
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const key = `${y}-${m}-${dd}`
  if (weekKeyCache.size > 512) weekKeyCache.clear()
  weekKeyCache.set(isoDate, key)
  return key
}

function availabilityBlocks(workerId, date, shiftModelId, availability) {
  const rows = availability.filter(
    (a) => a.workerId === workerId && a.date === date,
  )
  let mustOff = false
  let preferOff = false
  let preferOn = false
  let mustWork = false
  for (const row of rows) {
    if (row.shiftModelId && row.shiftModelId !== shiftModelId) continue
    if (row.kind === 'off' || row.kind === 'vacation') mustOff = true
    if (row.kind === 'prefer_off') preferOff = true
    if (row.kind === 'prefer_on') preferOn = true
    if (row.kind === 'must_work') mustWork = true
  }
  return { mustOff, preferOff, preferOn, mustWork }
}

function ruleWeekdays(rule) {
  if (Array.isArray(rule?.weekdays) && rule.weekdays.length > 0) {
    return rule.weekdays.map(Number).filter((d) => d >= 0 && d <= 6)
  }
  if (rule?.weekday != null && rule.weekday !== '') {
    const day = Number(rule.weekday)
    return Number.isFinite(day) && day >= 0 && day <= 6 ? [day] : []
  }
  return []
}

function ruleMatchesDate(rule, date) {
  if (rule?.date) return rule.date === date
  if (rule?.dateFrom || rule?.dateTo) {
    if (rule.dateFrom && date < rule.dateFrom) return false
    if (rule.dateTo && date > rule.dateTo) return false
    const days = ruleWeekdays(rule)
    if (days.length > 0) return days.includes(weekdaySun0(date))
    return true
  }
  const days = ruleWeekdays(rule)
  return days.includes(weekdaySun0(date))
}

function ruleSpecificity(rule) {
  if (rule?.date) return 300
  if (rule?.dateFrom || rule?.dateTo) return 200
  return 100
}

function normalizeSlotRoles(rule) {
  const out = []
  const seen = new Set()
  if (Array.isArray(rule?.requiredRoles)) {
    for (const row of rule.requiredRoles) {
      const name = String(row?.name || row?.roleId || '').trim()
      if (!name || seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      out.push({
        name,
        minCount: Math.max(1, Math.round(Number(row?.minCount) || 1)),
      })
    }
  }
  if (out.length === 0 && Array.isArray(rule?.requiredRoleIds)) {
    for (const id of rule.requiredRoleIds) {
      const name = String(id || '').trim()
      if (!name || seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      out.push({ name, minCount: 1 })
    }
  }
  return out
}

function requiredForSlot(date, shiftModelId, coverageRules) {
  const matches = (coverageRules || []).filter(
    (r) => r.shiftModelId === shiftModelId && ruleMatchesDate(r, date),
  )
  if (matches.length === 0) {
    return {
      requiredCount: 0,
      requiredRoles: [],
      requiredRoleIds: [],
      preferredCount: null,
      minRestHours: null,
    }
  }
  matches.sort((a, b) => ruleSpecificity(b) - ruleSpecificity(a))
  const best = matches[0]
  const requiredRoles = normalizeSlotRoles(best)
  const minRestRaw = Number(best.minRestHours)
  return {
    requiredCount: Math.max(0, Number(best.requiredCount) || 0),
    preferredCount: Number.isFinite(Number(best.preferredCount))
      ? Math.max(0, Number(best.preferredCount))
      : null,
    minRestHours: Number.isFinite(minRestRaw) ? Math.max(0, minRestRaw) : null,
    requiredRoles,
    requiredRoleIds: requiredRoles.map((r) => r.name),
  }
}

function isManagerRole(value) {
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

function workerIsManager(worker) {
  return Boolean(worker?.isManager || worker?.isOrgManager)
}

function workerIsAssignableStaff(worker) {
  if (Object.prototype.hasOwnProperty.call(worker || {}, 'isInspector')) {
    return Boolean(worker.isInspector)
  }
  return !workerIsManager(worker)
}

function workerMatchesRole(worker, roleName) {
  if (isManagerRole(roleName)) return workerIsManager(worker)
  const needle = String(roleName || '')
    .trim()
    .toLowerCase()
  if (!needle) return false
  return (worker.certifications || []).some(
    (c) => String(c).trim().toLowerCase() === needle,
  )
}

function unmetRoleNeeds(filled, requiredRoles, workersById) {
  const unmet = []
  const counts = new Map(
    (requiredRoles || []).map((r) => [r.name.toLowerCase(), 0]),
  )
  for (const row of filled || []) {
    const worker =
      row._worker ||
      workersById?.get(row.workerId) || {
        certifications: row.certifications,
        isManager: row.isManager,
        isOrgManager: row.isOrgManager,
      }
    for (const role of requiredRoles || []) {
      if (workerMatchesRole(worker, role.name)) {
        const key = role.name.toLowerCase()
        counts.set(key, (counts.get(key) || 0) + 1)
      }
    }
  }
  for (const role of requiredRoles || []) {
    const have = counts.get(role.name.toLowerCase()) || 0
    if (have < role.minCount) {
      unmet.push({ ...role, missing: role.minCount - have })
    }
  }
  return unmet
}

function slotRequiresManager(requiredRoles) {
  return (requiredRoles || []).some((r) => isManagerRole(r?.name || r))
}

function restOk(prevEndAbs, nextStart, minRestHours) {
  if (prevEndAbs == null) return true
  const gap = nextStart - prevEndAbs
  return gap >= minRestHours * 60
}

/**
 * @param {{
 *   fromDate: string
 *   toDate: string
 *   workers: Array<{ id: string, fullName?: string, status?: string, certifications?: string[] }>
 *   shiftModels: Array<{ id: string, name?: string, startMinutes: number, endMinutes: number, order?: number }>
 *   coverageRules: Array<object>
 *   availability: Array<object>
 *   lockedAssignments?: Array<object>
 *   params?: {
 *     maxShiftsPerWeek?: number
 *     minRestHours?: number
 *     maxConsecutiveNights?: number
 *     balanceWeight?: number
 *     preferenceWeight?: number
 *   }
 * }} input
 */
/**
 * Deterministic seeded PRNG (Mulberry32) for reproducible multi-start search.
 */
function seededRandom(seed) {
  let a = (seed >>> 0) || 1
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Multi-week fairness stats from past 2–4 weeks of assignments.
 */
function computeRecentStats(recentAssignments, shiftModels) {
  const modelById = new Map((shiftModels || []).map((m) => [m.id, m]))
  const weekends = new Map()
  const nights = new Map()
  for (const row of recentAssignments || []) {
    if (!row || !row.workerId || !row.date) continue
    const wd = weekdaySun0(row.date)
    if (wd === 5 || wd === 6) {
      weekends.set(row.workerId, (weekends.get(row.workerId) || 0) + 1)
    }
    const m = modelById.get(row.shiftModelId)
    const isNight =
      row.shiftModelId === 'night' ||
      (m ? shiftSpan(m).overnight : false)
    if (isNight) {
      nights.set(row.workerId, (nights.get(row.workerId) || 0) + 1)
    }
  }
  return { weekends, nights }
}

export function generateRoster(input) {
  const recentStats = computeRecentStats(
    input.recentAssignments,
    input.shiftModels,
  )
  const rawStarts = Number(input.params?.multiStarts)
  const totalStarts = Number.isFinite(rawStarts)
    ? Math.max(1, Math.min(40, Math.round(rawStarts)))
    : 6

  let best = null
  for (let seed = 0; seed < totalStarts; seed += 1) {
    const candidate = solveSingleRun(input, seed, recentStats)
    if (!best || candidate._objective > best._objective) {
      best = candidate
    }
  }
  const { _objective, ...publicResult } = best
  return {
    ...publicResult,
    report: {
      ...publicResult.report,
      multiStartRuns: totalStarts,
      objectiveScore: Math.round(_objective),
    },
  }
}

function solveSingleRun(input, seed, recentStats) {
  const rng = seed > 0 ? seededRandom(seed * 7919 + 17) : null
  const params = input.params || {}
  const baseMaxShiftsPerWeek = Number(params.maxShiftsPerWeek) || 5
  const baseMinRestHours = Number(params.minRestHours) || 8
  const maxConsecutiveNights = Number(params.maxConsecutiveNights) || 3
  const balanceWeight = Number(params.balanceWeight) || 3
  const preferenceWeight = Number(params.preferenceWeight) || 2
  const allowContiguousOvertime = params.allowContiguousOvertime !== false
  const maxDailyHours = Math.max(
    4,
    Math.min(24, Number(params.maxDailyHours) || 13),
  )
  const maxConsecutiveDays = Math.max(
    1,
    Math.min(14, Number(params.maxConsecutiveDays) || 6),
  )

  const dates = toDateList(input.fromDate, input.toDate)
  const dateIndex = new Map(dates.map((d, i) => [d, i]))
  const models = [...(input.shiftModels || [])].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  )
  // Workers always; managers included so slots that require manager roles can fill.
  const workers = (input.workers || []).filter((w) => {
    if (!w || !w.id || w.status === 'inactive' || w.status === 'archived') {
      return false
    }
    return workerIsAssignableStaff(w) || workerIsManager(w)
  })
  const workersById = new Map(workers.map((w) => [w.id, w]))
  const coverageRules = input.coverageRules || []
  const availability = input.availability || []
  const availabilityByWorkerDate = new Map()
  for (const row of availability) {
    const key = `${row.workerId}::${row.date}`
    if (!availabilityByWorkerDate.has(key)) availabilityByWorkerDate.set(key, [])
    availabilityByWorkerDate.get(key).push(row)
  }
  const availabilityRowsFor = (workerId, date) =>
    availabilityByWorkerDate.get(`${workerId}::${date}`) || []
  const locked = (input.lockedAssignments || []).filter(
    (a) => a && a.locked && a.workerId && a.date && a.shiftModelId,
  )

  /** @type {Map<string, object[]>} */
  const bySlot = new Map()
  const slotKey = (date, shiftModelId) => `${date}::${shiftModelId}`

  for (const date of dates) {
    for (const model of models) {
      bySlot.set(slotKey(date, model.id), [])
    }
  }

  for (const row of locked) {
    const key = slotKey(row.date, row.shiftModelId)
    if (!bySlot.has(key)) continue
    const worker = workersById.get(row.workerId)
    bySlot.get(key).push({
      ...row,
      source: 'locked',
      locked: true,
      ...(worker
        ? {
            _worker: worker,
            workerName: worker.fullName || row.workerName,
            certifications: worker.certifications || row.certifications,
          }
        : {}),
    })
  }

  const loadCount = new Map(workers.map((w) => [w.id, 0]))
  const workerDateCount = new Map()
  const bumpWorkerDate = (workerId, date, delta) => {
    const key = `${workerId}::${date}`
    workerDateCount.set(key, Math.max(0, (workerDateCount.get(key) || 0) + delta))
  }
  const weekCount = new Map()
  /** @type {Map<string, number|null>} absolute end minute of last assignment */
  const lastEndAbs = new Map()
  const nightStreak = new Map(workers.map((w) => [w.id, 0]))

  const bumpWeek = (workerId, date, delta) => {
    const key = `${workerId}::${weekKey(date)}`
    weekCount.set(key, (weekCount.get(key) || 0) + delta)
  }

  const specialModels = models.filter((m) => Boolean(m.isSpecial))

  function specialCoverageForRegularSlot(slot) {
    if (slot.model.isSpecial || specialModels.length === 0) return 0
    const slotSpan = shiftSpan(slot.model)
    const slotDuration = Math.max(1, slotSpan.end - slotSpan.start)
    let coveredMinutes = 0
    for (const sm of specialModels) {
      const smSpan = shiftSpan(sm)
      const overlap =
        Math.min(slotSpan.end, smSpan.end) - Math.max(slotSpan.start, smSpan.start)
      if (overlap <= 0) continue
      const sp = slots.find((s) => s.date === slot.date && s.model.id === sm.id)
      if (!sp || sp.filled.length === 0) continue
      coveredMinutes += overlap * sp.filled.length
    }
    return Math.floor(coveredMinutes / slotDuration)
  }

  const reservedBySlot = new Map()

  const slotOpen = (slot) =>
    Math.max(
      0,
      (slot.targetCount ?? slot.requiredCount) -
        (reservedBySlot.get(slotKey(slot.date, slot.model.id)) || 0) -
        (slot.filled.length + specialCoverageForRegularSlot(slot)),
    )

  const refreshSameDateRegularOpen = (date) => {
    for (const s of slots) {
      if (s.date === date && !s.model.isSpecial) {
        s.open = slotOpen(s)
      }
    }
  }

  const extensionCount = new Map()
  const bumpExtWeek = (workerId, date, delta) => {
    const key = `${workerId}::${weekKey(date)}`
    extensionCount.set(key, Math.max(0, (extensionCount.get(key) || 0) + delta))
  }

  const applyPlace = (workerId, slot, assignment) => {
    const alreadyWorkingToday = workerBusyOnDate(workerId, slot.date)
    slot.filled.push(assignment)
    bumpWorkerDate(workerId, slot.date, 1)
    loadCount.set(workerId, (loadCount.get(workerId) || 0) + 1)
    if (alreadyWorkingToday) {
      // Same-day contiguous extension counts as the same work day (1 day out of
      // maxShiftsPerWeek) and increments the weekly long-shift cap (max 4/week).
      bumpExtWeek(workerId, slot.date, 1)
    } else {
      bumpWeek(workerId, slot.date, 1)
    }
    const span = shiftSpan(slot.model)
    const dayBase = (dateIndex.get(slot.date) ?? -1) * 24 * 60
    const prevEnd = lastEndAbs.get(workerId)
    const nextEnd = dayBase + span.end
    lastEndAbs.set(
      workerId,
      prevEnd == null ? nextEnd : Math.max(prevEnd, nextEnd),
    )
    if (span.overnight || slot.model.id === 'night') {
      nightStreak.set(workerId, (nightStreak.get(workerId) || 0) + 1)
    } else {
      nightStreak.set(workerId, 0)
    }
    slot.open = slotOpen(slot)
    if (slot.model.isSpecial) refreshSameDateRegularOpen(slot.date)
  }

  const removeUnlocked = (slot, workerId) => {
    const idx = slot.filled.findIndex(
      (row) => row.workerId === workerId && !row.locked,
    )
    if (idx < 0) return null
    const [removed] = slot.filled.splice(idx, 1)
    bumpWorkerDate(workerId, slot.date, -1)
    loadCount.set(workerId, Math.max(0, (loadCount.get(workerId) || 0) - 1))
    if (workerBusyOnDate(workerId, slot.date)) {
      bumpExtWeek(workerId, slot.date, -1)
    } else {
      bumpWeek(workerId, slot.date, -1)
    }
    // Rebuild lastEnd / night streak for this worker from remaining assignments.
    rebuildWorkerTimeline(workerId)
    slot.open = slotOpen(slot)
    if (slot.model.isSpecial) refreshSameDateRegularOpen(slot.date)
    return removed
  }

  function rebuildWorkerTimeline(workerId) {
    lastEndAbs.delete(workerId)
    nightStreak.set(workerId, 0)
    const rows = []
    for (const date of dates) {
      for (const model of models) {
        const filled = bySlot.get(slotKey(date, model.id)) || []
        for (const row of filled) {
          if (row.workerId === workerId) {
            rows.push({ date, model, row })
          }
        }
      }
    }
    rows.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      return (a.model.order ?? 0) - (b.model.order ?? 0)
    })
    for (const { date, model } of rows) {
      const span = shiftSpan(model)
      const dayBase = (dateIndex.get(date) ?? -1) * 24 * 60
      lastEndAbs.set(workerId, dayBase + span.end)
      if (span.overnight || model.id === 'night') {
        nightStreak.set(workerId, (nightStreak.get(workerId) || 0) + 1)
      } else {
        nightStreak.set(workerId, 0)
      }
    }
  }

  // Seed counters from locked rows (same-day extensions count as 1 work day + 1 long shift).
  const seededDays = new Set()
  for (const [, rows] of bySlot) {
    for (const row of rows) {
      bumpWorkerDate(row.workerId, row.date, 1)
      loadCount.set(row.workerId, (loadCount.get(row.workerId) || 0) + 1)
      const dayKey = `${row.workerId}::${row.date}`
      if (seededDays.has(dayKey)) {
        bumpExtWeek(row.workerId, row.date, 1)
      } else {
        seededDays.add(dayKey)
        bumpWeek(row.workerId, row.date, 1)
      }
    }
  }
  for (const w of workers) rebuildWorkerTimeline(w.id)

  const slots = []
  for (const date of dates) {
    for (const model of models) {
      const need = requiredForSlot(date, model.id, coverageRules)
      const key = slotKey(date, model.id)
      const filled = bySlot.get(key) || []
      // Aim for preferred (max) when set; never below the hard minimum / role mins.
      const roleFloor = need.requiredRoles.reduce(
        (sum, r) => sum + (r.minCount || 0),
        0,
      )
      const targetCount = Math.max(
        need.requiredCount,
        roleFloor,
        need.preferredCount != null ? need.preferredCount : need.requiredCount,
      )
      slots.push({
        date,
        model,
        key,
        requiredCount: Math.max(need.requiredCount, roleFloor),
        targetCount,
        minRestHours: need.minRestHours,
        requiredRoles: need.requiredRoles,
        requiredRoleIds: need.requiredRoleIds,
        filled,
        open: Math.max(0, targetCount - filled.length),
      })
    }
  }
  for (const slot of slots) {
    slot.open = slotOpen(slot)
  }

  const workerIndexById = new Map(workers.map((w, i) => [w.id, i]))

  function filledHas(filled, workerId) {
    return filled.some((row) => row.workerId === workerId)
  }

  function workerModelsOnDate(workerId, date) {
    const out = []
    for (const model of models) {
      const other = bySlot.get(slotKey(date, model.id)) || []
      if (other.some((row) => row.workerId === workerId)) out.push(model)
    }
    return out
  }

  function workerBusyOnDate(workerId, date) {
    return (workerDateCount.get(`${workerId}::${date}`) || 0) > 0
  }

  function consecutiveDaysIfPlaced(workerId, date) {
    const idx = (dateIndex.get(date) ?? -1)
    if (idx < 0) return 1
    let run = 1
    for (let i = idx - 1; i >= 0; i--) {
      if (workerBusyOnDate(workerId, dates[i])) run += 1
      else break
    }
    for (let i = idx + 1; i < dates.length; i++) {
      if (workerBusyOnDate(workerId, dates[i])) run += 1
      else break
    }
    return run
  }

  function workerRestOk(workerId, startAbs, endAbs, minRestHours) {
    const minGap = minRestHours * 60
    // Only assignments within minGap of the candidate window can violate
    // overlap/rest; scanning the whole horizon on every check is wasteful.
    const firstIdx = Math.max(
      0,
      Math.floor((startAbs - minGap - 24 * 60) / (24 * 60)),
    )
    const lastIdx = Math.min(
      dates.length - 1,
      Math.ceil((endAbs + minGap) / (24 * 60)),
    )
    for (let dIdx = firstIdx; dIdx <= lastIdx; dIdx += 1) {
      const date = dates[dIdx]
      const dayBase = dIdx * 24 * 60
      for (const model of models) {
        const filled = bySlot.get(slotKey(date, model.id))
        if (!filled || !filledHas(filled, workerId)) continue
        const oSpan = shiftSpan(model)
        const oStart = dayBase + oSpan.start
        const oEnd = dayBase + oSpan.end
        if (startAbs < oEnd && oStart < endAbs) return false
        if (oEnd <= startAbs && startAbs - oEnd < minGap) return false
        if (endAbs <= oStart && oStart - endAbs < minGap) return false
      }
    }
    return true
  }

  function canExtendOnDate(workerId, slot) {
    const existing = workerModelsOnDate(workerId, slot.date)
    if (existing.length === 0) return { ok: true, isExtension: false }
    if (!allowContiguousOvertime) return { ok: false, isExtension: false }
    const span = shiftSpan(slot.model)
    let totalMinutes = span.end - span.start
    let contiguous = false
    for (const otherModel of existing) {
      const oSpan = shiftSpan(otherModel)
      const overlap =
        Math.min(span.end, oSpan.end) - Math.max(span.start, oSpan.start)
      // Reject substantial overlap (> 30m); allow touching or minor handover overlap (<= 30m)
      // when extending with a special/short shift.
      if (overlap > 30) {
        return { ok: false, isExtension: false }
      }
      if (
        (overlap >= 0 && overlap <= 30 && (slot.model.isSpecial || otherModel.isSpecial)) ||
        Math.abs(span.start - oSpan.end) <= 30 ||
        Math.abs(oSpan.start - span.end) <= 30
      ) {
        contiguous = true
      }
      totalMinutes += oSpan.end - oSpan.start - Math.max(0, overlap)
    }
    if (!contiguous || totalMinutes > maxDailyHours * 60) {
      return { ok: false, isExtension: false }
    }
    return { ok: true, isExtension: true }
  }

  /**
   * @param {object} worker
   * @param {object} slot
   * @param {{
   *   maxShiftsPerWeek: number
   *   minRestHours: number
   *   requireRoles: boolean
   *   allowPreferOff: boolean
   * }} opts
   */
  function canPlace(worker, slot, opts) {
    if (filledHas(slot.filled, worker.id)) return false
    const dayCheck = canExtendOnDate(worker.id, slot)
    if (!dayCheck.ok) return false
    // Manager-only staff only fill slots that explicitly require a manager role.
    if (
      workerIsManager(worker) &&
      !workerIsAssignableStaff(worker) &&
      !slotRequiresManager(slot.requiredRoles)
    ) {
      return false
    }
    if (opts.requireRoles && (slot.requiredRoles || []).length > 0) {
      const unmet = unmetRoleNeeds(
        slot.filled,
        slot.requiredRoles,
        workersById,
      )
      // While role quotas remain, only accept workers who help fill them.
      if (
        unmet.length > 0 &&
        !unmet.some((role) => workerMatchesRole(worker, role.name))
      ) {
        return false
      }
    }
    const avail = availabilityBlocks(
      worker.id,
      slot.date,
      slot.model.id,
      availabilityRowsFor(worker.id, slot.date),
    )
    if (avail.mustOff) return false
    if (!opts.allowPreferOff && avail.preferOff && !avail.mustWork) return false
    const week = weekCount.get(`${worker.id}::${weekKey(slot.date)}`) || 0
    // Strict hard cap: at most maxShiftsPerWeek distinct work days per week.
    // Same-day contiguous extensions do NOT add a new work day, and are capped
    // separately at max 4 long shifts per worker per week.
    if (!dayCheck.isExtension && week >= opts.maxShiftsPerWeek) return false
    if (dayCheck.isExtension) {
      const extWeek = extensionCount.get(`${worker.id}::${weekKey(slot.date)}`) || 0
      if (extWeek >= 4) return false
    }
    const span = shiftSpan(slot.model)
    const dayBase = (dateIndex.get(slot.date) ?? -1) * 24 * 60
    const startAbs = dayBase + span.start
    const endAbs = dayBase + span.end
    // Slot-level override from coverage; relax phases (opts=0) still win.
    const restHours =
      opts.minRestHours === 0
        ? 0
        : slot.minRestHours != null
          ? Number(slot.minRestHours)
          : opts.minRestHours
    if (
      !dayCheck.isExtension &&
      !workerRestOk(worker.id, startAbs, endAbs, restHours)
    ) {
      return false
    }
    const isNight = span.overnight || slot.model.id === 'night'
    if (isNight && (nightStreak.get(worker.id) || 0) >= maxConsecutiveNights) {
      return false
    }
    if (
      !dayCheck.isExtension &&
      consecutiveDaysIfPlaced(worker.id, slot.date) > maxConsecutiveDays
    ) {
      return false
    }
    return true
  }

  function score(worker, slot) {
    const avail = availabilityBlocks(
      worker.id,
      slot.date,
      slot.model.id,
      availabilityRowsFor(worker.id, slot.date),
    )
    let s = 0
    const load = loadCount.get(worker.id) || 0
    const avg =
      workers.reduce((sum, w) => sum + (loadCount.get(w.id) || 0), 0) /
      Math.max(1, workers.length)
    s += balanceWeight * (avg - load)
    if (avail.mustWork) s += preferenceWeight * 4
    if (avail.preferOn) s += preferenceWeight * 2
    if (avail.preferOff) s -= preferenceWeight * 3
    const existingSameDay = workerModelsOnDate(worker.id, slot.date)
    const extWeek = extensionCount.get(`${worker.id}::${weekKey(slot.date)}`) || 0
    if (existingSameDay.length > 0) {
      const span = shiftSpan(slot.model)
      const dur = span.end - span.start
      // Short/special extension shifts prefer workers continuing from the adjacent shift;
      // spread extensions evenly across workers to prevent burnout.
      s += (dur <= 360 ? 6 : -4) - 8 * extWeek
    } else if (slot.model.isSpecial) {
      s -= 4 * extWeek
    }
    const unmet = unmetRoleNeeds(slot.filled, slot.requiredRoles, workersById)
    for (const role of unmet) {
      if (workerMatchesRole(worker, role.name)) s += 8 + role.missing
    }
    const weekend = [5, 6].includes(weekdaySun0(slot.date))
    if (weekend) {
      s -= 0.4 * (loadCount.get(worker.id) || 0)
      // Multi-week fairness: workers who worked recent weekends get rest priority.
      s -= 3 * (recentStats.weekends.get(worker.id) || 0)
    }
    const spanForScore = shiftSpan(slot.model)
    if (spanForScore.overnight || slot.model.id === 'night') {
      s -= 2 * (recentStats.nights.get(worker.id) || 0)
    }
    // Stagger each worker's preferred day off across the 7 days of the week so
    // everyone does not exhaust their weekly/consecutive limit on the same day
    // (e.g. leaving Friday/Saturday understaffed).
    const wIdx = workerIndexById.get(worker.id) ?? 0
    if (!avail.mustWork && weekdaySun0(slot.date) === (wIdx + seed) % 7) {
      s -= 6
    }
    if (rng) {
      s += (rng() - 0.5) * 1.6
    }
    return s
  }

  function candidatesFor(slot, opts) {
    return workers
      .filter((w) => canPlace(w, slot, opts))
      .map((w) => ({ worker: w, score: score(w, slot) }))
      .sort((a, b) => b.score - a.score)
  }

  function countCandidates(slot, opts) {
    let n = 0
    for (let i = 0; i < workers.length; i += 1) {
      if (canPlace(workers[i], slot, opts)) n += 1
    }
    return n
  }

  function pickNextOpenSlot(opts) {
    let best = null
    let bestSpecial = false
    let bestLayer = Infinity
    let bestCand = Infinity
    let bestOpen = -1
    for (const slot of slots) {
      if (slot.open <= 0) continue
      const n = countCandidates(slot, opts)
      if (n === 0) continue
      const isSp = Boolean(slot.model.isSpecial)
      // Water-filling / Min-Max shortage fairness: bring all shifts up in
      // proportional layers (0-19%, 20-39%, 40-59%, 60-79%, 80-99%) so shortages
      // are spread evenly instead of leaving one day full and another empty.
      const denom = Math.max(1, slot.targetCount ?? slot.requiredCount)
      const effFilled = slot.filled.length + specialCoverageForRegularSlot(slot)
      const layer = Math.min(4, Math.floor((effFilled / denom) * 5))
      // Fill planned special shifts first so their coverage immediately reduces
      // the remaining open demand on overlapping regular shifts.
      const betterSpecial = isSp && !bestSpecial
      const sameSpecial = isSp === bestSpecial
      if (
        !best ||
        betterSpecial ||
        (sameSpecial &&
          (layer < bestLayer ||
            (layer === bestLayer &&
              (n < bestCand ||
                (n === bestCand && slot.open > bestOpen) ||
                (n === bestCand &&
                  slot.open === bestOpen &&
                  (slot.date < best.date ||
                    (slot.date === best.date &&
                      (slot.model.order ?? 0) < (best.model.order ?? 0))))))))
      ) {
        best = slot
        bestSpecial = isSp
        bestLayer = layer
        bestCand = n
        bestOpen = slot.open
      }
    }
    return best
  }

  function placeOne(slot, pick) {
    const assignment = {
      id: `${slot.date}:${slot.model.id}:${pick.worker.id}`,
      date: slot.date,
      shiftModelId: slot.model.id,
      workerId: pick.worker.id,
      workerName: pick.worker.fullName || pick.worker.id,
      certifications: Array.isArray(pick.worker.certifications)
        ? pick.worker.certifications.map(String).filter(Boolean)
        : [],
      isManager: Boolean(pick.worker.isManager || pick.worker.isOrgManager),
      source: 'algorithm',
      locked: false,
      scoreNote: `ציון ${pick.score.toFixed(1)} · עומס ${(loadCount.get(pick.worker.id) || 0) + 1}`,
      _worker: pick.worker,
    }
    applyPlace(pick.worker.id, slot, assignment)
  }

  function fillPass(opts) {
    let guard = dates.length * models.length * Math.max(1, workers.length) * 4
    while (guard-- > 0) {
      const slot = pickNextOpenSlot(opts)
      if (!slot) break
      const pool = candidatesFor(slot, opts)
      if (pool.length === 0) break
      placeOne(slot, pool[0])
    }
  }

  /**
   * Try to free a worker for a stuck slot by moving someone else's unlocked
   * assignment out of the way (from a slot that still has surplus candidates).
   */
  function repairStuckSlots(opts) {
    let progressed = true
    let rounds = 0
    while (progressed && rounds < 40) {
      progressed = false
      rounds += 1
      for (const target of slots) {
        if (target.open <= 0) continue
        // Find workers who could take this slot if they weren't busy that day.
        for (const worker of workers) {
          if (filledHas(target.filled, worker.id)) continue
          if (opts.requireRoles && (target.requiredRoles || []).length > 0) {
            const unmet = unmetRoleNeeds(
              target.filled,
              target.requiredRoles,
              workersById,
            )
            if (
              unmet.length > 0 &&
              !unmet.some((role) => workerMatchesRole(worker, role.name))
            ) {
              continue
            }
          }
          const avail = availabilityBlocks(
            worker.id,
            target.date,
            target.model.id,
            availabilityRowsFor(worker.id, target.date),
          )
          if (avail.mustOff) continue
          if (!opts.allowPreferOff && avail.preferOff && !avail.mustWork) continue

          // If already free on that day, normal fill would have taken them.
          if (!workerBusyOnDate(worker.id, target.date)) continue

          // Find their unlocked assignment that day and see if we can move it.
          let donorSlot = null
          let donorRow = null
          for (const model of models) {
            const s = slots.find(
              (x) => x.date === target.date && x.model.id === model.id,
            )
            if (!s) continue
            const row = s.filled.find(
              (r) => r.workerId === worker.id && !r.locked,
            )
            if (row) {
              donorSlot = s
              donorRow = row
              break
            }
          }
          if (!donorSlot || !donorRow) continue
          // Don't create a new hole on a slot that is exactly at requirement
          // unless we can refill it immediately.
          const donorTarget = donorSlot.targetCount ?? donorSlot.requiredCount
          const donorWouldOpen = donorSlot.filled.length - 1 < donorTarget

          removeUnlocked(donorSlot, worker.id)
          if (!canPlace(worker, target, opts)) {
            // undo
            applyPlace(worker.id, donorSlot, donorRow)
            continue
          }
          placeOne(target, { worker, score: score(worker, target) })

          if (donorWouldOpen && donorSlot.open > 0) {
            const refill = candidatesFor(donorSlot, opts)
            if (refill.length > 0) {
              placeOne(donorSlot, refill[0])
            }
          }
          progressed = true
          break
        }
      }
    }
  }

  // When total weekly demand exceeds available worker-days and overlapping
  // special extension shifts exist, reserve a balanced share (up to 50%) of
  // extendable regular shifts for special-shift extensions so fresh worker-days
  // are spread across all 7 days instead of exhausting the pool early in the week.
  const totalRegularDemand = slots
    .filter((s) => !s.model.isSpecial)
    .reduce((sum, s) => sum + (s.targetCount ?? s.requiredCount), 0)
  const weeksInPeriod = Math.max(1, Math.ceil(dates.length / 7))
  const totalWorkerCapacity = workers.length * baseMaxShiftsPerWeek * weeksInPeriod
  const deficit = Math.max(0, totalRegularDemand - totalWorkerCapacity)

  if (deficit > 0 && specialModels.length > 0 && allowContiguousOvertime) {
    const extendable = slots.filter((s) => {
      if (s.model.isSpecial || s.requiredCount <= 1) return false
      const span = shiftSpan(s.model)
      return specialModels.some((sm) => {
        const smSpan = shiftSpan(sm)
        return Math.min(span.end, smSpan.end) > Math.max(span.start, smSpan.start)
      })
    })
    const extendableTotal = extendable.reduce((sum, s) => sum + s.requiredCount, 0)
    if (extendableTotal > 0) {
      const share = Math.min(0.5, deficit / extendableTotal)
      for (const s of extendable) {
        const reserve = Math.min(
          Math.floor(s.requiredCount * 0.5),
          Math.ceil(s.requiredCount * share),
        )
        if (reserve > 0) {
          reservedBySlot.set(slotKey(s.date, s.model.id), reserve)
          s.open = Math.max(0, s.open - reserve)
        }
      }
    }
  }

  // Strict weekly cap: never exceed baseMaxShiftsPerWeek in any phase.
  const phases = [
    {
      maxShiftsPerWeek: baseMaxShiftsPerWeek,
      minRestHours: baseMinRestHours,
      requireRoles: true,
      allowPreferOff: false,
    },
    {
      maxShiftsPerWeek: baseMaxShiftsPerWeek,
      minRestHours: baseMinRestHours,
      requireRoles: true,
      allowPreferOff: true,
    },
    {
      maxShiftsPerWeek: baseMaxShiftsPerWeek,
      minRestHours: Math.min(baseMinRestHours, 6),
      requireRoles: true,
      allowPreferOff: true,
    },
    {
      maxShiftsPerWeek: baseMaxShiftsPerWeek,
      minRestHours: 0,
      requireRoles: true,
      allowPreferOff: true,
    },
    {
      maxShiftsPerWeek: baseMaxShiftsPerWeek,
      minRestHours: 0,
      requireRoles: false,
      allowPreferOff: true,
    },
  ]

  for (const phase of phases) {
    fillPass(phase)
    repairStuckSlots(phase)
    if (slots.every((s) => s.open <= 0)) break
  }

  // Release reserved slots so the special-shift shortage-fill pass covers them
  // via extensions from adjacent shifts.
  if (reservedBySlot.size > 0) {
    reservedBySlot.clear()
    for (const s of slots) {
      s.open = slotOpen(s)
    }
  }

  // Shortage-fill pass using special/overlapping shift models (e.g. "משמרת ב קצר"
  // 14:30-18:30 extending morning workers, or "משמרת ב הפוך" 18:30-21:30 extending
  // night workers) whenever a regular shift still has unfilled slots.
  // Round-robin across shortage slots (largest shortage first) so every day gets
  // fair special-shift coverage instead of early days exhausting the extension budget.
  if (specialModels.length > 0 && allowContiguousOvertime) {
    const specialPhase = {
      maxShiftsPerWeek: baseMaxShiftsPerWeek,
      minRestHours: 0,
      requireRoles: false,
      allowPreferOff: true,
    }
    const shortageEntries = []
    for (const slot of slots) {
      if (slot.model.isSpecial || slot.open <= 0) continue
      const slotSpan = shiftSpan(slot.model)
      const overlappingSpecials = specialModels
        .filter((sm) => {
          const smSpan = shiftSpan(sm)
          return Math.min(slotSpan.end, smSpan.end) > Math.max(slotSpan.start, smSpan.start)
        })
        .map((sm) => slots.find((s) => s.date === slot.date && s.model.id === sm.id))
        .filter(Boolean)
      if (overlappingSpecials.length > 0) {
        shortageEntries.push({
          slot,
          overlappingSpecials,
        })
      }
    }
    let progressed = true
    while (progressed) {
      progressed = false
      shortageEntries.sort((a, b) => b.slot.open - a.slot.open)
      for (const entry of shortageEntries) {
        if (entry.slot.open <= 0) continue
        // Balance across overlapping special shifts (e.g. ב קצר & ב הפוך) by
        // filling the one with fewer assignments first.
        const sortedSpecials = [...entry.overlappingSpecials].sort(
          (a, b) => a.filled.length - b.filled.length,
        )
        const maxForRegular = Math.max(
          0,
          (entry.slot.targetCount ?? entry.slot.requiredCount) -
            entry.slot.filled.length,
        )
        for (const specialSlot of sortedSpecials) {
          if (entry.slot.open <= 0) break
          // Never overstaff the special shift's own time window beyond the
          // regular shift's remaining need (regular.filled + special.filled <= target).
          if (specialSlot.filled.length >= maxForRegular) continue
          const candidates = candidatesFor(specialSlot, specialPhase)
          if (candidates.length === 0) continue
          placeOne(specialSlot, candidates[0])
          progressed = true
          break
        }
      }
    }
  }

  // Final regular fallback pass (still strictly enforcing baseMaxShiftsPerWeek)
  // in case any fresh worker-days remain after special-shift shortage filling.
  const finalOpts = {
    maxShiftsPerWeek: baseMaxShiftsPerWeek,
    minRestHours: 0,
    requireRoles: false,
    allowPreferOff: true,
  }
  fillPass(finalOpts)

  // Local Search rebalance: flatten uneven shortages by moving unlocked workers
  // from strictly higher fill-ratio slots into strictly lower fill-ratio slots.
  const rebalanceOpts = {
    maxShiftsPerWeek: baseMaxShiftsPerWeek,
    minRestHours: baseMinRestHours,
    requireRoles: true,
    allowPreferOff: true,
  }
  for (let pass = 0; pass < 3; pass += 1) {
    let moved = false
    const regularSlots = slots.filter(
      (s) => !s.model.isSpecial && s.requiredCount > 0,
    )
    const ratioOf = (s) =>
      (s.filled.length + specialCoverageForRegularSlot(s)) /
      Math.max(1, s.requiredCount)
    const underSlots = regularSlots
      .filter((s) => ratioOf(s) < 1)
      .sort((a, b) => ratioOf(a) - ratioOf(b))
    for (const target of underSlots) {
      const targetRatio = ratioOf(target)
      const donors = regularSlots
        .filter(
          (d) =>
            d !== target &&
            d.filled.length > 1 &&
            ratioOf(d) > targetRatio + 0.14,
        )
        .sort((a, b) => ratioOf(b) - ratioOf(a))
      for (const donor of donors) {
        const donorUnlocked = donor.filled.filter((r) => !r.locked)
        let swapped = false
        for (const row of donorUnlocked) {
          const worker = workersById.get(row.workerId)
          if (!worker) continue
          // Don't detach a worker who has an extension paired on the same day.
          if (workerModelsOnDate(worker.id, donor.date).length > 1) continue
          const removed = removeUnlocked(donor, worker.id)
          if (!removed) continue
          if (
            canPlace(worker, target, rebalanceOpts) &&
            ratioOf(donor) >= targetRatio
          ) {
            placeOne(target, { worker, score: score(worker, target) })
            moved = true
            swapped = true
            break
          }
          applyPlace(worker.id, donor, removed)
        }
        if (swapped) break
      }
    }
    if (!moved) break
  }

  // Compute effective filled count per regular slot (including overlapping special
  // shift extensions that cover shortages on the same date).
  function effectiveFilledForSlot(slot) {
    return slot.filled.length + specialCoverageForRegularSlot(slot)
  }

  const warnings = []
  const unfilledRegularSlots = []
  for (const slot of slots) {
    const effFilled = effectiveFilledForSlot(slot)
    const hardMissing = Math.max(0, slot.requiredCount - effFilled)
    const targetMissing = Math.max(0, (slot.targetCount ?? slot.requiredCount) - effFilled)
    if (hardMissing > 0) {
      if (!slot.model.isSpecial) {
        unfilledRegularSlots.push({ slot, missing: hardMissing })
      }
      warnings.push({
        type: 'unfilled',
        date: slot.date,
        shiftModelId: slot.model.id,
        missing: hardMissing,
      })
    } else if (targetMissing > 0) {
      warnings.push({
        type: 'below_preferred',
        date: slot.date,
        shiftModelId: slot.model.id,
        missing: targetMissing,
      })
    }
    for (const role of unmetRoleNeeds(
      slot.filled,
      slot.requiredRoles,
      workersById,
    )) {
      warnings.push({
        type: 'role_unfilled',
        date: slot.date,
        shiftModelId: slot.model.id,
        role: role.name,
        missing: role.missing,
      })
    }
  }

  // Build actionable What-If shortage recommendations for the manager.
  const extraShiftByWorker = new Map()
  const blockingConstraints = []
  const extraOpts = {
    maxShiftsPerWeek: baseMaxShiftsPerWeek + 1,
    minRestHours: baseMinRestHours,
    requireRoles: false,
    allowPreferOff: true,
  }
  for (const { slot, missing } of unfilledRegularSlots) {
    let blockedHere = 0
    for (const w of workers) {
      const avail = availabilityBlocks(w.id, slot.date, slot.model.id, availabilityRowsFor(w.id, slot.date))
      if (avail.mustOff) {
        blockedHere += 1
        continue
      }
      const wk = weekCount.get(`${w.id}::${weekKey(slot.date)}`) || 0
      if (wk >= baseMaxShiftsPerWeek && canPlace(w, slot, extraOpts)) {
        const entry = extraShiftByWorker.get(w.id) || {
          workerId: w.id,
          fullName: w.fullName || w.id,
          currentShifts: wk,
          slots: [],
        }
        entry.slots.push({ date: slot.date, shiftModelId: slot.model.id })
        extraShiftByWorker.set(w.id, entry)
      }
    }
    if (blockedHere > 0) {
      blockingConstraints.push({
        date: slot.date,
        shiftModelId: slot.model.id,
        missing,
        blockedWorkers: blockedHere,
      })
    }
  }
  const extraShiftCandidates = [...extraShiftByWorker.values()]
    .sort((a, b) => b.slots.length - a.slots.length)
    .slice(0, 6)
  const topBlockingConstraints = blockingConstraints
    .sort((a, b) => b.blockedWorkers - a.blockedWorkers || b.missing - a.missing)
    .slice(0, 5)

  const assignments = []
  for (const rows of bySlot.values()) {
    for (const row of rows) {
      const { _worker, ...publicRow } = row
      assignments.push(publicRow)
    }
  }

  let required = 0
  let target = 0
  let filled = 0
  let maxShortageRatio = 0
  let sumSquaredMissing = 0
  for (const slot of slots) {
    const slotTarget = slot.targetCount ?? slot.requiredCount
    const eff = effectiveFilledForSlot(slot)
    required += slot.requiredCount
    target += slotTarget
    filled += Math.min(slotTarget, eff)
    if (!slot.model.isSpecial && slot.requiredCount > 0) {
      const miss = Math.max(0, slot.requiredCount - eff)
      if (miss > 0) {
        maxShortageRatio = Math.max(maxShortageRatio, miss / slot.requiredCount)
        sumSquaredMissing += miss * miss
      }
    }
  }

  const loads = workers.map((w) => loadCount.get(w.id) || 0)
  const meanLoad =
    loads.length > 0 ? loads.reduce((a, b) => a + b, 0) / loads.length : 0
  const loadVariance =
    loads.length > 0
      ? loads.reduce((sum, x) => sum + (x - meanLoad) ** 2, 0) / loads.length
      : 0

  const _objective =
    filled * 1000 -
    maxShortageRatio * 600 -
    sumSquaredMissing * 45 -
    loadVariance * 25

  return {
    _objective,
    assignments,
    report: {
      required,
      target,
      filled,
      coveragePct: target === 0 ? 100 : Math.round((filled / target) * 100),
      maxShortagePct: Math.round(maxShortageRatio * 100),
      warnings,
      recommendations: {
        extraShiftCandidates,
        topBlockingConstraints,
        borrowSuggestions: [],
      },
      workerLoads: workers.map((w) => ({
        workerId: w.id,
        fullName: w.fullName || w.id,
        count: loadCount.get(w.id) || 0,
      })),
    },
  }
}
