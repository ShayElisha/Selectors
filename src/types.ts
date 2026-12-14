export type Intensity = 'easy' | 'medium' | 'hard'
export type WorkerStatus = 'active' | 'inactive' | 'archived'
export type ShiftType =
  | 'morning'
  | 'afternoonA'
  | 'afternoonB'
  | 'afternoon'
  | 'night'
/** Per-lane / per-shift staffing תקן (max participants). */
export type StaffingStandard = 1 | 2 | 3 | 4 | 5

export type StaffKind = 'inspector' | 'selector' | 'security' | 'roster'

export interface Worker {
  id: string
  fullName: string
  phone: string
  /** Required when isManager — used for temp password / reset emails */
  email?: string
  certifications: string[]
  status: WorkerStatus
  /** Appears in assignment pools and analytics when active */
  isInspector: boolean
  /** Can log in to the system with phone + password as a manager */
  isManager: boolean
  /** Which side this person belongs to. Org managers can see both. */
  staffKind?: StaffKind
  /** Sees both modules and may appoint other organization managers. */
  isOrgManager?: boolean
  /**
   * Can log in to the worker portal (same phone + password + email MFA flow).
   * Managers always have login; this flag opens portal access for staff.
   */
  canLogin?: boolean
  /** Private-to-managers professional notes for the worker profile. */
  managerNotes?: string
  /** City of residence (for contact / rostering logistics). */
  city?: string
  /** Street address. */
  address?: string
  /** Apartment / entrance / floor (optional). */
  apartment?: string
  /** Training pairing: trainee must sit with certified mentor on same lane. */
  trainingRole?: 'trainee' | 'mentor'
}

export interface Lane {
  id: string
  name: string
  staffingStandard: StaffingStandard
  /** Worker must hold all listed certifications */
  requiredCertifications: string[]
  intensity: Intensity
  /**
   * Afternoon handoff lane (e.g. מכס): prefer staff who arrive only for afternoon.
   * Long-shift continuers (morning→afternoon) are fallbacks only.
   */
  afternoonHandoff?: boolean
  /**
   * Hours the lane is open, as minutes from midnight. Empty means always open.
   * Several ranges are allowed, e.g. 06:00–08:00 and 10:00–12:00.
   */
  activeHours?: { start: number; end: number }[]
  /**
   * Peak hours when this lane requires additional staffing.
   * During these hours, peakStandard is used instead of staffingStandard.
   */
  peakHours?: {
    hours: { start: number; end: number }[]
    peakStandard: StaffingStandard
  }
  /** Exclude this lane from automatic and manual assignment in rounds mode. */
  roundsDisabled?: boolean
}

export interface LaneAssignment {
  laneId: string
  workerIds: string[]
  /** Free-text note for this lane on the shift (also shared to WhatsApp) */
  notes?: string
}

/**
 * Pre-lock a trainee with a mentor on a chosen lane (set from attendance).
 * Auto-assign must keep both on that lane.
 */
export interface TrainingPairLock {
  traineeId: string
  mentorId: string
  laneId: string
}

/**
 * Manually prioritize a worker to a specific lane (set from attendance).
 * Auto-assign must place this worker on the chosen lane and exclude them from automatic placement.
 */
export interface ManualLanePlacement {
  workerId: string
  laneId: string
}

/**
 * A lane frozen due to shortage. Tracks when/why it was frozen and any decisions.
 */
export interface FrozenLane {
  laneId: string
  frozenAtMinutes: number
  frozenAt: string
  reason: string
  /** Previous decisions: user chose not to unfreeze when prompted */
  decisionHistory?: {
    at: string
    atMinutes: number
    headcount: number
    decision: 'keep_frozen' | 'unfrozen'
  }[]
}

/**
 * Prompt to unfreeze lanes when headcount increases.
 */
export interface UnfreezePrompt {
  show: boolean
  triggerWorkerId?: string
  triggerWorkerName?: string
  currentHeadcount: number
  requiredStandard: number
  frozenLanes: FrozenLane[]
  /** If user asked to be reminded later */
  remindAt?: string
}

/** Which staff module a shift board belongs to. */
export type ShiftAudience = 'inspector' | 'selector' | 'security' | 'roster'

/** How a section places people: rotating rounds, or one post for the whole shift. */
export type AssignmentMode = 'rounds' | 'single'

/**
 * One 2-hour route round on a selector shift.
 * Rows of the selector table; columns are lanes inside `assignments`.
 */
/** Which staggered grid a selector round belongs to. */
export type RoundCohort = 'hour' | 'half'

export interface SelectorRound {
  /** Minutes from local midnight; night rounds may pass 24:00. */
  startMinutes: number
  endMinutes: number
  /** e.g. 06:00–08:00 */
  label: string
  /** Set when the shift staggers rotations by half an hour. */
  cohort?: RoundCohort
  assignments: LaneAssignment[]
}

/** Time actually spent on one lane. Load uses this instead of a whole shift. */
export interface SeatSegment {
  workerId: string
  laneId: string
  fromMinutes: number
  toMinutes: number
}

export interface ShiftChangeMove {
  workerId: string
  fromLaneId: string | null
  toLaneId: string | null
}

/** One real-time refill recorded on the shift document. */
export interface ShiftChangeEvent {
  id: string
  at: string
  atMinutes: number
  removedWorkerId: string
  summary: string
  lines: string[]
  moves: ShiftChangeMove[]
}

export interface ShiftOperationEvent {
  id: string
  kind: 'worker_moved' | 'worker_assigned' | 'worker_removed'
  /** Null when the exact time was not known at the time of recording. */
  effectiveAt: string | null
  recordedAt: string
  actorId: string
  actorName: string
  workerId: string
  workerName: string
  fromLaneId?: string
  fromLaneName?: string
  toLaneId?: string
  toLaneName?: string
}

/** One person left early or their shift was cancelled. */
export interface ShiftDrop {
  workerId: string
  kind: 'leave' | 'cancel' | 'noshow'
  /** Work areas held when the event was recorded, if they could be identified. */
  laneIds?: string[]
  /** Clock minutes. For a leave this is when they stepped down. */
  minutes: number
  reason: string
}

/** Formal close by the manager who is logged in. After this, the board is locked. */
export interface ShiftSignOff {
  signedAt: string
  signerName: string
  signerId: string
  /** Typed full name, matching the connected manager. */
  signature: string
}

/** A small trim of a person's saved hours. Does not rewrite the placement. */
export interface WindowAdjustment {
  /** Arrived this many minutes later than the saved window. */
  lateMinutes?: number
  /** Left this many minutes earlier than the saved window. */
  earlyMinutes?: number
}

export interface ShiftSchedule {
  id: string
  date: string
  shiftType: ShiftType
  /**
   * Missing means inspector. Selector shifts rotate lanes every two hours
   * and can exist beside an inspector shift of the same date and type.
   */
  audience?: ShiftAudience
  /**
   * Missing on older shifts: selectors used rounds, inspectors used one placement.
   * New shifts copy the organization setting so later setting changes do not rewrite history.
   */
  assignmentMode?: AssignmentMode
  activeLaneIds: string[]
  presentWorkerIds: string[]
  /**
   * Workers borrowed from other org modules — manual board placement only.
   */
  guestWorkerIds?: string[]
  /** Names saved with borrowed guests so later screens can show them. */
  guestWorkers?: { id: string; fullName: string }[]
  /**
   * Optional designated gate manager for this shift (מנהל שער).
   * Must be a present manager; auto-assigned to the מנהל שער station.
   */
  gateManagerWorkerId?: string
  /**
   * Trainee↔mentor locks chosen on the attendance step (who + which lane).
   */
  trainingPairs?: TrainingPairLock[]
  /**
   * Manual lane priorities set on the attendance step (worker → lane).
   * These workers are excluded from automatic assignment and placed on their chosen lane.
   */
  manualPlacements?: ManualLanePlacement[]
  assignments: LaneAssignment[]
  /** Selector board: time rounds × lanes. */
  rounds?: SelectorRound[]
  /**
   * Optional per-shift תקן overrides (1…5) keyed by lane id.
   * Must not exceed the lane catalog staffingStandard (max).
   * When absent, the shift default is 1.
   */
  staffingOverrides?: Record<string, StaffingStandard>
  /**
   * Per-shift peak hours overrides, keyed by lane id.
   * When present, overrides the lane's catalog peakHours for this shift only.
   * Useful for special shifts with different peak patterns.
   */
  peakHoursOverrides?: Record<string, {
    hours: { start: number; end: number }[]
    peakStandard: StaffingStandard
  }>
  /**
   * Headcount target for the whole shift (not per lane).
   * Used to track how many people are missing vs present.
   */
  headcountStandard?: number
  /**
   * Personal hours for present workers (window preset id).
   * Missing means the person covers the whole main shift.
   */
  workerWindows?: Record<string, string>
  /**
   * Worker window presets catalog (השעות האישיות המוגדרות).
   * Used to resolve window IDs to actual time ranges.
   */
  workerWindowPresets?: WorkerWindowPreset[]
  /**
   * Late arrival or early leave, in minutes, without moving the saved placement.
   * The next automatic assignment uses the trimmed window.
   */
  windowAdjustments?: Record<string, WindowAdjustment>
  /**
   * Shift-wide default late arrival (minutes) for present workers.
   * Per-worker windowAdjustments.lateMinutes override this when set.
   */
  defaultLateMinutes?: number
  /** When true, selector rounds alternate between the hour and the half-hour. */
  staggerRounds?: boolean
  /**
   * Why each person was placed, saved with the shift.
   * Older shifts may omit this; the history screen can rebuild it.
   */
  /** Snapshot of auto-assign score when the shift was saved. */
  assignmentQuality?: { score: number; at: string }
  explanations?: {
    laneId: string
    workerId: string
    reasons: string[]
    decision?: string
    laneSummary?: string
    candidateRanking?: {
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
    }[]
  }[]
  /**
   * Present only after an explicit shift close.
   * The board cannot be edited or deleted once this is stored.
   */
  signOff?: ShiftSignOff
  /** True after a manager accepted an automatic refill. */
  isSelfHealed?: boolean
  /** Minutes actually sat, when someone left or joined mid-shift. */
  seatSegments?: SeatSegment[]
  /** The full shift clock the segments are measured against. */
  seatSpan?: { startMinutes: number; endMinutes: number }
  /** Easy lanes left empty because nobody could cover a harder lane. */
  frozenLaneIds?: string[]
  /** Frozen lanes with full metadata (when/why frozen, decision history). */
  frozenLanes?: FrozenLane[]
  /** Lanes explicitly reopened by a manager in shift editing, keyed by ISO time. */
  laneReopenedAt?: Record<string, string>
  /** Real-time board changes, newest last. */
  shiftEvents?: ShiftChangeEvent[]
  /** Assignment changes, including effective time and server-recorded actor/time. */
  shiftOperationEvents?: ShiftOperationEvent[]
  /** Clock time someone left the shift, keyed by worker id. Load uses the hours until then. */
  earlyLeaveAt?: Record<string, number>
  /** Early leaves and cancellations, with the reason the manager wrote. */
  shiftDrops?: ShiftDrop[]
  /** Times the board was saved after the first version (set on server). */
  editCount?: number
  createdAt: string
  updatedAt: string
  /** Present only on the first paint payload, before explanations and events arrive. */
  historyLite?: boolean
}

export interface ShiftVersionSummary {
  id: string
  createdAt: string
  actorName: string
  date: string
  shiftType: ShiftType
}

export interface ShiftHandoffNote {
  id: string
  title: string
  details: string
  ownerWorkerId?: string
  dueDate?: string
  date: string
  shiftType: ShiftType | ''
  status: 'open' | 'closed'
  createdAt: string
  updatedAt: string
  createdBy: string
  closedAt?: string | null
  closedBy?: string | null
}

export interface AppData {
  workers: Worker[]
  lanes: Lane[]
  history: ShiftSchedule[]
  /** Known certification labels used across the app */
  certificationsCatalog: string[]
  /** Shared briefing sections for worker תדריך (editable by managers) */
  briefingSections: BriefingSection[]
  /** Shared quiz bank for inspectors (editable by managers) */
  questionBank: InspectorQuestion[]
  /** Shared manager incident and equipment log. */
  incidents?: IncidentRecord[]
  /** Customs broker companies and contacts (editable directory) */
  customsBrokers: CustomsBroker[]
  /** Shift windows for this module. Empty means the built-in defaults. */
  shiftModels?: ShiftModel[]
  /**
   * Personal hour presets for attendance (בחר משמרת).
   * Empty means there are no configured personal-hour options.
   */
  workerWindowPresets?: WorkerWindowPreset[]
  /** Optimistic-lock revision from Mongo */
  revision?: number
  /** Changes only when saved shifts change. Used to skip resending history. */
  historyRevision?: number
}

/** A static briefing bullet/section managers maintain together. */
export interface BriefingSection {
  id: string
  title: string
  body: string
  order: number
  /** When set, the section stays at the top of the briefing list. */
  starred?: boolean
  updatedAt: string
  updatedBy?: string
}

/** Open-ended question in the inspector question bank. */
export interface InspectorQuestion {
  id: string
  prompt: string
  /** Verbal / free-text answer */
  answer: string
  order: number
  updatedAt: string
  updatedBy?: string
}

export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical'
export type IncidentStatus =
  | 'pending_approval'
  | 'rejected'
  | 'open'
  | 'in_progress'
  | 'resolved'
export type IncidentKind = 'event' | 'fault'

/** A manager's operational incident or equipment issue. */
export interface IncidentRecord {
  id: string
  kind: IncidentKind
  title: string
  description: string
  severity: IncidentSeverity
  status: IncidentStatus
  laneId?: string
  shiftDate?: string
  shiftType?: ShiftType
  handlingNotes?: string
  /** Worker who submitted via the employee portal (faults awaiting approval). */
  reportedByWorkerId?: string
  reportedByName?: string
  approvedBy?: string
  approvedAt?: string
  rejectedBy?: string
  rejectedAt?: string
  rejectionReason?: string
  /** Optional photo attached to a worker fault report (JPEG/PNG/WEBP data URL). */
  photoDataUrl?: string
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}

/** Contact person / phone line for a customs broker company. */
export interface CustomsBrokerContact {
  id: string
  name: string
  phone: string
  phoneDigits: string
  favorite?: boolean
  updatedAt?: string
}

/** Customs brokerage company with dialable contacts. */
export interface CustomsBroker {
  id: string
  name: string
  contacts: CustomsBrokerContact[]
  updatedAt?: string
}

/** Named shift window stored separately for selectors and for inspectors. */
export interface ShiftModel {
  id: string
  name: string
  startMinutes: number
  endMinutes: number
  order: number
  /** Marks a special/overlapping/extended shift model. */
  isSpecial?: boolean
}

/** Personal hour presets offered on attendance (editable per module). */
export interface WorkerWindowPreset {
  id: string
  label: string
  /** Custom shift name (e.g., "בוקר", "צהריים") - displayed instead of hours when set */
  name?: string
  start: number
  end: number
  order?: number
}

export type View =
  | 'home'
  | 'shift'
  | 'workers'
  | 'lanes'
  | 'history'
  | 'tracking'
  | 'analytics'
  | 'audit'
  | 'certs'
  | 'briefings'
  | 'incidents'
  | 'shiftModels'
  | 'workerWindows'
  | 'customsBrokers'
  | 'settings'
  | 'cancellations'
  | 'handoff'
  | 'openShifts'
  | 'stationMap'
  | 'pay'
  | 'equipment'
  | 'reports'
  | 'rosterPeriods'
  | 'rosterCoverage'
  | 'rosterAvailability'
  | 'rosterVacation'
  | 'rosterWeek'
  | 'rosterSwaps'
  | 'rosterMyShifts'
  | 'rosterHistory'
  | 'rosterRoles'
  | 'rosterSettings'
  | 'rosterShuttles'
  | 'rosterAttendance'
  | 'rosterReports'
  | 'managers'
