import {
  ROTATION_LOOKBACK_DAYS,
  SHORT_RETURN_DAYS,
  buildWorkerProfile,
} from '../algorithm'
import { isGateManagerLane } from './gateManager'
import { shiftPlacements } from './shiftPlacements'
import type { Lane, ShiftSchedule, Worker } from '../types'

export type ShortReturnQuality = {
  /** Placements that revisit a lane within maxDays. */
  shortReturnPlacements: number
  /** All placements considered, including nights. */
  totalDayPlacements: number
  /** shortReturnPlacements / totalDayPlacements (0 when empty). */
  rate: number
  maxDays: number
}

/**
 * Share of placements that return to the same lane within `maxDays`
 * (default SHORT_RETURN_DAYS), using prior history only.
 * Night shifts are included. A selector board counts once per lane.
 */
export function computeShortReturnRate(
  history: ShiftSchedule[],
  workers: Worker[],
  lanes: Lane[],
  options?: { maxDays?: number; fromDate?: string; toDate?: string },
): ShortReturnQuality {
  const maxDays = options?.maxDays ?? SHORT_RETURN_DAYS
  const workerIds = new Set(workers.map((w) => w.id))
  // מנהל שער is a fixed role, not a lane people rotate back to.
  const gateLaneIds = new Set(
    lanes.filter(isGateManagerLane).map((lane) => lane.id),
  )
  const sorted = [...history]
    .filter((h) => {
      if (options?.fromDate && h.date < options.fromDate) return false
      if (options?.toDate && h.date > options.toDate) return false
      return true
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date)
      const order = { morning: 0, afternoon: 1, afternoonA: 1, afternoonB: 2, night: 3 }
      return order[a.shiftType] - order[b.shiftType]
    })

  let shortReturnPlacements = 0
  let totalDayPlacements = 0

  for (let i = 0; i < sorted.length; i++) {
    const shift = sorted[i]!

    const prior = sorted.slice(0, i)
    const seen = new Set<string>()
    for (const placement of shiftPlacements(shift)) {
      const wid = placement.workerId
      if (!wid || !workerIds.has(wid)) continue
      if (gateLaneIds.has(placement.laneId)) continue
      if (shift.gateManagerWorkerId && wid === shift.gateManagerWorkerId) {
        continue
      }
      const visit = `${wid}\0${placement.laneId}`
      if (seen.has(visit)) continue
      seen.add(visit)
      totalDayPlacements += 1
      const profile = buildWorkerProfile(
        wid,
        prior,
        lanes,
        shift.shiftType,
        shift.date,
        ROTATION_LOOKBACK_DAYS,
      )
      const D = profile.daysSinceLastVisit.get(placement.laneId)
      if (D != null && D <= maxDays) shortReturnPlacements += 1
    }
  }

  return {
    shortReturnPlacements,
    totalDayPlacements,
    rate:
      totalDayPlacements === 0
        ? 0
        : shortReturnPlacements / totalDayPlacements,
    maxDays,
  }
}

/** Parse optimizer improvement count from algorithm warning strings. */
export function parseOptimizerImprovingPasses(warnings: string[]): number {
  for (const w of warnings) {
    const m = w.match(/(\d+)\s*שיפורים אחרי הסיבוב הראשון/)
    if (m) return Number(m[1])
  }
  return 0
}
