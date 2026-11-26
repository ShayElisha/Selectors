import {
  countsAsDayEasy,
  INTENSITY_LABELS,
  SHIFT_TYPE_LABELS,
} from './constants'
import { formatShiftDate } from './lib/hebrew'
import { buildLaneSummaryText } from './lib/laneExplain'
import { MAIN_SHIFT_BOUNDS } from './lib/shiftCatalog'
import { shiftPlacements } from './lib/shiftPlacements'
import {
  assignmentsTrainingLegal,
  filterAutoAssignPool,
  pickLaneWorkersWithTraining,
  placementAllowedForTraining,
} from './lib/trainingPairing'
import {
  filterManuallyPlacedFromPool,
  applyManualPlacementsToAssignments,
} from './lib/manualPlacements'
import { workerShiftWindowMinutes } from './lib/workerShiftStatus'
import type {
  Intensity,
  Lane,
  LaneAssignment,
  ManualLanePlacement,
  ShiftSchedule,
  ShiftType,
  Worker,
} from './types'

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

/** Options for building / sorting candidates on a single lane. */
export interface SortCandidatesOptions {
  lane: Lane
  profiles: Map<string, WorkerHistoryProfile>
  otherOpen: Lane[]
  currentShiftType: ShiftType
  morning: SameDayMorningContext | null
  recoveringIds: Set<string>
  /** When true, rotation score is ignored in ranking (relaxation pass). */
  relaxRotation?: boolean
  /** When true, night-recovery preference is ignored for medium/easy. */
  relaxNightRecovery?: boolean
  /**
   * Most recent seating of each lane inside the rotation window.
   * Ranking treats a match with that person as a real rotation check.
   */
  lastSeatings?: Map<string, LaneLastSeating>
  /**
   * RNG for Fisher–Yates tie-break shuffle only.
   * Ranking comparator is unchanged; RNG only orders equal candidates before sort.
   */
  rng?: () => number
  objective?: AssignmentObjective
}

/** Inputs for the multi-pass global swap optimizer. */
export interface MultiPassOptimizationInput {
  assignments: LaneAssignment[]
  unassignedWorkerIds: string[]
  lanes: Lane[]
  workersById: Map<string, Worker>
  profiles: Map<string, WorkerHistoryProfile>
  maxPasses?: number
  /** Soft recovery set (afternoon after night) */
  recoveringIds?: Set<string>
  morning?: SameDayMorningContext | null
  currentShiftType?: ShiftType
  /** Greedy board — used for stability component */
  baselineAssignments?: LaneAssignment[]
  objective?: AssignmentObjective
  weights?: Partial<Record<keyof typeof DEFAULT_BOARD_WEIGHTS, number>>
  /** Most recent seating per lane. Repeating that person is counted on the board. */
  lastSeatings?: Map<string, LaneLastSeating>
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

const DEFAULT_LOOKBACK_DAYS = 14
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
const LOAD_OFF_DAY = -2
/** Afternoon points for someone who also worked the morning shift that day. */
export const AFTERNOON_CONTINUATION_FACTOR = 1.2
/** Soft floor: candidates below this score are filtered when alternatives exist. */
const ROTATION_SOFT_THRESHOLD = 40
/** Bucket width for rotation ranking — lets load/hard compete inside a band. */
const ROTATION_SCORE_BUCKET = 5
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
const DEFAULT_MAX_OPTIMIZATION_PASSES = 320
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
const VERSATILITY_MIN_GAP = 2
/** Per weighted day-visit in the rotation window (grows with repeat volume). */
/** Heavier volume penalty so recent / repeated lane visits lose sooner. */
const ROTATION_VOLUME_PENALTY_PER_VISIT = 10

/** Recent lane visits matter more, while older visits still contribute to rotation. */
function rotationRecencyWeight(daysSince: number): number {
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
const SHIFT_SEQUENCE: Record<ShiftType, number> = {
  morning: 0,
  afternoon: 1,
  afternoonA: 1,
  afternoonB: 2,
  night: 3,
}

const EMPTY_HARD_BY_SHIFT: Record<ShiftType, number> = {
  morning: 0,
  afternoon: 0,
  afternoonA: 0,
  afternoonB: 0,
  night: 0,
}

/** FNV-1a style hash → uint32 seed (stable across runs / platforms). */
export function hashStringToSeed(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Mulberry32 — deterministic PRNG in [0, 1). Tie-breaks only. */
export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Fisher–Yates shuffle. Pass a seeded rng for reproducible tie-breaks.
 * Does not alter compareForLane / staffing / cert rules.
 */
function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/** Local calendar date distance (avoids UTC off-by-one) */
export function daysBetweenLocal(earlier: string, later: string): number {
  const [ey, em, ed] = earlier.split('-').map(Number)
  const [ly, lm, ld] = later.split('-').map(Number)
  if (!ey || !em || !ed || !ly || !lm || !ld) return Number.POSITIVE_INFINITY
  const a = Date.UTC(ey, em - 1, ed)
  const b = Date.UTC(ly, lm - 1, ld)
  return Math.floor((b - a) / (24 * 60 * 60 * 1000))
}

/** History strictly before current date, within lookback window, newest first */
export function filterRelevantHistory(
  history: ShiftSchedule[],
  currentDate: string,
  lookbackDays = DEFAULT_LOOKBACK_DAYS,
): ShiftSchedule[] {
  const filtered = history.filter((h) => {
      if (h.date >= currentDate) return false
      return daysBetweenLocal(h.date, currentDate) <= lookbackDays
    })
  return dedupeShiftsByDateAndType(filtered).sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date)
    const seq = SHIFT_SEQUENCE[b.shiftType] - SHIFT_SEQUENCE[a.shiftType]
    if (seq !== 0) return seq
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}

/**
 * Keep one shift per (date, shiftType) — latest updatedAt wins.
 * Prevents double-counting when the same shift was saved multiple times.
 */
export function dedupeShiftsByDateAndType(
  shifts: ShiftSchedule[],
): ShiftSchedule[] {
  const best = new Map<string, ShiftSchedule>()
  for (const h of shifts) {
    const key = `${h.date}|${h.shiftType}`
    const prev = best.get(key)
    if (!prev || h.updatedAt.localeCompare(prev.updatedAt) > 0) {
      best.set(key, h)
    }
  }
  return [...best.values()]
}

/** Worker must hold every required certification for the lane */
export function isQualified(worker: Worker, lane: Lane): boolean {
  const required = lane.requiredCertifications ?? []
  if (required.length === 0) return true
  const held = worker.certifications ?? []
  return required.every((c) => held.includes(c))
}

/**
 * Per-worker history used by Maximum Distance rotation + load balancing.
 * Morning, afternoon, and night placements all count toward lane rotation
 * (who was on the lane most recently).
 * Afternoon-only “night recovery” uses needsAfternoonNightRecovery separately
 * (previous calendar night only).
 */
export interface WorkerHistoryProfile {
  /**
   * Effective load across prior days in the lookback window.
   * Work only adds points. A calendar day with no duty at all subtracts,
   * and the number stays at or above zero.
   */
  load: number
  /**
   * True when this person already worked the morning shift today.
   * Their afternoon points are multiplied by AFTERNOON_CONTINUATION_FACTOR.
   */
  continuesFromMorning: boolean
  /** Same as load, only placements matching the current shift type (prior days). */
  loadInSameShiftType: number
  hardCount: number
  hardInSameShiftType: number
  /** Easy credit only morning/afternoon */
  dayEasyCount: number
  dayEasyInSameShiftType: number
  laneCounts: Map<string, number>
  lastLaneIds: Set<string>
  /**
   * Weighted visit volume per lane in the rotation window
   * (each visit adds ROTATION_SHIFT_WEIGHT[shiftType], nights included).
   */
  rotationWeightedVisits: Map<string, number>
  /** Raw visit counts per lane in the rotation window (all shift types). */
  rotationLaneCounts: Map<string, number>
  /** Calendar days since last visit to lane (0.5 = earlier today). */
  daysSinceLastVisit: Map<string, number>
  /**
   * Calendar days since the worker last actually worked any shift
   * (placement or gate manager). null = no duty in the lookback window.
   * 0.5 = earlier today.
   */
  daysSinceLastDuty: number | null
  /** Shift weight of the most recent visit to that lane. */
  lastVisitShiftWeight: Map<string, number>
  /** Lanes from most recent placement (any shift). */
  lastDayLaneIds: Set<string>
  /**
   * Lanes held on the previous calendar day (any shift type).
   * Kept for warnings / explanations of day-after-day returns.
   */
  prevCalendarDayLaneIds: Set<string>
  laneRecency: Map<string, number>
  lastWasHard: boolean
  /**
   * Dominant intensity from the same-day morning placement, when this person
   * continues into an afternoon shift. Used to avoid hard→hard / easy→easy.
   */
  morningIntensity: Intensity | null
  lastShiftType: ShiftType | null
  shiftsSeen: number
  /**
   * True when this afternoon placement follows a night shift yesterday.
   * Prefer these people for afternoon-handoff seats (and easy rest seats).
   */
  afternoonAfterNight: boolean
}

/**
 * Maximum Distance rotation score with exponential time decay + shift weighting.
 *
 * timePenalty = (100 / D^1.5) * shiftWeight   when 0 < D ≤ 28
 * volumePenalty = totalWeightedVisits * ROTATION_VOLUME_PENALTY_PER_VISIT
 * rawScore = 100 - timePenalty - volumePenalty  (may be negative)
 * score = max(0, rawScore) for display / soft-floor filters
 *
 * @param daysSince — D; use 0.5 for same-day earlier shift, undefined/null if never
 * @param totalWeightedVisits — sum of shift weights for visits in the window
 * @param shiftWeight — weight of the most recent visit (default noon = 1)
 */
export function calculateShiftWeightedRotationScore(
  daysSince?: number | null,
  totalWeightedVisits = 0,
  shiftWeight: number = ROTATION_SHIFT_WEIGHT.afternoon,
): RotationScoreResult {
  const visits = Math.max(0, totalWeightedVisits)
  const weight = Math.max(0, shiftWeight)
  const volumePenalty = visits * ROTATION_VOLUME_PENALTY_PER_VISIT

  let timePenalty = 0
  const D: number | null =
    daysSince == null || !Number.isFinite(daysSince) ? null : daysSince

  if (D != null && D > 0 && D <= ROTATION_LOOKBACK_DAYS) {
    // D=0.5 (same day) and D=1 (yesterday) both hit the heavy end of the curve.
    timePenalty = (100 / Math.pow(D, 1.5)) * weight
  }

  const rawScore = 100 - timePenalty - volumePenalty
  const score = Math.max(0, rawScore)
  return {
    score,
    rawScore,
    timePenalty,
    volumePenalty,
    daysSince: D,
    totalWeightedVisits: visits,
    shiftWeight: weight,
  }
}

/**
 * Backward-compatible alias: unweighted call sites can omit shift weight (defaults to noon).
 */
export function calculateRotationScore(
  daysSince?: number | null,
  totalVisits = 0,
): RotationScoreResult {
  return calculateShiftWeightedRotationScore(daysSince, totalVisits, 1)
}

function rotationScoreFor(
  profile: WorkerHistoryProfile,
  laneId: string,
): RotationScoreResult {
  const D = profile.daysSinceLastVisit.get(laneId)
  const weighted = profile.rotationWeightedVisits.get(laneId) ?? 0
  const weight =
    profile.lastVisitShiftWeight.get(laneId) ?? ROTATION_SHIFT_WEIGHT.afternoon
  return calculateShiftWeightedRotationScore(D, weighted, weight)
}

/** True when last day-shift visit to this lane was within SHORT_RETURN_DAYS. */
export function isShortReturnToLane(
  profile: WorkerHistoryProfile,
  laneId: string,
  maxDays: number = SHORT_RETURN_DAYS,
): boolean {
  const D = profile.daysSinceLastVisit.get(laneId)
  return D != null && D <= maxDays
}

/** Compare spacing on a lane: higher = better (never visited / longer ago / fewer visits). */
export function rotationSpacingBetter(
  a: WorkerHistoryProfile,
  b: WorkerHistoryProfile,
  laneId: string,
): boolean {
  return rotationScoreFor(a, laneId).rawScore > rotationScoreFor(b, laneId).rawScore
}

/**
 * The latest people who actually sat a lane, inside the rotation window.
 * Selector rounds count: the latest round on that shift wins, not the first.
 */
export interface LaneLastSeating {
  laneId: string
  workerIds: string[]
  date: string
  shiftType: ShiftType
  /** Calendar days before the board. 0.5 means an earlier shift today. */
  daysSince: number
  roundLabel: string | null
}

interface SeatingRecency {
  date: string
  seq: number
  roundIndex: number
}

function seatingIsLater(next: SeatingRecency, prev: SeatingRecency): boolean {
  if (next.date !== prev.date) return next.date > prev.date
  if (next.seq !== prev.seq) return next.seq > prev.seq
  return next.roundIndex > prev.roundIndex
}

function sameSeatingMoment(a: SeatingRecency, b: SeatingRecency): boolean {
  return a.date === b.date && a.seq === b.seq && a.roundIndex === b.roundIndex
}

/**
 * Who sat each lane last, from saved boards and from selector rounds.
 * Same-day shifts that already happened are included as daysSince = 0.5.
 */
export function buildLaneLastSeatings(
  history: ShiftSchedule[],
  currentDate: string,
  currentShiftType: ShiftType,
  lookbackDays: number = LAST_OCCUPANT_WINDOW_DAYS,
): Map<string, LaneLastSeating> {
  const windowDays = Math.max(lookbackDays, LAST_OCCUPANT_WINDOW_DAYS)
  type Acc = {
    key: SeatingRecency
    workers: Set<string>
    shiftType: ShiftType
    daysSince: number
    roundLabel: string | null
  }
  const best = new Map<string, Acc>()

  const consider = (shift: ShiftSchedule, daysSince: number) => {
    if (!Number.isFinite(daysSince) || daysSince > windowDays) return
    for (const placement of shiftPlacements(shift)) {
      if (!placement.workerId || !placement.laneId) continue
      const key: SeatingRecency = {
        date: shift.date,
        seq: SHIFT_SEQUENCE[shift.shiftType],
        roundIndex: placement.roundIndex ?? 0,
      }
      const prev = best.get(placement.laneId)
      if (!prev || seatingIsLater(key, prev.key)) {
        best.set(placement.laneId, {
          key,
          workers: new Set([placement.workerId]),
          shiftType: shift.shiftType,
          daysSince,
          roundLabel: placement.roundLabel ?? null,
        })
      } else if (sameSeatingMoment(key, prev.key)) {
        prev.workers.add(placement.workerId)
      }
    }
  }

  for (const shift of filterRelevantHistory(history, currentDate, windowDays)) {
    consider(shift, daysBetweenLocal(shift.date, currentDate))
  }
  for (const shift of dedupeShiftsByDateAndType(
    history.filter(
      (item) =>
        item.date === currentDate &&
        SHIFT_SEQUENCE[item.shiftType] < SHIFT_SEQUENCE[currentShiftType],
    ),
  )) {
    consider(shift, 0.5)
  }

  const out = new Map<string, LaneLastSeating>()
  for (const [laneId, row] of best) {
    out.set(laneId, {
      laneId,
      workerIds: [...row.workers],
      date: row.key.date,
      shiftType: row.shiftType,
      daysSince: row.daysSince,
      roundLabel: row.roundLabel,
    })
  }
  return out
}

/** True when this worker is among the people who sat the lane most recently. */
export function isLastLaneOccupant(
  workerId: string,
  laneId: string,
  lastSeatings: Map<string, LaneLastSeating> | undefined,
): boolean {
  if (!lastSeatings) return false
  const seating = lastSeatings.get(laneId)
  if (!seating) return false
  if (seating.daysSince > LAST_OCCUPANT_WINDOW_DAYS) return false
  return seating.workerIds.includes(workerId)
}

/** Calendar date minus one local day (YYYY-MM-DD). */
export function previousLocalDate(isoDate: string): string | null {
  return addLocalDaysISO(isoDate, -1)
}

/** Add delta calendar days to a YYYY-MM-DD local date. */
export function addLocalDaysISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** Inclusive local date walk from `from` to `to` (YYYY-MM-DD). */
export function eachLocalDateInclusive(from: string, to: string): string[] {
  if (!from || !to || from > to) return []
  const out: string[] = []
  let cur = from
  while (cur <= to) {
    out.push(cur)
    cur = addLocalDaysISO(cur, 1)
  }
  return out
}

/**
 * True when the worker actually worked the shift for load / recovery.
 * Presence alone does not count — continuers marked נוכח without a seat
 * were blocking the −2 rest day and making load only rise.
 */
function workerAssignedOnShift(
  workerId: string,
  shift: ShiftSchedule,
): boolean {
  if (shift.gateManagerWorkerId?.trim() === workerId) return true
  return shiftPlacements(shift).some((p) => p.workerId === workerId)
}

/**
 * How close to the official night end a personal window must reach to count
 * as finishing the night (for next-day recovery). Short evening-only windows
 * do not qualify.
 */
export const NIGHT_COMPLETION_TOLERANCE_MINUTES = 30

function officialShiftEndMinutes(shiftType: ShiftType): number {
  const bounds = MAIN_SHIFT_BOUNDS[shiftType]
  if (!bounds) return 0
  return bounds.end <= bounds.start ? bounds.end + 24 * 60 : bounds.end
}

/**
 * True when the worker was on the board and actually finished the shift.
 * For night shifts, a short personal window (or early leave / drop) means
 * they did not finish — so tomorrow they are not treated as “after night”.
 */
export function workerCompletedShift(
  workerId: string,
  shift: ShiftSchedule,
): boolean {
  if (!workerAssignedOnShift(workerId, shift)) return false
  if (shift.earlyLeaveAt?.[workerId] != null) return false
  if (shift.shiftDrops?.some((drop) => drop.workerId === workerId)) return false

  if (shift.shiftType === 'night') {
    const officialEnd = officialShiftEndMinutes('night')
    const personal = workerShiftWindowMinutes(
      shift,
      workerId,
      [],
      shift.workerWindowPresets ?? [],
    )
    if (
      personal &&
      personal.endMinutes < officialEnd - NIGHT_COMPLETION_TOLERANCE_MINUTES
    ) {
      return false
    }
  }
  return true
}

/** True when the worker worked (placement or gate manager) on any shift that day. */
export function workerOnDutyThatDay(
  workerId: string,
  shiftsThatDay: ShiftSchedule[],
): boolean {
  return shiftsThatDay.some((s) => workerAssignedOnShift(workerId, s))
}

export type DayLoadFilter = {
  /** When false, night placements do not add load points (heatmap stats). Default true. */
  includeNight?: boolean
  /** Only count placements of this shift type. */
  onlyShiftType?: ShiftType
  /**
   * Morning, afternoon (including א/ב), and night each keep their own balance.
   * A day without that shift adds nothing to it. The rest drop applies only
   * when the worker had no duty in any shift that calendar day.
   */
  family?: LoadShiftFamily
}

export type LoadShiftFamily = 'morning' | 'afternoon' | 'night'

export function shiftLoadFamily(shiftType: ShiftType): LoadShiftFamily {
  if (shiftType === 'night') return 'night'
  if (shiftType === 'morning') return 'morning'
  return 'afternoon'
}

export function groupShiftsByDate(
  shifts: ShiftSchedule[],
): Map<string, ShiftSchedule[]> {
  const map = new Map<string, ShiftSchedule[]>()
  for (const s of shifts) {
    const list = map.get(s.date) ?? []
    list.push(s)
    map.set(s.date, list)
  }
  return map
}

/** Same points as the workload balance. One table for every screen. */
export function placementScoreForLoad(
  intensity: Lane['intensity'],
  shiftType: ShiftType,
): number {
  return shiftBalanceDelta(intensity, shiftType)
}

export type DayPlacementLoadSummary = {
  /** Net points after day-easy credit. */
  points: number
  /** Number of placements that counted toward load. */
  placementCount: number
  /** True when every counted placement was day-easy. */
  easyOnly: boolean
}

/** Sum effective load points for a worker on one calendar day (+ easy-only flag). */
export function dayPlacementLoadSummary(
  workerId: string,
  shiftsThatDay: ShiftSchedule[],
  laneMap: Map<string, Lane>,
  filter?: DayLoadFilter,
): DayPlacementLoadSummary {
  const includeNight = filter?.includeNight !== false
  let points = 0
  let placementCount = 0
  let allEasy = true
  for (const shift of shiftsThatDay) {
    if (!includeNight && shift.shiftType === 'night') continue
    if (filter?.onlyShiftType && shift.shiftType !== filter.onlyShiftType) {
      continue
    }
    for (const placement of shiftPlacements(shift)) {
      if (placement.workerId !== workerId) continue
      const lane = laneMap.get(placement.laneId)
      if (!lane) continue
      points +=
        placementScoreForLoad(lane.intensity, shift.shiftType) *
        placement.weight
      placementCount += 1
      if (!countsAsDayEasy(lane.intensity, shift.shiftType)) allEasy = false
    }
  }
  return {
    points,
    placementCount,
    easyOnly: placementCount > 0 && allEasy,
  }
}

/** Sum effective intensity points for a worker on one calendar day. */
export function placementLoadOnDay(
  workerId: string,
  shiftsThatDay: ShiftSchedule[],
  laneMap: Map<string, Lane>,
  filter?: DayLoadFilter,
): number {
  return dayPlacementLoadSummary(workerId, shiftsThatDay, laneMap, filter)
    .points
}

/**
 * Load points for one placement.
 * Morning is heavier than the same lane in the afternoon.
 * Night stays on its own scale. Selector rounds of one shift share one shift:
 * weight is the round's fraction of that shift.
 */
export function shiftBalanceDelta(
  intensity: Lane['intensity'],
  shiftType: ShiftType,
): number {
  if (shiftType === 'night') {
    if (intensity === 'hard') return 4
    if (intensity === 'medium') return 2
    return 1
  }
  const afternoon =
    shiftType === 'afternoon' ||
    shiftType === 'afternoonA' ||
    shiftType === 'afternoonB'
  if (afternoon) {
    if (intensity === 'hard') return 2
    if (intensity === 'medium') return 1
    return 0.5
  }
  if (intensity === 'hard') return 3.5
  if (intensity === 'medium') return 2.5
  return 1.5
}

/**
 * Points for one placement. Afternoon work by someone who already worked
 * morning the same day is multiplied by AFTERNOON_CONTINUATION_FACTOR.
 */
export function placementBalancePoints(
  intensity: Lane['intensity'],
  shiftType: ShiftType,
  continuesFromMorning: boolean,
): number {
  const base = shiftBalanceDelta(intensity, shiftType)
  const afternoon =
    shiftType === 'afternoon' ||
    shiftType === 'afternoonA' ||
    shiftType === 'afternoonB'
  if (!continuesFromMorning || !afternoon) return base
  return Math.round(base * AFTERNOON_CONTINUATION_FACTOR * 10) / 10
}

export type LoadBalance = {
  net: number
  rose: number
  fell: number
}

function applyBalanceStep(state: LoadBalance, delta: number) {
  const next = state.net + delta
  const clamped = next < LOAD_BALANCE_FLOOR ? LOAD_BALANCE_FLOOR : next
  const applied = clamped - state.net
  if (applied > 0) state.rose += applied
  else if (applied < 0) state.fell += -applied
  state.net = clamped
}

function roundLoad(n: number): number {
  return Math.round(n * 10) / 10
}

/**
 * Balance over calendar days in the range, capped at the last LOAD_BALANCE_DAYS.
 * A day with no work in any shift is −2. Work never reduces the balance.
 * A placed shift adds its delta (rounds add their share). Someone who worked
 * morning and then afternoon gets the afternoon points times 1.20.
 * The number never goes below 0, and days that cannot move it are not
 * counted as extra rise or fall.
 */
export function accumulateLoadBalance(
  workerId: string,
  shiftsByDate: Map<string, ShiftSchedule[]>,
  laneMap: Map<string, Lane>,
  fromDate: string,
  toDate: string,
  filter?: DayLoadFilter,
): LoadBalance {
  const state: LoadBalance = { net: 0, rose: 0, fell: 0 }
  if (!fromDate || !toDate || fromDate > toDate) return state
  const capStart = addLocalDaysISO(toDate, -(LOAD_BALANCE_DAYS - 1))
  const start = fromDate > capStart ? fromDate : capStart
  for (const date of eachLocalDateInclusive(start, toDate)) {
    const dayShifts = shiftsByDate.get(date) ?? []
    const counted = filter?.family
      ? dayShifts.filter((shift) => shiftLoadFamily(shift.shiftType) === filter.family)
      : dayShifts
    if (!workerOnDutyThatDay(workerId, dayShifts)) {
      applyBalanceStep(state, LOAD_OFF_DAY)
      continue
    }
    const continuesFromMorning = dayShifts.some(
      (shift) =>
        shift.shiftType === 'morning' &&
        workerAssignedOnShift(workerId, shift),
    )
    let dayDelta = 0
    for (const shift of counted) {
      if (filter?.includeNight === false && shift.shiftType === 'night') {
        continue
      }
      if (filter?.onlyShiftType && shift.shiftType !== filter.onlyShiftType) {
        continue
      }
      for (const placement of shiftPlacements(shift)) {
        if (placement.workerId !== workerId) continue
        const lane = laneMap.get(placement.laneId)
        if (!lane) continue
        dayDelta +=
          placementBalancePoints(
            lane.intensity,
            shift.shiftType,
            continuesFromMorning,
          ) * placement.weight
      }
    }
    if (dayDelta !== 0) applyBalanceStep(state, dayDelta)
  }
  return {
    net: roundLoad(state.net),
    rose: roundLoad(state.rose),
    fell: roundLoad(state.fell),
  }
}

/** Net workload balance. Same rules as {@link accumulateLoadBalance}. */
export function accumulateLoadWithRestDecay(
  workerId: string,
  shiftsByDate: Map<string, ShiftSchedule[]>,
  laneMap: Map<string, Lane>,
  fromDate: string,
  toDate: string,
  filter?: DayLoadFilter,
): number {
  return accumulateLoadBalance(
    workerId,
    shiftsByDate,
    laneMap,
    fromDate,
    toDate,
    filter,
  ).net
}

/**
 * Night dated D (starts evening D) → recovery on every afternoon shift of D+1.
 */
export function isAfternoonShift(shiftType: ShiftType): boolean {
  return (
    shiftType === 'afternoon' ||
    shiftType === 'afternoonA' ||
    shiftType === 'afternoonB'
  )
}

/**
 * Night recovery applies the day after a *finished* night shift only.
 * Early leave, cancel/noshow, or a personal window that ends well before
 * the official night end do not count as completing the night.
 */
export function needsAfternoonNightRecovery(
  workerId: string,
  history: ShiftSchedule[],
  currentDate: string,
  currentShiftType: ShiftType,
): boolean {
  if (!isAfternoonShift(currentShiftType)) {
    return false
  }
  const nightDate = previousLocalDate(currentDate)
  if (!nightDate) return false
  return history.some(
    (h) =>
      h.date === nightDate &&
      h.shiftType === 'night' &&
      workerCompletedShift(workerId, h),
  )
}

export function computeWorkerLoad(
  workerId: string,
  history: ShiftSchedule[],
  lanes: Lane[],
  lookbackDays = DEFAULT_LOOKBACK_DAYS,
  asOfDate?: string,
): number {
  const laneMap = new Map(lanes.map((l) => [l.id, l]))
  const end =
    asOfDate ??
    [...history].sort((a, b) => b.date.localeCompare(a.date))[0]?.date
  if (!end) return 0
  const start = addLocalDaysISO(end, -lookbackDays)
  const windowShifts = dedupeShiftsByDateAndType(
    history.filter((h) => h.date >= start && h.date <= end),
  )
  return accumulateLoadWithRestDecay(
    workerId,
    groupShiftsByDate(windowShifts),
    laneMap,
    start,
    end,
  )
}

/** Same-day morning shift context for afternoon handoff lanes */
export interface SameDayMorningContext {
  found: boolean
  morningWorkerIds: Set<string>
  workersByLane: Map<string, Set<string>>
  lanesByWorker: Map<string, Set<string>>
  /** Gate manager designated on the same-day morning shift, if any */
  gateManagerWorkerId?: string
}

export function buildSameDayMorningContext(
  history: ShiftSchedule[],
  date: string,
): SameDayMorningContext {
  const mornings = dedupeShiftsByDateAndType(
    history.filter((h) => h.date === date && h.shiftType === 'morning'),
  ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  const morning = mornings[0]
  const morningWorkerIds = new Set<string>()
  const workersByLane = new Map<string, Set<string>>()
  const lanesByWorker = new Map<string, Set<string>>()

  if (!morning) {
    return { found: false, morningWorkerIds, workersByLane, lanesByWorker }
  }

  for (const id of morning.presentWorkerIds ?? []) morningWorkerIds.add(id)

  for (const assignment of morning.assignments ?? []) {
    const set = workersByLane.get(assignment.laneId) ?? new Set()
    for (const wid of assignment.workerIds) {
      if (!wid) continue
      morningWorkerIds.add(wid)
      set.add(wid)
      const lanes = lanesByWorker.get(wid) ?? new Set()
      lanes.add(assignment.laneId)
      lanesByWorker.set(wid, lanes)
    }
    workersByLane.set(assignment.laneId, set)
  }

  const gate = morning.gateManagerWorkerId?.trim()
  if (gate) morningWorkerIds.add(gate)

  return {
    found: true,
    morningWorkerIds,
    workersByLane,
    lanesByWorker,
    ...(gate ? { gateManagerWorkerId: gate } : {}),
  }
}

/**
 * Afternoon handoff priority (lower = better):
 * 0 — arrived after last night's shift (mandatory first choice)
 * 1 — arrives only for afternoon (certified / present, not from morning)
 * 2 — long shift, was on THIS handoff lane in the morning (keep them if no 0/1)
 * 3 — long shift, other morning continuer
 *
 * Among morning tiers (2/3), intensity switching (hard↛hard, easy↛easy) wins
 * before same-lane continuity — see afternoonHandoffBand + continuationIntensityPenalty.
 */
export function afternoonHandoffTier(
  workerId: string,
  laneId: string,
  morning: SameDayMorningContext | null,
  afternoonAfterNight = false,
): number {
  if (afternoonAfterNight) return 0
  if (!morning?.found) return 1
  if (!morning.morningWorkerIds.has(workerId)) return 1
  if (morning.workersByLane.get(laneId)?.has(workerId)) return 2
  return 3
}

/**
 * Coarse handoff band: night / afternoon-only stay above every morning continuer.
 * Tiers 2 and 3 share band 2 so intensity switching can beat same-lane keep.
 */
export function afternoonHandoffBand(tier: number): number {
  return tier <= 1 ? tier : 2
}

/** Soft penalty when a morning→afternoon continuer stays on the same extreme intensity. */
export function continuationIntensityPenalty(
  profile: Pick<
    WorkerHistoryProfile,
    'continuesFromMorning' | 'morningIntensity'
  >,
  laneIntensity: Intensity,
): number {
  if (!profile.continuesFromMorning || !profile.morningIntensity) return 0
  const morning = profile.morningIntensity
  if (morning === 'hard' && laneIntensity === 'hard') return 2
  if (morning === 'easy' && laneIntensity === 'easy') return 2
  // Medium is flexible; hard/easy switching onto medium (or the opposite extreme) is fine.
  return 0
}

function dominantMorningIntensity(lanes: Lane[]): Intensity | null {
  if (lanes.length === 0) return null
  if (lanes.some((lane) => lane.intensity === 'hard')) return 'hard'
  if (lanes.every((lane) => lane.intensity === 'easy')) return 'easy'
  return 'medium'
}

function versatility(worker: Worker, otherOpenLanes: Lane[]): number {
  return otherOpenLanes.filter((l) => isQualified(worker, l)).length
}

/** True when the worker has been off duty long enough to prefer a hard seat. */
export function isIdleForHardLane(profile: WorkerHistoryProfile): boolean {
  if (profile.daysSinceLastDuty == null) return true
  return profile.daysSinceLastDuty >= IDLE_HARD_REST_DAYS
}

function easyStaffingRemaining(otherOpen: Lane[]): number {
  return otherOpen
    .filter((l) => l.intensity === 'easy')
    .reduce((n, l) => n + l.staffingStandard, 0)
}

/**
 * Build rotation + load profile. Includes:
 * - prior 28 calendar days for lane rotation
 * - prior 14 calendar days for workload, rest, and intensity balancing
 * - same-day earlier shifts → D = 0.5 for those lanes
 */
export function buildWorkerProfile(
  workerId: string,
  history: ShiftSchedule[],
  lanes: Lane[],
  currentShiftType: ShiftType,
  currentDate: string,
  lookbackDays: number = ROTATION_LOOKBACK_DAYS,
): WorkerHistoryProfile {
  const laneMap = new Map(lanes.map((l) => [l.id, l]))
  const prevDate = previousLocalDate(currentDate)
  const windowDays = Math.max(lookbackDays, ROTATION_LOOKBACK_DAYS)
  const lookback = filterRelevantHistory(history, currentDate, windowDays)

  const profile: WorkerHistoryProfile = {
    load: 0,
    continuesFromMorning: false,
    loadInSameShiftType: 0,
    hardCount: 0,
    hardInSameShiftType: 0,
    dayEasyCount: 0,
    dayEasyInSameShiftType: 0,
    laneCounts: new Map(),
    lastLaneIds: new Set(),
    rotationWeightedVisits: new Map(),
    rotationLaneCounts: new Map(),
    daysSinceLastVisit: new Map(),
    daysSinceLastDuty: null,
    lastVisitShiftWeight: new Map(),
    lastDayLaneIds: new Set(),
    prevCalendarDayLaneIds: new Set(),
    laneRecency: new Map(),
    lastWasHard: false,
    morningIntensity: null,
    lastShiftType: null,
    shiftsSeen: 0,
    afternoonAfterNight: false,
  }

  let capturedLastShift = false

  const recordLaneVisit = (
    lane: Lane,
    shiftType: ShiftType,
    daysSince: number,
    shiftIndex: number,
  ) => {
    const w =
      ROTATION_SHIFT_WEIGHT[shiftType] * rotationRecencyWeight(daysSince)
    profile.laneCounts.set(lane.id, (profile.laneCounts.get(lane.id) ?? 0) + 1)
    profile.rotationLaneCounts.set(
      lane.id,
      (profile.rotationLaneCounts.get(lane.id) ?? 0) + 1,
    )
    profile.rotationWeightedVisits.set(
      lane.id,
      (profile.rotationWeightedVisits.get(lane.id) ?? 0) + w,
    )
    // Keep the smallest D (most recent visit) and its shift weight.
    const prevD = profile.daysSinceLastVisit.get(lane.id)
    if (prevD == null || daysSince < prevD) {
      profile.daysSinceLastVisit.set(lane.id, daysSince)
      profile.lastVisitShiftWeight.set(lane.id, w)
    }
    if (!profile.laneRecency.has(lane.id)) {
      profile.laneRecency.set(lane.id, shiftIndex)
    }
  }

  lookback.forEach((shift, shiftIndex) => {
    const placements: Lane[] = []
    const daysSince = daysBetweenLocal(shift.date, currentDate)
    const withinBalanceWindow = daysSince <= LOAD_BALANCE_DAYS

    const workedDuty =
      withinBalanceWindow &&
      (shift.gateManagerWorkerId?.trim() === workerId ||
        shiftPlacements(shift).some((p) => p.workerId === workerId))
    if (workedDuty) {
      if (
        profile.daysSinceLastDuty == null ||
        daysSince < profile.daysSinceLastDuty
      ) {
        profile.daysSinceLastDuty = daysSince
      }
    }

    const seenLanes = new Set<string>()
    for (const placement of shiftPlacements(shift)) {
      if (placement.workerId !== workerId) continue
      const lane = laneMap.get(placement.laneId)
      if (!lane || seenLanes.has(lane.id)) continue
      seenLanes.add(lane.id)
      placements.push(lane)

      if (prevDate && shift.date === prevDate) {
        profile.prevCalendarDayLaneIds.add(lane.id)
      }

      // Lane rotation: every shift type and the latest selector round.
      recordLaneVisit(lane, shift.shiftType, daysSince, shiftIndex)

      if (!withinBalanceWindow) continue

      if (lane.intensity === 'hard') {
        profile.hardCount += 1
        if (shift.shiftType === currentShiftType) {
          profile.hardInSameShiftType += 1
        }
      }

      if (countsAsDayEasy(lane.intensity, shift.shiftType)) {
        profile.dayEasyCount += 1
        if (shift.shiftType === currentShiftType) {
          profile.dayEasyInSameShiftType += 1
        }
      }
    }

    if (placements.length === 0 || !withinBalanceWindow) return

    profile.shiftsSeen += 1
    if (!capturedLastShift) {
      profile.lastShiftType = shift.shiftType
      for (const lane of placements) {
        profile.lastLaneIds.add(lane.id)
        profile.lastDayLaneIds.add(lane.id)
        if (lane.intensity === 'hard') profile.lastWasHard = true
      }
      capturedLastShift = true
    }
  })

  // Each shift family keeps its own 14-day balance.
  const windowStart = addLocalDaysISO(currentDate, -windowDays)
  const family = shiftLoadFamily(currentShiftType)
  if (prevDate && windowStart <= prevDate) {
    const byDate = groupShiftsByDate(lookback)
    const familyLoad = accumulateLoadBalance(
      workerId,
      byDate,
      laneMap,
      windowStart,
      prevDate,
      { family },
    ).net
    profile.load = familyLoad
    profile.loadInSameShiftType = familyLoad
  }

  // Same-day earlier shifts → D = 0.5 + load / hard / lastWasHard (not rotation-only).
  const sameDayEarlier = dedupeShiftsByDateAndType(
    history.filter(
      (h) =>
        h.date === currentDate &&
        SHIFT_SEQUENCE[h.shiftType] < SHIFT_SEQUENCE[currentShiftType],
    ),
  ).sort(
    (a, b) => SHIFT_SEQUENCE[b.shiftType] - SHIFT_SEQUENCE[a.shiftType],
  )

  const continuesFromMorning = sameDayEarlier.some(
    (shift) =>
      shift.shiftType === 'morning' && workerAssignedOnShift(workerId, shift),
  )
  profile.continuesFromMorning = continuesFromMorning

  let sameDayLastCaptured = false
  let sameDayDelta = 0
  for (const shift of sameDayEarlier) {
    const placements: Lane[] = []
    const seenLanes = new Set<string>()
    for (const placement of shiftPlacements(shift)) {
      if (placement.workerId !== workerId) continue
      const lane = laneMap.get(placement.laneId)
      if (!lane) continue
      if (shiftLoadFamily(shift.shiftType) === family) {
        sameDayDelta +=
          placementBalancePoints(
            lane.intensity,
            shift.shiftType,
            continuesFromMorning,
          ) * placement.weight
      }
      if (seenLanes.has(lane.id)) continue
      seenLanes.add(lane.id)
      placements.push(lane)
      recordLaneVisit(lane, shift.shiftType, 0.5, -1)
      if (lane.intensity === 'hard') {
        profile.hardCount += 1
      }
      if (countsAsDayEasy(lane.intensity, shift.shiftType)) {
        profile.dayEasyCount += 1
      }
    }

    if (
      shift.gateManagerWorkerId?.trim() === workerId ||
      placements.length > 0
    ) {
      profile.daysSinceLastDuty = 0.5
    }

    if (placements.length === 0) continue

    profile.shiftsSeen += 1
    if (shift.shiftType === 'morning' && profile.morningIntensity == null) {
      profile.morningIntensity = dominantMorningIntensity(placements)
    }
    // Same-day earlier is more recent than prior-day history — override "last"
    if (!sameDayLastCaptured) {
      profile.lastShiftType = shift.shiftType
      profile.lastLaneIds = new Set(placements.map((l) => l.id))
      profile.lastDayLaneIds = new Set(placements.map((l) => l.id))
      profile.lastWasHard = placements.some((l) => l.intensity === 'hard')
      sameDayLastCaptured = true
      capturedLastShift = true
    }
  }

  profile.load = Math.max(LOAD_BALANCE_FLOOR, profile.load + sameDayDelta)
  profile.load = Math.round(profile.load * 10) / 10
  profile.loadInSameShiftType =
    Math.round(profile.loadInSameShiftType * 10) / 10
  profile.afternoonAfterNight = needsAfternoonNightRecovery(
    workerId,
    history,
    currentDate,
    currentShiftType,
  )

  return profile
}

/**
 * Ranking for a lane (lower compare result = better). Order:
 * 1) afternoon handoff band (after-night → afternoon-only → morning continuers)
 *    then intensity switch (hard↛hard / easy↛easy) then same-lane vs other morning
 * 2) night→afternoon recovery on easy / away from hard
 * 3) short-return avoidance (almost-hard when alternatives exist in sort set)
 * 4) standard objective: do not repeat whoever sat this lane last
 * 5) morning→afternoon continuers: avoid hard→hard and easy→easy (non-handoff)
 * 6) hard lanes: idle ≥ IDLE_HARD_REST_DAYS, then clearly lower recent load
 * 7) Maximum Distance rotation — raw score (not continuous)
 * 8) load / hard balance by intensity (relative hard rate)
 * 9) versatility buckets (transitive)
 */
function compareForLane(
  a: Worker,
  b: Worker,
  opts: SortCandidatesOptions,
): number {
  const {
    lane,
    profiles,
    otherOpen,
    currentShiftType,
    morning,
    recoveringIds,
    relaxRotation = false,
    relaxNightRecovery = false,
    lastSeatings,
  } = opts
  const pa = profiles.get(a.id)!
  const pb = profiles.get(b.id)!

  const objective = opts.objective ?? 'standard'
  const afternoonShift = isAfternoonShift(currentShiftType)

  if (lane.afternoonHandoff && afternoonShift) {
    const ta = afternoonHandoffTier(
      a.id,
      lane.id,
      morning,
      !relaxNightRecovery && pa.afternoonAfterNight,
    )
    const tb = afternoonHandoffTier(
      b.id,
      lane.id,
      morning,
      !relaxNightRecovery && pb.afternoonAfterNight,
    )
    // Night / afternoon-only beat every morning continuer; among morning
    // continuers, intensity switch beats same-lane keep on hard/easy.
    const bandA = afternoonHandoffBand(ta)
    const bandB = afternoonHandoffBand(tb)
    if (bandA !== bandB) return bandA - bandB
    const ca = continuationIntensityPenalty(pa, lane.intensity)
    const cb = continuationIntensityPenalty(pb, lane.intensity)
    if (ca !== cb) return ca - cb
    if (ta !== tb) return ta - tb
    // Inside the same handoff tier, the person away from this seat longer wins.
    const handoffRa = rotationScoreFor(pa, lane.id).rawScore
    const handoffRb = rotationScoreFor(pb, lane.id).rawScore
    if (Math.abs(handoffRa - handoffRb) > 1) return handoffRb - handoffRa
  }

  if (!lane.afternoonHandoff) {
    const aSameDay = pa.daysSinceLastVisit.get(lane.id) === 0.5 ? 1 : 0
    const bSameDay = pb.daysSinceLastVisit.get(lane.id) === 0.5 ? 1 : 0
    if (aSameDay !== bSameDay) return aSameDay - bSameDay
  }

  const aNextDay = pa.daysSinceLastVisit.get(lane.id) === 1 ? 1 : 0
  const bNextDay = pb.daysSinceLastVisit.get(lane.id) === 1 ? 1 : 0
  if (aNextDay !== bNextDay) return aNextDay - bNextDay

  // Strong soft rule (all intensities): do not reseat whoever sat this lane
  // last when any other qualified person is available. Still relaxable.
  if (!relaxRotation && objective === 'standard') {
    const aLast = isLastLaneOccupant(a.id, lane.id, lastSeatings) ? 1 : 0
    const bLast = isLastLaneOccupant(b.id, lane.id, lastSeatings) ? 1 : 0
    if (aLast !== bLast) return aLast - bLast
  }

  if (!relaxRotation) {
    const aShort = isShortReturnToLane(pa, lane.id) ? 1 : 0
    const bShort = isShortReturnToLane(pb, lane.id) ? 1 : 0
    if (aShort !== bShort) return aShort - bShort
  }

  // Prefer someone who has not visited this lane at all in the rotation window.
  if (!relaxRotation) {
    const aSeen = pa.daysSinceLastVisit.has(lane.id) ? 1 : 0
    const bSeen = pb.daysSinceLastVisit.has(lane.id) ? 1 : 0
    if (aSeen !== bSeen) return aSeen - bSeen
  }

  if (objective === 'standard' && lane.intensity === 'hard') {
    const idleA = isIdleForHardLane(pa)
    const idleB = isIdleForHardLane(pb)
    if (idleA !== idleB) return idleA ? -1 : 1
  }

  const applyRecovery =
    !relaxNightRecovery || lane.intensity === 'hard'
  if (applyRecovery) {
    const aRec = recoveringIds.has(a.id) ? 1 : 0
    const bRec = recoveringIds.has(b.id) ? 1 : 0
    if (aRec !== bRec) {
      if (lane.intensity === 'hard') return aRec - bRec
      if (lane.intensity === 'easy') return bRec - aRec
      const easyLeft = easyStaffingRemaining(otherOpen)
      if (easyLeft > 0) return aRec - bRec
      return bRec - aRec
    }
  }

  // Morning→afternoon continuers: switch extremes (hard↛hard, easy↛easy).
  // Medium stays flexible. Rotation still decides among equal fits.
  // (Also applied above inside handoff ranking; kept here for non-handoff lanes.)
  if (afternoonShift) {
    const ca = continuationIntensityPenalty(pa, lane.intensity)
    const cb = continuationIntensityPenalty(pb, lane.intensity)
    if (ca !== cb) return ca - cb
  }

  if (objective === 'loadFair' && pa.load !== pb.load) {
    return pa.load - pb.load
  }

  if (objective === 'hardExperience' && lane.intensity === 'hard') {
    if (pa.hardCount !== pb.hardCount) return pb.hardCount - pa.hardCount
    const aRate = pa.hardCount / Math.max(1, pa.shiftsSeen)
    const bRate = pb.hardCount / Math.max(1, pb.shiftsSeen)
    if (Math.abs(aRate - bRate) > 1e-9) return bRate - aRate
  }

  if (!relaxRotation) {
    // Longer gap (or never on this lane) beats load balance when the gap is real.
    const ra = rotationScoreFor(pa, lane.id).rawScore
    const rb = rotationScoreFor(pb, lane.id).rawScore
    if (Math.abs(ra - rb) > 1) return rb - ra
  }

  const hardRate = (p: WorkerHistoryProfile) =>
    p.hardCount / Math.max(1, p.shiftsSeen)

  if (lane.intensity === 'hard') {
    if (pa.lastWasHard !== pb.lastWasHard) {
      return (pa.lastWasHard ? 1 : 0) - (pb.lastWasHard ? 1 : 0)
    }
    if (pa.hardInSameShiftType !== pb.hardInSameShiftType) {
      return pa.hardInSameShiftType - pb.hardInSameShiftType
    }
    const ra = hardRate(pa)
    const rb = hardRate(pb)
    if (Math.abs(ra - rb) > 1e-9) return ra - rb
    if (pa.hardCount !== pb.hardCount) return pa.hardCount - pb.hardCount
    if (pa.loadInSameShiftType !== pb.loadInSameShiftType) {
      return pa.loadInSameShiftType - pb.loadInSameShiftType
    }
    if (pa.load !== pb.load) return pa.load - pb.load
  } else if (lane.intensity === 'easy') {
    if (pa.lastWasHard !== pb.lastWasHard) {
      return (pb.lastWasHard ? 1 : 0) - (pa.lastWasHard ? 1 : 0)
    }
    if (pa.dayEasyInSameShiftType !== pb.dayEasyInSameShiftType) {
      return pa.dayEasyInSameShiftType - pb.dayEasyInSameShiftType
    }
    if (pa.dayEasyCount !== pb.dayEasyCount) {
      return pa.dayEasyCount - pb.dayEasyCount
    }
    const ra = hardRate(pa)
    const rb = hardRate(pb)
    if (Math.abs(ra - rb) > 1e-9) return rb - ra
    if (pa.hardCount !== pb.hardCount) return pb.hardCount - pa.hardCount
    if (pa.loadInSameShiftType !== pb.loadInSameShiftType) {
      return pb.loadInSameShiftType - pa.loadInSameShiftType
    }
    if (pa.load !== pb.load) return pb.load - pa.load
  } else {
    if (pa.hardInSameShiftType !== pb.hardInSameShiftType) {
      return pa.hardInSameShiftType - pb.hardInSameShiftType
    }
    const ra = hardRate(pa)
    const rb = hardRate(pb)
    if (Math.abs(ra - rb) > 1e-9) return ra - rb
    if (pa.hardCount !== pb.hardCount) return pa.hardCount - pb.hardCount
    if (pa.loadInSameShiftType !== pb.loadInSameShiftType) {
      return pa.loadInSameShiftType - pb.loadInSameShiftType
    }
    if (pa.load !== pb.load) return pa.load - pb.load
  }

  // Transitive versatility buckets (avoid non-transitive abs-gap compare)
  const va = Math.floor(versatility(a, otherOpen) / VERSATILITY_MIN_GAP)
  const vb = Math.floor(versatility(b, otherOpen) / VERSATILITY_MIN_GAP)
  if (va !== vb) return va - vb

  return 0
}

function rotationBucket(rawScore: number): number {
  return Math.floor(rawScore / ROTATION_SCORE_BUCKET)
}

/**
 * Sort candidates for a lane using Maximum Distance + existing soft rules.
 * Pure / unit-testable.
 * Shuffle is tie-break only; comparator rules are unchanged.
 */
export function sortCandidatesForLane(
  candidates: Worker[],
  opts: SortCandidatesOptions,
): Worker[] {
  const rng = opts.rng ?? Math.random
  return shuffle([...candidates], rng).sort((a, b) => compareForLane(a, b, opts))
}

/**
 * Soft pool filter (never a hard block):
 * 1) drop the last lane occupant when enough alternatives exist
 * 2) drop SHORT_RETURN_DAYS revisits when enough alternatives exist
 * 3) prefer people who never visited this lane in the rotation window
 * 4) prefer workers above ROTATION_SOFT_THRESHOLD when enough exist
 * When short: keep the better groups first, then fill from the rest by rawScore.
 */
function applyRotationScorePool(
  pool: Worker[],
  lane: Lane,
  profiles: Map<string, WorkerHistoryProfile>,
  staffingStandard: number,
  lastSeatings?: Map<string, LaneLastSeating>,
): {
  pool: Worker[]
  usedSoftFloor: boolean
  partialFill: boolean
  avoidedShortReturn: boolean
  relaxedShortReturn: boolean
  avoidedLastOccupant: boolean
} {
  if (pool.length === 0) {
    return {
      pool,
      usedSoftFloor: false,
      partialFill: false,
      avoidedShortReturn: false,
      relaxedShortReturn: false,
      avoidedLastOccupant: false,
    }
  }

  let working = pool
  let avoidedLastOccupant = false
  const notLast = pool.filter(
    (w) => !isLastLaneOccupant(w.id, lane.id, lastSeatings),
  )
  if (notLast.length >= staffingStandard) {
    avoidedLastOccupant = notLast.length < pool.length
    working = notLast
  }

  const notShort = working.filter(
    (w) => !isShortReturnToLane(profiles.get(w.id)!, lane.id),
  )
  let avoidedShortReturn = false
  let relaxedShortReturn = false
  if (notShort.length >= staffingStandard) {
    avoidedShortReturn = notShort.length < working.length
    working = notShort
  } else if (notShort.length > 0 && notShort.length < staffingStandard) {
    // Keep non-short first, then fill from short-return by raw rotation score.
    const shortIds = new Set(
      working
        .filter((w) => !notShort.some((n) => n.id === w.id))
        .map((w) => w.id),
    )
    const shortSorted = working
      .filter((w) => shortIds.has(w.id))
      .sort(
        (a, b) =>
          rotationScoreFor(profiles.get(b.id)!, lane.id).rawScore -
          rotationScoreFor(profiles.get(a.id)!, lane.id).rawScore,
      )
    working = [...notShort, ...shortSorted]
    relaxedShortReturn = true
  }

  const neverVisited = working.filter(
    (w) => !profiles.get(w.id)!.daysSinceLastVisit.has(lane.id),
  )
  if (neverVisited.length >= staffingStandard) {
    working = neverVisited
  }

  const scored = working.map((w) => ({
    w,
    score: rotationScoreFor(profiles.get(w.id)!, lane.id).score,
    raw: rotationScoreFor(profiles.get(w.id)!, lane.id).rawScore,
  }))

  const above = scored.filter((x) => x.score >= ROTATION_SOFT_THRESHOLD)
  if (above.length >= staffingStandard) {
    return {
      pool: above.map((x) => x.w),
      usedSoftFloor: true,
      partialFill: false,
      avoidedShortReturn,
      relaxedShortReturn,
      avoidedLastOccupant,
    }
  }

  if (above.length > 0) {
    const aboveIds = new Set(above.map((x) => x.w.id))
    const below = scored
      .filter((x) => !aboveIds.has(x.w.id))
      .sort((a, b) => b.raw - a.raw)
    return {
      pool: [...above.map((x) => x.w), ...below.map((x) => x.w)],
      usedSoftFloor: true,
      partialFill: true,
      avoidedShortReturn,
      relaxedShortReturn,
      avoidedLastOccupant,
    }
  }

  // Prefer anyone who was not on this lane yesterday / earlier today (D > 1).
  const notRecent = working.filter((w) => {
    const D = profiles.get(w.id)!.daysSinceLastVisit.get(lane.id)
    return D == null || D > 1
  })
  if (notRecent.length >= staffingStandard) {
    return {
      pool: notRecent,
      usedSoftFloor: false,
      partialFill: false,
      avoidedShortReturn,
      relaxedShortReturn,
      avoidedLastOccupant,
    }
  }

  return {
    pool: working,
    usedSoftFloor: false,
    partialFill: false,
    avoidedShortReturn,
    relaxedShortReturn,
    avoidedLastOccupant,
  }
}

/**
 * Sum of shift-weighted rotation scores for a complete assignment board.
 * Unfilled slots contribute 0.
 */
export function totalBoardRotationScore(
  assignments: LaneAssignment[],
  profiles: Map<string, WorkerHistoryProfile>,
): number {
  let total = 0
  for (const a of assignments) {
    for (const wid of a.workerIds) {
      if (!wid) continue
      const p = profiles.get(wid)
      if (!p) continue
      total += rotationScoreFor(p, a.laneId).score
    }
  }
  return total
}

/**
 * Minimum days-since across filled slots (null visits treated as lookback+1).
 */
export function boardMinDaysSince(
  assignments: LaneAssignment[],
  profiles: Map<string, WorkerHistoryProfile>,
): number {
  let min = Number.POSITIVE_INFINITY
  for (const a of assignments) {
    for (const wid of a.workerIds) {
      if (!wid) continue
      const p = profiles.get(wid)
      if (!p) continue
      const D = p.daysSinceLastVisit.get(a.laneId)
      const v = D == null ? ROTATION_LOOKBACK_DAYS + 1 : D
      if (v < min) min = v
    }
  }
  return Number.isFinite(min) ? min : ROTATION_LOOKBACK_DAYS + 1
}

function cloneAssignments(assignments: LaneAssignment[]): LaneAssignment[] {
  return assignments.map((a) => ({
    laneId: a.laneId,
    workerIds: [...a.workerIds],
    ...(a.notes != null ? { notes: a.notes } : {}),
  }))
}

function variance(values: number[]): number {
  if (values.length <= 1) return 0
  const mean = values.reduce((s, v) => s + v, 0) / values.length
  let sum = 0
  for (const v of values) {
    const d = v - mean
    sum += d * d
  }
  return sum / values.length
}

function clamp01to100(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, n))
}

function countFilled(assignments: LaneAssignment[]): number {
  let n = 0
  for (const a of assignments) {
    for (const id of a.workerIds) if (id) n += 1
  }
  return n
}

function requiredSlots(lanes: Lane[]): number {
  return lanes.reduce((n, l) => n + l.staffingStandard, 0)
}

/**
 * Fill lanes in the manager-defined catalog order (callers already filter
 * `data.lanes`, so this keeps that sequence instead of re-sorting by intensity).
 */
function orderLanesForAssignment(lanes: Lane[]): Lane[] {
  return [...lanes]
}

function understaffedSlotCount(
  assignments: LaneAssignment[],
  lanes: Lane[],
): number {
  const byLane = new Map(assignments.map((a) => [a.laneId, a]))
  let missing = 0
  for (const lane of lanes) {
    const filled = (byLane.get(lane.id)?.workerIds ?? []).filter(Boolean).length
    missing += Math.max(0, lane.staffingStandard - filled)
  }
  return missing
}

/** Placement pairs for stability Jaccard. */
function placementKeySet(assignments: LaneAssignment[]): Set<string> {
  const s = new Set<string>()
  for (const a of assignments) {
    for (const wid of a.workerIds) {
      if (wid) s.add(`${a.laneId}:${wid}`)
    }
  }
  return s
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  let inter = 0
  for (const x of a) if (b.has(x)) inter += 1
  const union = a.size + b.size - inter
  return union === 0 ? 1 : inter / union
}

export interface EvaluateBoardContext {
  lanes: Lane[]
  workersById: Map<string, Worker>
  profiles: Map<string, WorkerHistoryProfile>
  recoveringIds: Set<string>
  morning: SameDayMorningContext | null
  currentShiftType: ShiftType
  /** Optional greedy snapshot for stability */
  baselineAssignments?: LaneAssignment[]
  weights?: Partial<Record<keyof typeof DEFAULT_BOARD_WEIGHTS, number>>
  objective?: AssignmentObjective
  /** Most recent seating per lane, used to count repeat-the-last-person seats. */
  lastSeatings?: Map<string, LaneLastSeating>
}

/**
 * 0–100. Higher when the people sitting on hard lanes already have more hard-lane history.
 */
function hardLaneExperienceScore(
  placements: { lane: Lane; profile: WorkerHistoryProfile }[],
  profiles: Map<string, WorkerHistoryProfile>,
): number {
  const hardOnes = placements.filter((item) => item.lane.intensity === 'hard')
  if (hardOnes.length === 0) return 100
  const maxHard = Math.max(1, ...[...profiles.values()].map((profile) => profile.hardCount))
  const average =
    hardOnes.reduce((sum, item) => sum + item.profile.hardCount, 0) / hardOnes.length
  return clamp01to100((average / maxHard) * 100)
}

/**
 * Global board objective. HARD CONSTRAINT violations → legal=false, score=-Infinity.
 * Soft components are 0–100 (higher better), then weighted.
 */
export function evaluateBoard(
  assignments: LaneAssignment[],
  ctx: EvaluateBoardContext,
): BoardEvaluation {
  const weights = { ...weightsForObjective(ctx.objective), ...ctx.weights }
  const laneById = new Map(ctx.lanes.map((l) => [l.id, l]))
  const seenWorkers = new Set<string>()

  // --- HARD CONSTRAINTS ---
  for (const a of assignments) {
    const lane = laneById.get(a.laneId)
    if (!lane) {
      return illegalBoardEval(ctx.objective)
    }
    for (const wid of a.workerIds) {
      if (!wid) continue
      if (seenWorkers.has(wid)) return illegalBoardEval(ctx.objective)
      seenWorkers.add(wid)
      const w = ctx.workersById.get(wid)
      if (!w || !isQualified(w, lane)) return illegalBoardEval(ctx.objective)
    }
  }

  if (
    !assignmentsTrainingLegal(
      assignments,
      [...ctx.workersById.values()],
      ctx.lanes,
    )
  ) {
    return illegalBoardEval(ctx.objective)
  }

  const placements: { lane: Lane; workerId: string; profile: WorkerHistoryProfile }[] =
    []
  for (const a of assignments) {
    const lane = laneById.get(a.laneId)!
    for (const wid of a.workerIds) {
      if (!wid) continue
      const profile = ctx.profiles.get(wid)
      if (!profile) continue
      placements.push({ lane, workerId: wid, profile })
    }
  }

  const understaffedSlots = understaffedSlotCount(assignments, ctx.lanes)
  const required = Math.max(1, requiredSlots(ctx.lanes))
  const filled = countFilled(assignments)
  const staffing = clamp01to100((filled / required) * 100)
  const assignmentByLane = new Map(assignments.map((a) => [a.laneId, a]))
  const priorityLanes = orderLanesForAssignment(ctx.lanes)
  const priorityUnderstaffingPenalty = priorityLanes.reduce(
    (penalty, lane, index) => {
      const filledHere = (assignmentByLane.get(lane.id)?.workerIds ?? []).filter(
        Boolean,
      ).length
      const missing = Math.max(0, lane.staffingStandard - filledHere)
      return penalty + missing * (priorityLanes.length - index)
    },
    0,
  )

  let shortReturnCount = 0
  let shortReturnOnHard = 0
  let sameDayLaneRepeatCount = 0
  let nextDayLaneRepeatCount = 0
  let rotationRepeatCount = 0
  let lastOccupantOnHard = 0
  let lastOccupantRepeats = 0
  const countLastOccupant =
    (ctx.objective ?? 'standard') === 'standard' && ctx.lastSeatings != null
  let rotSum = 0
  let recoveryOnHard = 0
  let idleOnHard = 0
  let sameIntensityContinuation = 0
  let handoffMorningMiss = 0
  let handoffScoreSum = 0
  let handoffTierPenalty = 0
  let handoffN = 0
  let nightOnHandoff = 0
  let nightAwayFromHandoff = 0
  let versatilityPenalties = 0
  const loads: number[] = []
  const hardCounts: number[] = []
  const intensityLoads: number[] = []
  const laneByWorker = new Map<string, Lane>()
  const afternoonShift = isAfternoonShift(ctx.currentShiftType)
  const hasHandoffLane = afternoonShift && ctx.lanes.some((l) => l.afternoonHandoff)

  const openLanes = ctx.lanes.filter((l) => {
    const filledHere = (assignmentByLane.get(l.id)?.workerIds ?? []).filter(
      Boolean,
    ).length
    return filledHere < l.staffingStandard
  })

  for (const { lane, workerId, profile } of placements) {
    const rot = rotationScoreFor(profile, lane.id)
    rotSum += rot.rawScore
    if (
      !lane.afternoonHandoff &&
      profile.daysSinceLastVisit.get(lane.id) === 0.5
    ) {
      // Long-shift continuers who stay on their own morning lane are expected;
      // only count same-day hops onto a different lane visited earlier today.
      const stayedOnOwnMorningLane =
        ctx.morning?.lanesByWorker.get(workerId)?.has(lane.id) === true
      if (!stayedOnOwnMorningLane) {
        sameDayLaneRepeatCount += 1
      }
    }
    if (profile.daysSinceLastVisit.get(lane.id) === 1) {
      nextDayLaneRepeatCount += 1
    }
    if (profile.daysSinceLastVisit.has(lane.id)) {
      rotationRepeatCount += 1
    }
    if (isShortReturnToLane(profile, lane.id)) {
      const days = profile.daysSinceLastVisit.get(lane.id)
      // Same-day long-shift continuation on the worker's own morning lane
      // (or intentional medium handoff keep) is expected — not a short return
      // the board comparator should minimize away from intensity / handoff goals.
      const sameDayOwnLane =
        days === 0.5 &&
        ctx.morning?.lanesByWorker.get(workerId)?.has(lane.id) === true
      const handoffKeep =
        days === 0.5 &&
        afternoonShift &&
        lane.afternoonHandoff &&
        afternoonHandoffTier(
          workerId,
          lane.id,
          ctx.morning ?? null,
          profile.afternoonAfterNight,
        ) === 2 &&
        continuationIntensityPenalty(profile, lane.intensity) === 0
      if (!sameDayOwnLane && !handoffKeep) {
        shortReturnCount += 1
        if (lane.intensity === 'hard') shortReturnOnHard += 1
      }
    }
    if (
      countLastOccupant &&
      isLastLaneOccupant(workerId, lane.id, ctx.lastSeatings)
    ) {
      // Intentional morning→afternoon same-lane keep on a handoff seat is not
      // a "repeat" to minimize — unless it freezes hard→hard / easy→easy.
      const handoffKeep =
        afternoonShift &&
        lane.afternoonHandoff &&
        afternoonHandoffTier(
          workerId,
          lane.id,
          ctx.morning ?? null,
          profile.afternoonAfterNight,
        ) === 2 &&
        continuationIntensityPenalty(profile, lane.intensity) === 0
      if (!handoffKeep) {
        lastOccupantRepeats += 1
        if (lane.intensity === 'hard') lastOccupantOnHard += 1
      }
    }

    laneByWorker.set(workerId, lane)

    if (ctx.recoveringIds.has(workerId) && lane.intensity === 'hard') {
      recoveryOnHard += 1
    }
    if (
      lane.intensity === 'hard' &&
      !ctx.recoveringIds.has(workerId) &&
      isIdleForHardLane(profile)
    ) {
      idleOnHard += 1
    }

    if (afternoonShift && continuationIntensityPenalty(profile, lane.intensity) > 0) {
      sameIntensityContinuation += 1
    }

    if (lane.afternoonHandoff && afternoonShift) {
      const tier = afternoonHandoffTier(
        workerId,
        lane.id,
        ctx.morning ?? null,
        profile.afternoonAfterNight,
      )
      // 0 after-night → 100, 1 afternoon-only → 80, morning continuers → 55
      // (same-lane vs other morning is refined by intensity switch, not band score)
      const base = tier === 0 ? 100 : tier === 1 ? 80 : 55
      handoffScoreSum += base
      // Band so morning same-lane (2) and other morning (3) tie at board level;
      // sameIntensityContinuation then prefers hard/easy switches; after that
      // handoffMorningMiss restores same-lane keep when intensity is fine.
      handoffTierPenalty += afternoonHandoffBand(tier)
      if (tier >= 3) handoffMorningMiss += 1
      handoffN += 1
      if (profile.afternoonAfterNight) nightOnHandoff += 1
    } else if (
      hasHandoffLane &&
      profile.afternoonAfterNight &&
      !lane.afternoonHandoff
    ) {
      nightAwayFromHandoff += 1
    }

    const flex = versatility(
      ctx.workersById.get(workerId)!,
      openLanes.length > 0 ? openLanes : ctx.lanes,
    )
    if (
      lane.requiredCertifications.length === 0 &&
      flex >= VERSATILITY_MIN_GAP
    ) {
      versatilityPenalties += 1 // mild: burning a generalist on open lane
    }
  }

  for (const [workerId, profile] of ctx.profiles) {
    const assignedLane = laneByWorker.get(workerId)
    loads.push(
      Math.max(
        LOAD_BALANCE_FLOOR,
        profile.load +
          (assignedLane
            ? placementBalancePoints(
                assignedLane.intensity,
                ctx.currentShiftType,
                profile.continuesFromMorning,
              )
            : 0),
      ),
    )
    hardCounts.push(
      profile.hardCount + (assignedLane?.intensity === 'hard' ? 1 : 0),
    )
    intensityLoads.push(
      profile.hardCount * 3 +
        (assignedLane?.intensity === 'hard'
          ? 3
          : assignedLane?.intensity === 'medium'
            ? 2
            : assignedLane?.intensity === 'easy'
              ? 1
              : 0),
    )
  }

  const n = Math.max(1, placements.length)
  // Soft map raw rotation (may be negative) into 0–100 so D≤1 cases still differ
  const rotation = clamp01to100(
    placements.length === 0
      ? 0
      : (rotSum / n) * 0.5 + 50,
  )

  const loadVar = variance(loads)
  // Typical load values ~ few points; map variance to 0–100 (lower variance better)
  const workload = clamp01to100(100 - Math.min(100, loadVar * 8))

  const recovery =
    ctx.recoveringIds.size === 0
      ? 100
      : clamp01to100(100 - recoveryOnHard * (100 / Math.max(1, ctx.recoveringIds.size)))

  const hardVar = variance(hardCounts)
  const hardBalance = clamp01to100(100 - Math.min(100, hardVar * 12))

  const handoff = handoffN === 0 ? 100 : clamp01to100(handoffScoreSum / handoffN)

  const versatilityScore = clamp01to100(
    100 - (versatilityPenalties / n) * 40,
  )

  const intensityVar = variance(intensityLoads)
  const intensityDist = clamp01to100(100 - Math.min(100, intensityVar * 6))

  let stability = 100
  if (ctx.baselineAssignments) {
    stability = clamp01to100(
      jaccard(
        placementKeySet(assignments),
        placementKeySet(ctx.baselineAssignments),
      ) * 100,
    )
  }

  const components: Record<BoardWeightKey, number> = {
    rotation,
    workload,
    recovery,
    hardBalance:
      ctx.objective === 'hardExperience'
        ? hardLaneExperienceScore(placements, ctx.profiles)
        : hardBalance,
    handoff,
    versatility: versatilityScore,
    intensityDist,
    idleOnHard,
    staffing,
    stability,
  }

  let score = 0
  for (const key of Object.keys(weights) as BoardWeightKey[]) {
    score += components[key] * weights[key]
  }
  // Extra hard pull for missing required slots (beyond staffing component)
  score -= understaffedSlots * 4
  if (ctx.objective !== 'hardExperience') {
    score += idleHardPlacementAdjust(placements, ctx)
  }
  score = clamp01to100(score)

  return {
    legal: true,
    objective: ctx.objective ?? 'standard',
    score,
    components,
    understaffedSlots,
    priorityUnderstaffingPenalty,
    handoffTierPenalty,
    nightOnHandoff,
    nightAwayFromHandoff,
    rotationRepeatCount,
    sameDayLaneRepeatCount,
    nextDayLaneRepeatCount,
    shortReturnCount,
    shortReturnOnHard,
    lastOccupantOnHard,
    lastOccupantRepeats,
    recoveryOnHard,
    idleOnHard,
    sameIntensityContinuation,
    handoffMorningMiss,
    minDaysSince: boardMinDaysSince(assignments, ctx.profiles),
    totalRotation: rotSum,
  }
}

/**
 * Keep the optimizer from pulling a low-load worker off a hard lane
 * just to chase a small rotation gain. Recovery and short-return still win
 * earlier in ranking and in isBoardBetter.
 */
function idleHardPlacementAdjust(
  placements: { lane: Lane; workerId: string; profile: WorkerHistoryProfile }[],
  ctx: EvaluateBoardContext,
): number {
  let delta = 0
  for (const { lane, workerId, profile } of placements) {
    if (lane.intensity !== 'hard') continue
    if (ctx.recoveringIds.has(workerId)) continue
    if (isIdleForHardLane(profile)) delta += 8
    const loads: number[] = []
    for (const [id] of ctx.profiles) {
      const worker = ctx.workersById.get(id)
      if (!worker || !isQualified(worker, lane)) continue
      loads.push(ctx.profiles.get(id)!.load)
    }
    if (loads.length < 2) continue
    const minLoad = Math.min(...loads)
    const maxLoad = Math.max(...loads)
    if (maxLoad - minLoad < IDLE_HARD_LOAD_GAP) continue
    if (profile.load - minLoad < IDLE_HARD_LOAD_GAP) delta += 4
    else if (maxLoad - profile.load < IDLE_HARD_LOAD_GAP) delta -= 4
  }
  return delta
}

function illegalBoardEval(
  objective: AssignmentObjective = 'standard',
): BoardEvaluation {
  const zero = {
    rotation: 0,
    workload: 0,
    recovery: 0,
    hardBalance: 0,
    handoff: 0,
    versatility: 0,
    intensityDist: 0,
    idleOnHard: 0,
    staffing: 0,
    stability: 0,
  }
  return {
    legal: false,
    objective,
    score: Number.NEGATIVE_INFINITY,
    components: zero,
    understaffedSlots: Number.POSITIVE_INFINITY,
    priorityUnderstaffingPenalty: Number.POSITIVE_INFINITY,
    handoffTierPenalty: Number.POSITIVE_INFINITY,
    nightOnHandoff: Number.NEGATIVE_INFINITY,
    nightAwayFromHandoff: Number.POSITIVE_INFINITY,
    rotationRepeatCount: Number.POSITIVE_INFINITY,
    sameDayLaneRepeatCount: Number.POSITIVE_INFINITY,
    nextDayLaneRepeatCount: Number.POSITIVE_INFINITY,
    shortReturnCount: Number.POSITIVE_INFINITY,
    shortReturnOnHard: Number.POSITIVE_INFINITY,
    lastOccupantOnHard: Number.POSITIVE_INFINITY,
    lastOccupantRepeats: Number.POSITIVE_INFINITY,
    recoveryOnHard: Number.POSITIVE_INFINITY,
    idleOnHard: Number.NEGATIVE_INFINITY,
    sameIntensityContinuation: Number.POSITIVE_INFINITY,
    handoffMorningMiss: Number.POSITIVE_INFINITY,
    minDaysSince: 0,
    totalRotation: 0,
  }
}

/**
 * Compare two legal boards using assignment rules only. The weighted quality
 * score is reported after the board is selected and must never influence the
 * assignment decision.
 */
export function isBoardBetter(
  next: BoardEvaluation,
  current: BoardEvaluation,
): boolean {
  if (!next.legal) return false
  if (!current.legal) return next.legal

  // Staffing coverage and priority lanes remain the top-level operational goals.
  if (next.understaffedSlots !== current.understaffedSlots) {
    return next.understaffedSlots < current.understaffedSlots
  }

  if (
    next.priorityUnderstaffingPenalty !== current.priorityUnderstaffingPenalty
  ) {
    return (
      next.priorityUnderstaffingPenalty < current.priorityUnderstaffingPenalty
    )
  }

  // Avoid reseating the last person on a lane before other soft goals.
  if (next.lastOccupantRepeats !== current.lastOccupantRepeats) {
    return next.lastOccupantRepeats < current.lastOccupantRepeats
  }
  if (next.lastOccupantOnHard !== current.lastOccupantOnHard) {
    return next.lastOccupantOnHard < current.lastOccupantOnHard
  }
  // Broader repetition minimization before load / recovery preferences.
  if (next.sameDayLaneRepeatCount !== current.sameDayLaneRepeatCount) {
    return next.sameDayLaneRepeatCount < current.sameDayLaneRepeatCount
  }
  if (next.nextDayLaneRepeatCount !== current.nextDayLaneRepeatCount) {
    return next.nextDayLaneRepeatCount < current.nextDayLaneRepeatCount
  }
  if (next.shortReturnOnHard !== current.shortReturnOnHard) {
    return next.shortReturnOnHard < current.shortReturnOnHard
  }
  if (next.shortReturnCount !== current.shortReturnCount) {
    return next.shortReturnCount < current.shortReturnCount
  }
  if (next.rotationRepeatCount !== current.rotationRepeatCount) {
    return next.rotationRepeatCount < current.rotationRepeatCount
  }
  if (next.recoveryOnHard !== current.recoveryOnHard) {
    return next.recoveryOnHard < current.recoveryOnHard
  }
  // Banded handoff (night / afternoon-only / any morning) before intensity switch.
  if (next.handoffTierPenalty !== current.handoffTierPenalty) {
    return next.handoffTierPenalty < current.handoffTierPenalty
  }
  if (next.nightAwayFromHandoff !== current.nightAwayFromHandoff) {
    return next.nightAwayFromHandoff < current.nightAwayFromHandoff
  }
  if (next.nightOnHandoff !== current.nightOnHandoff) {
    return next.nightOnHandoff > current.nightOnHandoff
  }
  // Morning→afternoon: avoid keeping hard on hard / easy on easy
  // (beats same-lane handoff continuity among morning continuers).
  if (next.sameIntensityContinuation !== current.sameIntensityContinuation) {
    return next.sameIntensityContinuation < current.sameIntensityContinuation
  }
  // After intensity is settled, prefer the morning occupant on the handoff seat.
  if (next.handoffMorningMiss !== current.handoffMorningMiss) {
    return next.handoffMorningMiss < current.handoffMorningMiss
  }

  if (next.idleOnHard !== current.idleOnHard) {
    return next.idleOnHard > current.idleOnHard
  }

  if (Math.abs(next.minDaysSince - current.minDaysSince) > 1e-9) {
    return next.minDaysSince > current.minDaysSince
  }
  if (Math.abs(next.totalRotation - current.totalRotation) > 1e-6) {
    return next.totalRotation > current.totalRotation
  }
  return false
}

/**
 * Count handoff-tier violations on afternoon handoff lanes (only when a
 * same-day morning board exists): a seated worker whose tier is worse than
 * some other qualified present worker that is NOT on this lane.
 * Example: no certified afternoon arrival came, yet the optimizer wants to
 * pull a different morning worker onto the swap seat while the morning
 * occupant sits elsewhere — that move must not be accepted.
 */
export function handoffTierViolationCount(
  assignments: LaneAssignment[],
  lanes: Lane[],
  workersById: Map<string, Worker>,
  morning: SameDayMorningContext | null,
  currentShiftType: ShiftType,
  profiles?: Map<string, WorkerHistoryProfile>,
): number {
  if (!isAfternoonShift(currentShiftType) || !morning?.found) return 0
  const laneById = new Map(lanes.map((l) => [l.id, l]))
  const seatedByLane = new Map<string, Set<string>>()
  for (const a of assignments) {
    const set = seatedByLane.get(a.laneId) ?? new Set<string>()
    for (const wid of a.workerIds) if (wid) set.add(wid)
    seatedByLane.set(a.laneId, set)
  }

  const onHandoff = new Set<string>()
  for (const [laneId, seated] of seatedByLane) {
    if (!laneById.get(laneId)?.afternoonHandoff) continue
    for (const wid of seated) onHandoff.add(wid)
  }

  let violations = 0
  for (const [laneId, seated] of seatedByLane) {
    const lane = laneById.get(laneId)
    if (!lane?.afternoonHandoff || seated.size === 0) continue
    for (const seatedId of seated) {
      const seatedProfile = profiles?.get(seatedId)
      const seatedNight = seatedProfile?.afternoonAfterNight === true
      const seatedTier = afternoonHandoffTier(
        seatedId,
        laneId,
        morning,
        seatedNight,
      )
      const seatedBand = afternoonHandoffBand(seatedTier)
      const seatedIntensity = seatedProfile
        ? continuationIntensityPenalty(seatedProfile, lane.intensity)
        : 0
      for (const [wid, w] of workersById) {
        if (seated.has(wid)) continue
        if (!isQualified(w, lane)) continue
        const challengerProfile = profiles?.get(wid)
        const challengerNight =
          challengerProfile?.afternoonAfterNight === true
        const challengerTier = afternoonHandoffTier(
          wid,
          laneId,
          morning,
          challengerNight,
        )
        const challengerBand = afternoonHandoffBand(challengerTier)
        if (challengerBand < seatedBand) {
          violations += 1
          break
        }
        const challengerIntensity = challengerProfile
          ? continuationIntensityPenalty(challengerProfile, lane.intensity)
          : 0
        // Among morning continuers, a better intensity switch must be allowed
        // to displace same-lane keep on hard/easy (not counted as a violation).
        if (
          challengerBand === seatedBand &&
          challengerIntensity < seatedIntensity
        ) {
          violations += 1
          break
        }
        if (
          challengerBand === seatedBand &&
          challengerIntensity === seatedIntensity &&
          challengerTier < seatedTier
        ) {
          violations += 1
          break
        }
        // Same tier: a night→afternoon arrival sitting off-handoff (or free)
        // should take this seat before a non-night holder.
        if (
          challengerTier === seatedTier &&
          !seatedNight &&
          !onHandoff.has(wid) &&
          challengerNight
        ) {
          violations += 1
          break
        }
      }
    }
  }
  return violations
}

/**
 * Multi-pass local search guided by evaluateBoard (global soft objective).
 * Never accepts illegal boards; keeps bestBoard so quality never regresses.
 * Each pass picks the **best** improving move (fill preferred via staffing-first
 * in isBoardBetter), then continues — stronger than first-improving.
 * Qualification remains a HARD gate before any swap is scored.
 * Moves that add a handoff-tier violation (afternoon swap seat stolen from
 * the morning occupant / a certified arrival) are gated the same way.
 */
export function runMultiPassOptimization(
  input: MultiPassOptimizationInput,
): MultiPassOptimizationResult {
  const maxPasses = input.maxPasses ?? DEFAULT_MAX_OPTIMIZATION_PASSES
  const laneById = new Map(input.lanes.map((l) => [l.id, l]))
  const recoveringIds = input.recoveringIds ?? new Set<string>()
  const morning = input.morning ?? null
  const currentShiftType = input.currentShiftType ?? 'morning'
  const baseline = input.baselineAssignments ?? input.assignments

  const objective = input.objective ?? 'standard'
  const evalCtx: EvaluateBoardContext = {
    lanes: input.lanes,
    workersById: input.workersById,
    profiles: input.profiles,
    recoveringIds,
    morning,
    currentShiftType,
    baselineAssignments: baseline,
    objective,
    weights: input.weights ?? weightsForObjective(objective),
    lastSeatings: input.lastSeatings,
  }

  let assignments = cloneAssignments(input.assignments)
  let unassigned = [...input.unassignedWorkerIds]
  let swapsPerformed = 0
  let passesRun = 0
  let improvingPassesAfterFirst = 0
  let evaluations = 0
  const evalBoard = (asg: LaneAssignment[]): BoardEvaluation => {
    evaluations += 1
    return evaluateBoard(asg, evalCtx)
  }

  // The handoff-tier gate only matters on afternoon boards with handoff lanes.
  const hasHandoffGate =
    isAfternoonShift(currentShiftType) &&
    morning?.found === true &&
    input.lanes.some((l) => l.afternoonHandoff)
  const countViolations = (asg: LaneAssignment[]): number =>
    hasHandoffGate
      ? handoffTierViolationCount(
          asg,
          input.lanes,
          input.workersById,
          morning,
          currentShiftType,
          input.profiles,
        )
      : 0

  let bestAssignments = cloneAssignments(assignments)
  let bestUnassigned = [...unassigned]
  let bestEval = evalBoard(bestAssignments)

  const rememberBest = (evalResult: BoardEvaluation) => {
    if (isBoardBetter(evalResult, bestEval)) {
      bestAssignments = cloneAssignments(assignments)
      bestUnassigned = [...unassigned]
      bestEval = evalResult
    }
  }

  for (let pass = 0; pass < maxPasses; pass++) {
    passesRun = pass + 1
    const curEval = evalBoard(assignments)
    const curViolations = countViolations(assignments)

    type CandidateMove = {
      assignments: LaneAssignment[]
      unassigned: string[]
      evaluation: BoardEvaluation
    }
    const bestHolder: { move: CandidateMove | null } = { move: null }

    const consider = (
      nextAssignments: LaneAssignment[],
      nextUnassigned: string[],
    ) => {
      // Handoff-tier gate: never accept a move that puts a worse-tier worker
      // on an afternoon swap seat while a better-tier qualified worker is out.
      if (countViolations(nextAssignments) > curViolations) return
      const nextEval = evalBoard(nextAssignments)
      if (!isBoardBetter(nextEval, curEval)) return
      const current = bestHolder.move
      if (!current || isBoardBetter(nextEval, current.evaluation)) {
        bestHolder.move = {
          assignments: nextAssignments,
          unassigned: nextUnassigned,
          evaluation: nextEval,
        }
      }
    }

    // --- Fill empty / understaffed slots from unassigned (priority via staffing-first) ---
    for (let i = 0; i < assignments.length; i++) {
      const a = assignments[i]!
      const laneA = laneById.get(a.laneId)
      if (!laneA) continue
      const filled = a.workerIds.filter(Boolean).length
      if (filled >= laneA.staffingStandard) continue

      for (let u = 0; u < unassigned.length; u++) {
        const ubId = unassigned[u]!
        const ub = input.workersById.get(ubId)
        if (!ub || !isQualified(ub, laneA)) continue
        if (
          !placementAllowedForTraining(
            ubId,
            a.laneId,
            assignments,
            input.workersById,
            laneById,
          )
        ) {
          continue
        }

        const next = cloneAssignments(assignments)
        const ids = next[i]!.workerIds.filter(Boolean)
        ids.push(ubId)
        next[i]!.workerIds = ids
        consider(
          next,
          unassigned.filter((_, idx) => idx !== u),
        )
      }
    }

    // --- Swaps: worker ↔ worker, assigned ↔ unassigned ---
    for (let i = 0; i < assignments.length; i++) {
      const a = assignments[i]!
      const laneA = laneById.get(a.laneId)
      if (!laneA) continue

      for (let ai = 0; ai < a.workerIds.length; ai++) {
        const waId = a.workerIds[ai]
        if (!waId) continue
        const wa = input.workersById.get(waId)
        if (!wa) continue

        for (let j = i + 1; j < assignments.length; j++) {
          const b = assignments[j]!
          const laneB = laneById.get(b.laneId)
          if (!laneB) continue

          for (let bi = 0; bi < b.workerIds.length; bi++) {
            const wbId = b.workerIds[bi]
            if (!wbId) continue
            const wb = input.workersById.get(wbId)
            if (!wb) continue
            if (!isQualified(wa, laneB) || !isQualified(wb, laneA)) continue

            const next = cloneAssignments(assignments)
            next[i]!.workerIds[ai] = wbId
            next[j]!.workerIds[bi] = waId
            consider(next, unassigned)
          }
        }

        for (let u = 0; u < unassigned.length; u++) {
          const ubId = unassigned[u]!
          const ub = input.workersById.get(ubId)
          if (!ub || !isQualified(ub, laneA)) continue
          if (
            !placementAllowedForTraining(
              ubId,
              a.laneId,
              assignments,
              input.workersById,
              laneById,
              waId,
            )
          ) {
            continue
          }

          const next = cloneAssignments(assignments)
          next[i]!.workerIds[ai] = ubId
          const nextUnassigned = [...unassigned]
          nextUnassigned[u] = waId
          consider(next, nextUnassigned)
        }
      }
    }

    const bestMove = bestHolder.move
    if (!bestMove) break

    assignments = bestMove.assignments
    unassigned = bestMove.unassigned
    swapsPerformed += 1
    if (pass > 0) improvingPassesAfterFirst += 1
    rememberBest(bestMove.evaluation)
  }

  if (isBoardBetter(bestEval, evalBoard(assignments))) {
    assignments = bestAssignments
    unassigned = bestUnassigned
  }

  const finalEval = evalBoard(assignments)
  return {
    assignments,
    unassignedWorkerIds: unassigned,
    passesRun,
    swapsPerformed,
    improvingPassesAfterFirst,
    totalRotationScore: finalEval.totalRotation,
    totalGlobalScore: finalEval.legal ? finalEval.score : 0,
    evaluations,
  }
}

function fmtLoad(n: number): string {
  return (Math.round(n * 10) / 10).toString()
}

/** Plain-language lane fill priority for managers (not algorithm internals). */
function explainLanePriority(
  lane: Lane,
  orderedLanes: Lane[],
  laneIndex: number,
  presentWorkers: Worker[],
  currentShiftType: ShiftType,
): string {
  const whyEarly: string[] = []
  if (isAfternoonShift(currentShiftType) && lane.afternoonHandoff) {
    whyEarly.push('מיועד להחלפת צהריים')
  }
  if (lane.requiredCertifications.length > 0) {
    whyEarly.push(
      `דורש הסמכה (${lane.requiredCertifications.join(', ')})`,
    )
  } else if (lane.intensity === 'hard') {
    whyEarly.push('עמדה קשה')
  }

  const qualified = presentWorkers.filter((w) => isQualified(w, lane)).length
  const orderHint =
    whyEarly.length > 0
      ? `מולא מוקדם (#${laneIndex + 1}/${orderedLanes.length}) כי ${whyEarly.join(' ו')}`
      : `סדר מילוי #${laneIndex + 1} מתוך ${orderedLanes.length}`

  return `${orderHint} · ${qualified} מוסמכים נוכחים · ${INTENSITY_LABELS[lane.intensity]} · תקן ${lane.staffingStandard}`
}

function handoffTierLabel(tier: number): string {
  if (tier === 0) return 'מגיע אחרי לילה — חובה בעדיפות ראשונה'
  if (tier === 1) return 'מגיע רק לצהריים — עדיפות כמחליף'
  if (tier === 2) return 'המשיך מבוקר באותה עמדה (אין מחליף צהריים/אחרי־לילה)'
  return 'המשיך מבוקר מעמדה אחרת (אין מחליף צהריים)'
}

function daysAgoPhrase(days: number): string {
  if (days === 0.5) return 'מוקדם יותר היום'
  if (days <= 1) return 'לפני יום'
  if (days === 2) return 'לפני יומיים'
  return `לפני ${days} ימים`
}

function personName(workerId: string, roster: Map<string, Worker> | undefined): string {
  return roster?.get(workerId)?.fullName || 'מי ששובץ אז'
}

/** Human-readable “how long since last visit to this lane”. */
function rotationPlainReason(
  rot: RotationScoreResult,
  visitCount: number,
): string {
  const visitsNote =
    visitCount <= 0
      ? `אין ביקורים ב־${ROTATION_LOOKBACK_DAYS} הימים האחרונים`
      : `${visitCount} ביקורים בנתיב ב־${ROTATION_LOOKBACK_DAYS} הימים האחרונים`
  const counted = 'בוקר, צהריים ולילה נספרים, וגם הסבב האחרון במשמרת עם סבבים'
  const scoreNote = `ציון רוטציה ${Math.round(rot.rawScore)} (קנס זמן ${Math.round(rot.timePenalty)}, קנס כמות ביקורים ${Math.round(rot.volumePenalty)})`

  if (rot.daysSince == null) {
    return `${visitsNote} — לא ישב/ה בעמדה הזו בחלון. ${counted}. ${scoreNote}`
  }
  if (rot.daysSince === 0.5) {
    return `${visitsNote}. ${counted}. ביקור אחרון מוקדם יותר היום — חזרה קצרה, ורק אם אין חלופה שממלאת את התקן. ${scoreNote}`
  }
  if (rot.daysSince <= SHORT_RETURN_DAYS) {
    return `${visitsNote}. ${counted}. ביקור אחרון ${daysAgoPhrase(rot.daysSince)} — חזרה קצרה (עד ${SHORT_RETURN_DAYS} ימים), אחרי שניסו מועמדים עם מרווח גדול יותר. ${scoreNote}`
  }
  if (rot.daysSince <= 3) {
    return `${visitsNote}. ${counted}. ביקור אחרון ${daysAgoPhrase(rot.daysSince)} — חזרה יחסית קרובה. ${scoreNote}`
  }
  return `${visitsNote}. ${counted}. ביקור אחרון ${daysAgoPhrase(rot.daysSince)} — מרווח סביר. ${scoreNote}`
}

function lastOccupantReasons(
  worker: Worker,
  lane: Lane,
  seating: LaneLastSeating | undefined,
  roster: Map<string, Worker> | undefined,
): string[] {
  if (!seating) {
    return [
      `נבדק מי ישב אחרון ב«${lane.name}»: אין שיבוץ קודם ב־${LAST_OCCUPANT_WINDOW_DAYS} הימים האחרונים, כולל בוקר, צהריים, לילה וסבבים.`,
    ]
  }
  const names = seating.workerIds.map((id) => personName(id, roster))
  const who =
    names.length === 1
      ? names[0]!
      : `${names.slice(0, -1).join(', ')} ו${names[names.length - 1]}`
  const round = seating.roundLabel ? `, בסבב ${seating.roundLabel}` : ''
  const fact = `נבדק מי ישב אחרון ב«${lane.name}»: ${who}, במשמרת ${SHIFT_TYPE_LABELS[seating.shiftType]} בתאריך ${formatShiftDate(seating.date)}${round} (${daysAgoPhrase(seating.daysSince)}).`
  if (seating.workerIds.includes(worker.id)) {
    return [
      fact,
      `${worker.fullName} הוא האדם האחרון בנתיב הזה. ההתאמה נכשלה, והוא שובץ רק כי לא נשאר מועמד מוסמך אחר שממלא את התקן בלי לשבור כלל קשיח.`,
    ]
  }
  return [
    fact,
    `ההתאמה עברה: ${worker.fullName} אינו האדם האחרון בנתיב, ולכן הועדף על פני מי שחזר לאותו מקום.`,
  ]
}

function buildPlacementReasons(
  worker: Worker,
  lane: Lane,
  ranked: Worker[],
  rank: number,
  profiles: Map<string, WorkerHistoryProfile>,
  otherOpen: Lane[],
  currentShiftType: ShiftType,
  morning: SameDayMorningContext | null,
  poolSize: number,
  lanePriorityNote: string,
  recoveringIds: Set<string>,
  lastSeatings?: Map<string, LaneLastSeating>,
  roster?: Map<string, Worker>,
): string[] {
  const reasons: string[] = []
  const p = profiles.get(worker.id)!
  const intensityHe = INTENSITY_LABELS[lane.intensity]
  const recovering = recoveringIds.has(worker.id)
  const rot = rotationScoreFor(p, lane.id)

  reasons.push(lanePriorityNote)
  reasons.push(
    ...lastOccupantReasons(worker, lane, lastSeatings?.get(lane.id), roster),
  )

  if (poolSize <= 1) {
    reasons.push('היה המועמד היחיד הפנוי והמוסמך לנתיב')
  } else if (lane.requiredCertifications.length > 0) {
    reasons.push(
      `נבחר מבין ${poolSize} מוסמכים להסמכה הנדרשת (${lane.requiredCertifications.join(', ')})`,
    )
  } else {
    reasons.push(`נבחר מבין ${poolSize} מועמדים פנויים לנתיב`)
  }

  if (
    lane.afternoonHandoff &&
    isAfternoonShift(currentShiftType) &&
    morning?.found
  ) {
    const tier = afternoonHandoffTier(
      worker.id,
      lane.id,
      morning,
      p.afternoonAfterNight,
    )
    reasons.push(`החלפת צהריים: ${handoffTierLabel(tier)}`)
  }

  if (recovering || p.afternoonAfterNight) {
    const managerContinuer =
      worker.isManager &&
      morning?.found &&
      morning.morningWorkerIds.has(worker.id) &&
      !p.afternoonAfterNight
    const restLabel = managerContinuer
      ? 'מנהל שממשיך מבוקר לצהריים'
      : 'הגיע אחרי לילה'
    if (lane.afternoonHandoff && p.afternoonAfterNight) {
      reasons.push(
        `${restLabel} — עדיפות לנתיב החלפת צהריים (מנוחה אחרי משמרת לילה)`,
      )
    } else if (lane.intensity === 'hard') {
      reasons.push(
        `${restLabel} (מנוחה בצהריים) — עדיף לא לשבץ לקשה, אבל לא נמצאו מספיק אחרים`,
      )
    } else if (lane.intensity === 'easy') {
      reasons.push(`${restLabel} — עדיפות לעמדה קלה למנוחה`)
    } else {
      const easyLeft = easyStaffingRemaining(otherOpen)
      reasons.push(
        easyLeft > 0
          ? `${restLabel} — נשמר לעמדה קלה אם אפשר; שובץ לבינוני כי לא הייתה חלופה טובה יותר`
          : `${restLabel} — אין עמדה קלה פנויה; בינוני עדיף על קשה`,
      )
    }
  } else if (p.lastShiftType) {
    reasons.push(
      `שיבוץ קודם: משמרת ${SHIFT_TYPE_LABELS[p.lastShiftType]}${
        p.lastWasHard ? ' בעמדה קשה' : ''
      }`,
    )
  }

  reasons.push(rotationPlainReason(rot, p.rotationLaneCounts.get(lane.id) ?? 0))

  // Transparency: better-spaced qualified rival still in the ranked pool below us?
  const betterSpacedLeft = ranked.find((other, i) => {
    if (i <= rank) return false
    const op = profiles.get(other.id)
    if (!op) return false
    return rotationSpacingBetter(op, p, lane.id)
  })
  if (betterSpacedLeft) {
      reasons.push(
      `הייתה חלופה עם מרווח טוב יותר (${betterSpacedLeft.fullName}) — לא נבחרה לנתיב זה בגלל שיקולים קודמים (החלפת צהריים / התאוששות / סדר מילוי / תקן)`,
      )
  } else if (isShortReturnToLane(p, lane.id)) {
      reasons.push(
      `לא נמצאה חלופה מוסמכת פנויה עם מרווח טוב יותר לנתיב זה — מילוי תקן גובר על רוטציה`,
    )
  }

  if (lane.intensity === 'hard') {
    if (isIdleForHardLane(p)) {
      const days =
        p.daysSinceLastDuty == null
          ? `מעל ${LOAD_BALANCE_DAYS}`
          : String(Math.floor(p.daysSinceLastDuty))
      reasons.push(
        `לא עבד ${days} ימים — עדיפות לעמדה קשה אחרי מנוחה של לפחות ${IDLE_HARD_REST_DAYS} ימים`,
      )
    }
    const highestLoad = ranked.reduce((max, w) => {
      return Math.max(max, profiles.get(w.id)?.load ?? 0)
    }, 0)
    if (highestLoad - p.load >= IDLE_HARD_LOAD_GAP) {
      reasons.push(
        `עומס ${fmtLoad(p.load)} ב־${LOAD_BALANCE_DAYS} הימים האחרונים, נמוך משאר הנוכחים — עדיפות לעמדה קשה`,
      )
    }
    reasons.push(
      p.hardCount === 0
        ? 'עדיין לא קיבל עמדות קשות לאחרונה — מתאים לעמדה קשה'
        : `קיבל ${p.hardCount} עמדות קשות ב־${p.shiftsSeen} משמרות אחרונות — נבחר כי עדיין מאוזן יחסית`,
    )
  } else if (lane.intensity === 'easy') {
    reasons.push(
      p.hardCount > 0
        ? `קיבל ${p.hardCount} עמדות קשות לאחרונה — עדיפות לעמדה קלה למנוחה`
        : 'עמדה קלה; העומס ההיסטורי מאפשר שיבוץ כאן',
    )
  } else {
    reasons.push(
      `עמדה ${intensityHe} — לפי איזון עומס מול שאר הנוכחים (עומס כולל ${fmtLoad(p.load)})`,
    )
  }

  const flex = versatility(worker, otherOpen)
  if (otherOpen.length > 0) {
    const rivalFlex = ranked[rank + 1]
      ? versatility(ranked[rank + 1]!, otherOpen)
      : flex
    const va = Math.floor(flex / VERSATILITY_MIN_GAP)
    const vb = Math.floor(rivalFlex / VERSATILITY_MIN_GAP)
    if (va !== vb && flex < rivalFlex) {
      reasons.push(
        `פחות גמיש לנתיבים שנותרו (מוסמך ל־${flex}) — שובץ קודם כדי לשמור מומחים לנתיבים אחרים`,
      )
    }
  }

  const rival = ranked[rank + 1]
  if (rival) {
    const rp = profiles.get(rival.id)!
    const diffs: string[] = []
    if (
      lane.afternoonHandoff &&
      isAfternoonShift(currentShiftType) &&
      morning?.found
    ) {
      const ta = afternoonHandoffTier(
        worker.id,
        lane.id,
        morning,
        p.afternoonAfterNight,
      )
      const tb = afternoonHandoffTier(
        rival.id,
        lane.id,
        morning,
        rp.afternoonAfterNight,
      )
      if (ta !== tb) {
        diffs.push(`מתאים יותר להחלפת צהריים מ${rival.fullName}`)
      }
    }
    if (
      isAfternoonShift(currentShiftType) &&
      continuationIntensityPenalty(p, lane.intensity) <
        continuationIntensityPenalty(rp, lane.intensity)
    ) {
      diffs.push(
        `מעבר עצימות מבוקר (לא נשאר על ${INTENSITY_LABELS[p.morningIntensity ?? lane.intensity]}) לפני ${rival.fullName}`,
      )
    }
    const aRec = recoveringIds.has(worker.id)
    const bRec = recoveringIds.has(rival.id)
    if (aRec !== bRec) {
      if (lane.intensity === 'easy' && aRec) {
        diffs.push(`זקוק יותר למנוחה אחרי לילה מ${rival.fullName}`)
      } else if (lane.intensity === 'hard' && !aRec) {
        diffs.push(`${rival.fullName} נשמר למנוחה אחרי לילה`)
      } else if (lane.intensity !== 'easy' && !aRec && bRec) {
        diffs.push(`${rival.fullName} נשמר למנוחה אחרי לילה`)
      }
    }
    if (
      lane.intensity === 'hard' &&
      isIdleForHardLane(p) &&
      !isIdleForHardLane(rp)
    ) {
      diffs.push(
        `נח יותר זמן מ${rival.fullName} (לפחות ${IDLE_HARD_REST_DAYS} ימים בלי שיבוץ)`,
      )
    }
    if (
      lane.intensity === 'hard' &&
      rp.load - p.load >= IDLE_HARD_LOAD_GAP
    ) {
      diffs.push(
        `עומס נמוך יותר (${fmtLoad(p.load)} מול ${fmtLoad(rp.load)} של ${rival.fullName})`,
      )
    }
    const rivalVisits = rp.rotationLaneCounts.get(lane.id) ?? 0
    const chosenVisits = p.rotationLaneCounts.get(lane.id) ?? 0
    const rivalDays = rp.daysSinceLastVisit.get(lane.id)
    const chosenDays = p.daysSinceLastVisit.get(lane.id)
    const dayText = (days: number | undefined) =>
      days == null ? 'לא ישב/ה בנתיב בחלון' : daysAgoPhrase(days)
    diffs.push(
      `מספרים מול ${rival.fullName}: מרווח ${dayText(chosenDays)} מול ${dayText(rivalDays)}, ביקורים ${chosenVisits} מול ${rivalVisits}, עומס ${fmtLoad(p.load)} מול ${fmtLoad(rp.load)}, עמדות קשות ${p.hardCount} מול ${rp.hardCount}`,
    )
    if (
      isLastLaneOccupant(rival.id, lane.id, lastSeatings) &&
      !isLastLaneOccupant(worker.id, lane.id, lastSeatings)
    ) {
      diffs.push(
        `${rival.fullName} ישב/ה אחרון בנתיב הזה, ולכן לא חזר/ה כל עוד יש מועמד אחר`,
      )
    }
    const rs = rotationScoreFor(rp, lane.id)
    if (rotationBucket(rot.rawScore) !== rotationBucket(rs.rawScore)) {
      if (rot.rawScore > rs.rawScore) {
          diffs.push(
          rot.daysSince == null
            ? `רחוק יותר מהעמדה הזו מ${rival.fullName} (שלא היה בה / היה בה לאחרונה יותר)`
            : `רחוק יותר מהעמדה הזו מ${rival.fullName}`,
        )
      } else {
        diffs.push(`נבחר למרות ש${rival.fullName} רחוק יותר מהעמדה — בגלל שיקולים אחרים בלוח`)
      }
    }
    const va = Math.floor(versatility(worker, otherOpen) / VERSATILITY_MIN_GAP)
    const vb = Math.floor(versatility(rival, otherOpen) / VERSATILITY_MIN_GAP)
    if (va !== vb && flex < versatility(rival, otherOpen)) {
      diffs.push(
        `${rival.fullName} נשמר לנתיבים אחרים (גמיש יותר)`,
      )
    }
    if (diffs.length > 0) {
      reasons.push(`למה לא ${rival.fullName}: ${diffs.join('; ')}`)
    }
  }

  return reasons
}

/**
 * Rebuild placement explanations from the FINAL board (after optimization).
 * Ranks against all qualified present workers (preference order), not the tiny
 * free-at-end pool — avoids misleading "מועמד יחיד" when the board is full.
 */
function buildFinalBoardExplanations(
  orderedLanes: Lane[],
  finalAssignments: LaneAssignment[],
  presentWorkers: Worker[],
  profiles: Map<string, WorkerHistoryProfile>,
  recoveringIds: Set<string>,
  morning: SameDayMorningContext | null,
  currentShiftType: ShiftType,
  greedyAssignments: LaneAssignment[],
  objective: AssignmentObjective = 'standard',
  lastSeatings?: Map<string, LaneLastSeating>,
  roster?: Map<string, Worker>,
  decisionSourceKnown = true,
): PlacementExplanation[] {
  const explanations: PlacementExplanation[] = []
  const remainingAfter = new Set(orderedLanes.map((l) => l.id))
  const greedyByLane = new Map(
    greedyAssignments.map((a) => [a.laneId, new Set(a.workerIds.filter(Boolean))]),
  )

  for (let laneIndex = 0; laneIndex < orderedLanes.length; laneIndex++) {
    const lane = orderedLanes[laneIndex]!
    remainingAfter.delete(lane.id)
    const otherOpen = orderedLanes.filter((l) => remainingAfter.has(l.id))
    const assignment = finalAssignments.find((a) => a.laneId === lane.id)
    if (!assignment) continue

    const allQualified = presentWorkers.filter((w) => isQualified(w, lane))
    const ranked = sortCandidatesForLane(allQualified, {
      lane,
      profiles,
      otherOpen,
      currentShiftType,
      morning,
      recoveringIds,
      objective,
      lastSeatings,
    })

    const lanePriorityNote = explainLanePriority(
      lane,
      orderedLanes,
      laneIndex,
      presentWorkers,
      currentShiftType,
    )
    const greedySet = greedyByLane.get(lane.id) ?? new Set<string>()
    const seatedOnLane = assignment.workerIds.filter(Boolean).length
    let laneSummaryAttached = false

    for (const workerId of assignment.workerIds) {
      if (!workerId) continue
      const worker = presentWorkers.find((w) => w.id === workerId)
      if (!worker) continue
      const rank = Math.max(0, ranked.findIndex((w) => w.id === workerId))
      const reasons = buildPlacementReasons(
        worker,
        lane,
        ranked,
        rank,
        profiles,
        otherOpen,
        currentShiftType,
        morning,
        allQualified.length,
        lanePriorityNote,
        recoveringIds,
        lastSeatings,
        roster,
      )
      if (!greedySet.has(workerId)) {
        reasons.push(
          'הועבר לכאן בסיבוב שיפור של הלוח (החלפה בין עמדות לאיזון טוב יותר)',
        )
      }
      const candidateRanking = ranked.map((candidate, candidateRank) => {
        const profile = profiles.get(candidate.id)!
        const rotation = rotationScoreFor(profile, lane.id)
        return {
          workerId: candidate.id,
          rank: candidateRank + 1,
          rotationScore: Math.round(rotation.rawScore),
          laneVisits: profile.rotationLaneCounts.get(lane.id) ?? 0,
          daysSinceLastVisit: rotation.daysSince,
          recentLoad: profile.load,
          hardPlacements: profile.hardCount,
          shiftsSeen: profile.shiftsSeen,
          needsRecovery: recoveringIds.has(candidate.id),
          wasLastLaneOccupant: isLastLaneOccupant(candidate.id, lane.id, lastSeatings),
        }
      })
      const decision = decisionSourceKnown
        ? !greedySet.has(workerId)
          ? 'איזון הלוח הכריע: האלגוריתם העביר את העובד לכאן בסיבוב שיפור כדי לשפר את האיזון הכולל.'
          : rank === 0
            ? 'העובד דורג ראשון בסדר ההעדפה המקומי לעמדה הזו.'
            : 'סדר מילוי הנתיבים והזמינות בפועל הכריעו: העובד שובץ כשהגיע תור העמדה; מועמדים שדורגו לפניו כבר שובצו או לא היו פנויים.'
        : undefined
      const laneSummary =
        !laneSummaryAttached && reasons.length > 0
          ? buildLaneSummaryText(lane, seatedOnLane, reasons, decision)
          : undefined
      if (laneSummary) laneSummaryAttached = true
      explanations.push({
        laneId: lane.id,
        workerId,
        reasons,
        ...(laneSummary ? { laneSummary } : {}),
        decision,
        candidateRanking,
      })
    }
  }

  return explanations
}

/**
 * Pass 1 — greedy fill by lane priority, with progressive constraint relaxation:
 * 1) soft 28-day rotation threshold
 * 2) night-recovery preference on medium/easy
 * 3) qualification hard-fail warning
 */
function greedyAssignPass(
  orderedLanes: Lane[],
  presentWorkers: Worker[],
  available: Set<string>,
  workerById: Map<string, Worker>,
  profiles: Map<string, WorkerHistoryProfile>,
  recoveringIds: Set<string>,
  morningCtx: SameDayMorningContext | null,
  currentShiftType: ShiftType,
  warnings: string[],
  /** Base seed string; each lane derives its own RNG (tie-break only). */
  tieBreakSeedBase: string,
  objective: AssignmentObjective = 'standard',
  lastSeatings?: Map<string, LaneLastSeating>,
  roster?: Map<string, Worker>,
): {
  assignments: LaneAssignment[]
  understaffedLaneIds: string[]
  explanations: PlacementExplanation[]
  poolSizes: Map<string, number>
  rankedByLane: Map<string, Worker[]>
} {
  const assignments: LaneAssignment[] = []
  const understaffedLaneIds: string[] = []
  const explanations: PlacementExplanation[] = []
  const poolSizes = new Map<string, number>()
  const rankedByLane = new Map<string, Worker[]>()
  const remainingLaneIds = new Set(orderedLanes.map((l) => l.id))

  for (let laneIndex = 0; laneIndex < orderedLanes.length; laneIndex++) {
    const lane = orderedLanes[laneIndex]!
    remainingLaneIds.delete(lane.id)
    const otherOpen = orderedLanes.filter((l) => remainingLaneIds.has(l.id))
    const lanePriorityNote = explainLanePriority(
      lane,
      orderedLanes,
      laneIndex,
      presentWorkers,
      currentShiftType,
    )

    const qualified = [...available]
      .map((id) => workerById.get(id)!)
      .filter((w) => isQualified(w, lane))

    if (qualified.length === 0) {
      assignments.push({ laneId: lane.id, workerIds: [] })
      understaffedLaneIds.push(lane.id)
      warnings.push(
        `אין עובדים מוסמכים לנתיב "${lane.name}" — מגבלת הסמכות מונעת מילוי נתיב חובה`,
      )
      poolSizes.set(lane.id, 0)
      rankedByLane.set(lane.id, [])
      continue
    }

    let relaxNightRecovery = false
    let pool = qualified

    /**
     * Afternoon handoff lane: split the pool by handoff band BEFORE soft filters.
     * 0 after-night → 1 afternoon-only → morning continuers (intensity switch
     * before same-lane keep on hard/easy).
     */
    let handoffFallback = false
    const morning = morningCtx && morningCtx.found ? morningCtx : null
    if (
      lane.afternoonHandoff &&
      isAfternoonShift(currentShiftType) &&
      morning
    ) {
      const tierOf = (w: Worker) =>
        afternoonHandoffTier(
          w.id,
          lane.id,
          morning,
          profiles.get(w.id)?.afternoonAfterNight === true,
        )
      const byTier = [0, 1, 2, 3].map((tier) =>
        pool.filter((w) => tierOf(w) === tier),
      )
      const chosen: Worker[] = []
      let usedMorning = false
      if (chosen.length < lane.staffingStandard && (byTier[0]?.length ?? 0) > 0) {
        chosen.push(...(byTier[0] ?? []))
      }
      if (chosen.length < lane.staffingStandard && (byTier[1]?.length ?? 0) > 0) {
        chosen.push(...(byTier[1] ?? []))
      }
      if (chosen.length < lane.staffingStandard) {
        const morningMerged = [...(byTier[2] ?? []), ...(byTier[3] ?? [])].sort(
          (a, b) => {
            const ca = continuationIntensityPenalty(
              profiles.get(a.id)!,
              lane.intensity,
            )
            const cb = continuationIntensityPenalty(
              profiles.get(b.id)!,
              lane.intensity,
            )
            if (ca !== cb) return ca - cb
            return tierOf(a) - tierOf(b)
          },
        )
        if (morningMerged.length > 0) {
          chosen.push(...morningMerged)
          usedMorning = true
        }
      }
      if (usedMorning) {
        pool = chosen
        handoffFallback = true
      } else {
        pool = chosen.length > 0 ? chosen : pool
      }
    }

    // Prefer rested workers off hard lanes when possible.
    if (
      !handoffFallback &&
      lane.intensity === 'hard' &&
      recoveringIds.size > 0
    ) {
      const rested = pool.filter((w) => !recoveringIds.has(w.id))
      if (rested.length >= lane.staffingStandard) {
        pool = rested
      }
    }

    // The rotation soft-floor must not drop the morning occupant
    // (D = 0.5 is a "short return" by design) while the handoff fallback is
    // active — the occupant has to stay available for ranking.
    const rotationPool = handoffFallback
      ? null
      : applyRotationScorePool(
          pool,
          lane,
          profiles,
          lane.staffingStandard,
          lastSeatings,
        )
    if (rotationPool) pool = rotationPool.pool
    // Never fully disable rotation ranking — partial soft-floor keeps rawScore order.
    if (rotationPool?.avoidedLastOccupant) {
      warnings.push(
        `נתיב "${lane.name}" — הועדפו מועמדים שאינם מי שישב אחרון בעמדה (נמנעה חזרה של האחרון)`,
      )
    }
    if (rotationPool?.avoidedShortReturn) {
      warnings.push(
        `נתיב "${lane.name}" — הועדפו מועמדים עם מרווח מעל ${SHORT_RETURN_DAYS} ימים מהעמדה (נמנעה חזרה קצרה)`,
      )
    }
    if (rotationPool?.relaxedShortReturn) {
      warnings.push(
        `נתיב "${lane.name}" — מילוי תקן גובר על רוטציה: לא היו מספיק מוסמכים עם מרווח טוב; הורחב גם למי שחזרו לאחרונה`,
      )
    }
    if (rotationPool?.partialFill) {
      warnings.push(
        `נתיב "${lane.name}" — הורחב מאגר המועמדים כי לא היו מספיק עם מרווח טוב מהעמדה`,
      )
    } else if (rotationPool) {
      const aboveCount = pool.filter(
        (w) =>
          rotationScoreFor(profiles.get(w.id)!, lane.id).score >=
          ROTATION_SOFT_THRESHOLD,
      ).length
      if (aboveCount < lane.staffingStandard && pool.length >= lane.staffingStandard) {
        warnings.push(
          `נתיב "${lane.name}" — הורחב מאגר הרוטציה (אין מספיק מועמדים מעל הסף); הדירוג עדיין לפי רוטציה`,
        )
      }
    }

    if (
      !handoffFallback &&
      lane.intensity === 'easy' &&
      isAfternoonShift(currentShiftType)
    ) {
      const nightFirst = pool.filter((w) => recoveringIds.has(w.id))
      if (nightFirst.length >= lane.staffingStandard) {
        pool = nightFirst
      }
    }

    // Relax night-recovery preference for medium/easy when still short
    if (
      !handoffFallback &&
      pool.length < lane.staffingStandard &&
      lane.intensity !== 'hard' &&
      recoveringIds.size > 0
    ) {
      relaxNightRecovery = true
      pool = qualified
      warnings.push(
        `נתיב "${lane.name}" — הורחבה העדפת התאוששות מלילה לנתיב ${INTENSITY_LABELS[lane.intensity]}`,
      )
    }

    // Per-lane derived seed — independent of Math.random; ranking rules unchanged
    const laneRng = createSeededRng(
      hashStringToSeed(`${tieBreakSeedBase}|${lane.id}`),
    )

    const sortOpts: SortCandidatesOptions = {
        lane,
        profiles,
        otherOpen,
        currentShiftType,
      morning: morningCtx,
        recoveringIds,
      relaxRotation: false,
      relaxNightRecovery,
      rng: laneRng,
      objective,
      lastSeatings,
    }

    pool = filterAutoAssignPool(pool, lane, [], workerById)

    const ranked = sortCandidatesForLane(pool, sortOpts)
    const needed = lane.staffingStandard
    const pickedWorkers = pickLaneWorkersWithTraining(
      ranked,
      needed,
      [],
      lane,
      workerById,
    )
    const picked = pickedWorkers.map((w) => w.id)

    for (const id of picked) available.delete(id)

    assignments.push({ laneId: lane.id, workerIds: picked })
    poolSizes.set(lane.id, qualified.length)
    rankedByLane.set(lane.id, ranked)

    let laneSummaryAttached = false
    pickedWorkers.forEach((worker, rank) => {
      const reasons = buildPlacementReasons(
        worker,
        lane,
        ranked,
        rank,
        profiles,
        otherOpen,
        currentShiftType,
        morningCtx,
        qualified.length,
        lanePriorityNote,
        recoveringIds,
        lastSeatings,
        roster,
      )
      const laneSummary =
        !laneSummaryAttached
          ? buildLaneSummaryText(lane, pickedWorkers.length, reasons)
          : undefined
      if (laneSummary) laneSummaryAttached = true
      explanations.push({
        laneId: lane.id,
        workerId: worker.id,
        reasons,
        ...(laneSummary ? { laneSummary } : {}),
      })
    })

    if (lane.intensity === 'hard') {
      for (const id of picked) {
        const name = workerById.get(id)?.fullName ?? id
        if (recoveringIds.has(id)) {
          warnings.push(
            `אחרי לילה → קשה בצהריים: "${name}" שובץ בנתיב "${lane.name}" (אין מספיק מועמדים אחרים)`,
          )
        }
      }
    }

      for (const id of picked) {
        const prof = profiles.get(id)
      const D = prof?.daysSinceLastVisit.get(lane.id)
      if (D == null || D > 1) continue
        const name = workerById.get(id)?.fullName ?? id
      const when = D === 0.5 ? 'מוקדם יותר היום' : 'אתמול'
        warnings.push(
        `חזרה קצרה לעמדה: "${name}" שובץ שוב ב"${lane.name}" אחרי שהיה שם ${when} (אין מועמד אחר פנוי / אחרי הרפיה)`,
        )
    }

    if (
      lane.afternoonHandoff &&
      isAfternoonShift(currentShiftType) &&
      morningCtx?.found
    ) {
      for (const id of picked) {
        if (profiles.get(id)?.afternoonAfterNight) continue
        const tier = afternoonHandoffTier(
          id,
          lane.id,
          morningCtx,
          false,
        )
        if (tier === 2) {
          warnings.push(
            `נתיב "${lane.name}" — ממשיך מבוקר (היה שם בבוקר); לא נמצא אחרי־לילה או מחליף צהריים`,
          )
        } else if (tier === 3) {
          warnings.push(
            `נתיב "${lane.name}" — מולא ע״י ממשיך משמרת ארוכה אחר (אין מחליף צהריים / איש הבוקר לא ממשיך)`,
          )
        }
      }
    }

    if (picked.length < needed) {
      understaffedLaneIds.push(lane.id)
      warnings.push(
        `נתיב "${lane.name}" דורש ${needed} בודקים מוסמכים, שובצו ${picked.length}`,
      )
    }
  }

  return {
    assignments,
    understaffedLaneIds,
    explanations,
    poolSizes,
    rankedByLane,
  }
}

interface AssignmentFlowEdge {
  to: number
  reverseIndex: number
  capacity: number
  cost: number
}

/**
 * Finds a maximum-coverage assignment, then minimizes handoff-tier breaks,
 * hard-lane recovery conflicts, recent lane repeats, and finally preferences.
 */
function assignWorkersGlobally(
  lanes: Lane[],
  workers: Worker[],
  profiles: Map<string, WorkerHistoryProfile>,
  recoveringIds: Set<string>,
  morning: SameDayMorningContext | null,
  currentShiftType: ShiftType,
  objective: AssignmentObjective,
  lastSeatings: Map<string, LaneLastSeating>,
  seed: string,
): LaneAssignment[] {
  const slots = lanes.reduce((total, lane) => total + lane.staffingStandard, 0)
  const source = 0
  const workerStart = 1
  const laneStart = workerStart + workers.length
  const dummyStart = laneStart + lanes.length
  const sink = dummyStart + slots
  const graph: AssignmentFlowEdge[][] = Array.from(
    { length: sink + 1 },
    () => [],
  )
  const assignmentEdges: {
    edge: AssignmentFlowEdge
    workerId: string
    laneIndex: number
  }[] = []

  const addEdge = (from: number, to: number, capacity: number, cost: number) => {
    const forward: AssignmentFlowEdge = {
      to,
      reverseIndex: graph[to]!.length,
      capacity,
      cost,
    }
    const reverse: AssignmentFlowEdge = {
      to: from,
      reverseIndex: graph[from]!.length,
      capacity: 0,
      cost: -cost,
    }
    graph[from]!.push(forward)
    graph[to]!.push(reverse)
    return forward
  }

  const tieCostLimit = Math.max(1, slots * Math.max(1, workers.length))
  const repeatPenalty = tieCostLimit + 1
  /** Strong soft push: do not reseat whoever sat this lane last. */
  const lastOccupantPenalty = repeatPenalty * (slots + 1)
  const recoveryPenalty = lastOccupantPenalty * (slots + 1)
  const handoffPenalty = recoveryPenalty * (slots + 1)
  /** Pull night→afternoon people onto handoff before easy/rest seats. */
  const nightHandoffPrefer = Math.floor(recoveryPenalty / 2)
  const maxWorkerCost =
    2 * handoffPenalty +
    recoveryPenalty +
    lastOccupantPenalty +
    nightHandoffPrefer +
    repeatPenalty +
    workers.length
  const lanePriorityUnit = slots * maxWorkerCost + 1
  const dummyPenalty =
    slots *
      (maxWorkerCost + (lanes.length + 1) * lanePriorityUnit) +
    1
  const rng = createSeededRng(hashStringToSeed(seed))
  const workerOrder = shuffle(workers, rng)
  const workerNodeById = new Map<string, number>()
  const afternoonShift = isAfternoonShift(currentShiftType)
  const hasHandoffLane =
    afternoonShift && lanes.some((lane) => lane.afternoonHandoff)

  workerOrder.forEach((worker, index) => {
    const node = workerStart + index
    workerNodeById.set(worker.id, node)
    addEdge(source, node, 1, 0)
  })

  for (let index = 0; index < slots; index++) {
    const node = dummyStart + index
    addEdge(source, node, 1, 0)
    lanes.forEach((_, laneIndex) => {
      const vacancyPriority = lanes.length - laneIndex
      addEdge(
        node,
        laneStart + laneIndex,
        1,
        dummyPenalty + vacancyPriority * lanePriorityUnit,
      )
    })
  }

  lanes.forEach((lane, laneIndex) => {
    addEdge(laneStart + laneIndex, sink, lane.staffingStandard, 0)
    const qualified = workers.filter((worker) => isQualified(worker, lane))
    const ranked = sortCandidatesForLane(qualified, {
      lane,
      profiles,
      otherOpen: lanes.filter((other) => other.id !== lane.id),
      currentShiftType,
      morning,
      recoveringIds,
      lastSeatings,
      objective,
      rng,
    })
    const rankById = new Map(ranked.map((worker, rank) => [worker.id, rank]))

    for (const worker of workerOrder) {
      const rank = rankById.get(worker.id)
      if (rank == null) continue
      const profile = profiles.get(worker.id)
      if (!profile) continue
      const night = profile.afternoonAfterNight
      const tier =
        lane.afternoonHandoff && afternoonShift
          ? afternoonHandoffTier(worker.id, lane.id, morning, night)
          : 0
      const handoffBand = afternoonHandoffBand(tier)
      // Same-lane vs other morning inside the morning band. Must stay larger
      // than last-occupant + recent-visit costs so medium handoff continuity
      // still holds, yet smaller than a full intensity-switch cost (below).
      const morningLaneRefine =
        lane.afternoonHandoff && afternoonShift && tier >= 2
          ? (tier - 2) * Math.floor(handoffPenalty / 2)
          : 0
      const nightAwayCost =
        hasHandoffLane &&
        night &&
        !lane.afternoonHandoff &&
        lanes.some(
          (other) =>
            other.afternoonHandoff && isQualified(worker, other),
        )
          ? nightHandoffPrefer
          : 0
      const lastOccupantCost = isLastLaneOccupant(
        worker.id,
        lane.id,
        lastSeatings,
      )
        ? lastOccupantPenalty
        : 0
      const recentReturnCost = isShortReturnToLane(profile, lane.id)
        ? Math.floor(repeatPenalty / 2)
        : 0
      // Intensity switch (hard↛hard / easy↛easy) must beat same-lane refine.
      const intensitySwitchCost = afternoonShift
        ? continuationIntensityPenalty(profile, lane.intensity) *
          Math.max(4, handoffPenalty)
        : 0
      const cost =
        handoffBand * handoffPenalty +
        morningLaneRefine +
        (lane.intensity === 'hard' && recoveringIds.has(worker.id)
          ? recoveryPenalty
          : 0) +
        nightAwayCost +
        lastOccupantCost +
        (profile.daysSinceLastVisit.has(lane.id) ? repeatPenalty : 0) +
        recentReturnCost +
        intensitySwitchCost +
        rank
      const edge = addEdge(
        workerNodeById.get(worker.id)!,
        laneStart + laneIndex,
        1,
        cost,
      )
      assignmentEdges.push({ edge, workerId: worker.id, laneIndex })
    }
  })

  let assignedSlots = 0
  while (assignedSlots < slots) {
    const distances = Array(graph.length).fill(Number.POSITIVE_INFINITY) as number[]
    const previousNode = Array(graph.length).fill(-1) as number[]
    const previousEdge = Array(graph.length).fill(-1) as number[]
    const inQueue = Array(graph.length).fill(false) as boolean[]
    const queue = [source]
    distances[source] = 0
    inQueue[source] = true

    for (let cursor = 0; cursor < queue.length; cursor++) {
      const from = queue[cursor]!
      inQueue[from] = false
      for (let edgeIndex = 0; edgeIndex < graph[from]!.length; edgeIndex++) {
        const edge = graph[from]![edgeIndex]!
        if (edge.capacity <= 0) continue
        const nextDistance = distances[from]! + edge.cost
        if (nextDistance >= distances[edge.to]!) continue
        distances[edge.to] = nextDistance
        previousNode[edge.to] = from
        previousEdge[edge.to] = edgeIndex
        if (!inQueue[edge.to]) {
          queue.push(edge.to)
          inQueue[edge.to] = true
        }
      }
    }

    if (!Number.isFinite(distances[sink])) break
    for (let node = sink; node !== source; node = previousNode[node]!) {
      const from = previousNode[node]!
      const edge = graph[from]![previousEdge[node]!]!
      edge.capacity -= 1
      graph[node]![edge.reverseIndex]!.capacity += 1
    }
    assignedSlots += 1
  }

  const assignments = lanes.map((lane) => ({
    laneId: lane.id,
    workerIds: [] as string[],
  }))
  for (const { edge, workerId, laneIndex } of assignmentEdges) {
    if (edge.capacity === 0) assignments[laneIndex]!.workerIds.push(workerId)
  }
  return assignments
}

/**
 * Explain a board that was already saved, without assigning anyone again.
 * History of the same date is ignored, so the shift does not explain itself.
 */
export function explainSavedBoard(input: {
  assignments: LaneAssignment[]
  activeLanes: Lane[]
  presentWorkers: Worker[]
  history: ShiftSchedule[]
  allLanes: Lane[]
  date: string
  shiftType: ShiftType
}): PlacementExplanation[] {
  const {
    assignments,
    activeLanes,
    presentWorkers,
    history,
    allLanes,
    date,
    shiftType,
  } = input
  if (activeLanes.length === 0 || presentWorkers.length === 0) return []

  const lookbackDays = Math.max(DEFAULT_LOOKBACK_DAYS, ROTATION_LOOKBACK_DAYS)
  const morning = isAfternoonShift(shiftType)
    ? buildSameDayMorningContext(history, date)
    : null
  const profiles = new Map<string, WorkerHistoryProfile>()
  for (const worker of presentWorkers) {
    profiles.set(
      worker.id,
      buildWorkerProfile(
        worker.id,
        history,
        allLanes,
        shiftType,
        date,
        lookbackDays,
      ),
    )
  }

  const recoveringIds = new Set<string>()
  if (isAfternoonShift(shiftType)) {
    for (const worker of presentWorkers) {
      if (needsAfternoonNightRecovery(worker.id, history, date, shiftType)) {
        recoveringIds.add(worker.id)
        continue
      }
      if (
        worker.isManager &&
        morning?.found &&
        morning.morningWorkerIds.has(worker.id)
      ) {
        recoveringIds.add(worker.id)
      }
    }
  }

  const orderedLanes = orderLanesForAssignment(activeLanes)

  const roster = new Map(presentWorkers.map((worker) => [worker.id, worker]))
  const lastSeatings = buildLaneLastSeatings(
    history,
    date,
    shiftType,
    lookbackDays,
  )

  return buildFinalBoardExplanations(
    orderedLanes,
    assignments,
    presentWorkers,
    profiles,
    recoveringIds,
    morning,
    shiftType,
    assignments,
    'standard',
    lastSeatings,
    roster,
    false,
  )
}

function runAssignmentAlgorithmInternal(
  activeLanes: Lane[],
  presentWorkers: Worker[],
  history: ShiftSchedule[],
  allLanes: Lane[],
  ctx?: AssignmentContext,
  includeGreedyBaseline = true,
): AssignmentResult {
  const warnings: string[] = []

  // --- Edge cases ---
  if (activeLanes.length === 0) {
    return {
      assignments: [],
      unassignedWorkerIds: presentWorkers.map((w) => w.id),
      understaffedLaneIds: [],
      warnings: ['אין עמדות פעילות לשיבוץ'],
      explanations: [],
    }
  }
  if (presentWorkers.length === 0) {
    return {
      assignments: activeLanes.map((l) => ({ laneId: l.id, workerIds: [] })),
      unassignedWorkerIds: [],
      understaffedLaneIds: activeLanes.map((l) => l.id),
      warnings: ['אין עובדים נוכחים לשיבוץ'],
      explanations: [],
    }
  }

  const workerById = new Map(presentWorkers.map((w) => [w.id, w]))

  const manualPlacements = ctx?.manualPlacements ?? []
  const workersForAutoAssign = filterManuallyPlacedFromPool(
    presentWorkers,
    manualPlacements,
  )

  const currentDate = ctx?.date ?? '9999-12-31'
  const currentShiftType = ctx?.shiftType ?? 'morning'
  const lookbackDays = Math.max(
    ctx?.lookbackDays ?? DEFAULT_LOOKBACK_DAYS,
    ROTATION_LOOKBACK_DAYS,
  )
  const maxPasses =
    ctx?.maxOptimizationPasses ?? DEFAULT_MAX_OPTIMIZATION_PASSES

  const objective = ctx?.objective ?? 'standard'
  const tieBreakSeedBase = String(
    ctx?.rngSeed ??
      (objective === 'standard'
        ? `${currentDate}|${currentShiftType}`
        : `${currentDate}|${currentShiftType}|${objective}`),
  )

  const morningCtx = isAfternoonShift(currentShiftType)
    ? buildSameDayMorningContext(history, currentDate)
    : null

  if (
    isAfternoonShift(currentShiftType) &&
    activeLanes.some((l) => l.afternoonHandoff) &&
    !morningCtx?.found
  ) {
    const handoffNames = activeLanes
      .filter((l) => l.afternoonHandoff)
      .map((l) => l.name)
      .join(', ')
    warnings.push(
      `אין שיבוץ בוקר שמור להיום — כללי החלפת צהריים (${handoffNames}) פועלים חלקית בלבד`,
    )
  }

  const profiles = new Map<string, WorkerHistoryProfile>()
  for (const w of presentWorkers) {
    profiles.set(
      w.id,
      buildWorkerProfile(
        w.id,
        history,
        allLanes,
        currentShiftType,
        currentDate,
        lookbackDays,
      ),
    )
  }

  const roster = new Map(
    (ctx?.roster ?? presentWorkers).map((worker) => [worker.id, worker]),
  )
  const lastSeatings = buildLaneLastSeatings(
    history,
    currentDate,
    currentShiftType,
    lookbackDays,
  )

  const recoveringIds = new Set<string>()
  const morningCtxForRecovery = morningCtx
  if (isAfternoonShift(currentShiftType)) {
    for (const w of presentWorkers) {
      if (
        needsAfternoonNightRecovery(w.id, history, currentDate, currentShiftType)
      ) {
        recoveringIds.add(w.id)
        continue
      }
      // Managers continuing morning→afternoon get the same easy-lane preference
      // as night recovery (long day → prefer lighter afternoon placement).
      if (
        w.isManager &&
        morningCtxForRecovery?.found &&
        morningCtxForRecovery.morningWorkerIds.has(w.id)
      ) {
        recoveringIds.add(w.id)
      }
    }
  }

  const orderedLanes = orderLanesForAssignment(activeLanes)

  const globalAssignments = assignWorkersGlobally(
    orderedLanes,
    workersForAutoAssign,
    profiles,
    recoveringIds,
    morningCtx,
    currentShiftType,
    objective,
    lastSeatings,
    tieBreakSeedBase,
  )
  let initialAssignments = globalAssignments
  if (includeGreedyBaseline) {
    const greedyWarnings: string[] = []
    const greedy = greedyAssignPass(
      orderedLanes,
      workersForAutoAssign,
      new Set(workersForAutoAssign.map((worker) => worker.id)),
      workerById,
      profiles,
      recoveringIds,
      morningCtx,
      currentShiftType,
      greedyWarnings,
      tieBreakSeedBase,
      objective,
      lastSeatings,
      roster,
    )
    const initialEvalContext: EvaluateBoardContext = {
      lanes: activeLanes,
      workersById: workerById,
      profiles,
      recoveringIds,
      morning: morningCtx,
      currentShiftType,
      objective,
      weights: weightsForObjective(objective),
      lastSeatings,
      baselineAssignments: greedy.assignments,
    }
    if (
      isBoardBetter(
        evaluateBoard(greedy.assignments, initialEvalContext),
        evaluateBoard(globalAssignments, initialEvalContext),
      )
    ) {
      initialAssignments = greedy.assignments
    }
  }
  const greedyBaseline = cloneAssignments(initialAssignments)
  const assignedInitially = new Set(
    initialAssignments.flatMap((assignment) =>
      assignment.workerIds.filter(Boolean),
    ),
  )
  const unassignedInitially = presentWorkers
    .map((worker) => worker.id)
    .filter((id) => !assignedInitially.has(id))

  // Phase 2+ — multi-pass local search on global board objective
  const optimized = runMultiPassOptimization({
    assignments: initialAssignments,
    unassignedWorkerIds: unassignedInitially,
    lanes: activeLanes,
    workersById: workerById,
    profiles,
    maxPasses,
    recoveringIds,
    morning: morningCtx,
    currentShiftType,
    baselineAssignments: greedyBaseline,
    objective,
    weights: weightsForObjective(objective),
    lastSeatings,
  })

  if (optimized.swapsPerformed > 0) {
    warnings.push(
      `שיפור לוח: ${optimized.swapsPerformed} החלפות ב־${optimized.passesRun} סיבובים` +
        (optimized.improvingPassesAfterFirst > 0
          ? ` · ${optimized.improvingPassesAfterFirst} שיפורים אחרי הסיבוב הראשון`
          : ''),
    )
  }

  const finalAssignments = optimized.assignments
  const assignedIds = new Set(
    finalAssignments.flatMap((a) => a.workerIds.filter(Boolean)),
  )

  const explanations = buildFinalBoardExplanations(
    orderedLanes,
    finalAssignments,
    presentWorkers,
    profiles,
    recoveringIds,
    morningCtx,
    currentShiftType,
    greedyBaseline,
    objective,
    lastSeatings,
    roster,
  )

  const unassigned = presentWorkers
    .map((w) => w.id)
    .filter((id) => !assignedIds.has(id))

  const understaffedLaneIds: string[] = []
  for (const lane of activeLanes) {
    const filled =
      finalAssignments
        .find((a) => a.laneId === lane.id)
        ?.workerIds.filter(Boolean).length ?? 0
    if (filled < lane.staffingStandard) understaffedLaneIds.push(lane.id)
  }

  for (const lane of activeLanes) {
    const row = finalAssignments.find((assignment) => assignment.laneId === lane.id)
    const picked = row?.workerIds.filter(Boolean) ?? []
    if (picked.length < lane.staffingStandard) {
      const qualifiedCount = presentWorkers.filter((worker) =>
        isQualified(worker, lane),
      ).length
      if (qualifiedCount === 0) {
        warnings.push(
          `אין עובדים מוסמכים לנתיב "${lane.name}" — מגבלת ההסמכות מונעת מילוי נתיב חובה`,
        )
      }
      warnings.push(
        `נתיב "${lane.name}" דורש ${lane.staffingStandard} בודקים מוסמכים, שובצו ${picked.length}`,
      )
    }
    for (const workerId of picked) {
      const worker = workerById.get(workerId)
      if (!worker) continue
      if (lane.intensity === 'hard' && recoveringIds.has(workerId)) {
        warnings.push(
          `אחרי לילה → קשה בצהריים: "${worker.fullName}" שובץ בנתיב "${lane.name}" (לא נמצא שיבוץ מלא חלופי שמכבד את ההעדפה)`,
        )
      }
      const daysSince = profiles.get(workerId)?.daysSinceLastVisit.get(lane.id)
      if (daysSince != null && daysSince <= 1) {
        const when = daysSince === 0.5 ? 'מוקדם יותר היום' : 'אתמול'
        warnings.push(
          `חזרה קצרה לעמדה: "${worker.fullName}" שובץ שוב ב"${lane.name}" אחרי שהיה שם ${when}`,
        )
      }
      if (
        lane.afternoonHandoff &&
        isAfternoonShift(currentShiftType) &&
        morningCtx?.found &&
        !profiles.get(workerId)?.afternoonAfterNight
      ) {
        const tier = afternoonHandoffTier(workerId, lane.id, morningCtx, false)
        if (tier === 2) {
          warnings.push(
            `נתיב "${lane.name}" — ממשיך מבוקר (היה שם בבוקר); לא נמצא אחרי־לילה או מחליף צהריים מתאים`,
          )
        } else if (tier === 3) {
          warnings.push(
            `נתיב "${lane.name}" — מולא ע״י ממשיך משמרת ארוכה אחר (אין מחליף צהריים / איש הבוקר אינו זמין)`,
          )
        }
      }

    }
  }

  const repeatedPlacements = finalAssignments.reduce(
    (total, assignment) =>
      total +
      assignment.workerIds.filter(
        (workerId) =>
          workerId != null &&
          profiles.get(workerId)?.daysSinceLastVisit.has(assignment.laneId),
      ).length,
    0,
  )
  if (repeatedPlacements > 0) {
    warnings.push(
      `נדרשו ${repeatedPlacements} חזרות לנתיב בחלון הרוטציה; נבחר שיבוץ עם מספר החזרות הנמוך ביותר במסגרת מילוי התקנים, החלפת הצהריים וכללי המנוחה`,
    )
  }

  const emptyLanes = finalAssignments.filter((a) => a.workerIds.length === 0)
  if (emptyLanes.length > 0 && unassigned.length > 0) {
    for (const a of emptyLanes) {
      const lane = activeLanes.find((l) => l.id === a.laneId)
      if (!lane) continue
      const anyMatch = unassigned.some((id) => {
        const w = workerById.get(id)
        return w ? isQualified(w, lane) : false
      })
      if (!anyMatch) {
        warnings.push(
          `נתיב "${lane.name}" נשאר ריק — לנוכחים הנותרים אין את ההסמכות הנדרשות`,
        )
      }
    }
  }

  const boardStats = summarizePlacedBoard(
    finalAssignments,
    activeLanes,
    profiles,
    currentShiftType,
  )
  const assignmentsWithManual = applyManualPlacementsToAssignments(
    finalAssignments,
    manualPlacements,
    activeLanes,
  )

  const finalEvaluation = evaluateBoard(assignmentsWithManual, {
    lanes: activeLanes,
    workersById: workerById,
    profiles,
    recoveringIds,
    morning: morningCtx,
    currentShiftType,
    baselineAssignments: greedyBaseline,
    objective,
    weights: weightsForObjective(objective),
    lastSeatings,
  })

  return {
    assignments: assignmentsWithManual,
    unassignedWorkerIds: unassigned,
    understaffedLaneIds,
    warnings: [...new Set(warnings)],
    explanations,
    ...boardStats,
    quality: {
      score: finalEvaluation.score,
      components: finalEvaluation.components,
      weights: weightsForObjective(objective),
      understaffedSlots: finalEvaluation.understaffedSlots,
      legal: finalEvaluation.legal,
    },
    searchStats: {
      starts: 1,
      evaluations: optimized.evaluations,
      passes: optimized.passesRun,
    },
  }
}

export function runAssignmentAlgorithm(
  activeLanes: Lane[],
  presentWorkers: Worker[],
  history: ShiftSchedule[],
  allLanes: Lane[],
  ctx?: AssignmentContext,
): AssignmentResult {
  return runAssignmentAlgorithmInternal(
    activeLanes,
    presentWorkers,
    history,
    allLanes,
    ctx,
  )
}

/** Progress tick reported while the multi-start search runs. */
export interface AssignmentProgress {
  /** 0–100 */
  percent: number
  startsDone: number
  startsTotal: number
  /** Cumulative board evaluations performed so far (thousands in real runs). */
  evaluations: number
}

export interface AssignmentProgressOptions {
  /**
   * Full assignment searches to run, each with its own tie-break seed.
   * The best board found by the shared comparison criteria wins.
   * Default: DEFAULT_PROGRESS_SEARCH_STARTS.
   */
  searchStarts?: number
  onProgress?: (progress: AssignmentProgress) => void
  /** Override the default browser-paint yield (tests pass a no-op). */
  yieldToUi?: () => Promise<void>
}

/** Yield between starts so the browser can render progress and accept input. */
function yieldForProgressUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * Scoring context for choosing between multi-start boards. Mirrors the setup
 * inside `runAssignmentAlgorithm` (same defaults) so every candidate is
 * compared with the identical objective, profiles, and recovery set.
 */
function comparisonEvalContext(
  activeLanes: Lane[],
  presentWorkers: Worker[],
  history: ShiftSchedule[],
  allLanes: Lane[],
  ctx?: AssignmentContext,
): Omit<EvaluateBoardContext, 'baselineAssignments'> {
  const date = ctx?.date ?? '9999-12-31'
  const shiftType = ctx?.shiftType ?? 'morning'
  const lookbackDays = Math.max(
    ctx?.lookbackDays ?? DEFAULT_LOOKBACK_DAYS,
    ROTATION_LOOKBACK_DAYS,
  )
  const objective = ctx?.objective ?? 'standard'

  const workersById = new Map(presentWorkers.map((w) => [w.id, w]))
  const profiles = new Map<string, WorkerHistoryProfile>()
  for (const w of presentWorkers) {
    profiles.set(
      w.id,
      buildWorkerProfile(w.id, history, allLanes, shiftType, date, lookbackDays),
    )
  }

  const recoveringIds = new Set<string>()
  const morning = isAfternoonShift(shiftType)
    ? buildSameDayMorningContext(history, date)
    : null
  if (isAfternoonShift(shiftType)) {
    for (const w of presentWorkers) {
      if (needsAfternoonNightRecovery(w.id, history, date, shiftType)) {
        recoveringIds.add(w.id)
        continue
      }
      if (w.isManager && morning?.found && morning.morningWorkerIds.has(w.id)) {
        recoveringIds.add(w.id)
      }
    }
  }

  return {
    lanes: activeLanes,
    workersById,
    profiles,
    recoveringIds,
    morning,
    currentShiftType: shiftType,
    objective,
    weights: weightsForObjective(objective),
    lastSeatings: buildLaneLastSeatings(history, date, shiftType, lookbackDays),
  }
}

/**
 * Async multi-start runner with progress: same contract as
 * `runAssignmentAlgorithm`, but runs several fully-optimized starts (default
 * DEFAULT_PROGRESS_SEARCH_STARTS), yields to the browser between them, reports
 * how many board checks ran so far, and returns the best board found in that
 * search budget. It does not prove a global optimum. Deterministic: seeds derive from the same
 * base the sync runner uses.
 */
export async function runAssignmentAlgorithmWithProgress(
  activeLanes: Lane[],
  presentWorkers: Worker[],
  history: ShiftSchedule[],
  allLanes: Lane[],
  ctx?: AssignmentContext,
  options?: AssignmentProgressOptions,
): Promise<AssignmentResult> {
  const starts = Math.max(
    1,
    options?.searchStarts ?? DEFAULT_PROGRESS_SEARCH_STARTS,
  )
  const yieldToUi = options?.yieldToUi ?? yieldForProgressUi
  const report = (percent: number, done: number, evaluations: number) => {
    options?.onProgress?.({ percent, startsDone: done, startsTotal: starts, evaluations })
  }

  // Degenerate inputs are answered immediately by the classic runner.
  if (activeLanes.length === 0 || presentWorkers.length === 0 || starts === 1) {
    const single = runAssignmentAlgorithm(
      activeLanes,
      presentWorkers,
      history,
      allLanes,
      ctx,
    )
    report(100, 1, single.searchStats?.evaluations ?? 0)
    return single
  }

  const evalBase = comparisonEvalContext(
    activeLanes,
    presentWorkers,
    history,
    allLanes,
    ctx,
  )

  const date = ctx?.date ?? '9999-12-31'
  const shiftType = ctx?.shiftType ?? 'morning'
  const objective = ctx?.objective ?? 'standard'
  const baseSeed = String(
    ctx?.rngSeed ??
      (objective === 'standard'
        ? `${date}|${shiftType}`
        : `${date}|${shiftType}|${objective}`),
  )

  let best: AssignmentResult | null = null
  let bestEval: BoardEvaluation | null = null
  let compareBaseline: LaneAssignment[] | null = null
  let totalEvaluations = 0

  await yieldToUi()
  for (let i = 0; i < starts; i++) {
    const seed = i === 0 ? baseSeed : `${baseSeed}|start${i}`
    const candidate = runAssignmentAlgorithmInternal(
      activeLanes,
      presentWorkers,
      history,
      allLanes,
      { ...ctx, date, shiftType, rngSeed: seed },
      false,
    )
    totalEvaluations += candidate.searchStats?.evaluations ?? 0
    if (!compareBaseline) compareBaseline = candidate.assignments
    // Evaluate every candidate against the SAME reference board so the
    // stability measure uses a fixed baseline. Selection uses rule metrics,
    // never the weighted quality score.
    const candidateEval = evaluateBoard(candidate.assignments, {
      ...evalBase,
      baselineAssignments: compareBaseline,
    })
    totalEvaluations += 1
    if (!best || !bestEval || isBoardBetter(candidateEval, bestEval)) {
      best = candidate
      bestEval = candidateEval
    }
    report(Math.round(((i + 1) / starts) * 100), i + 1, totalEvaluations)
    await yieldToUi()
  }

  if (!best) {
    return runAssignmentAlgorithm(activeLanes, presentWorkers, history, allLanes, ctx)
  }
  // Calculate quality only for the winning assignment, against the fixed
  // baseline used for its stability measure.
  const finalEvaluation = evaluateBoard(best.assignments, {
    ...evalBase,
    baselineAssignments: compareBaseline ?? best.assignments,
  })
  const passes = best.searchStats?.passes ?? 0
  const checkNote = `נבדקו ${totalEvaluations} לוחות ב־${starts} התחלות ועד ${passes} סבבי שיפור לפני שהשיבוץ הוצג`
  return {
    ...best,
    quality: {
      score: finalEvaluation.score,
      components: finalEvaluation.components,
      weights: weightsForObjective(objective),
      understaffedSlots: finalEvaluation.understaffedSlots,
      legal: finalEvaluation.legal,
    },
    warnings: best.warnings.includes(checkNote)
      ? best.warnings
      : [...best.warnings, checkNote],
    searchStats: {
      starts,
      evaluations: totalEvaluations,
      passes,
    },
  }
}

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

function summarizePlacedBoard(
  assignments: LaneAssignment[],
  lanes: Lane[],
  profiles: Map<string, WorkerHistoryProfile>,
  shiftType: ShiftType,
): { loadSpread: number; hardSeats: number; experiencedHardSeats: number } {
  const laneById = new Map(lanes.map((lane) => [lane.id, lane]))
  const loads: number[] = []
  let hardSeats = 0
  let experiencedHardSeats = 0
  const medianHard = medianNumber(
    [...profiles.values()].map((profile) => profile.hardCount),
  )
  for (const row of assignments) {
    const lane = laneById.get(row.laneId)
    if (!lane) continue
    for (const workerId of row.workerIds) {
      if (!workerId) continue
      const profile = profiles.get(workerId)
      if (!profile) continue
      loads.push(
        profile.load +
          placementBalancePoints(
            lane.intensity,
            shiftType,
            profile.continuesFromMorning,
          ),
      )
      if (lane.intensity !== 'hard') continue
      hardSeats += 1
      if (profile.hardCount > 0 && profile.hardCount >= medianHard) {
        experiencedHardSeats += 1
      }
    }
  }
  const loadSpread =
    loads.length < 2
      ? 0
      : Math.round((Math.max(...loads) - Math.min(...loads)) * 10) / 10
  return { loadSpread, hardSeats, experiencedHardSeats }
}

function addShare(current: number, share: number): number {
  return Math.round((current + share) * 1e6) / 1e6
}

export function computeWorkerLaneStats(
  workers: Worker[],
  lanes: Lane[],
  history: ShiftSchedule[],
  options?: { fromDate?: string; toDate?: string },
): WorkerLaneStats[] {
  const laneMap = new Map(lanes.map((l) => [l.id, l]))
  const filtered = history.filter((h) => {
    if (options?.fromDate && h.date < options.fromDate) return false
    if (options?.toDate && h.date > options.toDate) return false
    return true
  })

  return workers.map((w) => {
    const byLane: Record<string, number> = {}
    for (const lane of lanes) byLane[lane.id] = 0

    let hardCount = 0
    let mediumCount = 0
    let easyCount = 0
    let dayEasyCount = 0
    let nightEasyCount = 0
    let totalAssignments = 0
    const hardByShift: Record<ShiftType, number> = { ...EMPTY_HARD_BY_SHIFT }

    for (const shift of filtered) {
      for (const placement of shiftPlacements(shift)) {
        if (placement.workerId !== w.id) continue
        const share = placement.weight
        byLane[placement.laneId] = addShare(
          byLane[placement.laneId] ?? 0,
          share,
        )
        totalAssignments = addShare(totalAssignments, share)
        const lane = laneMap.get(placement.laneId)
        if (!lane) continue

        if (lane.intensity === 'hard') {
          hardCount = addShare(hardCount, share)
          hardByShift[shift.shiftType] = addShare(
            hardByShift[shift.shiftType],
            share,
          )
        } else if (lane.intensity === 'medium') {
          mediumCount = addShare(mediumCount, share)
        } else if (shift.shiftType === 'night') {
          easyCount = addShare(easyCount, share)
          nightEasyCount = addShare(nightEasyCount, share)
        } else {
          easyCount = addShare(easyCount, share)
          dayEasyCount = addShare(dayEasyCount, share)
        }
      }
    }

    const dates = filtered.map((h) => h.date).sort()
    const from = options?.fromDate ?? dates[0]
    const to = options?.toDate ?? dates[dates.length - 1]
    const shiftsByDate = groupShiftsByDate(dedupeShiftsByDateAndType(filtered))
    const balanceOf = (family: LoadShiftFamily) =>
      from && to
        ? accumulateLoadBalance(w.id, shiftsByDate, laneMap, from, to, { family })
        : { net: 0, rose: 0, fell: 0 }
    const morning = balanceOf('morning')
    const afternoon = balanceOf('afternoon')
    const night = balanceOf('night')

    return {
      workerId: w.id,
      byLane,
      hardCount,
      mediumCount,
      easyCount,
      dayEasyCount,
      nightEasyCount,
      effectiveLoad: roundLoad(morning.net + afternoon.net + night.net),
      loadRose: roundLoad(morning.rose + afternoon.rose + night.rose),
      loadFell: roundLoad(morning.fell + afternoon.fell + night.fell),
      morningLoad: morning.net,
      afternoonLoad: afternoon.net,
      nightLoad: night.net,
      hardByShift,
      totalAssignments,
    }
  })
}
