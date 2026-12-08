/**
 * Heuristic rostering engine — fills date×shift slots under hard constraints
 * and soft preference scores. Locked assignments are never overwritten.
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

function shiftSpan(model) {
  const start = Number(model.startMinutes)
  const end = Number(model.endMinutes)
  const absEnd = end <= start ? end + 24 * 60 : end
  return { start, end: absEnd, overnight: end <= start }
}

function weekKey(isoDate) {
  const d = new Date(`${isoDate}T12:00:00`)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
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
    if (row.kind === 'off') mustOff = true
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

function requiredForSlot(date, shiftModelId, coverageRules) {
  const matches = (coverageRules || []).filter(
    (r) =>
      r.shiftModelId === shiftModelId &&
      ruleMatchesDate(r, date),
  )
  if (matches.length === 0) {
    return { requiredCount: 0, requiredRoleIds: [], preferredCount: null }
  }
  matches.sort((a, b) => ruleSpecificity(b) - ruleSpecificity(a))
  const best = matches[0]
  return {
    requiredCount: Math.max(0, Number(best.requiredCount) || 0),
    preferredCount: Number.isFinite(Number(best.preferredCount))
      ? Math.max(0, Number(best.preferredCount))
      : null,
    requiredRoleIds: Array.isArray(best.requiredRoleIds)
      ? best.requiredRoleIds.map(String)
      : [],
  }
}

function workerHasRoles(worker, requiredRoleIds) {
  if (!requiredRoleIds.length) return true
  const certs = new Set(
    (worker.certifications || []).map((c) => String(c).trim().toLowerCase()),
  )
  return requiredRoleIds.every((id) =>
    certs.has(String(id || '').trim().toLowerCase()),
  )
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
export function generateRoster(input) {
  const params = input.params || {}
  const maxShiftsPerWeek = Number(params.maxShiftsPerWeek) || 5
  const minRestHours = Number(params.minRestHours) || 8
  const maxConsecutiveNights = Number(params.maxConsecutiveNights) || 3
  const balanceWeight = Number(params.balanceWeight) || 3
  const preferenceWeight = Number(params.preferenceWeight) || 2

  const dates = toDateList(input.fromDate, input.toDate)
  const models = [...(input.shiftModels || [])].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  )
  const workers = (input.workers || []).filter(
    (w) => w && w.id && w.status !== 'inactive' && w.status !== 'archived',
  )
  const coverageRules = input.coverageRules || []
  const availability = input.availability || []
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
    bySlot.get(key).push({
      ...row,
      source: 'locked',
      locked: true,
    })
  }

  const loadCount = new Map(workers.map((w) => [w.id, 0]))
  const weekCount = new Map()
  const lastEndAbs = new Map()
  const nightStreak = new Map(workers.map((w) => [w.id, 0]))

  const bumpWeek = (workerId, date, delta) => {
    const key = `${workerId}::${weekKey(date)}`
    weekCount.set(key, (weekCount.get(key) || 0) + delta)
  }

  for (const [, rows] of bySlot) {
    for (const row of rows) {
      loadCount.set(row.workerId, (loadCount.get(row.workerId) || 0) + 1)
      bumpWeek(row.workerId, row.date, 1)
      const model = models.find((m) => m.id === row.shiftModelId)
      if (!model) continue
      const span = shiftSpan(model)
      const dayBase = dates.indexOf(row.date) * 24 * 60
      lastEndAbs.set(row.workerId, dayBase + span.end)
      if (span.overnight || model.id === 'night') {
        nightStreak.set(row.workerId, (nightStreak.get(row.workerId) || 0) + 1)
      } else {
        nightStreak.set(row.workerId, 0)
      }
    }
  }

  const slots = []
  for (const date of dates) {
    for (const model of models) {
      const need = requiredForSlot(date, model.id, coverageRules)
      const key = slotKey(date, model.id)
      const filled = bySlot.get(key) || []
      slots.push({
        date,
        model,
        key,
        requiredCount: need.requiredCount,
        requiredRoleIds: need.requiredRoleIds,
        filled,
        open: Math.max(0, need.requiredCount - filled.length),
      })
    }
  }

  // Critical-first: fewest open candidates relative to need
  const candidateCount = (slot) => {
    let n = 0
    for (const w of workers) {
      if (filledHas(slot.filled, w.id)) continue
      if (!canPlace(w, slot, { soft: false })) continue
      n += 1
    }
    return n
  }

  function filledHas(filled, workerId) {
    return filled.some((row) => row.workerId === workerId)
  }

  function canPlace(worker, slot, opts) {
    const soft = opts?.soft !== false
    if (filledHas(slot.filled, worker.id)) return false
    // one shift per day
    for (const model of models) {
      const other = bySlot.get(slotKey(slot.date, model.id)) || []
      if (other.some((row) => row.workerId === worker.id)) return false
    }
    if (!workerHasRoles(worker, slot.requiredRoleIds)) return false
    const avail = availabilityBlocks(
      worker.id,
      slot.date,
      slot.model.id,
      availability,
    )
    if (avail.mustOff) return false
    const week = weekCount.get(`${worker.id}::${weekKey(slot.date)}`) || 0
    if (week >= maxShiftsPerWeek) return false
    const span = shiftSpan(slot.model)
    const dayBase = dates.indexOf(slot.date) * 24 * 60
    const startAbs = dayBase + span.start
    if (!restOk(lastEndAbs.get(worker.id), startAbs, minRestHours)) return false
    const isNight = span.overnight || slot.model.id === 'night'
    if (isNight && (nightStreak.get(worker.id) || 0) >= maxConsecutiveNights) {
      return false
    }
    if (!soft && avail.preferOff && !avail.mustWork) {
      // hard pass ignores soft prefer_off
    }
    return true
  }

  function score(worker, slot) {
    const avail = availabilityBlocks(
      worker.id,
      slot.date,
      slot.model.id,
      availability,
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
    const weekend = [5, 6].includes(weekdaySun0(slot.date))
    if (weekend) s -= 0.4 * (loadCount.get(worker.id) || 0)
    return s
  }

  slots.sort((a, b) => {
    const ca = candidateCount(a)
    const cb = candidateCount(b)
    if (a.open !== b.open) return b.open - a.open
    return ca - cb
  })

  const warnings = []
  for (const slot of slots) {
    while (slot.open > 0) {
      const pool = workers
        .filter((w) => canPlace(w, slot, { soft: true }))
        .map((w) => ({ worker: w, score: score(w, slot) }))
        .sort((a, b) => b.score - a.score)
      const pick = pool[0]
      if (!pick) {
        warnings.push({
          type: 'unfilled',
          date: slot.date,
          shiftModelId: slot.model.id,
          missing: slot.open,
        })
        break
      }
      const span = shiftSpan(slot.model)
      const dayBase = dates.indexOf(slot.date) * 24 * 60
      const assignment = {
        id: `${slot.date}:${slot.model.id}:${pick.worker.id}`,
        date: slot.date,
        shiftModelId: slot.model.id,
        workerId: pick.worker.id,
        source: 'algorithm',
        locked: false,
        scoreNote: `ציון ${pick.score.toFixed(1)} · עומס ${(loadCount.get(pick.worker.id) || 0) + 1}`,
      }
      slot.filled.push(assignment)
      loadCount.set(pick.worker.id, (loadCount.get(pick.worker.id) || 0) + 1)
      bumpWeek(pick.worker.id, slot.date, 1)
      lastEndAbs.set(pick.worker.id, dayBase + span.end)
      if (span.overnight || slot.model.id === 'night') {
        nightStreak.set(
          pick.worker.id,
          (nightStreak.get(pick.worker.id) || 0) + 1,
        )
      } else {
        nightStreak.set(pick.worker.id, 0)
      }
      slot.open -= 1
    }
  }

  const assignments = []
  for (const rows of bySlot.values()) {
    for (const row of rows) assignments.push(row)
  }

  let required = 0
  let filled = 0
  for (const slot of slots) {
    required += slot.requiredCount
    filled += Math.min(slot.requiredCount, slot.filled.length)
  }

  return {
    assignments,
    report: {
      required,
      filled,
      coveragePct: required === 0 ? 100 : Math.round((filled / required) * 100),
      warnings,
      workerLoads: workers.map((w) => ({
        workerId: w.id,
        fullName: w.fullName || w.id,
        count: loadCount.get(w.id) || 0,
      })),
    },
  }
}
