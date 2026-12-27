import { usesRounds } from './assignmentMode'
import { earlyLeaveCutoff } from './earlyLeave'
import { boardHoursWeight } from './shiftCatalog'
import type { ShiftSchedule } from '../types'

export interface ShiftPlacement {
  laneId: string
  workerId: string
  /**
   * Share of one full shift this cell represents.
   * A single-board (inspector) placement is the overlap of personal hours
   * with the official shift (1 when they cover the whole shift).
   * A selector round is that round's minutes divided by the shift's rounds,
   * so a person who works every round still totals about one shift.
   * A mid-shift segment is the minutes sat divided by the full shift.
   * Always finite and within [0, 1] — corrupt minutes weigh 0, never NaN.
   */
  weight: number
  /** Selector rounds only: index inside `shift.rounds`. */
  roundIndex?: number
  /** Selector rounds only: clock label, e.g. 06:00–08:00. */
  roundLabel?: string
  /** True when this cell came from a mid-shift seat segment. */
  segment?: boolean
}

/** Finite weight in [0, 1]; anything corrupt (NaN/Infinity/negative) is 0. */
export function safePlacementWeight(weight: number): number {
  if (!Number.isFinite(weight) || weight <= 0) return 0
  return Math.min(1, weight)
}

function finiteMinutes(value: number): number {
  return Number.isFinite(value) ? value : 0
}

function roundMinutes(start: number, end: number): number {
  return Math.max(0, finiteMinutes(end) - finiteMinutes(start))
}

function wholeBoardPlacements(shift: ShiftSchedule): ShiftPlacement[] {
  const catalog = shift.workerWindowPresets
  const rounds = shift.rounds ?? []
  if (usesRounds(shift) && rounds.length > 0) {
    const minutes = rounds.map((round) =>
      roundMinutes(round.startMinutes, round.endMinutes),
    )
    const total = minutes.reduce((sum, n) => sum + n, 0)
    const out: ShiftPlacement[] = []
    rounds.forEach((round, index) => {
      for (const assignment of round.assignments) {
        for (const workerId of assignment.workerIds) {
          if (!workerId) continue
          // Early leave cuts the round interval itself: a round crossed by
          // the leave time counts only for the minutes actually sat.
          const leave = shift.earlyLeaveAt?.[workerId]
          let sat = minutes[index]!
          if (leave != null && Number.isFinite(leave)) {
            const cutoff = earlyLeaveCutoff(shift.shiftType, leave)
            sat = Math.max(
              0,
              Math.min(finiteMinutes(round.endMinutes), cutoff) -
                finiteMinutes(round.startMinutes),
            )
          }
          out.push({
            laneId: assignment.laneId,
            workerId,
            weight: safePlacementWeight(total > 0 ? sat / total : 0),
            roundIndex: index,
            roundLabel: round.label,
          })
        }
      }
    })
    return out
  }

  const span = shift.seatSpan
  const bounds =
    span &&
    Number.isFinite(span.startMinutes) &&
    Number.isFinite(span.endMinutes)
      ? {
          start: span.startMinutes,
          end:
            span.endMinutes > span.startMinutes
              ? span.endMinutes
              : span.endMinutes + 24 * 60,
        }
      : null
  const out: ShiftPlacement[] = []
  for (const assignment of shift.assignments ?? []) {
    for (const workerId of assignment.workerIds) {
      if (!workerId) continue
      const adjustment = shift.windowAdjustments?.[workerId]
      out.push({
        laneId: assignment.laneId,
        workerId,
        weight: safePlacementWeight(
          boardHoursWeight({
            shiftType: shift.shiftType,
            windowId: shift.workerWindows?.[workerId],
            lateMinutes: adjustment?.lateMinutes,
            earlyMinutes: adjustment?.earlyMinutes,
            catalog,
            bounds,
            // Overlap cap inside boardHoursWeight: a personal window that
            // already ends at the leave time is not discounted twice.
            earlyLeaveMinutes: shift.earlyLeaveAt?.[workerId],
          }),
        ),
      })
    }
  }
  return out
}

/** Lane cells that count toward load and statistics. */
export function shiftPlacements(shift: ShiftSchedule): ShiftPlacement[] {
  const segments = shift.seatSegments ?? []
  const span = shift.seatSpan
  const base = wholeBoardPlacements(shift)
  if (
    !segments.length ||
    !span ||
    !Number.isFinite(span.startMinutes) ||
    !Number.isFinite(span.endMinutes) ||
    (usesRounds(shift) && (shift.rounds?.length ?? 0) > 0)
  ) {
    return base
  }
  const spanEnd =
    span.endMinutes > span.startMinutes
      ? span.endMinutes
      : span.endMinutes + 24 * 60
  const length = Math.max(1, spanEnd - span.startMinutes)
  const covered = new Set(segments.map((segment) => segment.workerId))
  const fromSegments: ShiftPlacement[] = []
  for (const segment of segments) {
    if (!segment.workerId || !segment.laneId) continue
    const from = finiteMinutes(segment.fromMinutes)
    const to = finiteMinutes(segment.toMinutes)
    if (to <= from) continue
    // Early leave caps the segment end; minutes after leaving do not count,
    // and minutes before it are not discounted a second time.
    const leave = shift.earlyLeaveAt?.[segment.workerId]
    const end =
      leave != null && Number.isFinite(leave)
        ? Math.min(to, earlyLeaveCutoff(shift.shiftType, leave))
        : to
    const minutes = Math.max(0, end - from)
    if (minutes <= 0) continue
    fromSegments.push({
      laneId: segment.laneId,
      workerId: segment.workerId,
      weight: safePlacementWeight(minutes / length),
      segment: true,
    })
  }
  return [
    ...fromSegments,
    ...base.filter((placement) => !covered.has(placement.workerId)),
  ]
}
