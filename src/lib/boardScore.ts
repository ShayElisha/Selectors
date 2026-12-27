import {
  DEFAULT_BOARD_WEIGHTS,
  buildLaneLastSeatings,
  buildWorkerProfile,
  evaluateBoard,
  isQualified,
  needsAfternoonNightRecovery,
  type BoardWeightKey,
  type SameDayMorningContext,
  type WorkerHistoryProfile,
} from '../algorithm'
import { isGateManagerLane } from './gateManager'
import { isTrainee, laneTrainingIssues } from './trainingPairing'
import type {
  Lane,
  LaneAssignment,
  ShiftSchedule,
  ShiftType,
  Worker,
} from '../types'

/**
 * Live board score (ציון שיבוץ) for the board as it currently stands,
 * including fully manual boards — not only auto-assign results.
 *
 * The base score is the algorithm's own global objective
 * (`evaluateBoard`, weighted components in DEFAULT_BOARD_WEIGHTS:
 * rotation .45, recovery .15, staffing .11, handoff .08, hardBalance .07,
 * versatility/intensityDist/idleOnHard/stability .03 each, workload .02,
 * minus 4 points per understaffed slot). This module only exposes that
 * score for display; it never influences assignment selection.
 *
 * `evaluateBoard` returns -Infinity for hard-constraint violations
 * (unqualified worker, duplicate seating, unknown lane/worker, illegal
 * training pairing). For a live display that must degrade gracefully, so
 * illegal placements are removed before scoring and then charged an
 * explicit penalty each — heavier than a missing תקן slot (~5 points) —
 * with a Hebrew reason. The result is always a finite 0–100.
 */

export interface BoardScoreComponent {
  key: BoardWeightKey | 'qualification'
  label: string
  /** 0–100, higher is better. */
  value: number
  /** Points this component contributes to the total. */
  points: number
  /** Maximum points this component can contribute. */
  maxPoints: number
}

export interface BoardScore {
  /** Rounded 0–100, always finite. */
  score: number
  /** False when a hard constraint is violated on the current board. */
  legal: boolean
  components: BoardScoreComponent[]
  /** Hebrew reasons the score is not higher, most costly first. */
  reasons: string[]
  /** Single most costly reason, for the "מה מוריד עכשיו" line. */
  mainReason: string | null
  understaffedSlots: number
  filledSlots: number
  requiredSlots: number
}

export interface BoardScoreInput {
  assignments: LaneAssignment[]
  /** Active lanes only, staffingStandard already effective (overrides applied). */
  lanes: Lane[]
  /** Workers eligible for the board (present, excluding gate manager/guests). */
  workers: Worker[]
  history: ShiftSchedule[]
  date: string
  shiftType: ShiftType
  morning?: SameDayMorningContext | null
  /**
   * Prebuilt history profiles keyed by worker id. Building profiles scans
   * history, so callers that re-score on every board edit should build them
   * once (see buildBoardScoreProfiles) and pass them in.
   */
  profiles?: Map<string, WorkerHistoryProfile>
}

/** Penalty per hard-constraint violation on the displayed board. */
export const ILLEGAL_PLACEMENT_PENALTY = 15

const COMPONENT_LABELS: Record<BoardWeightKey, string> = {
  rotation: 'רוטציה בין נתיבים',
  workload: 'איזון עומס',
  recovery: 'מנוחה אחרי לילה',
  hardBalance: 'איזון עמדות קשות',
  handoff: 'החלפת צהריים',
  versatility: 'שמירת רב־תכליתיים',
  intensityDist: 'פיזור רמות קושי',
  idleOnHard: 'מנוחה לפני עמדה קשה',
  staffing: 'איוש לפי תקן',
  stability: 'יציבות השיבוץ',
}

/** History profiles for the present workers; independent of board edits. */
export function buildBoardScoreProfiles(
  input: Pick<BoardScoreInput, 'workers' | 'history' | 'date' | 'shiftType'> & {
    allLanes: Lane[]
  },
): Map<string, WorkerHistoryProfile> {
  const profiles = new Map<string, WorkerHistoryProfile>()
  for (const worker of input.workers) {
    profiles.set(
      worker.id,
      buildWorkerProfile(
        worker.id,
        input.history,
        input.allLanes,
        input.shiftType,
        input.date,
      ),
    )
  }
  return profiles
}

function clampScore(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, n))
}

export function computeBoardScore(input: BoardScoreInput): BoardScore {
  const { workers, history, date, shiftType } = input
  // מנהל שער is a fixed role, not a rotating lane: even if a caller passes
  // its lane in, it must not feed rotation/short-return scoring.
  const lanes = input.lanes.filter((lane) => !isGateManagerLane(lane))
  const laneById = new Map(lanes.map((lane) => [lane.id, lane]))
  const workersById = new Map(workers.map((worker) => [worker.id, worker]))
  const requiredSlots = lanes.reduce(
    (sum, lane) => sum + lane.staffingStandard,
    0,
  )

  // --- Hard-constraint scan: collect violations, keep a scorable board. ---
  const violations: string[] = []
  const seenWorkers = new Set<string>()
  const scorable: LaneAssignment[] = []
  let filledSlots = 0
  for (const assignment of input.assignments) {
    const lane = laneById.get(assignment.laneId)
    if (!lane) continue // inactive/unknown lane: not part of this board
    const kept: string[] = []
    for (const workerId of assignment.workerIds) {
      if (!workerId) continue
      filledSlots += 1
      const worker = workersById.get(workerId)
      if (!worker) {
        violations.push(`עובד לא מוכר משובץ בנתיב ${lane.name}`)
        continue
      }
      if (seenWorkers.has(workerId)) {
        violations.push(`${worker.fullName} משובץ ביותר מנתיב אחד`)
        continue
      }
      seenWorkers.add(workerId)
      if (!isQualified(worker, lane)) {
        violations.push(`${worker.fullName} ללא הסמכה לנתיב ${lane.name}`)
        continue
      }
      kept.push(workerId)
    }
    scorable.push({ laneId: assignment.laneId, workerIds: kept })
  }
  // Lanes with no assignment row at all still count as understaffed.
  for (const lane of lanes) {
    if (!scorable.some((row) => row.laneId === lane.id)) {
      scorable.push({ laneId: lane.id, workerIds: [] })
    }
  }
  // Trainee without a mentor on the lane is also a hard constraint in
  // evaluateBoard; charge it like other violations instead of zeroing.
  for (const issue of laneTrainingIssues(scorable, workers, lanes)) {
    violations.push(issue.message)
    const row = scorable.find((entry) => entry.laneId === issue.laneId)
    if (row) {
      row.workerIds = row.workerIds.filter(
        (workerId) => !isTrainee(workersById.get(workerId)),
      )
    }
  }

  const profiles =
    input.profiles ??
    buildBoardScoreProfiles({ workers, history, date, shiftType, allLanes: lanes })
  const recoveringIds = new Set(
    workers
      .filter((worker) =>
        needsAfternoonNightRecovery(worker.id, history, date, shiftType),
      )
      .map((worker) => worker.id),
  )

  const evaluation = evaluateBoard(scorable, {
    lanes,
    workersById,
    profiles,
    recoveringIds,
    morning: input.morning ?? null,
    currentShiftType: shiftType,
    lastSeatings: buildLaneLastSeatings(
      history,
      date,
      shiftType,
      undefined,
      lanes,
      workers.map((worker) => worker.id),
    ),
  })

  const understaffedSlots = Number.isFinite(evaluation.understaffedSlots)
    ? evaluation.understaffedSlots
    : Math.max(0, requiredSlots - filledSlots)

  // Empty board: nothing to grade yet, and the soft components would
  // otherwise report a misleading mid-range score.
  if (filledSlots === 0 || requiredSlots === 0) {
    return {
      score: 0,
      legal: violations.length === 0,
      components: [],
      reasons: ['אין עדיין שיבוצים בלוח'],
      mainReason: 'אין עדיין שיבוצים בלוח',
      understaffedSlots,
      filledSlots,
      requiredSlots,
    }
  }

  const baseScore = evaluation.legal ? evaluation.score : 0
  const penalty = violations.length * ILLEGAL_PLACEMENT_PENALTY
  const score = Math.round(clampScore(baseScore - penalty))

  const components: BoardScoreComponent[] = (
    Object.keys(DEFAULT_BOARD_WEIGHTS) as BoardWeightKey[]
  ).map((key) => {
    const weight = DEFAULT_BOARD_WEIGHTS[key]
    // idleOnHard is a headcount in evaluateBoard, not a 0–100 component;
    // normalize its display value while keeping the real point math.
    const raw = evaluation.components[key]
    const value =
      key === 'idleOnHard'
        ? clampScore(raw > 0 ? 100 : 60)
        : clampScore(raw)
    return {
      key,
      label: COMPONENT_LABELS[key],
      value: Math.round(value),
      points: Math.round(raw * weight * 10) / 10,
      maxPoints: Math.round(weight * 100),
    }
  })
  components.push({
    key: 'qualification',
    label: 'הסמכות לנתיבים',
    value: violations.length === 0 ? 100 : 0,
    points: -penalty,
    maxPoints: 0,
  })

  // --- Reasons, most costly first. ---
  const costed: { cost: number; text: string }[] = []
  for (const violation of violations) {
    costed.push({ cost: ILLEGAL_PLACEMENT_PENALTY, text: violation })
  }
  if (understaffedSlots > 0) {
    costed.push({
      cost: understaffedSlots * 5,
      text:
        understaffedSlots === 1
          ? 'חסר עובד אחד לפי תקן'
          : `חסרים ${understaffedSlots} עובדים לפי תקן`,
    })
  }
  if (evaluation.shortReturnCount > 0) {
    costed.push({
      cost: evaluation.shortReturnCount * 4,
      text:
        evaluation.shortReturnCount === 1
          ? 'חזרה אחת לאותו נתיב תוך זמן קצר'
          : `${evaluation.shortReturnCount} חזרות לאותו נתיב תוך זמן קצר`,
    })
  }
  if (evaluation.recoveryOnHard > 0) {
    costed.push({
      cost: evaluation.recoveryOnHard * 6,
      text:
        evaluation.recoveryOnHard === 1
          ? 'עובד אחרי לילה משובץ לנתיב קשה'
          : `${evaluation.recoveryOnHard} עובדים אחרי לילה משובצים לנתיב קשה`,
    })
  }
  for (const component of components) {
    // idleOnHard/stability are display-only here; their point math would
    // otherwise always read as a loss.
    if (
      component.key === 'qualification' ||
      component.key === 'idleOnHard' ||
      component.key === 'stability'
    ) {
      continue
    }
    const lost = component.maxPoints - component.points
    if (lost >= 3) {
      costed.push({
        cost: lost,
        text: `${component.label}: ${component.points}/${component.maxPoints} נקודות`,
      })
    }
  }
  costed.sort((a, b) => b.cost - a.cost)
  const reasons = [...new Set(costed.map((entry) => entry.text))].slice(0, 5)

  return {
    score,
    legal: violations.length === 0 && evaluation.legal,
    components,
    reasons,
    mainReason: reasons[0] ?? null,
    understaffedSlots,
    filledSlots,
    requiredSlots,
  }
}
