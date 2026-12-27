import type { ShiftModel, ShiftType, WorkerWindowPreset } from '../types'

export type { WorkerWindowPreset }

/** Minutes from local midnight. Values above 24h are the next morning. */
export type ClockRange = { start: number; end: number }

export const MAIN_SHIFT_BOUNDS: Record<ShiftType, ClockRange> = {
  morning: { start: 6 * 60, end: 15 * 60 },
  afternoonA: { start: 14 * 60 + 30, end: 18 * 60 + 30 },
  afternoonB: { start: 18 * 60, end: 21 * 60 + 30 },
  /** Kept so older saved shifts still open. */
  afternoon: { start: 14 * 60 + 30, end: 21 * 60 + 30 },
  night: { start: 21 * 60, end: 24 * 60 + 6 * 60 + 30 },
}

export const SELECTABLE_SHIFT_TYPES: ShiftType[] = [
  'morning',
  'afternoonA',
  'afternoonB',
  'night',
]

function clockDigits(minutes: number): string {
  const day = 24 * 60
  const m = ((minutes % day) + day) % day
  const h = Math.floor(m / 60)
  const min = m % 60
  return `${String(h).padStart(2, '0')}${String(min).padStart(2, '0')}`
}

function clockLabel(minutes: number): string {
  const digits = clockDigits(minutes)
  return `${digits.slice(0, 2)}:${digits.slice(2)}`
}

export function workerWindowIdFromTimes(start: number, end: number): string {
  return `${clockDigits(start)}-${clockDigits(end)}`
}

export function workerWindowLabelFromTimes(start: number, end: number): string {
  return `${clockLabel(start)}–${clockLabel(end)}`
}

// Worker window presets are stored in the database only.
// No fallback - must be configured in the database.

export function normalizeWorkerWindowPresets(
  raw: unknown,
): WorkerWindowPreset[] {
  if (!Array.isArray(raw)) return []
  const out: WorkerWindowPreset[] = []
  const seen = new Set<string>()
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return
    const row = item as Partial<WorkerWindowPreset>
    const start = Number(row.start)
    const end = Number(row.end)
    if (!Number.isFinite(start) || !Number.isFinite(end)) return
    if (start === end) return
    const startMinutes = Math.max(0, Math.round(start))
    const endMinutes = Math.max(0, Math.round(end))
    const id =
      String(row.id || '').trim() ||
      workerWindowIdFromTimes(startMinutes, endMinutes)
    if (!id || seen.has(id)) return
    seen.add(id)
    const customName = String(row.name || '').trim() || undefined
    const label =
      String(row.label || '').trim() ||
      customName ||
      workerWindowLabelFromTimes(startMinutes, endMinutes)
    out.push({
      id,
      label,
      name: customName,
      start: startMinutes,
      end: endMinutes,
      order: Number.isFinite(Number((row as { order?: number }).order))
        ? Number((row as { order?: number }).order)
        : index,
    })
  })
  return out.sort(
    (a, b) =>
      (a.order ?? 0) - (b.order ?? 0) ||
      a.start - b.start ||
      a.end - b.end ||
      a.label.localeCompare(b.label, 'he'),
  )
}

/** Saved presets for this module from the database. */
export function resolveWorkerWindows(
  saved?: WorkerWindowPreset[] | null,
): WorkerWindowPreset[] {
  return normalizeWorkerWindowPresets(saved)
}

/** Afternoon A continues morning; afternoon B continues morning and afternoon A. */
export function earlierShiftsToContinue(shiftType: ShiftType): ShiftType[] {
  if (shiftType === 'afternoonA' || shiftType === 'afternoon') return ['morning']
  if (shiftType === 'afternoonB') return ['morning', 'afternoonA']
  return []
}

export function shiftFollowsMorning(shiftType: ShiftType): boolean {
  return shiftType === 'afternoonA' || shiftType === 'afternoon'
}

/**
 * True when someone on an earlier shift is still working after that shift
 * ends and their hours reach the target shift.
 * "כל המשמרת" ends with the earlier shift and does not continue.
 */
export function continuesIntoShift(
  sourceType: ShiftType,
  windowId: string | undefined,
  targetType: ShiftType,
  catalog?: WorkerWindowPreset[] | null,
): boolean {
  const preset = workerWindowById(windowId, catalog)
  if (!preset) return false
  const source = MAIN_SHIFT_BOUNDS[sourceType]
  const target = MAIN_SHIFT_BOUNDS[targetType]
  if (!source || !target) return false
  const span = windowInterval(preset, targetType)
  if (!(span.start < target.end && span.end > target.start)) return false
  const personalEnd = windowInterval(preset, sourceType).end
  return personalEnd > source.end
}

export type ContinuingAttendanceSource = {
  date: string
  shiftType: string
  audience?: string
  updatedAt: string
  presentWorkerIds: string[]
  gateManagerWorkerId?: string
  workerWindows?: Record<string, string>
  earlyLeaveAt?: Record<string, number>
  shiftDrops?: {
    workerId: string
    kind: 'leave' | 'cancel' | 'noshow'
    minutes: number
  }[]
  windowAdjustments?: Record<
    string,
    { lateMinutes?: number; earlyMinutes?: number }
  >
}

export type ContinuingAttendance = {
  workerIds: string[]
  workerWindows: Record<string, string>
  windowAdjustments: Record<
    string,
    { lateMinutes?: number; earlyMinutes?: number }
  >
  gateManagerWorkerId?: string
  /** At least one earlier same-day shift was found. */
  sourceFound: boolean
  /** Earlier shift had any personal-hour entries at all. */
  sourceHadWindows: boolean
}

function absoluteShiftBounds(
  date: string,
  shiftType: string,
  models?: ShiftModel[],
): ClockRange | undefined {
  const day = Date.parse(`${date}T00:00:00Z`) / (24 * 60 * 60 * 1000)
  if (!Number.isFinite(day)) return undefined
  const model = models?.find((item) => item.id === shiftType)
  const fallback = MAIN_SHIFT_BOUNDS[shiftType as ShiftType]
  if (!model && !fallback) return undefined
  const start = model?.startMinutes ?? fallback!.start
  let end = model
    ? model.endMinutes <= model.startMinutes
      ? model.endMinutes + 24 * 60
      : model.endMinutes
    : fallback!.end
  if (end <= start) end += 24 * 60
  return { start: day * 24 * 60 + start, end: day * 24 * 60 + end }
}

function absoluteWindowBounds(
  preset: WorkerWindowPreset,
  shiftDate: string,
  shiftType: string,
  models?: ShiftModel[],
): ClockRange | undefined {
  const day = Date.parse(`${shiftDate}T00:00:00Z`) / (24 * 60 * 60 * 1000)
  const model = models?.find((item) => item.id === shiftType)
  const fallback = MAIN_SHIFT_BOUNDS[shiftType as ShiftType]
  if (!Number.isFinite(day)) return undefined
  const shiftStart = model?.startMinutes ?? fallback?.start
  const shiftEnd = model
    ? model.endMinutes <= model.startMinutes
      ? model.endMinutes + 24 * 60
      : model.endMinutes
    : fallback?.end
  const isOvernight = shiftStart != null && shiftEnd != null && shiftEnd > 24 * 60
  let start = preset.start
  let end = preset.end
  if (isOvernight && start < 12 * 60) start += 24 * 60
  if (isOvernight && end < 12 * 60) end += 24 * 60
  if (end <= start) end += 24 * 60
  const absoluteDayStart = day * 24 * 60
  return {
    start: absoluteDayStart + start,
    end: absoluteDayStart + end,
  }
}

/**
 * Workers from earlier shifts whose personal hours reach the target shift —
 * used to pre-mark attendance when creating a continuation shift.
 */
export function collectContinuingAttendance(opts: {
  history: ContinuingAttendanceSource[]
  date: string
  shiftType: ShiftType
  audience?: string
  catalog?: WorkerWindowPreset[] | null
  models?: ShiftModel[]
}): ContinuingAttendance {
  const minimumContinuationMinutes = 60
  const empty: ContinuingAttendance = {
    workerIds: [],
    workerWindows: {},
    windowAdjustments: {},
    sourceFound: false,
    sourceHadWindows: false,
  }
  const targetBounds = absoluteShiftBounds(opts.date, opts.shiftType, opts.models)
  if (!targetBounds) return empty

  const audience = opts.audience ?? 'inspector'
  const workerIds: string[] = []
  const workerWindows: Record<string, string> = {}
  const windowAdjustments: ContinuingAttendance['windowAdjustments'] = {}
  let gateManagerWorkerId: string | undefined
  let sourceFound = false
  let sourceHadWindows = false
  const consideredWorkers = new Set<string>()

  const consider = (source: ContinuingAttendanceSource, id: string) => {
    if (
      source.shiftDrops?.some(
        (drop) =>
          drop.workerId === id &&
          (drop.kind === 'cancel' || drop.kind === 'noshow'),
      )
    ) {
      return false
    }
    const saved = source.workerWindows?.[id]
    const preset = workerWindowById(saved, opts.catalog)
    if (!preset) return false
    const sourceBounds = absoluteShiftBounds(
      source.date,
      source.shiftType,
      opts.models,
    )
    if (!sourceBounds || sourceBounds.start >= targetBounds.start) return false
    const personalBounds = absoluteWindowBounds(
      preset,
      source.date,
      source.shiftType,
      opts.models,
    )
    if (!personalBounds) return false
    const adjustment = source.windowAdjustments?.[id]
    const lateMinutes = Math.max(0, Number(adjustment?.lateMinutes) || 0)
    const earlyMinutes = Math.max(0, Number(adjustment?.earlyMinutes) || 0)
    personalBounds.start += lateMinutes
    personalBounds.end -= earlyMinutes
    const leaveAt =
      source.earlyLeaveAt?.[id] ??
      source.shiftDrops?.find(
        (drop) => drop.workerId === id && drop.kind === 'leave',
      )?.minutes
    if (leaveAt != null && Number.isFinite(Number(leaveAt))) {
      let absoluteLeaveAt =
        Date.parse(`${source.date}T00:00:00Z`) / (60 * 1000) +
        Number(leaveAt)
      if (
        absoluteLeaveAt < sourceBounds.start &&
        sourceBounds.end > sourceBounds.start + 24 * 60
      ) {
        absoluteLeaveAt += 24 * 60
      }
      personalBounds.end = Math.min(personalBounds.end, absoluteLeaveAt)
    }
    if (personalBounds.end <= personalBounds.start) return false
    const reachesTarget =
      personalBounds.start < targetBounds.end &&
      personalBounds.end > targetBounds.start
    const continuesMeaningfully =
      personalBounds.end >= targetBounds.start + minimumContinuationMinutes
    const crossesMidnightIntoTarget =
      source.date < opts.date && sourceBounds.end > targetBounds.start
    if (
      !reachesTarget ||
      !continuesMeaningfully ||
      !(personalBounds.end > sourceBounds.end || crossesMidnightIntoTarget)
    ) {
      return false
    }
    if (!workerIds.includes(id)) workerIds.push(id)
    if (saved && !workerWindows[id]) {
      workerWindows[id] = saved
    }
    if (adjustment && !windowAdjustments[id]) {
      windowAdjustments[id] = { ...adjustment }
    }
    return true
  }

  const dateOrdinal = Date.parse(`${opts.date}T00:00:00Z`)
  const matches = opts.history.filter((shift) => {
    const sourceDay = Date.parse(`${shift.date}T00:00:00Z`)
    return (
      Number.isFinite(sourceDay) &&
      sourceDay <= dateOrdinal &&
      sourceDay >= dateOrdinal - 24 * 60 * 60 * 1000
    )
  })
  const sameAudience = matches.filter(
    (shift) => (shift.audience ?? 'inspector') === audience,
  )
  const sources = (sameAudience.length > 0 ? sameAudience : matches)
    .map((source) => ({
      source,
      bounds: absoluteShiftBounds(
        source.date,
        source.shiftType,
        opts.models,
      ),
    }))
    .filter(
      (item): item is { source: ContinuingAttendanceSource; bounds: ClockRange } =>
        Boolean(item.bounds) && item.bounds!.start < targetBounds.start,
    )
    .sort(
      (a, b) =>
        b.bounds.start - a.bounds.start ||
        b.source.updatedAt.localeCompare(a.source.updatedAt),
    )

  // Process the closest preceding shift first so its personal-hour choice and
  // adjustments win when the same worker appears in multiple earlier shifts.
  for (const { source } of sources) {
    sourceFound = true
    if (Object.keys(source.workerWindows ?? {}).length > 0) {
      sourceHadWindows = true
    }
    for (const id of source.presentWorkerIds) {
      if (consideredWorkers.has(id)) continue
      consideredWorkers.add(id)
      consider(source, id)
    }
    const sourceGate = source.gateManagerWorkerId?.trim()
    if (sourceGate && !consideredWorkers.has(sourceGate)) {
      consideredWorkers.add(sourceGate)
      consider(source, sourceGate)
    }
    if (
      sourceGate &&
      workerIds.includes(sourceGate) &&
      !gateManagerWorkerId
    ) {
      gateManagerWorkerId = sourceGate
    }
  }

  return {
    workerIds,
    workerWindows,
    windowAdjustments,
    ...(gateManagerWorkerId ? { gateManagerWorkerId } : {}),
    sourceFound,
    sourceHadWindows,
  }
}

/** Lane is open for a round only when the round sits inside one activity window. */
export function laneOpenDuring(
  hours: { start: number; end: number }[] | undefined,
  roundStart: number,
  roundEnd: number,
): boolean {
  if (!hours || hours.length === 0) return true
  return hours.some((span) => {
    let start = span.start
    let end = span.end
    if (roundStart >= 24 * 60 && start < 12 * 60) {
      start += 24 * 60
      end += 24 * 60
    }
    if (end <= start) end += 24 * 60
    return roundStart >= start && roundEnd <= end
  })
}

function parseHhMm(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null
  const hours = Number(raw.slice(0, 2))
  const minutes = Number(raw.slice(2))
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

/** Resolve a stored window id (or label) to a preset; synthesize from `HHMM-HHMM` ids. */
export function workerWindowById(
  id: string | undefined,
  catalog?: WorkerWindowPreset[] | null,
): WorkerWindowPreset | undefined {
  if (!id) return undefined
  const ref = String(id).trim()
  if (!ref) return undefined
  const list = catalog ?? []
  const found =
    list.find((w) => w.id === ref) ||
    list.find((w) => w.label === ref) ||
    list.find((w) => w.name === ref)
  if (found) return found
  const match = /^(\d{4})-(\d{4})$/.exec(ref)
  if (!match) return undefined
  const start = parseHhMm(match[1]!)
  const end = parseHhMm(match[2]!)
  if (start == null || end == null || start === end) return undefined
  return {
    id: ref,
    label: workerWindowLabelFromTimes(start, end),
    start,
    end,
    order: 0,
  }
}

/** Map a clock time onto a shift that may run past midnight. */
export function onShiftClock(minutes: number, shiftType: ShiftType): number {
  const shift = MAIN_SHIFT_BOUNDS[shiftType]
  if (shift.end > 24 * 60 && minutes < 12 * 60) return minutes + 24 * 60
  return minutes
}

export function windowInterval(
  preset: WorkerWindowPreset,
  shiftType: ShiftType,
): ClockRange {
  const start = onShiftClock(preset.start, shiftType)
  let end = onShiftClock(preset.end, shiftType)
  if (end <= start) end += 24 * 60
  return { start, end }
}

const WINDOW_STEPS = [0, 15, 30, 45, 60]

/** Late arrival or early leave, snapped to a quarter hour, at most one hour. */
export function clampWindowStep(value: unknown): number {
  const n = Number(value)
  return WINDOW_STEPS.includes(n) ? n : 0
}

/** A round is assignable only when it sits fully inside the person's hours. */
export function windowCoversRound(
  windowId: string | undefined,
  shiftType: ShiftType,
  roundStart: number,
  roundEnd: number,
  adjustment?: { lateMinutes?: number; earlyMinutes?: number },
  catalog?: WorkerWindowPreset[] | null,
): boolean {
  const preset = workerWindowById(windowId, catalog)
  const shift = MAIN_SHIFT_BOUNDS[shiftType]
  const late = clampWindowStep(adjustment?.lateMinutes)
  const early = clampWindowStep(adjustment?.earlyMinutes)
  if (!shift) return Boolean(windowId)
  if (!preset) {
    return roundStart >= shift.start + late && roundEnd <= shift.end - early
  }
  const span = windowInterval(preset, shiftType)
  return roundStart >= span.start + late && roundEnd <= span.end - early
}

/** Personal start must leave more than this many minutes before official end. */
export const MIN_PERSONAL_START_BEFORE_SHIFT_END = 60

/**
 * Whether a personal window may be used on this official shift.
 * - No window → whole shift (eligible).
 * - Native window starts at/near the shift start (or earlier for morning).
 * - Mid-shift arrival: starts after official start, with >1h left until shift end.
 * - Long morning windows may continue into afternoon only via continuesIntoShift.
 */
export function windowFitsShift(
  windowId: string | undefined,
  shiftType: ShiftType,
  catalog?: WorkerWindowPreset[] | null,
): boolean {
  if (!windowId) return true
  const preset = workerWindowById(windowId, catalog)
  const shift = MAIN_SHIFT_BOUNDS[shiftType]
  if (!preset || !shift) return false
  const span = windowInterval(preset, shiftType)
  if (!(span.start < shift.end && span.end > shift.start)) return false

  const nativeSlack = 15
  const native =
    span.start >= shift.start - nativeSlack &&
    span.start <= shift.start + nativeSlack
  if (native) return span.end > shift.start

  if (span.start < shift.start && span.end > shift.start) {
    const earlier = earlierShiftsToContinue(shiftType)
    if (earlier.length === 0) return true
    return earlier.some((source) =>
      continuesIntoShift(source, windowId, shiftType, catalog),
    )
  }

  // Mid-shift arrival (e.g. 09:00–15:00 on morning). Must start more than an
  // hour before official end — same idea as not showing next-shift people too early.
  if (span.start > shift.start && span.start < shift.end) {
    const remaining = shift.end - span.start
    if (remaining <= MIN_PERSONAL_START_BEFORE_SHIFT_END) return false
    const overlap = Math.min(span.end, shift.end) - span.start
    return overlap >= MIN_PERSONAL_START_BEFORE_SHIFT_END
  }
  return false
}

export function presetsOverlappingShift(
  shiftType: ShiftType,
  catalog?: WorkerWindowPreset[] | null,
): WorkerWindowPreset[] {
  const list = catalog ?? []
  return list.filter((preset) =>
    windowFitsShift(preset.id, shiftType, catalog),
  )
}

/**
 * Merge org catalog with shift-local presets (e.g. early-add copies).
 * Later entries with the same id are skipped.
 */
export function mergeWorkerWindowCatalog(
  ...catalogs: Array<WorkerWindowPreset[] | null | undefined>
): WorkerWindowPreset[] {
  const merged: WorkerWindowPreset[] = []
  for (const catalog of catalogs) {
    for (const preset of catalog ?? []) {
      if (!merged.some((item) => item.id === preset.id)) merged.push(preset)
    }
  }
  return merged.length > 0 ? resolveWorkerWindows(merged) : resolveWorkerWindows()
}

/**
 * Seat / attendance eligibility for a personal window on this shift.
 * Unknown window ids do not block; known windows use windowFitsShift
 * (including the >1h-before-end rule for mid-shift starts).
 */
export function windowEligibleForSeat(
  windowId: string | undefined,
  shiftType: ShiftType,
  catalog?: WorkerWindowPreset[] | null,
): boolean {
  if (!windowId) return true
  const preset = workerWindowById(windowId, catalog)
  if (!preset) return true
  return windowFitsShift(windowId, shiftType, catalog)
}

/**
 * Share of one official shift covered by a worker's personal hours
 * (window + late/early). Full overlap → 1; partial hours → fraction.
 * Used for single-board (inspector) load / statistics weighting.
 */
export function boardHoursWeight(opts: {
  shiftType: ShiftType
  windowId?: string | null
  lateMinutes?: number | null
  earlyMinutes?: number | null
  catalog?: WorkerWindowPreset[] | null
  /**
   * Actual shift clock when known (custom model / saved seatSpan), on the
   * same minutes-from-midnight scale as MAIN_SHIFT_BOUNDS (end may exceed
   * 24h). Falls back to the built-in bounds for the shift type.
   */
  bounds?: ClockRange | null
  /**
   * Clock minute the worker actually left (earlyLeaveAt). The worked
   * interval ends there; it is an overlap cap, not an extra multiplier on
   * top of a personal window that already ends at the same time.
   */
  earlyLeaveMinutes?: number | null
}): number {
  const fallback = MAIN_SHIFT_BOUNDS[opts.shiftType]
  if (!fallback) return 1
  const rawBounds =
    opts.bounds &&
    Number.isFinite(opts.bounds.start) &&
    Number.isFinite(opts.bounds.end) &&
    opts.bounds.end > opts.bounds.start
      ? opts.bounds
      : fallback
  const shift = rawBounds
  const late = clampWindowStep(opts.lateMinutes)
  const early = clampWindowStep(opts.earlyMinutes)
  const preset = workerWindowById(opts.windowId ?? undefined, opts.catalog)
  const personal = preset
    ? windowInterval(preset, opts.shiftType)
    : { start: shift.start, end: shift.end }
  const start = Math.max(personal.start + late, shift.start)
  let end = Math.min(personal.end - early, shift.end)
  const leave = opts.earlyLeaveMinutes
  if (leave != null && Number.isFinite(leave)) {
    const cutoff =
      shift.end > 24 * 60 && leave < 12 * 60 ? leave + 24 * 60 : leave
    end = Math.min(end, cutoff)
  }
  const worked = Math.max(0, end - start)
  const full = Math.max(1, shift.end - shift.start)
  const weight = worked / full
  return Number.isFinite(weight) ? Math.min(1, Math.max(0, weight)) : 0
}

/**
 * Morning board normally starts at 06:00. People who arrive at 04:45
 * need a leading round so they can sit with the night shift until 06:00.
 */
export function boardStartMinutes(
  shiftType: ShiftType,
  windowIds: Array<string | undefined>,
  catalog?: WorkerWindowPreset[] | null,
): number {
  const shift = MAIN_SHIFT_BOUNDS[shiftType]
  if (!shift) return 6 * 60
  let start = shift.start
  const early = 4 * 60 + 45
  if (!windowIds.some((id) => workerWindowById(id, catalog)?.start === early))
    return start
  const mapped = onShiftClock(early, shiftType)
  if (mapped < start && start - mapped <= 3 * 60) start = mapped
  return start
}

export function roundCutsForWindows(
  shiftType: ShiftType,
  windowIds: Array<string | undefined>,
  catalog?: WorkerWindowPreset[] | null,
): number[] {
  const shift = MAIN_SHIFT_BOUNDS[shiftType]
  if (!shift) return []
  const cuts = new Set<number>()
  let earlyArrival = false
  for (const id of windowIds) {
    const preset = workerWindowById(id, catalog)
    if (!preset) continue
    if (preset.start === 4 * 60 + 45) earlyArrival = true
    const span = windowInterval(preset, shiftType)
    for (const point of [span.start, span.end]) {
      if (point > shift.start && point < shift.end) cuts.add(point)
    }
  }
  const six = onShiftClock(6 * 60, shiftType)
  const openedAt = boardStartMinutes(shiftType, windowIds, catalog)
  if (earlyArrival && six > openedAt && six < shift.end) cuts.add(six)
  return [...cuts].sort((a, b) => a - b)
}
