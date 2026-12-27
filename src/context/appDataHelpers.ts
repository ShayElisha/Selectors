/**
 * Pure data helpers for AppContext: normalization, concurrent-merge,
 * history details, draft persistence and occupancy bookkeeping.
 * Extracted from AppContext.tsx; no React state lives here.
 */
import { createContext } from 'react'
import { v4 as uuid } from 'uuid'
import {
  buildLaneLastSeatings,
  isLastLaneOccupant,
  type AssignmentResult,
  type PlacementExplanation,
} from '../algorithm'
import {
  fetchHistoryDetails,
  type LoginNextStep,
} from '../api'
import { isMidShiftOperationTime } from '../lib/shiftOperationTime'
import { applySeatOccupancyChange } from '../lib/laneOccupancy'
import {
  assignmentFixKind,
  assignmentFixTag,
  primaryAssignmentFix,
} from '../lib/orgHealth'
import {
  normalizeTrainingPairs,
  normalizeTrainingRole,
} from '../lib/trainingPairing'
import { normalizeManualPlacements } from '../lib/manualPlacements'
import { type SelfHealPlan } from '../lib/selfHeal'
import { normalizeSignOff } from '../lib/shiftSignOff'
import {
  loadDraftJson,
  isAppModule,
  isStaffKind,
  loadShiftStep,
  staffKindForModule,
  type AppModule,
  type SessionUser,
} from '../auth'
import {
  effectiveStaffingStandard,
  normalizeHeadcountStandard,
  normalizeStaffingOverrides,
  type StaffingOverrides,
} from '../lib/shiftStaffing'
import {
  computeUnassignedWorkerIds,
  ensureGateManagerLane,
  syncGateManagerPlacement,
} from '../lib/gateManager'
import {
  normalizeBriefingSections,
  normalizeQuestionBank,
} from '../lib/briefings'
import { unassignedSelectorIds } from '../lib/selectorRounds'
import {
  assignmentModeOf,
  usesRounds,
  type AssignmentModes,
} from '../lib/assignmentMode'
import {
  resolveShiftModels,
  shiftModelAbsoluteEnd,
  shiftModelById,
} from '../lib/shiftModels'
import { workerShiftWindowMinutes } from '../lib/workerShiftStatus'
import {
  customBoundariesForShift,
  type SelectorRoundHoursSettings,
} from '../lib/selectorRoundHours'
import type {
  AppData,
  BriefingSection,
  InspectorQuestion,
  Lane,
  LaneAssignment,
  SelectorRound,
  AssignmentMode,
  ShiftAudience,
  ShiftSchedule,
  ShiftChangeEvent,
  ShiftOperationEvent,
  ShiftDrop,
  ShiftSignOff,
  SeatSegment,
  ShiftType,
  StaffKind,
  StaffingStandard,
  WindowAdjustment,
  View,
  Worker,
  ShiftModel,
  WorkerWindowPreset,
  IncidentRecord,
  TrainingPairLock,
  ManualLanePlacement,
  IncidentKind,
  IncidentSeverity,
  IncidentStatus,
} from '../types'


export function uniqueLabels(values: string[] | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values ?? []) {
    const label = String(value).trim()
    if (!label || seen.has(label)) continue
    seen.add(label)
    out.push(label)
  }
  return out
}

export function inferIncidentKind(incident: IncidentRecord): IncidentKind {
  if (incident.kind === 'fault' || incident.kind === 'event') return incident.kind
  const description = `${incident.title} ${incident.description}`.toLocaleLowerCase('he')
  return /תקלה|תקלת|תקלות|כשל|כישלון|לא עובד|אינו עובד|לא פועל|אינו פועל|לא נפתח|לא נסגר|נשבר|שבור|קלקול|פגום|דליפה|נזילה|תקוע|תקיעה|קצר חשמלי|אין מתח|ציוד תקול/.test(description)
    ? 'fault'
    : 'event'
}

export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function mergeEntityKey(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null
  const value = item as Record<string, unknown>
  if (typeof value.id === 'string') return `id:${value.id}`
  if (typeof value.laneId === 'string') return `lane:${value.laneId}`
  if (typeof value.startMinutes === 'number') return `start:${value.startMinutes}`
  return null
}

export function mergeConcurrentValue(base: unknown, local: unknown, remote: unknown): unknown {
  if (sameValue(local, base)) return remote
  if (sameValue(remote, base) || sameValue(local, remote)) return local

  if (Array.isArray(base) && Array.isArray(local) && Array.isArray(remote)) {
    const isEntityList = [...base, ...local, ...remote].every((item) => mergeEntityKey(item) !== null)
    if (isEntityList) {
      const baseById = new Map(base.map((item) => [mergeEntityKey(item)!, item]))
      const localById = new Map(local.map((item) => [mergeEntityKey(item)!, item]))
      const remoteById = new Map(remote.map((item) => [mergeEntityKey(item)!, item]))
      const order = [...remote.map((item) => mergeEntityKey(item)!), ...local.map((item) => mergeEntityKey(item)!)]
      const merged: unknown[] = []
      for (const id of new Set(order)) {
        const before = baseById.get(id)
        const ours = localById.get(id)
        const theirs = remoteById.get(id)
        if (ours === undefined && theirs === undefined) continue
        if (ours === undefined) {
          if (before !== undefined && sameValue(theirs, before)) continue
          merged.push(theirs)
          continue
        }
        if (theirs === undefined) {
          if (before === undefined || !sameValue(ours, before)) merged.push(ours)
          continue
        }
        merged.push(mergeConcurrentValue(before, ours, theirs))
      }
      return merged
    }

    const isPrimitiveList = [...base, ...local, ...remote].every(
      (item) => item == null || typeof item !== 'object',
    )
    if (isPrimitiveList) {
      const baseSet = new Set(base)
      const localSet = new Set(local)
      const remoteSet = new Set(remote)
      const values = [...remote, ...local]
      return [...new Set(values)].filter((item) => {
        const wasPresent = baseSet.has(item)
        const localChanged = localSet.has(item) !== wasPresent
        return localChanged ? localSet.has(item) : remoteSet.has(item)
      })
    }
    return local
  }

  if (
    base && local && remote &&
    typeof base === 'object' && typeof local === 'object' && typeof remote === 'object' &&
    !Array.isArray(base) && !Array.isArray(local) && !Array.isArray(remote)
  ) {
    const before = base as Record<string, unknown>
    const ours = local as Record<string, unknown>
    const theirs = remote as Record<string, unknown>
    const merged: Record<string, unknown> = {}
    for (const key of new Set([...Object.keys(before), ...Object.keys(ours), ...Object.keys(theirs)])) {
      const value = mergeConcurrentValue(before[key], ours[key], theirs[key])
      if (value !== undefined) merged[key] = value
    }
    return merged
  }

  // When both sides changed the same scalar field, keep the change the user just made.
  return local
}

export function mergeConcurrentAppData(base: AppData, local: AppData, remote: AppData): AppData {
  return mergeConcurrentValue(base, local, remote) as AppData
}

export function fixTagForSeats(
  lanes: Lane[],
  history: ShiftSchedule[],
  date: string,
  shiftType: ShiftType,
  seats: { laneId: string; workerId: string }[],
  presentWorkerIds?: Iterable<string>,
): string {
  const last = buildLaneLastSeatings(
    history,
    date,
    shiftType,
    undefined,
    lanes,
    presentWorkerIds ?? seats.map((seat) => seat.workerId).filter(Boolean),
  )
  const kinds = seats.map((seat) => {
    const lane = lanes.find((item) => item.id === seat.laneId)
    return assignmentFixKind({
      intensity: lane?.intensity,
      afternoonHandoff: Boolean(lane?.afternoonHandoff),
      returnsToLastSeat: seat.workerId
        ? isLastLaneOccupant(seat.workerId, seat.laneId, last)
        : false,
    })
  })
  return assignmentFixTag(primaryAssignmentFix(kinds.length > 0 ? kinds : ['other']))
}

export function normalizeWorkerRoles(w: Worker, fallbackKind: StaffKind): Worker {
  const isManager = Boolean(w.isManager)
  const hasInspector = Object.prototype.hasOwnProperty.call(w, 'isInspector')
  let isInspector = hasInspector ? Boolean(w.isInspector) : !isManager
  if (!isInspector && !isManager) isInspector = true
  const staffKind = isStaffKind(w.staffKind) ? w.staffKind : fallbackKind
  const isOrgManager = Boolean(w.isOrgManager)
  const trainingRole = normalizeTrainingRole(w.trainingRole)
  const next: Worker = {
    ...w,
    certifications: uniqueLabels(w.certifications),
    isManager: isManager || isOrgManager,
    isInspector,
    staffKind,
    isOrgManager,
  }
  if (trainingRole) next.trainingRole = trainingRole
  else delete next.trainingRole
  return next
}

export function activeModule(user: SessionUser | null | undefined): AppModule {
  return isAppModule(user?.module) ? user.module : 'selectors'
}

export function parseShiftAudience(value: unknown): ShiftAudience {
  if (
    value === 'selector' ||
    value === 'security' ||
    value === 'inspector' ||
    value === 'roster'
  ) {
    return value
  }
  return 'inspector'
}

export function historyNeedsDetails(history: AppData['history']): boolean {
  return history.some((shift) => shift.historyLite)
}

export const sharedHistoryDetails = new Map<
  string,
  ReturnType<typeof fetchHistoryDetails>
>()

export function fetchHistoryDetailsOnce(
  module?: 'selectors' | 'inspectors' | 'security' | 'rostering',
) {
  // Keyed by module: switching departments mid-flight must not merge one
  // module's history details (and revision) into another module's state.
  const key = module ?? ''
  let flight = sharedHistoryDetails.get(key)
  if (!flight) {
    flight = fetchHistoryDetails(module).finally(() => {
      if (sharedHistoryDetails.get(key) === flight) {
        sharedHistoryDetails.delete(key)
      }
    })
    sharedHistoryDetails.set(key, flight)
  }
  return flight
}

export function withoutHistoryLite(
  shift: AppData['history'][number],
): AppData['history'][number] {
  const rest = { ...shift }
  delete rest.historyLite
  return rest
}

export function carryHistoryDetails(
  next: AppData['history'],
  previous: AppData['history'],
): AppData['history'] {
  const prevById = new Map(previous.map((shift) => [shift.id, shift]))
  return next.map((shift) => {
    if (!shift.historyLite) return shift
    const prev = prevById.get(shift.id)
    if (!prev || prev.historyLite || prev.updatedAt !== shift.updatedAt) return shift
    const rest = withoutHistoryLite(shift)
    return {
      ...rest,
      ...(prev.explanations ? { explanations: prev.explanations } : {}),
      ...(prev.shiftEvents ? { shiftEvents: prev.shiftEvents } : {}),
      ...(prev.shiftOperationEvents
        ? { shiftOperationEvents: prev.shiftOperationEvents }
        : {}),
    }
  })
}

export function mergeHistoryDetails(
  history: AppData['history'],
  items: {
    id: string
    explanations?: AppData['history'][number]['explanations']
    shiftEvents?: AppData['history'][number]['shiftEvents']
    shiftOperationEvents?: AppData['history'][number]['shiftOperationEvents']
  }[],
): AppData['history'] {
  const byId = new Map(items.map((item) => [item.id, item]))
  return history.map((shift) => {
    const detail = byId.get(shift.id)
    const rest = withoutHistoryLite(shift)
    if (!detail) return rest
    return {
      ...rest,
      ...(detail.explanations ? { explanations: detail.explanations } : {}),
      ...(detail.shiftEvents ? { shiftEvents: detail.shiftEvents } : {}),
      ...(detail.shiftOperationEvents
        ? { shiftOperationEvents: detail.shiftOperationEvents }
        : {}),
    }
  })
}

export function normalizeAppData(data: AppData, module: AppModule = 'selectors'): AppData {
  const fallbackKind = staffKindForModule(module)
  return {
    ...data,
    workers: data.workers.map((worker) => normalizeWorkerRoles(worker, fallbackKind)),
    lanes: ensureGateManagerLane(data.lanes ?? [], () => uuid()).map((lane) => ({
      ...lane,
      requiredCertifications: uniqueLabels(lane.requiredCertifications),
    })),
    certificationsCatalog: uniqueLabels(data.certificationsCatalog),
    briefingSections: normalizeBriefingSections(data.briefingSections),
    questionBank: normalizeQuestionBank(data.questionBank),
    customsBrokers: Array.isArray(data.customsBrokers) ? data.customsBrokers : [],
    incidents: Array.isArray(data.incidents)
      ? data.incidents.map((incident) => ({
          ...incident,
          kind: inferIncidentKind(incident),
        }))
      : [],
  }
}

export type ShiftStep = 'lanes' | 'attendance' | 'board'

export interface ShiftDraft {
  id: string
  date: string
  shiftType: ShiftType
  audience: ShiftAudience
  assignmentMode: AssignmentMode
  activeLaneIds: string[]
  presentWorkerIds: string[]
  /** Present workers from other modules — not in auto-assign pool. */
  guestWorkerIds?: string[]
  guestWorkers?: { id: string; fullName: string }[]
  /** Designated מנהל שער — present, no lane required */
  gateManagerWorkerId?: string
  /** Trainee locked with mentor + lane from the attendance step. */
  trainingPairs?: TrainingPairLock[]
  /** Manual lane placements from the attendance step. */
  manualPlacements?: ManualLanePlacement[]
  assignments: LaneAssignment[]
  /** Selector board: two-hour route rounds */
  rounds: SelectorRound[]
  warnings: string[]
  unassignedWorkerIds: string[]
  /** Filled by auto-assign; cleared on manual board edits */
  explanations: PlacementExplanation[]
  /** Quality breakdown for the latest untouched automatic board. */
  quality?: AssignmentResult['quality']
  /**
   * Last auto-assign score kept after manual edits clear `quality`.
   * Used to warn when the board score drops after hand edits.
   */
  lastAutoQualityScore?: number
  /** Personal hours keyed by worker id. */
  workerWindows: Record<string, string>
  /** Per-shift snapshot, including custom overlap windows added by managers. */
  workerWindowPresets?: WorkerWindowPreset[]
  windowAdjustments: Record<string, WindowAdjustment>
  /** Shift-wide default late minutes; per-worker late overrides when set. */
  defaultLateMinutes?: number
  staggerRounds: boolean
  /** Per-shift תקן (1…5); falls back to lane catalog when absent */
  staffingOverrides: StaffingOverrides
  /** Per-shift peak hours overrides (flexible for special shifts). */
  peakHoursOverrides?: import('../lib/shiftStaffing').PeakHoursOverrides
  /** Whole-shift headcount target (not per lane). */
  headcountStandard?: number
  /** Set after a formal close. The board is read-only. */
  signOff?: ShiftSignOff
  frozenLaneIds?: string[]
  /** Frozen lanes with full metadata (when/why frozen, decision history). */
  frozenLanes?: import('../types').FrozenLane[]
  laneReopenedAt?: Record<string, string>
  seatSegments?: SeatSegment[]
  seatSpan?: { startMinutes: number; endMinutes: number }
  isSelfHealed?: boolean
  shiftEvents?: ShiftChangeEvent[]
  shiftOperationEvents?: ShiftOperationEvent[]
  /** Transient glow after an accepted refill. */
  healHighlights?: { laneId: string; tone: 'filled' | 'frozen' }[]
  /** Worker id → clock minutes they left the shift. */
  earlyLeaveAt?: Record<string, number>
  shiftDrops?: ShiftDrop[]
}

export interface AppContextValue {
  data: AppData
  loading: boolean
  /** Background refresh while showing cached data */
  refreshing: boolean
  syncing: boolean
  error: string | null
  user: SessionUser | null
  module: AppModule
  setModule: (module: AppModule) => void
  assignmentModes: AssignmentModes
  saveAssignmentModes: (modes: AssignmentModes) => Promise<void>
  roundMinutes: {
    selectors: number
    inspectors: number
    security: number
    rostering: number
  }
  saveRoundMinutes: (minutes: {
    selectors: number
    inspectors: number
    security: number
    rostering: number
  }) => Promise<void>
  staggerRounds: {
    selectors: boolean
    inspectors: boolean
    security: boolean
    rostering: boolean
  }
  saveStaggerRounds: (stagger: {
    selectors: boolean
    inspectors: boolean
    security: boolean
    rostering: boolean
  }) => Promise<void>
  selectorRoundHours: SelectorRoundHoursSettings
  saveSelectorRoundHours: (hours: SelectorRoundHoursSettings) => Promise<void>
  orgProfile: {
    name: string
    logo: string
    portalContacts?: { id: string; name: string; role: string; phone: string }[]
  }
  saveOrgProfile: (profile: {
    name: string
    logo: string
    portalContacts?: { id: string; name: string; role: string; phone: string }[]
  }) => Promise<void>
  login: (
    phone: string,
    password: string,
    opts?: {
      newPassword?: string
      newPasswordConfirm?: string
      rememberMe?: boolean
    },
  ) => Promise<
    | void
    | 'change_password'
    | {
        next: 'verify_email'
        challengeId: string
        emailHint: string
      }
    | { next: 'pending_approval' | 'rejected' | 'suspended' | 'no_modules' | 'await_email'; message?: string }
  >
  verifyLoginCode: (challengeId: string, code: string) => Promise<void>
  /** Phone-only probe: which login UI to show next. */
  checkLogin: (
    phone: string,
  ) => Promise<{ next: LoginNextStep; message?: string }>
  requestPasswordReset: (phone: string) => Promise<string>
  resendManagerTempPassword: (workerId: string) => Promise<void>
  /** Update or clear the signed-in user's own profile photo. */
  updateOwnAvatar: (avatarUrl: string | null) => Promise<void>
  logout: () => void
  view: View
  setView: (v: View) => void
  shiftStep: ShiftStep
  setShiftStep: (s: ShiftStep) => void
  draft: ShiftDraft | null
  /** True only after the in-memory shift differs from its clean baseline (and thus is persisted). */
  draftDirty: boolean
  /** Restore a previous board snapshot (used by the undo toast). */
  restoreDraftSnapshot: (snapshot: ShiftDraft) => void
  startShift: (audience?: ShiftAudience) => void
  /** Discard in-progress shift draft and return home */
  discardDraft: () => void
  updateDraftMeta: (
    patch: Partial<Pick<ShiftDraft, 'date' | 'shiftType' | 'headcountStandard'>>,
  ) => void
  toggleLane: (laneId: string) => void
  /** Replace active lane set (and optional per-shift תקן) without touching attendance. */
  applyLaneSelection: (
    laneIds: string[],
    staffingOverrides?: StaffingOverrides,
  ) => void
  /** Replace present worker ids (does not scrub assignments beyond toggleWorker rules). */
  applyPresentSelection: (
    workerIds: string[],
    opts?: {
      gateManagerWorkerId?: string | null
      workerWindows?: Record<string, string>
      windowAdjustments?: Record<
        string,
        { lateMinutes?: number; earlyMinutes?: number }
      >
    },
  ) => void
  /** Set תקן for a lane in the current shift only (does not change the lane catalog). */
  setLaneStaffingStandard: (laneId: string, standard: StaffingStandard) => void
  toggleWorker: (workerId: string) => void
  /**
   * Lock a present trainee with a mentor on a lane (attendance step).
   * Pass null to clear the trainee's lock.
   */
  setTrainingPair: (
    traineeId: string,
    lock: { mentorId: string; laneId: string } | null,
  ) => void
  /**
   * Manually assign a worker to a specific lane (attendance step).
   * Pass null to clear the worker's manual placement.
   */
  setManualPlacement: (workerId: string, laneId: string | null) => void
  /** Mark workers from other modules as present guests (manual board only). */
  addGuestWorkers: (
    workerIds: string[],
    guests?: { id: string; fullName: string }[],
  ) => void
  rememberGuestWorkers: (guests: { id: string; fullName: string }[]) => void
  setWorkerWindow: (workerId: string, windowId: string | null) => void
  setWindowAdjustment: (
    workerId: string,
    patch: { lateMinutes?: number; earlyMinutes?: number },
  ) => void
  /** Shift-wide late default; optionally apply to all present workers. */
  setDefaultLateMinutes: (minutes: number, applyToPresent?: boolean) => void
  /** Mark that a person left the shift at a clock time. Null means they stayed to the end. */
  setEarlyLeave: (workerId: string, minutes: number | null) => void
  recordShiftDrop: (drop: ShiftDrop) => void
  undoShiftDrop: (workerId: string) => void
  /** Add a catalog lane onto the open board without leaving it. */
  addBoardLane: (laneId: string) => void
  /** Activate/deactivate מנהל שער for a manager (at most one per shift). */
  setGateManager: (workerId: string | null) => void
  setAllActiveLanes: (on: boolean) => void
  setAllActiveWorkers: (on: boolean) => void
  /** Async: shows assigning/assignProgress while the multi-start search runs. */
  runAutoAssign: () => Promise<boolean>
  /** True while the automatic assignment search is running. */
  assigning: boolean
  /** 0–100 progress of the running automatic assignment. */
  assignProgress: number
  /** Two boards for the open single-placement shift: load fairness and hard-lane experience. */
  previewBoardOptions: () => {
    loadFair: AssignmentResult
    hardExperience: AssignmentResult
  } | null
  /** Replace the open board with a chosen alternative. Does not save. */
  applyBoardOption: (placed: AssignmentResult, label: string) => void
  /** Turn the open inspector board into a full-shift selector round table. */
  commitSelectorBoard: () => void
  /**
   * Preview or apply a rebuild of open rounds from current org settings.
   * Default is dry-run (`apply: false`). Use `mode: 'empty'` to drop placements.
   */
  rebuildRoundsFromSettings: (opts?: {
    apply?: boolean
    mode?: 'keep' | 'empty'
    rounds?: SelectorRound[]
  }) => {
    changed: boolean
    rounds: SelectorRound[]
    fromLabels: string[]
    toLabels: string[]
  } | null
  /** Open an empty board so managers can place present workers by hand. */
  startManualAssign: () => void
  updateAssignment: (
    laneId: string,
    slotIndex: number,
    workerId: string | null,
    effectiveAt?: string,
  ) => void
  /** Set one cell on the selector round table. Same person cannot fill two lanes in one round. */
  updateSelectorCell: (
    roundIndex: number,
    laneId: string,
    slotIndex: number,
    workerId: string | null,
  ) => void
  /** Swap two filled slots between lanes (or within the same lane). */
  swapAssignments: (
    a: { laneId: string; slotIndex: number },
    b: { laneId: string; slotIndex: number },
    effectiveAt?: string,
  ) => void
  /**
   * Remove a worker from the current shift: clears every slot they occupy
   * and drops them from present attendance so save is not blocked.
   */
  removeWorkerFromShift: (workerId: string) => void
  /** Prepare an automatic refill before a seated person leaves. */
  beginRemoval: (workerId: string) => void
  confirmSelfHeal: () => Promise<void>
  editRemovalManually: () => void
  dismissSelfHeal: () => void
  healing: boolean
  healPlan: { healed: SelfHealPlan; manual: SelfHealPlan } | null
  /** Replace one seated person. Other seats stay as they are. */
  replaceLeavingWorker: (
    leavingId: string,
    replacementId: string,
    effectiveAt?: string,
  ) => void
  /** Drop a lane from the open shift. People who were on it stay present and become unassigned. */
  removeLaneFromShift: (laneId: string) => void
  /** Unfreeze prompt state (shown when worker added and lanes can be unfrozen). */
  unfreezePrompt: import('../types').UnfreezePrompt | null
  /** Dismiss the unfreeze prompt without taking action. */
  dismissUnfreezePrompt: () => void
  /** User chose to keep lanes frozen. */
  keepLanesFrozen: () => void
  /** User chose to unfreeze and reassign from current time. */
  unfreezeAndReassign: () => Promise<void>
  /** Manually freeze an empty lane so the shift can be saved understaffed. */
  manuallyFreezeLane: (laneId: string) => void
  /** Manually unfreeze a specific lane (from UI button). */
  manuallyUnfreezeLane: (laneId: string) => Promise<void>
  /** Remind later (10 minutes). */
  remindUnfreezeLater: () => void
  updateLaneNotes: (laneId: string, notes: string) => void
  addExtraWorkerToLane: (laneId: string, workerId: string) => void
  addEarlyShiftWorker: (args: {
    workerId: string
    laneId?: string
    windowPreset: WorkerWindowPreset
    windowPresets: WorkerWindowPreset[]
  }) => void
  addSlotToLane: (laneId: string) => void
  saveCurrentShift: () => Promise<void>
  /** Close the open shift with the manager's typed name and lock the board. */
  signCurrentShift: (signature: string) => Promise<void>
  /** Close and lock several history shifts with one manager signature. */
  signOffShifts: (ids: string[], signature: string) => Promise<number>
  loadShiftFromHistory: (id: string) => void
  deleteHistoryItem: (id: string) => Promise<void>
  restoreHistoryVersion: (shiftId: string, versionId: string) => Promise<void>
  addWorker: (w: Omit<Worker, 'id'>) => void
  updateWorker: (w: Worker) => void
  deleteWorker: (id: string) => void
  addLane: (l: Omit<Lane, 'id'>) => void
  updateLane: (l: Lane) => void
  deleteLane: (id: string) => void
  /** Persist manager-chosen order for managed lanes (gate-manager lane kept aside). */
  reorderLanes: (orderedManagedIds: string[]) => void
  addCertification: (name: string) => void
  removeCertification: (name: string) => void
  upsertBriefingSection: (
    section: Omit<BriefingSection, 'id' | 'updatedAt' | 'order'> & {
      id?: string
      order?: number
    },
  ) => void
  deleteBriefingSection: (id: string) => void
  upsertIncident: (incident: {
    id?: string
    kind: IncidentKind
    title: string
    description: string
    severity: IncidentSeverity
    status: IncidentStatus
    laneId?: string
    shiftDate?: string
    shiftType?: ShiftType
    handlingNotes?: string
  }) => void
  reviewWorkerFault: (
    id: string,
    decision: 'approve' | 'reject',
    rejectionReason?: string,
  ) => Promise<void>
  deleteIncident: (id: string) => void
  reorderBriefingSections: (orderedIds: string[]) => void
  setBriefingSectionStarred: (id: string, starred: boolean) => void
  upsertInspectorQuestion: (
    question: Omit<InspectorQuestion, 'id' | 'updatedAt' | 'order'> & {
      id?: string
      order?: number
    },
  ) => void
  deleteInspectorQuestion: (id: string) => void
  reorderInspectorQuestions: (orderedIds: string[]) => void
  saveShiftModels: (models: ShiftModel[]) => void
  saveWorkerWindowPresets: (presets: WorkerWindowPreset[]) => Promise<void>
  upsertCustomsBroker: (broker: { id?: string; name: string }) => void
  deleteCustomsBroker: (id: string) => void
  upsertCustomsBrokerContact: (
    brokerId: string,
    contact: { id?: string; name: string; phone: string },
  ) => void
  toggleCustomsBrokerContactFavorite: (brokerId: string, contactId: string) => void
  deleteCustomsBrokerContact: (brokerId: string, contactId: string) => void
  resetToSeed: () => Promise<void>
  refreshFromServer: () => Promise<void>
  flushPersist: () => Promise<void>
}

export const emptyData: AppData = {
  workers: [],
  lanes: [],
  history: [],
  certificationsCatalog: [],
  briefingSections: [],
  questionBank: [],
  customsBrokers: [],
  incidents: [],
  shiftModels: [],
  workerWindowPresets: [],
  revision: 0,
}

export const AppContext = createContext<AppContextValue | null>(null)

export function selectorRoundBounds(shiftType: string, models: ShiftModel[] | undefined, module: AppModule) {
  const model = shiftModelById(
    resolveShiftModels(models, module),
    shiftType,
  )
  if (!model) return undefined
  return { start: model.startMinutes, end: shiftModelAbsoluteEnd(model) }
}

export function selectorCustomBoundaries(
  shiftType: string,
  models: ShiftModel[] | undefined,
  module: AppModule,
  hours: SelectorRoundHoursSettings,
) {
  if (module !== 'selectors') return null
  const bounds = selectorRoundBounds(shiftType, models, module)
  return customBoundariesForShift(hours, shiftType, bounds)
}

export function workerIsSeated(
  draft: { assignments: { workerIds: string[] }[]; rounds?: { assignments: { workerIds: string[] }[] }[] },
  workerId: string,
): boolean {
  if (draft.assignments.some((row) => row.workerIds.includes(workerId))) return true
  return (draft.rounds ?? []).some((round) =>
    round.assignments.some((row) => row.workerIds.includes(workerId)),
  )
}

export function padAssignments(
  assignments: LaneAssignment[],
  lanes: Lane[],
  activeLaneIds: string[],
  overrides?: StaffingOverrides | null,
): LaneAssignment[] {
  const order = new Map(lanes.map((lane, index) => [lane.id, index]))
  const orderedIds = [...activeLaneIds].sort(
    (a, b) =>
      (order.get(a) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b) ?? Number.MAX_SAFE_INTEGER),
  )
  return orderedIds.map((laneId) => {
    const lane = lanes.find((l) => l.id === laneId)
    const std = effectiveStaffingStandard(lane, overrides)
    const existing = assignments.find((a) => a.laneId === laneId)
    const filled = [...(existing?.workerIds ?? [])].filter(Boolean)
    const targetLen = Math.max(std, filled.length)
    const padded = [...filled]
    while (padded.length < targetLen) padded.push('')
    return {
      laneId,
      workerIds: padded,
      notes: existing?.notes?.trim() ? existing.notes : undefined,
    }
  })
}

export function stripEmpty(assignments: LaneAssignment[]): LaneAssignment[] {
  return assignments.map((a) => ({
    laneId: a.laneId,
    workerIds: a.workerIds.filter(Boolean),
    ...(a.notes?.trim() ? { notes: a.notes.trim() } : {}),
  }))
}

export function withGateManagerSync(d: ShiftDraft, lanes: Lane[]): ShiftDraft {
  if (usesRounds(d)) {
    return {
      ...d,
      unassignedWorkerIds: unassignedSelectorIds(
        d.presentWorkerIds,
        d.rounds ?? [],
        d.gateManagerWorkerId,
      ),
    }
  }
  const synced = syncGateManagerPlacement({
    lanes,
    activeLaneIds: d.activeLaneIds,
    assignments: d.assignments,
    gateManagerWorkerId: d.gateManagerWorkerId,
    staffingOverrides: d.staffingOverrides,
  })
  return {
    ...d,
    activeLaneIds: synced.activeLaneIds,
    assignments: synced.assignments,
    unassignedWorkerIds: computeUnassignedWorkerIds(
      d.presentWorkerIds,
      synced.assignments,
      d.gateManagerWorkerId,
    ),
  }
}

export function restoreDraft(): ShiftDraft | null {
  try {
    const raw = loadDraftJson()
    if (!raw) return null
    const parsed = JSON.parse(raw) as ShiftDraft
    if (!parsed?.id || !Array.isArray(parsed.activeLaneIds)) return null
    return {
      ...parsed,
      audience: parseShiftAudience(parsed.audience),
      assignmentMode: assignmentModeOf(parsed),
      rounds: Array.isArray(parsed.rounds) ? parsed.rounds : [],
      workerWindows:
        parsed.workerWindows && typeof parsed.workerWindows === 'object'
          ? parsed.workerWindows
          : {},
      workerWindowPresets: Array.isArray(parsed.workerWindowPresets)
        ? parsed.workerWindowPresets
        : [],
      windowAdjustments:
        parsed.windowAdjustments && typeof parsed.windowAdjustments === 'object'
          ? parsed.windowAdjustments
          : {},
      defaultLateMinutes: Number(parsed.defaultLateMinutes) || undefined,
      staggerRounds: Boolean(parsed.staggerRounds),
      signOff: normalizeSignOff(parsed.signOff),
      explanations: Array.isArray(parsed.explanations) ? parsed.explanations : [],
      staffingOverrides: normalizeStaffingOverrides(parsed.staffingOverrides),
      headcountStandard: normalizeHeadcountStandard(parsed.headcountStandard),
      gateManagerWorkerId: parsed.gateManagerWorkerId?.trim() || undefined,
      trainingPairs: normalizeTrainingPairs(parsed.trainingPairs),
      manualPlacements: normalizeManualPlacements(parsed.manualPlacements),
    }
  } catch {
    return null
  }
}

export function restoreStep(): ShiftStep {
  const s = loadShiftStep()
  if (s === 'lanes' || s === 'attendance' || s === 'board') return s
  return 'lanes'
}

export type ShiftOperationEventInput = Pick<ShiftOperationEvent, 'kind' | 'workerId' | 'workerName'> &
  Partial<Pick<ShiftOperationEvent, 'fromLaneId' | 'fromLaneName' | 'toLaneId' | 'toLaneName'>>

export function createShiftOperationEvent(
  input: ShiftOperationEventInput,
  effectiveAt?: string,
): ShiftOperationEvent {
  const parsedEffectiveAt = effectiveAt ? new Date(effectiveAt) : null
  return {
    ...input,
    id: uuid(),
    // Keep planned entry times (e.g. arrives at 18:30) for history even if still ahead.
    effectiveAt:
      parsedEffectiveAt && Number.isFinite(parsedEffectiveAt.getTime())
        ? parsedEffectiveAt.toISOString()
        : null,
    recordedAt: '',
    actorId: '',
    actorName: '',
  }
}

export function workerOperationEvent(
  kind: ShiftOperationEvent['kind'],
  workerId: string,
  workerName: string,
  effectiveAt: string | undefined,
  lanes: Lane[],
  fromLaneId?: string,
  toLaneId?: string,
): ShiftOperationEvent {
  const laneName = (id?: string) =>
    id ? lanes.find((lane) => lane.id === id)?.name || id : undefined
  return createShiftOperationEvent({
    kind,
    workerId,
    workerName,
    ...(fromLaneId ? { fromLaneId, fromLaneName: laneName(fromLaneId) } : {}),
    ...(toLaneId ? { toLaneId, toLaneName: laneName(toLaneId) } : {}),
  }, effectiveAt)
}

export function isRecordableShiftChange(
  shift: Pick<ShiftSchedule, 'date' | 'shiftType'>,
  effectiveAt: string | undefined,
  models: ShiftModel[],
): boolean {
  return isMidShiftOperationTime(
    shift.date,
    shift.shiftType,
    effectiveAt,
    models,
  )
}

export function occupancyMinutesFromEffectiveAt(
  shift: Pick<ShiftSchedule, 'date' | 'shiftType'>,
  effectiveAt: string | undefined,
  models: ShiftModel[],
): number | null {
  if (!effectiveAt) return null
  const model = models.find((item) => item.id === shift.shiftType)
  if (!model) return null
  const stamp = new Date(effectiveAt).getTime()
  if (!Number.isFinite(stamp)) return null
  const [year, month, day] = shift.date.split('-').map(Number)
  if (![year, month, day].every(Number.isFinite)) return null
  const dayStart = new Date(year!, month! - 1, day!).getTime()
  if (!Number.isFinite(dayStart)) return null
  let minutes = Math.round((stamp - dayStart) / 60_000)
  if (minutes < model.startMinutes - 12 * 60) minutes += 24 * 60
  return minutes
}

export function withOccupancyPatch(
  draft: ShiftDraft,
  models: ShiftModel[],
  effectiveAt: string | undefined,
  change: {
    removed?: { workerId: string; laneId: string }
    added?: { workerId: string; laneId: string }
  },
): Pick<ShiftDraft, 'seatSegments' | 'seatSpan'> {
  const model = models.find((item) => item.id === draft.shiftType)
  const atMinutes = occupancyMinutesFromEffectiveAt(draft, effectiveAt, models)
  if (!model || atMinutes == null) {
    return {
      seatSegments: draft.seatSegments,
      seatSpan: draft.seatSpan,
    }
  }
  const span = draft.seatSpan ?? {
    startMinutes: model.startMinutes,
    endMinutes: shiftModelAbsoluteEnd(model),
  }
  const presets = [
    ...(draft.workerWindowPresets ?? []),
  ]
  const seeded =
    draft.seatSegments?.length
      ? draft.seatSegments
      : draft.assignments.flatMap((row) =>
          row.workerIds.filter(Boolean).map((workerId) => {
            const window = workerShiftWindowMinutes(
              draft,
              workerId,
              models,
              presets,
            )
            const fromMinutes = Math.max(
              span.startMinutes,
              window?.startMinutes ?? span.startMinutes,
            )
            const toMinutes = Math.min(
              span.endMinutes,
              window?.endMinutes ?? span.endMinutes,
            )
            return {
              workerId,
              laneId: row.laneId,
              fromMinutes,
              toMinutes: Math.max(fromMinutes + 1, toMinutes),
            }
          }),
        )
  return {
    seatSegments: applySeatOccupancyChange({
      segments: seeded,
      span,
      atMinutes,
      removed: change.removed,
      added: change.added,
    }),
    seatSpan: span,
  }
}

/** Stable snapshot used to detect whether the user changed the current shift. */
export function snapshotDraft(d: ShiftDraft): string {
  return JSON.stringify({
    id: d.id,
    date: d.date,
    shiftType: d.shiftType,
    audience: d.audience ?? 'inspector',
    assignmentMode: assignmentModeOf(d),
    rounds: d.rounds ?? [],
    workerWindows: d.workerWindows ?? {},
    workerWindowPresets: d.workerWindowPresets ?? [],
    windowAdjustments: d.windowAdjustments ?? {},
    defaultLateMinutes: d.defaultLateMinutes ?? 0,
    staggerRounds: Boolean(d.staggerRounds),
    activeLaneIds: d.activeLaneIds,
    presentWorkerIds: d.presentWorkerIds,
    guestWorkerIds: d.guestWorkerIds ?? [],
    guestWorkers: d.guestWorkers ?? [],
    gateManagerWorkerId: d.gateManagerWorkerId ?? '',
    trainingPairs: d.trainingPairs ?? [],
    manualPlacements: d.manualPlacements ?? [],
    assignments: d.assignments.map((a) => ({
      laneId: a.laneId,
      workerIds: a.workerIds,
      notes: a.notes?.trim() ?? '',
    })),
    warnings: d.warnings,
    signOff: d.signOff ?? null,
    unassignedWorkerIds: d.unassignedWorkerIds,
    explanations: d.explanations ?? [],
    shiftOperationEvents: d.shiftOperationEvents ?? [],
    staffingOverrides: d.staffingOverrides ?? {},
    headcountStandard: d.headcountStandard ?? null,
    laneReopenedAt: d.laneReopenedAt ?? {},
  })
}

