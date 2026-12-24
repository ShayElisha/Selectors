/**
 * Assignment algorithm types, board weights and tuning constants,
 * extracted from algorithm.ts. Tune scoring here; the engine stays put.
 */
import type {
  LaneAssignment,
  ManualLanePlacement,
  ShiftType,
  Worker,
} from '../types'

/** Why a specific worker was placed on a specific lane */

export interface PlacementCandidateRank {
  workerId: string
  rank: number
  rotationScore: number
  laneVisits: number
  daysSinceLastVisit: number | null
  recentLoad: number
  hardPlacements: number
  shiftsSeen: number
  needsRecovery: boolean
  wasLastLaneOccupant: boolean
}

export interface PlacementExplanation {
  laneId: string
  workerId: string
  /** Hebrew bullet reasons grounded in the ranking math */
  reasons: string[]
  /** One-line lane decision summary (first placement on the lane). */
  laneSummary?: string
  /** Why this worker won in the full board build, when that was recorded. */
  decision?: string
  /** Ordered preferences for this lane; this is not a single weighted score. */
  candidateRanking?: PlacementCandidateRank[]
}

export interface AssignmentResult {
  assignments: LaneAssignment[]
  unassignedWorkerIds: string[]
  understaffedLaneIds: string[]
  warnings: string[]
  /** Per placement rationale (lane fill order + worker ranking) */
  explanations: PlacementExplanation[]
  /** Max load minus min load among people placed on this board. */
  loadSpread?: number
  /** Filled seats on hard lanes. */
  hardSeats?: number
  /** Hard seats filled by someone at or above the group's median hard-lane count. */
  experiencedHardSeats?: number
  /** Search telemetry: starts run and board evaluations performed. */
  searchStats?: { starts: number; evaluations: number; passes: number }
  /** Final optimizer evaluation for the same weighted objective that chose the board. */
  quality?: {
    score: number
    components: Record<BoardWeightKey, number>
    weights: Record<BoardWeightKey, number>
    understaffedSlots: number
    legal: boolean
  }
}

/** Soft goal for a generated board. Hard rules stay the same. */
export type AssignmentObjective = 'standard' | 'loadFair' | 'hardExperience'

export interface AssignmentContext {
  date: string
  shiftType: ShiftType
  /** Calendar days of history to consider (default 14) */
  lookbackDays?: number
  /** Cap for local improvement passes within each search start (default 320). */
  maxOptimizationPasses?: number
  /**
   * Seed for tie-break shuffle only (does not change ranking rules).
   * Default: `${date}|${shiftType}` — same inputs → same assignment.
   */
  rngSeed?: string | number
  /**
   * Which soft goal the board should chase, after the hard safety rules.
   * Missing means the usual mix of rotation, load, and hard-lane balance.
   */
  objective?: AssignmentObjective
  /**
   * Full roster, including people who are absent today.
   * Used to name whoever sat a lane last, even if they are not present now.
   */
  roster?: Worker[]
  /**
   * Manual lane placements from the attendance step.
   * These workers are excluded from automatic assignment and placed on their chosen lanes.
   */
  manualPlacements?: ManualLanePlacement[]
}

export interface WorkerLaneStats {
  workerId: string
  /** laneId → shift-equivalents (a selector round counts as its share of the shift) */
  byLane: Record<string, number>
  hardCount: number
  mediumCount: number
  /** Raw easy lane placements (includes night easy) */
  easyCount: number
  /** Easy only on morning/afternoon — real "rest" credit */
  dayEasyCount: number
  /** Easy placements on night (not treated as rest) */
  nightEasyCount: number
  /**
   * Balance over the last 14 days in the range.
   * Morning hard 3.5, medium 2.5, easy 1.5. A day with no work at all is −2.
   * Floor 0.
   */
  effectiveLoad: number
  /** Points the balance actually rose in that window */
  loadRose: number
  /** Points the balance actually fell in that window */
  loadFell: number
  /** Morning balance over the last 14 days. Not mixed with afternoon. */
  morningLoad: number
  /** Afternoon balance, including צהריים א and צהריים ב. */
  afternoonLoad: number
  /** Night balance, kept apart from the day shifts. */
  nightLoad: number
  hardByShift: Record<ShiftType, number>
  totalAssignments: number
}

/** Result of the Maximum Distance exponential rotation score. */
export interface RotationScoreResult {
  /**
   * Display / soft-floor score: max(0, rawScore).
   * Prefer `rawScore` for ranking so D≤1 cases still differentiate.
   */
  score: number
  /** Unclamped 100 - timePenalty - volumePenalty (may be negative). */
  rawScore: number
  timePenalty: number
  volumePenalty: number
  daysSince: number | null
  totalWeightedVisits: number
  shiftWeight: number
}



export interface MultiPassOptimizationResult {
  assignments: LaneAssignment[]
  unassignedWorkerIds: string[]
  passesRun: number
  swapsPerformed: number
  /** Passes (after the first) that still found an improving move. */
  improvingPassesAfterFirst: number
  /** Kept for compatibility — sum of per-placement rotation scores */
  totalRotationScore: number
  /** Global weighted board objective (0–100 when legal) */
  totalGlobalScore: number
  /** Board evaluations performed inside this optimization run. */
  evaluations: number
}

/** Soft objective weights for evaluateBoard (sum ≈ 1). */
export const DEFAULT_BOARD_WEIGHTS = {
  /** Dominant when staffing is equal — prefer who was on the lane longest ago. */
  rotation: 0.45,
  workload: 0.02,
  recovery: 0.15,
  hardBalance: 0.07,
  handoff: 0.08,
  versatility: 0.03,
  intensityDist: 0.03,
  /** Idle (rested) people on hard lanes — kept inside the ≈1 budget. */
  idleOnHard: 0.03,
  /** Still secondary to lexicographic staffing-first. */
  staffing: 0.11,
  stability: 0.03,
} as const

/** Same keys, with load balance outweighing rotation. */
export const LOAD_FAIR_BOARD_WEIGHTS = {
  rotation: 0.39,
  workload: 0.15,
  recovery: 0.12,
  hardBalance: 0.08,
  handoff: 0.08,
  versatility: 0.02,
  intensityDist: 0.02,
  idleOnHard: 0.02,
  staffing: 0.1,
  stability: 0.02,
} as const

/**
 * Same keys. `hardBalance` is rewritten to "experienced people on hard lanes"
 * when the objective is hardExperience.
 */
export const HARD_EXPERIENCE_BOARD_WEIGHTS = {
  rotation: 0.16,
  workload: 0.02,
  recovery: 0.12,
  hardBalance: 0.36,
  handoff: 0.08,
  versatility: 0.02,
  intensityDist: 0.02,
  idleOnHard: 0.02,
  staffing: 0.18,
  stability: 0.02,
} as const

export function weightsForObjective(objective: AssignmentObjective = 'standard') {
  if (objective === 'loadFair') return LOAD_FAIR_BOARD_WEIGHTS
  if (objective === 'hardExperience') return HARD_EXPERIENCE_BOARD_WEIGHTS
  return DEFAULT_BOARD_WEIGHTS
}

export type BoardWeightKey = keyof typeof DEFAULT_BOARD_WEIGHTS

export interface BoardEvaluation {
  /** False if any HARD CONSTRAINT is violated */
  legal: boolean
  objective: AssignmentObjective
  /** Weighted 0–100 (or -Infinity if illegal) */
  score: number
  components: Record<BoardWeightKey, number>
  understaffedSlots: number
  /** Missing slots weighted by lane priority; lower is better. */
  priorityUnderstaffingPenalty: number
  /** Sum of afternoon handoff tiers; lower tiers are preferred. */
  handoffTierPenalty: number
  /**
   * Night→afternoon people seated on handoff lanes. Higher is better —
   * keeps last-night workers on החלפת צהריים through optimization.
   */
  nightOnHandoff: number
  /**
   * Night→afternoon people seated off handoff while a handoff seat exists.
   * Lower is better.
   */
  nightAwayFromHandoff: number
  /** Placements returning to a lane visited within the rotation window. */
  rotationRepeatCount: number
  /** Same-day returns to a non-handoff lane; lower is better. */
  sameDayLaneRepeatCount: number
  /** Returns to a lane occupied on the previous calendar day; lower is better. */
  nextDayLaneRepeatCount: number
  /** Placements that return to the same lane within SHORT_RETURN_DAYS. */
  shortReturnCount: number
  /** Short returns specifically onto hard lanes (stronger than idle-on-hard). */
  shortReturnOnHard: number
  /**
   * Hard-lane seats given again to whoever sat that lane most recently.
   * Lower is better, and this beats the idle-on-hard preference.
   */
  lastOccupantOnHard: number
  /**
   * Seats on any lane given again to whoever sat there most recently.
   * Lower is better. Checked after idle-on-hard so a light lane does not
   * pull a rested person off a hard seat.
   */
  lastOccupantRepeats: number
  recoveryOnHard: number
  /**
   * Idle workers (≥ IDLE_HARD_REST_DAYS off) seated on hard lanes.
   * Higher is better — keeps rested people on hard through optimization.
   */
  idleOnHard: number
  /**
   * Morning→afternoon continuers kept on the same extreme intensity
   * (hard→hard or easy→easy). Lower is better.
   */
  sameIntensityContinuation: number
  /**
   * Morning continuers on a handoff seat who were NOT that seat's morning
   * occupant (tier 3). Lower is better — applied after intensity switch so
   * hard/easy freezes still break same-lane keep, but medium continuity holds.
   */
  handoffMorningMiss: number
  minDaysSince: number
  totalRotation: number
}

export const DEFAULT_LOOKBACK_DAYS = 14
/** Lane rotation considers a wider history than workload balancing. */
export const ROTATION_LOOKBACK_DAYS = 28
/**
 * How many calendar days the workload balance looks back.
 * Older days leave the window, so the number cannot grow forever.
 */
export const LOAD_BALANCE_DAYS = 14
/** Load never falls below zero. Extra days off do not push it further down. */
export const LOAD_BALANCE_FLOOR = 0
/**
 * Drop on a calendar day with no real work in any shift
 * (no placement and not gate manager). Working another shift that day
 * does not trigger this.
 */
export const LOAD_OFF_DAY = -2
/** Afternoon points for someone who also worked the morning shift that day. */
export const AFTERNOON_CONTINUATION_FACTOR = 1.2
/** Soft floor: candidates below this score are filtered when alternatives exist. */
export const ROTATION_SOFT_THRESHOLD = 40
/** Bucket width for rotation ranking — lets load/hard compete inside a band. */
export const ROTATION_SCORE_BUCKET = 5
/**
 * Soft short-return window: avoid reseating someone on a lane they held
 * this recently when a qualified alternative exists. Still not a hard block —
 * תקן coverage wins if nobody else can fill the seat.
 */
export const SHORT_RETURN_DAYS = 5
/**
 * On a hard lane, prefer someone whose recent load is lower by at least this
 * many points (about two weeks). Smaller gaps stay with rotation and hard-count balance.
 */
export const IDLE_HARD_LOAD_GAP = 1.5
/**
 * On a hard lane, prefer someone who has not worked for this many calendar days
 * (or longer). ~4–5 days of rest is enough to pull them toward a hard seat when
 * they are qualified; shorter gaps stay with load / rotation.
 */
export const IDLE_HARD_REST_DAYS = 4
/** Multi-pass local-search iteration cap. */
export const DEFAULT_MAX_OPTIMIZATION_PASSES = 320
/**
 * Full assignment starts used by the async progress runner unless overridden.
 */
export const DEFAULT_PROGRESS_SEARCH_STARTS = 1000
/**
 * A person who sat a lane most recently stays "the last one" for this many
 * calendar days. Inside the window, another qualified person is preferred.
 */
export const LAST_OCCUPANT_WINDOW_DAYS = ROTATION_LOOKBACK_DAYS
/** Only treat versatility as decisive when the gap is at least this many open lanes. */
export const VERSATILITY_MIN_GAP = 2
/** Per weighted day-visit in the rotation window (grows with repeat volume). */
/** Heavier volume penalty so recent / repeated lane visits lose sooner. */
export const ROTATION_VOLUME_PENALTY_PER_VISIT = 10

/** Recent lane visits matter more, while older visits still contribute to rotation. */
export function rotationRecencyWeight(daysSince: number): number {
  if (daysSince <= 7) return 1
  if (daysSince <= 14) return 0.65
  return 0.35
}

/**
 * Shift-weighted rotation impact (Morning > Noon > a night visit still counts).
 * All shift types contribute to who was last on a lane.
 */
export const ROTATION_SHIFT_WEIGHT: Record<ShiftType, number> = {
  night: 1.5,
  morning: 1.2,
  afternoon: 1.0,
  afternoonA: 1.0,
  afternoonB: 1.0,
}

/** Chronological order within a calendar day (for same-day D = 0.5). */
export const SHIFT_SEQUENCE: Record<ShiftType, number> = {
  morning: 0,
  afternoon: 1,
  afternoonA: 1,
  afternoonB: 2,
  night: 3,
}

export const EMPTY_HARD_BY_SHIFT: Record<ShiftType, number> = {
  morning: 0,
  afternoon: 0,
  afternoonA: 0,
  afternoonB: 0,
  night: 0,
}

/** FNV-1a style hash → uint32 seed (stable across runs / platforms). */
