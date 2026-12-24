import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { v4 as uuid } from 'uuid'
import { toast } from 'sonner'
import {
  buildLaneLastSeatings,
  isQualified,
  isLastLaneOccupant,
  type AssignmentResult,
  type PlacementExplanation,
} from '../algorithm'
import { algorithmForModule } from '../algorithms'
import {
  ApiError,
  acquireShiftEditLockRemote,
  checkLoginRemote,
  deleteShiftRemote,
  fetchAppData,
  fetchHistoryDetails,
  type AppDataFetch,
  heartbeatShiftEditLockRemote,
  restoreShiftVersionRemote,
  loginRemote,
  logoutRemote,
  postAuditEvent,
  refreshSessionRemote,
  releaseShiftEditLockRemote,
  requestPasswordResetRemote,
  resendManagerTempPasswordRemote,
  fetchOrgSettings,
  saveAppDataRemote,
  saveWorkerWindowPresetsRemote,
  saveOrgSettings,
  saveShiftRemote,
  signOffShiftsRemote,
  upsertWorkerRemote,
  deleteWorkerRemote,
  seedAppDataRemote,
  reviewWorkerFaultRemote,
  updateOwnAvatarRemote,
  verifyLoginCodeRemote,
  type LoginNextStep,
  type ShiftEditLockRequest,
} from '../api'
import { notify } from '../lib/notify'
import { reportUserError, userErrorMessage } from '../lib/userError'
import { allowLeaveUnsaved } from '../lib/unsavedLeaveRegistry'
import {
  isMidShiftOperationTime,
  shiftStartTimestamp,
} from '../lib/shiftOperationTime'
import { applySeatOccupancyChange } from '../lib/laneOccupancy'
import { startLiveSync, stopLiveSync } from '../lib/liveSyncSocket'
import {
  assessBoardQualityAlert,
  collectRecentQualityScores,
} from '../lib/boardQualityAlert'
import {
  ensureBoardQualityNotice,
  ensureCrossModuleConflictFromMessage,
  ensureHardLaneStreakNotices,
  ensureNewManagerNotice,
  ensureQualityDropAfterManualNotice,
  ensureSaveConflictNotice,
  findHardLaneStreaks,
} from '../lib/managerNotifications'
import {
  assignmentFixKind,
  assignmentFixTag,
  primaryAssignmentFix,
} from '../lib/orgHealth'
import { earlyLeaveCutoff } from '../lib/earlyLeave'
import {
  applyTrainingPairsToAssignments,
  applyTrainingPairsToRounds,
  isMentor,
  isTrainee,
  laneTrainingIssues,
  normalizeTrainingPairs,
  normalizeTrainingRole,
  pruneTrainingPairs,
  trainingPairLockedIds,
} from '../lib/trainingPairing'
import {
  applyManualPlacementsToAssignments,
  applyManualPlacementsToRounds,
  manualPlacementLockedIds,
  normalizeManualPlacements,
  pruneManualPlacements,
} from '../lib/manualPlacements'
import {
  manualsCompatibleWithTraining,
  reservedSeatsByLane,
} from '../lib/assignLocks'
import { rotationOverrideWarning } from '../lib/rotationOverride'
import { planRemoval, removalMinute, type SelfHealPlan } from '../lib/selfHeal'
import { seatSegmentsAfterReturn } from '../lib/laneOccupancy'
import { namesMatchForSignOff, normalizeSignOff } from '../lib/shiftSignOff'
import {
  clearAppDataCache,
  clearClientAuthStorage,
  clearDraftStorage,
  hydrateAppDataCache,
  hydrateDraftStorage,
  loadAppDataCache,
  loadDraftJson,
  audienceForModule,
  isAppModule,
  isStaffKind,
  loadSession,
  loadShiftStep,
  saveAppDataCache,
  saveDraftJson,
  saveSession,
  saveShiftStep,
  staffKindForModule,
  workerPortalHomePath,
  type AppModule,
  type SessionUser,
} from '../auth'
import {
  findShiftForSlot,
  SHIFT_TYPE_LABELS,
  shiftSlotConflictMessage,
} from '../constants'
import { isAppPath, pathForView, viewFromPath } from '../routes'
import {
  clampStaffingStandard,
  DEFAULT_SHIFT_STAFFING,
  effectiveStaffingStandard,
  laneMaxStaffing,
  normalizeHeadcountStandard,
  normalizeStaffingOverrides,
  type StaffingOverrides,
} from '../lib/shiftStaffing'
import {
  computeUnassignedWorkerIds,
  ensureGateManagerLane,
  findGateManagerLane,
  isGateManagerLane,
  normalizeGateManagerId,
  selectorStaff,
  syncGateManagerPlacement,
} from '../lib/gateManager'
import { replaceLeavingWorkerSeat } from '../lib/boardHelpers'
import {
  applyBriefingStar,
  normalizeBriefingSections,
  normalizeQuestionBank,
  reindexOrders,
  sortBriefingSections,
} from '../lib/briefings'
import {
  assignSelectorRounds,
  applyLaneActivityHours,
  clearWorkerFromRounds,
  emptySelectorRounds,
  rebuildRoundsPreservingPlacements,
  setSelectorCell,
  unassignedSelectorIds,
} from '../lib/selectorRounds'
import {
  collectContinuingAttendance,
  roundCutsForWindows,
  mergeWorkerWindowCatalog,
  windowEligibleForSeat,
  windowFitsShift,
} from '../lib/shiftCatalog'
import {
  assignmentModeOf,
  DEFAULT_ASSIGNMENT_MODES,
  normalizeAssignmentModes,
  usesRounds,
  type AssignmentModes,
} from '../lib/assignmentMode'
import { currentShiftModel, resolveShiftModels, shiftModelAbsoluteEnd, shiftModelById } from '../lib/shiftModels'
import { workerShiftWindowMinutes } from '../lib/workerShiftStatus'
import { earlyShiftRecommendations } from '../lib/earlyShiftRecommendations'
import {
  customBoundariesForShift,
  EMPTY_SELECTOR_ROUND_HOURS,
  normalizeSelectorRoundHours,
  type SelectorRoundHoursSettings,
} from '../lib/selectorRoundHours'
import {
  createFrozenLanes,
  recordUnfreezeDecision,
  shouldPromptUnfreeze,
} from '../lib/frozenLanes'
import { computeFeasibilityPreview } from '../lib/shiftWizard'
import {
  formatBrokerPhone,
  normalizeBrokerPhoneDigits,
  normalizeCustomsBrokers,
} from '../lib/customsBrokers'
import type {
  AppData,
  BriefingSection,
  FrozenLane,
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
  CustomsBroker,
  CustomsBrokerContact,
  IncidentRecord,
  TrainingPairLock,
  ManualLanePlacement,
  IncidentKind,
  IncidentSeverity,
  IncidentStatus,
} from '../types'

function uniqueLabels(values: string[] | undefined): string[] {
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

function inferIncidentKind(incident: IncidentRecord): IncidentKind {
  if (incident.kind === 'fault' || incident.kind === 'event') return incident.kind
  const description = `${incident.title} ${incident.description}`.toLocaleLowerCase('he')
  return /תקלה|תקלת|תקלות|כשל|כישלון|לא עובד|אינו עובד|לא פועל|אינו פועל|לא נפתח|לא נסגר|נשבר|שבור|קלקול|פגום|דליפה|נזילה|תקוע|תקיעה|קצר חשמלי|אין מתח|ציוד תקול/.test(description)
    ? 'fault'
    : 'event'
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function mergeEntityKey(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null
  const value = item as Record<string, unknown>
  if (typeof value.id === 'string') return `id:${value.id}`
  if (typeof value.laneId === 'string') return `lane:${value.laneId}`
  if (typeof value.startMinutes === 'number') return `start:${value.startMinutes}`
  return null
}

function mergeConcurrentValue(base: unknown, local: unknown, remote: unknown): unknown {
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

function mergeConcurrentAppData(base: AppData, local: AppData, remote: AppData): AppData {
  return mergeConcurrentValue(base, local, remote) as AppData
}

function fixTagForSeats(
  lanes: Lane[],
  history: ShiftSchedule[],
  date: string,
  shiftType: ShiftType,
  seats: { laneId: string; workerId: string }[],
): string {
  const last = buildLaneLastSeatings(history, date, shiftType)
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

function normalizeWorkerRoles(w: Worker, fallbackKind: StaffKind): Worker {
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

function activeModule(user: SessionUser | null | undefined): AppModule {
  return isAppModule(user?.module) ? user.module : 'selectors'
}

function parseShiftAudience(value: unknown): ShiftAudience {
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

function historyNeedsDetails(history: AppData['history']): boolean {
  return history.some((shift) => shift.historyLite)
}

const sharedHistoryDetails = new Map<
  string,
  ReturnType<typeof fetchHistoryDetails>
>()

function fetchHistoryDetailsOnce(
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

function withoutHistoryLite(
  shift: AppData['history'][number],
): AppData['history'][number] {
  const rest = { ...shift }
  delete rest.historyLite
  return rest
}

function carryHistoryDetails(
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

function mergeHistoryDetails(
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

function normalizeAppData(data: AppData, module: AppModule = 'selectors'): AppData {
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

interface AppContextValue {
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

const emptyData: AppData = {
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

const AppContext = createContext<AppContextValue | null>(null)

function selectorRoundBounds(shiftType: string, models: ShiftModel[] | undefined, module: AppModule) {
  const model = shiftModelById(
    resolveShiftModels(models, module),
    shiftType,
  )
  if (!model) return undefined
  return { start: model.startMinutes, end: shiftModelAbsoluteEnd(model) }
}

function selectorCustomBoundaries(
  shiftType: string,
  models: ShiftModel[] | undefined,
  module: AppModule,
  hours: SelectorRoundHoursSettings,
) {
  if (module !== 'selectors') return null
  const bounds = selectorRoundBounds(shiftType, models, module)
  return customBoundariesForShift(hours, shiftType, bounds)
}

function workerIsSeated(
  draft: { assignments: { workerIds: string[] }[]; rounds?: { assignments: { workerIds: string[] }[] }[] },
  workerId: string,
): boolean {
  if (draft.assignments.some((row) => row.workerIds.includes(workerId))) return true
  return (draft.rounds ?? []).some((round) =>
    round.assignments.some((row) => row.workerIds.includes(workerId)),
  )
}

function padAssignments(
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

function stripEmpty(assignments: LaneAssignment[]): LaneAssignment[] {
  return assignments.map((a) => ({
    laneId: a.laneId,
    workerIds: a.workerIds.filter(Boolean),
    ...(a.notes?.trim() ? { notes: a.notes.trim() } : {}),
  }))
}

function withGateManagerSync(d: ShiftDraft, lanes: Lane[]): ShiftDraft {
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

function restoreDraft(): ShiftDraft | null {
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

function restoreStep(): ShiftStep {
  const s = loadShiftStep()
  if (s === 'lanes' || s === 'attendance' || s === 'board') return s
  return 'lanes'
}

type ShiftOperationEventInput = Pick<ShiftOperationEvent, 'kind' | 'workerId' | 'workerName'> &
  Partial<Pick<ShiftOperationEvent, 'fromLaneId' | 'fromLaneName' | 'toLaneId' | 'toLaneName'>>

function createShiftOperationEvent(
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

function workerOperationEvent(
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

function isRecordableShiftChange(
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

function occupancyMinutesFromEffectiveAt(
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

function withOccupancyPatch(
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
function snapshotDraft(d: ShiftDraft): string {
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

export function AppProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const initialCache = useMemo(() => {
    const cached = loadAppDataCache()
    return cached ? normalizeAppData(cached, activeModule(loadSession())) : null
  }, [])
  const [data, setData] = useState<AppData>(() => initialCache ?? emptyData)
  const persistedDataRef = useRef<AppData>(initialCache ?? emptyData)
  const [loading, setLoading] = useState(() => !initialCache)
  const [refreshing, setRefreshing] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [assignProgress, setAssignProgress] = useState(0)
  const assignProgressRef = useRef(0)
  const assigningRef = useRef(false)
  const setProgress = useCallback((value: number) => {
    const next = Math.max(0, Math.min(100, Math.round(value)))
    assignProgressRef.current = next
    setAssignProgress(next)
  }, [])
  const [error, setError] = useState<string | null>(null)
  const [user, setUser] = useState<SessionUser | null>(() => loadSession())
  const [assignmentModes, setAssignmentModes] = useState<AssignmentModes>(
    DEFAULT_ASSIGNMENT_MODES,
  )
  const [roundMinutes, setRoundMinutes] = useState({
    selectors: 120,
    inspectors: 120,
    security: 120,
    rostering: 120,
  })
  const [staggerRoundsSetting, setStaggerRoundsSetting] = useState({
    selectors: false,
    inspectors: false,
    security: false,
    rostering: false,
  })
  const [selectorRoundHours, setSelectorRoundHours] =
    useState<SelectorRoundHoursSettings>(EMPTY_SELECTOR_ROUND_HOURS)
  const [orgProfile, setOrgProfile] = useState<{
    name: string
    logo: string
    portalContacts?: { id: string; name: string; role: string; phone: string }[]
  }>({ name: '', logo: '' })
  const roundMinutesRef = useRef(roundMinutes)
  roundMinutesRef.current = roundMinutes
  const staggerRef = useRef(staggerRoundsSetting)
  staggerRef.current = staggerRoundsSetting
  const selectorRoundHoursRef = useRef(selectorRoundHours)
  selectorRoundHoursRef.current = selectorRoundHours
  const view = viewFromPath(location.pathname)
  const [shiftStep, setShiftStepState] = useState<ShiftStep>(() => restoreStep())
  const [draft, setDraftState] = useState<ShiftDraft | null>(() => restoreDraft())
  /** Block clearDraftStorage until encrypted draft hydrate finishes (avoids wipe-on-refresh). */
  const [draftStorageReady, setDraftStorageReady] = useState(
    () => restoreDraft() != null,
  )
  const setDraft = useCallback<Dispatch<SetStateAction<ShiftDraft | null>>>((action) => {
    setDraftState((current) => {
      const next = typeof action === 'function' ? action(current) : action
      if (current?.signOff?.signedAt && next && next.id === current.id) {
        if (
          next.signOff?.signedAt &&
          next.signOff.signedAt !== current.signOff.signedAt
        ) {
          return { ...current, signOff: next.signOff }
        }
        return current
      }
      return next
    })
  }, [])
  /** Restored drafts were already persisted → treat as dirty until discarded/saved clean. */
  const [draftDirty, setDraftDirty] = useState(() => restoreDraft() != null)
  const draftDirtyRef = useRef(draftDirty)
  draftDirtyRef.current = draftDirty
  const draftLiveRef = useRef(draft)
  draftLiveRef.current = draft
  const editLockRef = useRef<ShiftEditLockRequest | null>(null)
  const loadShiftFromHistoryRef = useRef<(id: string) => void>(() => {})
  const openingShiftRef = useRef(false)
  const openShiftGenerationRef = useRef(0)
  const draftBaselineRef = useRef<string | null>(null)
  const beginRemovalRef = useRef<(workerId: string) => void>(() => {})
  const [healing, setHealing] = useState(false)
  const [healPlan, setHealPlan] = useState<{
    healed: SelfHealPlan
    manual: SelfHealPlan
  } | null>(null)
  const [unfreezePrompt, setUnfreezePrompt] = useState<import('../types').UnfreezePrompt | null>(null)
  const laneHoursKey = data.lanes
    .map(
      (lane) =>
        `${lane.id}:${lane.roundsDisabled ? 'rounds-off' : 'rounds-on'}:${(lane.activeHours ?? [])
          .map((span) => `${span.start}-${span.end}`)
          .join(',')}`,
    )
    .join('|')

  useEffect(() => {
    setDraft((current) => {
      if (!current?.rounds?.length) return current
      // Count available workers for peak hours check
      const availableWorkers = (current.presentWorkerIds ?? []).filter(Boolean).length
      const applied = applyLaneActivityHours(
        current.rounds,
        data.lanes,
        current.warnings,
        current.staffingOverrides,
        current.peakHoursOverrides,
        availableWorkers,
      )
      if (!applied.changed) return current
      return {
        ...current,
        rounds: applied.rounds,
        warnings: applied.warnings,
      }
    })
  }, [laneHoursKey, draft?.id, data.lanes])

  const dataRef = useRef(data)
  dataRef.current = data
  const syncTimer = useRef<number | null>(null)
  const pendingSaveRef = useRef<AppData | null>(null)
  const persistInFlightRef = useRef(false)
  const persistFlightRef = useRef<Promise<void>>(Promise.resolve())
  const skipNextSync = useRef(true)
  const userRef = useRef(user)
  userRef.current = user

  const adoptCleanDraft = useCallback((next: ShiftDraft) => {
    draftBaselineRef.current = snapshotDraft(next)
    setDraftDirty(false)
    setDraft(next)
  }, [])

  const restoreDraftSnapshot = useCallback((snapshot: ShiftDraft) => {
    setDraft(JSON.parse(JSON.stringify(snapshot)) as ShiftDraft)
  }, [])

  const releaseHeldEditLock = useCallback(async () => {
    const held = editLockRef.current
    if (!held) return
    editLockRef.current = null
    try {
      await releaseShiftEditLockRemote(held)
    } catch {
      /* best-effort */
    }
  }, [])

  const claimShiftEditLock = useCallback(
    async (args: ShiftEditLockRequest): Promise<boolean> => {
      try {
        await acquireShiftEditLockRemote(args)
        editLockRef.current = {
          date: args.date,
          shiftType: args.shiftType,
          audience: args.audience ?? 'inspector',
          ...(args.shiftId ? { shiftId: args.shiftId } : {}),
        }
        return true
      } catch (e) {
        reportUserError(e, {
          title:
            e instanceof ApiError && e.status === 409
              ? 'מנהל אחר עורך עכשיו'
              : 'לא ניתן להתחיל עריכה',
          fallback: 'לא ניתן לערוך את המשמרת כרגע. נסו שוב בעוד רגע.',
        })
        return false
      }
    },
    [],
  )

  const historyDetailsFlight = useRef<Promise<void> | null>(null)

  const applyRemoteData = useCallback((remote: AppData) => {
    const next = normalizeAppData(
      remote,
      activeModule(loadSession()),
    )
    skipNextSync.current = true
    dataRef.current = next
    persistedDataRef.current = next
    setData(next)
    saveAppDataCache(next)
    return next
  }, [])

  const ensureHistoryDetails = useCallback(async () => {
    if (!historyNeedsDetails(dataRef.current.history)) return
    if (historyDetailsFlight.current) {
      await historyDetailsFlight.current
      return
    }
    const flight = (async () => {
      try {
        const details = await fetchHistoryDetailsOnce(
          userRef.current?.module ?? undefined,
        )
        if (!historyNeedsDetails(dataRef.current.history)) return
        const knownIds = new Set(dataRef.current.history.map((s) => s.id))
        if (details.items.some((item) => !knownIds.has(item.id))) {
          // A shift was saved (here or by another manager) after our lite
          // load. Details alone cannot reconstruct it, and adopting the new
          // historyRevision would make the server omit history from now on,
          // hiding that shift until a hard reload. Refetch full data instead.
          const remote = await fetchAppData(userRef.current?.module ?? undefined)
          if (remote && !('unchanged' in remote && remote.unchanged)) {
            const full = remote as AppData
            if (!('historyOmitted' in full && full.historyOmitted)) {
              applyRemoteData(full)
              return
            }
          }
        }
        const next = {
          ...dataRef.current,
          history: mergeHistoryDetails(dataRef.current.history, details.items),
          historyRevision: details.historyRevision,
        }
        skipNextSync.current = true
        dataRef.current = next
        persistedDataRef.current = {
          ...persistedDataRef.current,
          history: next.history,
          historyRevision: next.historyRevision,
        }
        setData(next)
        saveAppDataCache(next)
      } catch {
        const remote = await fetchAppData(userRef.current?.module ?? undefined)
        if (remote && !('unchanged' in remote && remote.unchanged)) {
          const full = remote as AppData
          if (!('historyOmitted' in full && full.historyOmitted)) {
            applyRemoteData(full)
          }
        }
      }
    })()
    historyDetailsFlight.current = flight
    try {
      await flight
    } finally {
      if (historyDetailsFlight.current === flight) historyDetailsFlight.current = null
    }
  }, [applyRemoteData])

  const adoptFetchedData = useCallback(
    (remote: AppDataFetch) => {
      if (remote && 'unchanged' in remote && remote.unchanged) return null
      const incoming = remote as AppData & {
        historyOmitted?: boolean
        history?: AppData['history']
      }
      const previous = dataRef.current.history
      const history = incoming.historyOmitted
        ? previous
        : carryHistoryDetails(incoming.history ?? [], previous)
      const next = applyRemoteData({
        ...incoming,
        history,
      })
      if (historyNeedsDetails(next.history)) void ensureHistoryDetails()
      return next
    },
    [applyRemoteData, ensureHistoryDetails],
  )

  const setView = useCallback(
    (v: View) => {
      if (
        draftDirty &&
        !window.confirm('יש שינויים שלא נשמרו. לצאת בכל זאת?')
      ) {
        return
      }
      if (!allowLeaveUnsaved()) return
      navigate(pathForView(v))
    },
    [draftDirty, navigate],
  )

  const setShiftStep = useCallback((s: ShiftStep) => {
    setShiftStepState(s)
  }, [])

  // Persist draft only after a real edit. Opening/viewing a saved shift stays
  // in memory without creating a disk draft until something changes.
  useEffect(() => {
    if (!draftStorageReady) return
    if (!draft) {
      setDraftDirty(false)
      draftBaselineRef.current = null
      clearDraftStorage()
      return
    }
    const baseline = draftBaselineRef.current
    const dirty = baseline === null || snapshotDraft(draft) !== baseline
    setDraftDirty(dirty)
    if (dirty) {
      saveDraftJson(JSON.stringify(draft), false)
      saveShiftStep(shiftStep)
    } else {
      clearDraftStorage()
    }
  }, [draft, shiftStep, draftStorageReady])

  // Leaving the shift flow without edits should not keep a phantom draft in memory.
  useEffect(() => {
    const onShift =
      location.pathname === '/shift' || location.pathname.startsWith('/shift/')
    if (onShift) openingShiftRef.current = false
    const loadingHistoryItem = /^\/history\/[^/]+\/?$/.test(location.pathname)
    if (onShift || loadingHistoryItem || openingShiftRef.current || !draft) return
    const baseline = draftBaselineRef.current
    if (baseline !== null && snapshotDraft(draft) === baseline) {
      setDraft(null)
      clearDraftStorage()
      setShiftStepState('lanes')
    }
  }, [location.pathname, draft])

  const handleAuthFailure = useCallback(() => {
    clearClientAuthStorage()
    setUser(null)
    draftBaselineRef.current = null
    setDraftDirty(false)
    setDraft(null)
    setData(emptyData)
    dataRef.current = emptyData
    persistedDataRef.current = emptyData
    navigate('/login', { replace: true })
  }, [navigate])

  /** Serialize full-state saves and merge local edits onto the newest server revision. */
  const drainPersist = useCallback(async () => {
    if (persistInFlightRef.current) {
      await persistFlightRef.current
      return
    }
    // Nothing queued — skip the syncing spinner and empty work loop.
    if (!pendingSaveRef.current) return
    persistInFlightRef.current = true
    let resolveFlight: () => void = () => undefined
    let rejectFlight: (err: unknown) => void = () => undefined
    const flight = new Promise<void>((resolve, reject) => {
      resolveFlight = resolve
      rejectFlight = reject
    })
    // Prevent unhandledrejection when no concurrent caller awaits persistFlightRef.
    flight.catch(() => undefined)
    persistFlightRef.current = flight
    setSyncing(true)
    let failed: unknown = null
    let conflictRetries = 0
    try {
      if (historyNeedsDetails(dataRef.current.history)) {
        await ensureHistoryDetails()
      }
      while (pendingSaveRef.current) {
        const snapshot = pendingSaveRef.current
        pendingSaveRef.current = null
        const expectedRevision = dataRef.current.revision ?? 0
        const history = snapshot.history.map((shift) => {
          if (!shift.historyLite) return shift
          const current = dataRef.current.history.find((item) => item.id === shift.id)
          if (!current || current.historyLite) return shift
          const rest = withoutHistoryLite(shift)
          return {
            ...rest,
            ...(current.explanations ? { explanations: current.explanations } : {}),
            ...(current.shiftEvents ? { shiftEvents: current.shiftEvents } : {}),
            ...(current.shiftOperationEvents
              ? { shiftOperationEvents: current.shiftOperationEvents }
              : {}),
          }
        })
        try {
          const saved = await saveAppDataRemote({
            ...snapshot,
            history,
            revision: expectedRevision,
          })
          skipNextSync.current = true
          dataRef.current = saved
          persistedDataRef.current = saved
          setData(saved)
          saveAppDataCache(saved)
          setError(null)
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            handleAuthFailure()
            throw e
          }
          if (e instanceof ApiError && e.status === 409 && e.current) {
            const server = normalizeAppData(
              e.current,
              activeModule(loadSession()),
            )
            const latestLocal = pendingSaveRef.current ?? snapshot
            pendingSaveRef.current = null
            const rebased = normalizeAppData(
              {
                ...mergeConcurrentAppData(persistedDataRef.current, latestLocal, server),
                revision: server.revision,
              },
              activeModule(loadSession()),
            )
            persistedDataRef.current = server
            skipNextSync.current = true
            dataRef.current = rebased
            setData(rebased)
            saveAppDataCache(rebased)
            conflictRetries += 1
            if (conflictRetries >= 6) {
              const conflictMessage =
                'נתוני השרת השתנו שוב בזמן השמירה. השינוי המקומי נשמר במסך; נסה לשמור שוב בעוד רגע.'
              setError(conflictMessage)
              ensureSaveConflictNotice({ message: conflictMessage })
              throw e
            }
            pendingSaveRef.current = rebased
            setError(null)
            // Short backoff lets concurrent server writes settle before re-merging.
            await new Promise<void>((resolve) =>
              window.setTimeout(resolve, 150 * conflictRetries),
            )
            // Silent auto-merge retry — avoid alarming toasts on routine races.
            continue
          }
          setError(userErrorMessage(e, 'שמירה לשרת נכשלה'))
          // Avoid bell spam on transient network blips; conflict storm is handled above.
          throw e
        }
      }
    } catch (e) {
      failed = e
    } finally {
      persistInFlightRef.current = false
      setSyncing(false)
    }
    if (failed) {
      rejectFlight(failed)
      throw failed
    }
    if (pendingSaveRef.current) {
      try {
        await drainPersist()
      } catch (e) {
        rejectFlight(e)
        throw e
      }
    }
    resolveFlight()
  }, [ensureHistoryDetails, handleAuthFailure])

  const queuePersist = useCallback(
    (next: AppData) => {
      pendingSaveRef.current = next
      if (syncTimer.current) window.clearTimeout(syncTimer.current)
      syncTimer.current = window.setTimeout(() => {
        void drainPersist().catch(() => undefined)
      }, 100) // Reduced from 400ms to 100ms for faster saves
    },
    [drainPersist],
  )

  const flushPersist = useCallback(async () => {
    if (syncTimer.current) {
      window.clearTimeout(syncTimer.current)
      syncTimer.current = null
    }
    await drainPersist()
  }, [drainPersist])

  const readServerRevision = useCallback(async () => {
    const remote = await fetchAppData(userRef.current?.module ?? undefined)
    if (remote && 'unchanged' in remote && remote.unchanged) {
      return remote.revision
    }
    const fresh = applyRemoteData(remote as AppData)
    return fresh.revision ?? 0
  }, [applyRemoteData])

  const runWithFreshRevision = useCallback(
    async <T,>(action: (revision: number) => Promise<T>): Promise<T> => {
      await flushPersist()
      let revision = dataRef.current.revision ?? 0
      let lastError: unknown = null
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await action(revision)
        } catch (e) {
          lastError = e
          if (e instanceof ApiError && e.status === 401) {
            handleAuthFailure()
            throw e
          }
          if (!(e instanceof ApiError) || e.status !== 409) throw e
          const remote = e.current
            ? applyRemoteData(e.current)
            : null
          const next = remote
            ? (remote.revision ?? 0)
            : await readServerRevision()
          if (next === revision && attempt > 0) break
          revision = next
        }
      }
      throw lastError instanceof Error ? lastError : new Error('הפעולה נכשלה')
    },
    [flushPersist, handleAuthFailure, applyRemoteData, readServerRevision],
  )

  const patchData = useCallback(
    (updater: (prev: AppData) => AppData) => {
      setData((prev) => {
        const next = updater(prev)
        dataRef.current = next
        queuePersist(next)
        return next
      })
    },
    [queuePersist],
  )

  const refreshFromServer = useCallback(async () => {
    if (!userRef.current?.token) {
      setLoading(false)
      setRefreshing(false)
      return
    }
    const hasLocal =
      dataRef.current.workers.length > 0 || dataRef.current.lanes.length > 0
    if (hasLocal) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const knownRevision = hasLocal ? dataRef.current.revision : undefined
      const historyReady =
        hasLocal && !historyNeedsDetails(dataRef.current.history)
      const remote = await fetchAppData(
        userRef.current?.module ?? undefined,
        knownRevision,
        {
          liteHistory: true,
          knownHistoryRevision: historyReady
            ? dataRef.current.historyRevision
            : undefined,
        },
      )
      if (remote && 'unchanged' in remote && remote.unchanged) {
        if (historyNeedsDetails(dataRef.current.history)) {
          void ensureHistoryDetails()
        }
        return
      }
      adoptFetchedData(remote)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        handleAuthFailure()
        return
      }
      setError(userErrorMessage(e, 'לא ניתן להתחבר לשרת'))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [handleAuthFailure, adoptFetchedData, ensureHistoryDetails])

  const draftFromHistoryItem = useCallback(
    (item: ShiftSchedule, lanes: AppData['lanes']): ShiftDraft => {
      const gateManagerWorkerId = normalizeGateManagerId(
        item.gateManagerWorkerId,
        item.presentWorkerIds,
        dataRef.current.workers,
      )
      return withGateManagerSync(
        {
          id: item.id,
          date: item.date,
          shiftType: item.shiftType,
          audience: parseShiftAudience(item.audience),
          assignmentMode: assignmentModeOf(item),
          activeLaneIds: item.activeLaneIds,
          presentWorkerIds: item.presentWorkerIds,
          guestWorkerIds: item.guestWorkerIds,
          guestWorkers: item.guestWorkers,
          gateManagerWorkerId,
          trainingPairs: normalizeTrainingPairs(item.trainingPairs),
          assignments: padAssignments(
            item.assignments,
            lanes,
            item.activeLaneIds,
            item.staffingOverrides,
          ),
          rounds:
            usesRounds(item) && Array.isArray(item.rounds) ? item.rounds : [],
          workerWindows: item.workerWindows ?? {},
          workerWindowPresets: item.workerWindowPresets ?? [],
          windowAdjustments: item.windowAdjustments ?? {},
          defaultLateMinutes: item.defaultLateMinutes || undefined,
          staggerRounds: Boolean(item.staggerRounds),
          earlyLeaveAt: item.earlyLeaveAt,
          shiftDrops: item.shiftDrops,
          signOff: normalizeSignOff(item.signOff),
          frozenLaneIds: item.frozenLaneIds,
          laneReopenedAt: item.laneReopenedAt,
          seatSegments: item.seatSegments,
          seatSpan: item.seatSpan,
          isSelfHealed: item.isSelfHealed,
          shiftEvents: item.shiftEvents,
          shiftOperationEvents: item.shiftOperationEvents,
          warnings: [],
          unassignedWorkerIds: [],
          explanations: Array.isArray(item.explanations) ? item.explanations : [],
          staffingOverrides: normalizeStaffingOverrides(item.staffingOverrides),
          headcountStandard: normalizeHeadcountStandard(item.headcountStandard),
        },
        lanes,
      )
    },
    [],
  )

  /**
   * Quiet live sync: pull AppData when the org revision advances.
   * Covers shifts, incidents, customs brokers, workers, lanes, and catalogs
   * without flashing the loading/refreshing chrome.
   */
  const syncLiveFromServer = useCallback(async () => {
    if (!userRef.current?.token) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    if (persistInFlightRef.current || pendingSaveRef.current) return
    const hasLocal =
      dataRef.current.workers.length > 0 || dataRef.current.lanes.length > 0
    if (!hasLocal) return
    try {
      const remote = await fetchAppData(
        userRef.current?.module ?? undefined,
        dataRef.current.revision,
        {
          liteHistory: true,
          knownHistoryRevision: historyNeedsDetails(dataRef.current.history)
            ? undefined
            : dataRef.current.historyRevision,
        },
      )
      if (remote && 'unchanged' in remote && remote.unchanged) return
      if (persistInFlightRef.current || pendingSaveRef.current) return
      adoptFetchedData(remote)
      // If another manager saved the open shift and this tab has no local edits,
      // refresh the board in place so viewers see the change without a reload.
      const open = draftLiveRef.current
      if (open && !draftDirtyRef.current) {
        const item = dataRef.current.history.find((row) => row.id === open.id)
        if (item) {
          const next = draftFromHistoryItem(item, dataRef.current.lanes)
          if (snapshotDraft(next) !== snapshotDraft(open)) {
            adoptCleanDraft(next)
          }
        }
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        handleAuthFailure()
      }
      /* Keep the last good snapshot on transient network errors. */
    }
  }, [adoptCleanDraft, adoptFetchedData, draftFromHistoryItem, handleAuthFailure])

  const checkLogin = useCallback(async (phone: string) => {
    const result = await checkLoginRemote(phone)
    return { next: result.next, message: result.message }
  }, [])

  const login = useCallback(
    async (
      phone: string,
      password: string,
      opts?: {
        newPassword?: string
        newPasswordConfirm?: string
        rememberMe?: boolean
      },
    ) => {
      const session = await loginRemote(phone, password, opts)
      if ('next' in session && session.next) {
        if (session.next === 'change_password') return 'change_password'
        if (session.next === 'verify_email') {
          if (!session.challengeId || !session.emailHint) {
            throw new Error('לא התקבלו פרטי אימות דו־שלבי')
          }
          return {
            next: 'verify_email' as const,
            challengeId: session.challengeId,
            emailHint: session.emailHint,
          }
        }
        if (
          session.next === 'pending_approval' ||
          session.next === 'rejected' ||
          session.next === 'suspended' ||
          session.next === 'no_modules' ||
          session.next === 'await_email'
        ) {
          return { next: session.next, message: session.message }
        }
      }
      if (!('token' in session) || !session.token) {
        throw new Error(
          'message' in session && session.message
            ? session.message
            : 'לא התקבל טוקן התחברות',
        )
      }
      saveSession(session)
      setUser(session)
      navigate(
        session.role === 'super_admin'
          ? '/admin'
          : session.role === 'worker'
            ? workerPortalHomePath(session.module)
            : '/',
        { replace: true },
      )
    },
    [navigate],
  )

  const verifyLoginCode = useCallback(
    async (challengeId: string, code: string) => {
      const session = await verifyLoginCodeRemote(challengeId, code)
      saveSession(session)
      setUser(session)
      navigate(
        session.role === 'super_admin'
          ? '/admin'
          : session.role === 'worker'
            ? workerPortalHomePath(session.module)
            : '/',
        { replace: true },
      )
    },
    [navigate],
  )

  const requestPasswordReset = useCallback(async (phone: string) => {
    const result = await requestPasswordResetRemote(phone)
    return result.message || 'אם המספר רשום במערכת, נשלח קוד איפוס למייל המשויך.'
  }, [])

  const resendManagerTempPassword = useCallback(async (workerId: string) => {
    await resendManagerTempPasswordRemote(workerId)
  }, [])

  const updateOwnAvatar = useCallback(async (avatarUrl: string | null) => {
    const result = await updateOwnAvatarRemote(avatarUrl)
    setUser((current) => {
      if (!current) return current
      const next = { ...current, avatarUrl: result.avatarUrl }
      saveSession(next)
      return next
    })
  }, [])

  const logout = useCallback(() => {
    void releaseHeldEditLock()
    void logoutRemote().catch((err) => {
      console.error('Server logout failed', err)
    })
    clearClientAuthStorage()
    setUser(null)
    setAssignmentModes(DEFAULT_ASSIGNMENT_MODES)
    draftBaselineRef.current = null
    setDraftDirty(false)
    setDraft(null)
    setData(emptyData)
    dataRef.current = emptyData
    persistedDataRef.current = emptyData
    navigate('/login', { replace: true })
  }, [navigate, releaseHeldEditLock])

  const setModule = useCallback(
    (next: AppModule) => {
      if (!user || user.role !== 'org_manager' || user.module === next) return
      if (!user.modules[next]) return
      if (
        draftDirty &&
        !window.confirm('לעבור למודול האחר? הטיוטה הפתוחה תוסר.')
      ) {
        return
      }
      void releaseHeldEditLock()
      const updated = { ...user, module: next }
      clearAppDataCache()
      saveSession(updated)
      clearDraftStorage()
      draftBaselineRef.current = null
      setDraftDirty(false)
      setDraft(null)
      setData(emptyData)
      dataRef.current = emptyData
      persistedDataRef.current = emptyData
      setUser(updated)
      navigate('/', { replace: true })
    },
    [draftDirty, navigate, releaseHeldEditLock, user],
  )

  useEffect(() => {
    if (!user?.token || user.role !== 'org_manager') return
    let cancelled = false
    void fetchOrgSettings()
      .then((settings) => {
        if (!cancelled) {
          setAssignmentModes(normalizeAssignmentModes(settings.assignmentModes))
          if (settings.roundMinutes) {
            setRoundMinutes({
              selectors: Number(settings.roundMinutes.selectors) || 120,
              inspectors: Number(settings.roundMinutes.inspectors) || 120,
              security: Number(settings.roundMinutes.security) || 120,
              rostering: Number(settings.roundMinutes.rostering) || 120,
            })
          }
          if (settings.staggerRounds) {
            setStaggerRoundsSetting({
              selectors: settings.staggerRounds.selectors === true,
              inspectors: settings.staggerRounds.inspectors === true,
              security: settings.staggerRounds.security === true,
              rostering: settings.staggerRounds.rostering === true,
            })
          }
          if (settings.selectorRoundHours) {
            setSelectorRoundHours(
              normalizeSelectorRoundHours(settings.selectorRoundHours),
            )
          }
          if (settings.organization) setOrgProfile(settings.organization)
        }
      })
      .catch(() => {
        /* keep the built-in defaults until the next successful read */
      })
    return () => {
      cancelled = true
    }
  }, [user?.token, user?.role])

  const saveRoundMinutes = useCallback(
    async (minutes: {
      selectors: number
      inspectors: number
      security: number
      rostering: number
    }) => {
      const saved = await saveOrgSettings({
        assignmentModes,
        roundMinutes: minutes,
      })
      if (saved.roundMinutes) {
        setRoundMinutes({
          selectors: Number(saved.roundMinutes.selectors) || 120,
          inspectors: Number(saved.roundMinutes.inspectors) || 120,
          security: Number(saved.roundMinutes.security) || 120,
          rostering: Number(saved.roundMinutes.rostering) || 120,
        })
      }
    },
    [assignmentModes],
  )

  const saveStaggerRounds = useCallback(
    async (stagger: {
      selectors: boolean
      inspectors: boolean
      security: boolean
      rostering: boolean
    }) => {
      const saved = await saveOrgSettings({
        assignmentModes,
        roundMinutes,
        staggerRounds: stagger,
      })
      if (saved.staggerRounds) {
        setStaggerRoundsSetting({
          selectors: saved.staggerRounds.selectors === true,
          inspectors: saved.staggerRounds.inspectors === true,
          security: saved.staggerRounds.security === true,
          rostering: saved.staggerRounds.rostering === true,
        })
      }
    },
    [assignmentModes, roundMinutes],
  )

  const saveSelectorRoundHours = useCallback(
    async (hours: SelectorRoundHoursSettings) => {
      const saved = await saveOrgSettings({
        assignmentModes,
        roundMinutes,
        staggerRounds: staggerRoundsSetting,
        selectorRoundHours: normalizeSelectorRoundHours(hours),
      })
      if (saved.selectorRoundHours) {
        setSelectorRoundHours(
          normalizeSelectorRoundHours(saved.selectorRoundHours),
        )
      } else {
        setSelectorRoundHours(normalizeSelectorRoundHours(hours))
      }
    },
    [assignmentModes, roundMinutes, staggerRoundsSetting],
  )

  const saveOrgProfile = useCallback(
    async (profile: {
      name: string
      logo: string
      portalContacts?: { id: string; name: string; role: string; phone: string }[]
    }) => {
      const saved = await saveOrgSettings({ profile })
      if (saved.organization) {
        setOrgProfile(saved.organization)
        setUser((current) => {
          if (!current) return current
          const next = { ...current, orgName: saved.organization!.name }
          saveSession(next)
          return next
        })
      }
    },
    [],
  )

  const saveAssignmentModes = useCallback(async (modes: AssignmentModes) => {
    const saved = await saveOrgSettings({
      assignmentModes: normalizeAssignmentModes(modes),
      roundMinutes,
    })
    setAssignmentModes(normalizeAssignmentModes(saved.assignmentModes))
    if (saved.roundMinutes) {
      setRoundMinutes({
        selectors: Number(saved.roundMinutes.selectors) || 120,
        inspectors: Number(saved.roundMinutes.inspectors) || 120,
        security: Number(saved.roundMinutes.security) || 120,
        rostering: Number(saved.roundMinutes.rostering) || 120,
      })
    }
  }, [])

  useEffect(() => {
    if (
      !user?.token ||
      (user.role !== 'org_manager' &&
        user.role !== 'worker' &&
        user.role !== 'super_admin')
    ) {
      return
    }
    let stop = false
    const tick = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return
      try {
        const fresh = await refreshSessionRemote()
        if (stop) return
        const prev = loadSession()
        const module =
          prev?.module && fresh.modules?.[prev.module] ? prev.module : fresh.module
        const next = {
          ...fresh,
          token: fresh.token,
          module,
          rememberMe: prev?.rememberMe !== false,
        }
        const changed =
          prev?.role !== next.role ||
          Boolean(prev?.isOrgManager) !== Boolean(next.isOrgManager) ||
          Boolean(prev?.modules.selectors) !== Boolean(next.modules?.selectors) ||
          Boolean(prev?.modules.inspectors) !== Boolean(next.modules?.inspectors) ||
          Boolean(prev?.modules.security) !== Boolean(next.modules?.security) ||
          prev?.module !== next.module ||
          (prev?.avatarUrl || null) !== (next.avatarUrl || null)
        saveSession(next)
        if (changed) setUser(next)
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) handleAuthFailure()
      }
    }
    void tick()
    const timer = window.setInterval(() => void tick(), 20000)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [user?.token, user?.role, handleAuthFailure])

  useEffect(() => {
    if (!user?.token || user.role !== 'org_manager') {
      setLoading(false)
      setRefreshing(false)
      return
    }
    let cancelled = false
    void (async () => {
      const draftReady = hydrateDraftStorage()
      try {
        const hydrated = await hydrateAppDataCache()
        if (cancelled) return
        if (hydrated) {
          const next = normalizeAppData(hydrated, activeModule(loadSession()))
          skipNextSync.current = true
          dataRef.current = next
          persistedDataRef.current = next
          setData(next)
          setLoading(false)
          setRefreshing(true)
          if (historyNeedsDetails(next.history)) void ensureHistoryDetails()
        }
      } catch {
        /* A missing cache still continues to the server read. */
      }
      if (!cancelled) void refreshFromServer()
      try {
        const draftHydrated = await draftReady
        if (cancelled) return
        if (draftHydrated.draftJson) {
          // Clean disk copies are phantoms (open with no edits) — drop them.
          // Only restore drafts that had unsaved changes.
          if (draftHydrated.clean) {
            clearDraftStorage()
          } else {
            const restored = restoreDraft()
            setDraftState((current) => current ?? restored)
            draftBaselineRef.current = null
            setDraftDirty(Boolean(restored))
            if (draftHydrated.shiftStep) {
              setShiftStepState((current) => current || restoreStep())
            }
          }
        }
      } finally {
        if (!cancelled) setDraftStorageReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user?.token, user?.role, user?.module, refreshFromServer, ensureHistoryDetails])

  // Live collaboration: Socket.IO where a long-lived API exists (local).
  // On Vercel serverless there is no socket server — fall back to quiet HTTP poll.
  useEffect(() => {
    if (!user?.token || user.role !== 'org_manager' || !user.module) return
    let stop = false
    let inFlight = false
    let pending = false
    let pollTimer: number | null = null
    const POLL_MS = 5_000

    const pull = async () => {
      if (stop) return
      if (inFlight) {
        pending = true
        return
      }
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return
      }
      inFlight = true
      try {
        await syncLiveFromServer()
      } finally {
        inFlight = false
        if (pending && !stop) {
          pending = false
          void pull()
        }
      }
    }

    const startPoll = () => {
      if (pollTimer != null || stop) return
      void pull()
      pollTimer = window.setInterval(() => void pull(), POLL_MS)
    }
    const stopPoll = () => {
      if (pollTimer == null) return
      window.clearInterval(pollTimer)
      pollTimer = null
    }

    const stopSocket = startLiveSync(user.module, {
      onRevision: (event) => {
        const known = dataRef.current.revision ?? 0
        if (event.revision > known) void pull()
      },
      onConnectionChange: (connected) => {
        if (connected) {
          stopPoll()
          void pull()
          return
        }
      },
      onUnavailable: () => {
        startPoll()
      },
    })

    const onVisible = () => {
      if (document.visibilityState === 'visible') void pull()
    }
    const onOnline = () => void pull()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)

    return () => {
      stop = true
      stopPoll()
      stopSocket()
      stopLiveSync()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [user?.token, user?.role, user?.module, syncLiveFromServer])

  // Exclusive edit lock while a manager actively edits on /shift.
  // Any manager may start when free; a second manager is blocked from parallel edits.
  // Signed-off shifts are view-only and do not take a lock.
  useEffect(() => {
    if (!user?.token || user.role !== 'org_manager' || !draft) return
    if (draft.signOff?.signedAt) return
    const onShift =
      location.pathname === '/shift' || location.pathname.startsWith('/shift/')
    if (!onShift) return

    let stop = false
    const body: ShiftEditLockRequest = {
      date: draft.date,
      shiftType: draft.shiftType,
      audience: draft.audience ?? 'inspector',
      shiftId: draft.id,
    }

    const kickOut = () => {
      editLockRef.current = null
      draftBaselineRef.current = null
      setDraftDirty(false)
      setDraft(null)
      clearDraftStorage()
      notify.error(
        'עריכה חסומה',
        'מנהל אחר עורך את המשמרת הזו עכשיו — לא ניתן לשנות במקביל. חזרו אחרי שהוא ייצא מהעריכה.',
      )
      navigate('/', { replace: true })
    }

    const ensure = async () => {
      const ok = await claimShiftEditLock(body)
      if (stop) return
      if (!ok) kickOut()
    }

    void ensure()
    const timer = window.setInterval(() => {
      const held = editLockRef.current
      if (!held || stop) return
      void heartbeatShiftEditLockRemote(held).catch((e) => {
        if (e instanceof ApiError && e.status === 409 && !stop) kickOut()
      })
    }, 15_000)

    const releaseOnUnload = () => {
      const held = editLockRef.current
      if (!held) return
      const module = loadSession()?.module
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      }
      if (module) headers['X-App-Module'] = module
      try {
        void fetch('/api/shift-edit-locks', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'release', ...held }),
          credentials: 'same-origin',
          keepalive: true,
        })
      } catch {
        /* ignore */
      }
      editLockRef.current = null
    }
    window.addEventListener('pagehide', releaseOnUnload)

    return () => {
      stop = true
      window.clearInterval(timer)
      window.removeEventListener('pagehide', releaseOnUnload)
      void releaseHeldEditLock()
    }
  }, [
    claimShiftEditLock,
    draft?.audience,
    draft?.date,
    draft?.id,
    draft?.shiftType,
    draft?.signOff?.signedAt,
    location.pathname,
    navigate,
    releaseHeldEditLock,
    user?.role,
    user?.token,
  ])

  // Redirect unauthenticated users away from app routes. Unknown paths stay on the 404 page.
  useEffect(() => {
    const path = location.pathname.replace(/\/+$/, '') || '/'
    const isPublic =
      path === '/' ||
      path === '/welcome' ||
      path === '/login' ||
      path === '/privacy' ||
      path === '/register' ||
      path === '/help' ||
      path === '/report' ||
      path === '/algorithm'
    const isWorkerPath =
      path === '/worker' ||
      path.startsWith('/worker/') ||
      path === '/portal' ||
      path.startsWith('/portal/')
    if (!isPublic && !isAppPath(path) && !isWorkerPath) return
    if (!user && !isPublic) {
      navigate('/', { replace: true })
    }
    if (
      user?.role === 'super_admin' &&
      path !== '/admin' &&
      path !== '/admin/errors' &&
      !isPublic
    ) {
      navigate('/admin', { replace: true })
    }
    if (
      user?.role === 'org_manager' &&
      (path === '/login' ||
        path === '/register' ||
        path === '/admin' ||
        path === '/admin/errors' ||
        isWorkerPath)
    ) {
      navigate('/', { replace: true })
    }
    if (
      user?.role === 'worker' &&
      (path === '/login' ||
        path === '/register' ||
        path === '/admin' ||
        path === '/admin/errors' ||
        isAppPath(path))
    ) {
      navigate(workerPortalHomePath(user.module), { replace: true })
    }
  }, [user, location.pathname, navigate])

  // Deep-link: /history/:id → load shift.
  // Edit requires a free slot (or this manager already editing). View of signed-off skips the lock.
  useEffect(() => {
    const m = location.pathname.match(/^\/history\/([^/]+)\/?$/)
    if (!m || !user || loading) return
    const id = decodeURIComponent(m[1])
    const item = data.history.find((h) => h.id === id)
    if (!item) {
      if (!loading && data.history.length > 0) navigate('/history', { replace: true })
      return
    }
    if (openingShiftRef.current) return
    loadShiftFromHistoryRef.current(id)
  }, [location.pathname, user, loading, data.history, navigate])

  const toSchedule = useCallback((d: ShiftDraft): ShiftSchedule => {
    const now = new Date().toISOString()
    const overrides = normalizeStaffingOverrides(d.staffingOverrides)
    const headcountStandard = normalizeHeadcountStandard(d.headcountStandard)
    const gateManagerWorkerId = d.gateManagerWorkerId?.trim() || undefined
    return {
      id: d.id,
      date: d.date,
      shiftType: d.shiftType,
      activeLaneIds: d.activeLaneIds,
      presentWorkerIds: d.presentWorkerIds,
      ...(d.guestWorkerIds?.length ? { guestWorkerIds: d.guestWorkerIds } : {}),
      ...(d.guestWorkers?.length ? { guestWorkers: d.guestWorkers } : {}),
      ...(gateManagerWorkerId ? { gateManagerWorkerId } : {}),
      ...(d.trainingPairs?.length
        ? { trainingPairs: normalizeTrainingPairs(d.trainingPairs) }
        : {}),
      assignmentMode: usesRounds(d) ? 'rounds' : 'single',
      assignments: usesRounds(d) ? [] : stripEmpty(d.assignments),
      ...(d.audience === 'selector' || d.audience === 'security'
        ? { audience: d.audience }
        : {}),
      ...(usesRounds(d)
        ? {
            rounds: d.rounds ?? [],
            ...(d.staggerRounds ? { staggerRounds: true } : {}),
          }
        : {}),
      // Personal hours apply to inspectors too (board weight, afternoon continue).
      ...(Object.keys(d.workerWindows ?? {}).length > 0
        ? { workerWindows: d.workerWindows }
        : {}),
      ...(d.workerWindowPresets?.length
        ? { workerWindowPresets: d.workerWindowPresets }
        : {}),
      ...(Object.keys(d.windowAdjustments ?? {}).length > 0
        ? { windowAdjustments: d.windowAdjustments }
        : {}),
      ...(d.defaultLateMinutes
        ? { defaultLateMinutes: Number(d.defaultLateMinutes) || undefined }
        : {}),
      ...(Object.keys(overrides).length > 0
        ? { staffingOverrides: overrides }
        : {}),
      ...(headcountStandard != null ? { headcountStandard } : {}),
      explanations: (d.explanations ?? [])
        .filter(
          (item) =>
            item.laneId &&
            item.workerId &&
            Array.isArray(item.reasons) &&
            item.reasons.length > 0,
        )
        .map((item) => ({
          laneId: item.laneId,
          workerId: item.workerId,
          reasons: item.reasons,
          ...(item.decision ? { decision: item.decision } : {}),
          ...(item.candidateRanking ? { candidateRanking: item.candidateRanking } : {}),
          ...(item.laneSummary ? { laneSummary: item.laneSummary } : {}),
        })),
      ...(d.earlyLeaveAt && Object.keys(d.earlyLeaveAt).length > 0
        ? { earlyLeaveAt: d.earlyLeaveAt }
        : {}),
      ...(d.shiftDrops?.length ? { shiftDrops: d.shiftDrops } : {}),
      ...(d.signOff?.signedAt ? { signOff: d.signOff } : {}),
      ...(d.isSelfHealed ? { isSelfHealed: true } : {}),
      ...(d.seatSegments?.length
        ? { seatSegments: d.seatSegments, seatSpan: d.seatSpan }
        : {}),
      ...(d.frozenLaneIds?.length ? { frozenLaneIds: d.frozenLaneIds } : {}),
      ...(d.laneReopenedAt && Object.keys(d.laneReopenedAt).length > 0
        ? { laneReopenedAt: d.laneReopenedAt }
        : {}),
      ...(d.shiftEvents?.length ? { shiftEvents: d.shiftEvents } : {}),
      ...(d.shiftOperationEvents?.length
        ? { shiftOperationEvents: d.shiftOperationEvents }
        : {}),
      ...(d.quality?.score != null && d.quality.legal
        ? {
            assignmentQuality: {
              score: d.quality.score,
              at: now,
            },
          }
        : {}),
      createdAt: now,
      updatedAt: now,
    }
  }, [])

  const startShift = useCallback(
    (_audience: ShiftAudience = 'inspector') => {
      void _audience
      const module = activeModule(user)
      const lockedAudience: ShiftAudience = audienceForModule(module)
      const assignmentMode = assignmentModes[module]
      const models = resolveShiftModels(data.shiftModels, module)
      const catalog = models.map((model) => model.id as ShiftType)
      const clock = currentShiftModel(models)
      const shiftType = catalog.includes(clock.model.id as ShiftType)
        ? (clock.model.id as ShiftType)
        : (catalog[0] ?? 'morning')
      void (async () => {
        const shiftId = uuid()
        const locked = await claimShiftEditLock({
          date: clock.date,
          shiftType,
          audience: lockedAudience,
          shiftId,
        })
        if (!locked) return
        const continuing = collectContinuingAttendance({
          history: data.history,
          date: clock.date,
          shiftType,
          audience: lockedAudience,
          catalog: data.workerWindowPresets,
          models,
        })

        adoptCleanDraft(
          withGateManagerSync(
            {
              id: shiftId,
              date: clock.date,
              shiftType,
              audience: lockedAudience,
              assignmentMode,
              activeLaneIds: [],
              presentWorkerIds: continuing.workerIds,
              gateManagerWorkerId: continuing.gateManagerWorkerId,
              assignments: [],
              rounds: [],
              workerWindows: continuing.workerWindows,
              windowAdjustments: continuing.windowAdjustments,
              defaultLateMinutes: undefined,
              staggerRounds: staggerRef.current[module],
              warnings: [],
              unassignedWorkerIds: [],
              explanations: [],
              quality: undefined,
              staffingOverrides: {},
              headcountStandard: undefined,
            },
            data.lanes,
          ),
        )
        setShiftStep('lanes')
        setView('shift')
      })()
    },
    [
      adoptCleanDraft,
      assignmentModes,
      claimShiftEditLock,
      data.history,
      data.lanes,
      data.shiftModels,
      data.workerWindowPresets,
      setShiftStep,
      setView,
      user?.module,
    ],
  )

  const discardDraft = useCallback(() => {
    void releaseHeldEditLock()
    draftBaselineRef.current = null
    setDraftDirty(false)
    setDraft(null)
    clearDraftStorage()
    setShiftStep('lanes')
    setView('home')
  }, [releaseHeldEditLock, setShiftStep, setView])

  const updateDraftMeta = useCallback(
    (
      patch: Partial<
        Pick<ShiftDraft, 'date' | 'shiftType' | 'headcountStandard'>
      >,
    ) => {
      setDraft((d) => {
        if (!d) return d
        const nextPatch = { ...patch }
        if ('headcountStandard' in nextPatch) {
          nextPatch.headcountStandard = normalizeHeadcountStandard(
            nextPatch.headcountStandard,
          )
        }
        const typeChanged =
          nextPatch.shiftType != null && nextPatch.shiftType !== d.shiftType
        const dateChanged =
          nextPatch.date != null && nextPatch.date !== d.date
        if (!typeChanged && !dateChanged) return { ...d, ...nextPatch }
        const nextDate = nextPatch.date ?? d.date
        const nextType = (nextPatch.shiftType ?? d.shiftType) as ShiftType
        const models = resolveShiftModels(data.shiftModels, activeModule(user))
        const continuing = collectContinuingAttendance({
          history: data.history,
          date: nextDate,
          shiftType: nextType,
          audience: d.audience ?? 'inspector',
          catalog: data.workerWindowPresets,
          models,
        })
        return withGateManagerSync(
          {
            ...d,
            ...nextPatch,
            id: uuid(),
            signOff: undefined,
            frozenLaneIds: undefined,
            frozenLanes: undefined,
            laneReopenedAt: undefined,
            assignments: [],
            rounds: [],
            explanations: [],
            quality: undefined,
            warnings: [],
            unassignedWorkerIds: [],
            presentWorkerIds: continuing.workerIds,
            workerWindows: continuing.workerWindows,
            windowAdjustments: continuing.windowAdjustments,
            defaultLateMinutes: undefined,
            gateManagerWorkerId: continuing.gateManagerWorkerId,
          },
          data.lanes,
        )
      })
    },
    [data.history, data.lanes, data.shiftModels, data.workerWindowPresets, user?.module],
  )

  const toggleLane = useCallback((laneId: string) => {
    setDraft((d) => {
      if (!d) return d
      const has = d.activeLaneIds.includes(laneId)
      const lane = data.lanes.find((l) => l.id === laneId)
      if (usesRounds(d) && lane?.roundsDisabled && !has) return d
      const turningOffGate = has && lane && isGateManagerLane(lane)
      const activeLaneIds = has
        ? d.activeLaneIds.filter((id) => id !== laneId)
        : [...d.activeLaneIds, laneId]
      return withGateManagerSync(
        {
          ...d,
          activeLaneIds,
          ...(turningOffGate ? { gateManagerWorkerId: undefined } : {}),
        },
        data.lanes,
      )
    })
  }, [data.lanes])

  const applyLaneSelection = useCallback(
    (laneIds: string[], staffingOverrides?: StaffingOverrides) => {
      setDraft((d) => {
        if (!d) return d
        const known = new Set(data.lanes.map((l) => l.id))
        let activeLaneIds = laneIds.filter((id) => {
          const lane = data.lanes.find((item) => item.id === id)
          return known.has(id) && !(usesRounds(d) && lane?.roundsDisabled)
        })
        const nextOverrides =
          staffingOverrides != null
            ? normalizeStaffingOverrides(staffingOverrides)
            : d.staffingOverrides
        const gateLane = findGateManagerLane(data.lanes)
        // Keep gate station active when a gate manager is designated.
        if (
          d.gateManagerWorkerId &&
          gateLane &&
          !activeLaneIds.includes(gateLane.id)
        ) {
          activeLaneIds = [...activeLaneIds, gateLane.id]
        }
        return withGateManagerSync(
          {
            ...d,
            activeLaneIds,
            staffingOverrides: nextOverrides,
            assignments: padAssignments(
              d.assignments,
              data.lanes,
              activeLaneIds,
              nextOverrides,
            ),
          },
          data.lanes,
        )
      })
    },
    [data.lanes],
  )

  const applyPresentSelection = useCallback(
    (
      workerIds: string[],
      opts?: {
        gateManagerWorkerId?: string | null
        workerWindows?: Record<string, string>
        windowAdjustments?: Record<
          string,
          { lateMinutes?: number; earlyMinutes?: number }
        >
      },
    ) => {
      setDraft((d) => {
        if (!d) return d
        const known = new Set(
          data.workers
            .filter((w) => w.status === 'active' && w.isInspector)
            .map((w) => w.id),
        )
        const guestKeep = new Set(d.guestWorkerIds ?? [])
        let presentWorkerIds = workerIds.filter(
          (id) => known.has(id) || guestKeep.has(id),
        )
        const guestWorkerIds = (d.guestWorkerIds ?? []).filter((id) =>
          presentWorkerIds.includes(id),
        )
        const gateManagerWorkerId = normalizeGateManagerId(
          opts?.gateManagerWorkerId !== undefined
            ? opts.gateManagerWorkerId
            : d.gateManagerWorkerId,
          presentWorkerIds,
          data.workers,
        )
        if (
          gateManagerWorkerId &&
          !presentWorkerIds.includes(gateManagerWorkerId)
        ) {
          presentWorkerIds = [...presentWorkerIds, gateManagerWorkerId]
        }
        const presentSet = new Set(presentWorkerIds)
        const overrides = d.staffingOverrides
        const assignments = padAssignments(
          d.assignments,
          data.lanes,
          d.activeLaneIds,
          overrides,
        ).map((a) => {
          const workerIdsNext = a.workerIds.map((id) =>
            id && presentSet.has(id) ? id : '',
          )
          const lane = data.lanes.find((l) => l.id === a.laneId)
          const std = effectiveStaffingStandard(lane, overrides)
          while (
            workerIdsNext.length > std &&
            !workerIdsNext[workerIdsNext.length - 1]
          ) {
            workerIdsNext.pop()
          }
          return { ...a, workerIds: workerIdsNext }
        })
        return withGateManagerSync(
          {
            ...d,
            presentWorkerIds,
            guestWorkerIds: guestWorkerIds.length ? guestWorkerIds : undefined,
            guestWorkers: guestWorkerIds.length
              ? (d.guestWorkers ?? []).filter((guest) => guestWorkerIds.includes(guest.id))
              : undefined,
            gateManagerWorkerId,
            assignments,
            ...(opts?.workerWindows ? { workerWindows: opts.workerWindows } : {}),
            ...(opts?.windowAdjustments
              ? {
                  windowAdjustments: {
                    ...(d.windowAdjustments ?? {}),
                    ...opts.windowAdjustments,
                  },
                }
              : {}),
          },
          data.lanes,
        )
      })
    },
    [data.lanes, data.workers],
  )

  const setLaneStaffingStandard = useCallback(
    (laneId: string, standard: StaffingStandard) => {
      setDraft((d) => {
        if (!d || d.signOff?.signedAt) return d
        const catalog = data.lanes.find((l) => l.id === laneId)
        const max = laneMaxStaffing(catalog)
        const clamped = clampStaffingStandard(standard)
        const nextValue = (clamped > max ? max : clamped) as StaffingStandard
        const nextOverrides = { ...normalizeStaffingOverrides(d.staffingOverrides) }
        // Default shift תקן is 1 — only persist overrides above the default.
        if (nextValue === DEFAULT_SHIFT_STAFFING) {
          delete nextOverrides[laneId]
        } else {
          nextOverrides[laneId] = nextValue
        }
        if (usesRounds(d)) {
          return {
            ...d,
            staffingOverrides: nextOverrides,
          }
        }
        return {
          ...d,
          staffingOverrides: nextOverrides,
          assignments: padAssignments(
            d.assignments,
            data.lanes,
            d.activeLaneIds,
            nextOverrides,
          ),
        }
      })
    },
    [data.lanes],
  )

  const toggleWorker = useCallback((workerId: string) => {
    if (
      draft &&
      !draft.signOff?.signedAt &&
      draft.presentWorkerIds.includes(workerId) &&
      workerIsSeated(draft, workerId)
    ) {
      beginRemovalRef.current(workerId)
      return
    }
    setDraft((d) => {
      if (!d) return d
      const workersById = new Map(data.workers.map((w) => [w.id, w]))
      const has = d.presentWorkerIds.includes(workerId)
      if (!has) {
        const presentWorkerIds = [...d.presentWorkerIds, workerId]
        // If this person belongs to a later same-day shift with mid-shift hours,
        // carry those personal hours into the current draft.
        const early = !usesRounds(d)
          ? earlyShiftRecommendations({
              current: d,
              history: dataRef.current.history,
              workers: data.workers,
              lanes: data.lanes,
              models: resolveShiftModels(
                data.shiftModels,
                activeModule(userRef.current),
              ),
              presets: data.workerWindowPresets ?? [],
            }).find((item) => item.workerId === workerId)
          : undefined
        const workerWindows = { ...(d.workerWindows ?? {}) }
        let workerWindowPresets = d.workerWindowPresets ?? []
        if (early) {
          workerWindows[workerId] = early.windowPreset.id
          workerWindowPresets = [
            ...workerWindowPresets,
            ...early.windowPresets.filter(
              (preset) =>
                !workerWindowPresets.some((local) => local.id === preset.id),
            ),
            ...(!workerWindowPresets.some(
              (local) => local.id === early.windowPreset.id,
            ) &&
            !early.windowPresets.some(
              (preset) => preset.id === early.windowPreset.id,
            )
              ? [early.windowPreset]
              : []),
          ]
        }
        const returnedSegments = seatSegmentsAfterReturn(d.seatSegments, workerId)
        const next = {
          ...d,
          presentWorkerIds,
          ...(returnedSegments !== d.seatSegments
            ? {
                seatSegments: returnedSegments,
                ...(returnedSegments ? {} : { seatSpan: undefined }),
              }
            : {}),
          ...(early
            ? {
                workerWindows,
                workerWindowPresets,
              }
            : {}),
          trainingPairs: pruneTrainingPairs(
            d.trainingPairs,
            presentWorkerIds,
            d.activeLaneIds,
            workersById,
          ),
        }
        
        const frozenLanes = d.frozenLanes ?? []
        if (frozenLanes.length > 0) {
          const feasibility = computeFeasibilityPreview(
            data.lanes,
            d.activeLaneIds,
            presentWorkerIds,
            data.workers,
            d.staffingOverrides,
          )
          
          // Calculate current minutes for activeHours filtering
          const now = new Date()
          const currentMinutes = now.getHours() * 60 + now.getMinutes()
          
          const shouldPrompt = shouldPromptUnfreeze({
            frozenLanes,
            currentHeadcount: feasibility.present,
            requiredStandard: feasibility.totalStandard,
            newWorkerId: workerId,
            lanes: data.lanes,
            currentMinutes,
          })
          
          if (shouldPrompt) {
            const worker = workersById.get(workerId)
            setTimeout(() => {
              setUnfreezePrompt({
                show: true,
                triggerWorkerId: workerId,
                triggerWorkerName: worker?.fullName,
                currentHeadcount: feasibility.present,
                requiredStandard: feasibility.totalStandard,
                frozenLanes,
              })
            }, 100)
          }
        }
        
        if (usesRounds(d)) {
          return withGateManagerSync(next, data.lanes)
        }
        return {
          ...next,
          unassignedWorkerIds: computeUnassignedWorkerIds(
            next.presentWorkerIds,
            d.assignments,
            d.gateManagerWorkerId,
          ),
        }
      }
      const presentWorkerIds = d.presentWorkerIds.filter((id) => id !== workerId)
      const guestWorkerIds = (d.guestWorkerIds ?? []).filter(
        (id) => id !== workerId,
      )
      const gateManagerWorkerId =
        d.gateManagerWorkerId === workerId ? undefined : d.gateManagerWorkerId
      const overrides = d.staffingOverrides
      const assignments = padAssignments(
        d.assignments,
        data.lanes,
        d.activeLaneIds,
        overrides,
      ).map((a) => {
        const workerIds = a.workerIds.map((id) => (id === workerId ? '' : id))
        const lane = data.lanes.find((l) => l.id === a.laneId)
        const std = effectiveStaffingStandard(lane, overrides)
        while (workerIds.length > std && !workerIds[workerIds.length - 1]) {
          workerIds.pop()
        }
        return { ...a, workerIds }
      })
      const trainingPairs = pruneTrainingPairs(
        d.trainingPairs,
        presentWorkerIds,
        d.activeLaneIds,
        workersById,
      )
      const manualPlacements = manualsCompatibleWithTraining(
        pruneManualPlacements(
          d.manualPlacements,
          presentWorkerIds,
          d.activeLaneIds,
        ),
        trainingPairs,
      )
      return withGateManagerSync(
        {
          ...d,
          presentWorkerIds,
          guestWorkerIds: guestWorkerIds.length ? guestWorkerIds : undefined,
          guestWorkers: guestWorkerIds.length
            ? (d.guestWorkers ?? []).filter((guest) => guestWorkerIds.includes(guest.id))
            : undefined,
          gateManagerWorkerId,
          trainingPairs: trainingPairs.length ? trainingPairs : undefined,
          manualPlacements: manualPlacements.length ? manualPlacements : undefined,
          assignments,
          rounds: usesRounds(d)
            ? clearWorkerFromRounds(d.rounds ?? [], workerId)
            : [],
        },
        data.lanes,
      )
    })
  }, [data.lanes, data.workers, draft])

  const setTrainingPair = useCallback(
    (
      traineeId: string,
      lock: { mentorId: string; laneId: string } | null,
    ) => {
      setDraft((d) => {
        if (!d || d.signOff?.signedAt) return d
        const workersById = new Map(data.workers.map((w) => [w.id, w]))
        const without = (d.trainingPairs ?? []).filter(
          (pair) => pair.traineeId !== traineeId,
        )
        if (!lock) {
          return {
            ...d,
            trainingPairs: without.length ? without : undefined,
          }
        }
        if (!d.presentWorkerIds.includes(traineeId)) return d
        if (!d.presentWorkerIds.includes(lock.mentorId)) return d
        if (!d.activeLaneIds.includes(lock.laneId)) return d
        if (!isTrainee(workersById.get(traineeId))) return d
        if (!isMentor(workersById.get(lock.mentorId))) return d
        const next = normalizeTrainingPairs([
          ...without,
          {
            traineeId,
            mentorId: lock.mentorId,
            laneId: lock.laneId,
          },
        ])
        // Training lock owns the seat — drop preferred-lane pins for the pair.
        const manuals = manualsCompatibleWithTraining(
          d.manualPlacements,
          next,
        )
        return {
          ...d,
          trainingPairs: next.length ? next : undefined,
          manualPlacements: manuals.length ? manuals : undefined,
        }
      })
    },
    [data.workers],
  )

  const setManualPlacement = useCallback(
    (workerId: string, laneId: string | null) => {
      setDraft((d) => {
        if (!d || d.signOff?.signedAt) return d
        const without = (d.manualPlacements ?? []).filter(
          (placement) => placement.workerId !== workerId,
        )
        // Mentor already locked with a trainee: preferred lane retargets the pair.
        const mentorPair = (d.trainingPairs ?? []).find(
          (pair) => pair.mentorId === workerId,
        )
        if (mentorPair) {
          if (!laneId) return d
          if (!d.activeLaneIds.includes(laneId)) return d
          const nextPairs = normalizeTrainingPairs(
            (d.trainingPairs ?? []).map((pair) =>
              pair.mentorId === workerId ? { ...pair, laneId } : pair,
            ),
          )
          const manuals = manualsCompatibleWithTraining(without, nextPairs)
          return {
            ...d,
            trainingPairs: nextPairs.length ? nextPairs : undefined,
            manualPlacements: manuals.length ? manuals : undefined,
          }
        }
        if (!laneId) {
          return {
            ...d,
            manualPlacements: without.length ? without : undefined,
          }
        }
        if (!d.presentWorkerIds.includes(workerId)) return d
        if (!d.activeLaneIds.includes(laneId)) return d
        // Trainee seat is owned by the training lock — ignore preferred pin.
        if (trainingPairLockedIds(d.trainingPairs).has(workerId)) return d
        const next = normalizeManualPlacements([
          ...without,
          { workerId, laneId },
        ])
        return {
          ...d,
          manualPlacements: next.length ? next : undefined,
        }
      })
    },
    [],
  )

  const addGuestWorkers = useCallback(
    (
      workerIds: string[],
      guests: { id: string; fullName: string }[] = [],
    ) => {
      const ids = [...new Set(workerIds.map((id) => id.trim()).filter(Boolean))]
      if (ids.length === 0) return
      setDraft((d) => {
        if (!d || d.signOff?.signedAt) return d
        const guestWorkerIds = [
          ...new Set([...(d.guestWorkerIds ?? []), ...ids]),
        ]
        const names = new Map(
          (d.guestWorkers ?? []).map((guest) => [guest.id, guest]),
        )
        for (const guest of guests) {
          const fullName = guest.fullName.trim()
          if (guest.id && fullName) names.set(guest.id, { id: guest.id, fullName })
        }
        const guestWorkers = guestWorkerIds
          .map((id) => names.get(id))
          .filter((guest): guest is { id: string; fullName: string } => Boolean(guest))
        const presentWorkerIds = [
          ...new Set([...d.presentWorkerIds, ...ids]),
        ]
        if (usesRounds(d)) {
          return withGateManagerSync(
            { ...d, presentWorkerIds, guestWorkerIds, guestWorkers },
            data.lanes,
          )
        }
        return {
          ...d,
          presentWorkerIds,
          guestWorkerIds,
          guestWorkers,
          unassignedWorkerIds: computeUnassignedWorkerIds(
            presentWorkerIds,
            d.assignments,
            d.gateManagerWorkerId,
          ),
        }
      })
    },
    [data.lanes],
  )

  const rememberGuestWorkers = useCallback(
    (guests: { id: string; fullName: string }[]) => {
      setDraft((d) => {
        if (!d?.guestWorkerIds?.length) return d
        const wanted = new Set(d.guestWorkerIds)
        const names = new Map((d.guestWorkers ?? []).map((guest) => [guest.id, guest]))
        let changed = false
        for (const guest of guests) {
          const fullName = guest.fullName.trim()
          if (!wanted.has(guest.id) || !fullName) continue
          if (names.get(guest.id)?.fullName !== fullName) {
            names.set(guest.id, { id: guest.id, fullName })
            changed = true
          }
        }
        if (!changed) return d
        const next = {
          ...d,
          guestWorkers: d.guestWorkerIds
            .map((id) => names.get(id))
            .filter((guest): guest is { id: string; fullName: string } => Boolean(guest)),
        }
        if (
          draftBaselineRef.current &&
          snapshotDraft(d) === draftBaselineRef.current
        ) {
          draftBaselineRef.current = snapshotDraft(next)
        }
        return next
      })
    },
    [],
  )

  const setGateManager = useCallback(
    (workerId: string | null) => {
      setDraft((d) => {
        if (!d) return d
        const dropManagerOnlyIfNeeded = (
          present: string[],
          prevGateId: string | undefined,
        ) => {
          if (!prevGateId || prevGateId === workerId) return present
          const prev = data.workers.find((w) => w.id === prevGateId)
          if (prev && prev.isManager && !prev.isInspector) {
            return present.filter((id) => id !== prevGateId)
          }
          return present
        }

        if (!workerId) {
          const presentWorkerIds = dropManagerOnlyIfNeeded(
            d.presentWorkerIds,
            d.gateManagerWorkerId,
          )
          return withGateManagerSync(
            {
              ...d,
              presentWorkerIds,
              gateManagerWorkerId: undefined,
            },
            data.lanes,
          )
        }
        const worker = data.workers.find((w) => w.id === workerId)
        if (
          !worker ||
          worker.status !== 'active' ||
          !worker.isManager ||
          !worker.isInspector
        ) {
          return d
        }
        let presentWorkerIds = dropManagerOnlyIfNeeded(
          d.presentWorkerIds,
          d.gateManagerWorkerId,
        )
        if (!presentWorkerIds.includes(workerId)) {
          presentWorkerIds = [...presentWorkerIds, workerId]
        }
        return withGateManagerSync(
          {
            ...d,
            presentWorkerIds,
            gateManagerWorkerId: workerId,
            rounds: clearWorkerFromRounds(d.rounds ?? [], workerId),
          },
          data.lanes,
        )
      })
    },
    [data.lanes, data.workers],
  )

  const setAllActiveLanes = useCallback(
    (on: boolean) => {
      setDraft((d) => {
        if (!d) return d
        if (!on) {
          return withGateManagerSync(
            {
              ...d,
              activeLaneIds: [],
              // Clearing all lanes also clears gate-manager designation.
              gateManagerWorkerId: undefined,
            },
            data.lanes,
          )
        }
        return withGateManagerSync(
          {
            ...d,
            activeLaneIds: data.lanes
              .filter((l) => !isGateManagerLane(l) && !(usesRounds(d) && l.roundsDisabled))
              .map((l) => l.id),
          },
          data.lanes,
        )
      })
    },
    [data.lanes],
  )

  const setAllActiveWorkers = useCallback(
    (on: boolean) => {
      setDraft((d) => {
        if (!d) return d
        if (!on) {
          return withGateManagerSync(
            {
              ...d,
              presentWorkerIds: [],
              gateManagerWorkerId: undefined,
            },
            data.lanes,
          )
        }
        const presentWorkerIds = data.workers
          .filter((w) => w.status === 'active' && w.isInspector)
          .map((w) => w.id)
        // Keep existing gate manager if still present / re-add them.
        let gateManagerWorkerId = normalizeGateManagerId(
          d.gateManagerWorkerId,
          [...presentWorkerIds, d.gateManagerWorkerId].filter(Boolean) as string[],
          data.workers,
        )
        const nextPresent =
          gateManagerWorkerId && !presentWorkerIds.includes(gateManagerWorkerId)
            ? [...presentWorkerIds, gateManagerWorkerId]
            : presentWorkerIds
        gateManagerWorkerId = normalizeGateManagerId(
          gateManagerWorkerId,
          nextPresent,
          data.workers,
        )
        return withGateManagerSync(
          {
            ...d,
            presentWorkerIds: nextPresent,
            gateManagerWorkerId,
          },
          data.lanes,
        )
      })
    },
    [data.lanes, data.workers],
  )

  const commitSelectorBoard = useCallback(() => {
    setDraft((d) => {
      if (!d || !usesRounds(d) || (d.rounds?.length ?? 0) > 0) return d
      const guestIds = new Set(d.guestWorkerIds ?? [])
      const present = selectorStaff(
        data.workers,
        d.presentWorkerIds.filter((id) => !guestIds.has(id)),
        d.gateManagerWorkerId,
      )
      const moduleKey = activeModule(user)
      const bounds = selectorRoundBounds(d.shiftType, data.shiftModels, moduleKey)
      const result = assignSelectorRounds({
        shiftType: d.shiftType,
        bounds,
        roundMinutes: roundMinutesRef.current[moduleKey],
        customBoundaries: selectorCustomBoundaries(
          d.shiftType,
          data.shiftModels,
          moduleKey,
          selectorRoundHoursRef.current,
        ),
        stagger: staggerRef.current[moduleKey],
        windowAdjustments: d.windowAdjustments,
        lanes: data.lanes,
        activeLaneIds: d.activeLaneIds,
        workers: present,
        overrides: d.staffingOverrides,
        peakHoursOverrides: d.peakHoursOverrides,
        workerWindows: d.workerWindows,
        history: data.history,
        date: d.date,
        roster: data.workers,
      })
      return withGateManagerSync(
        {
          ...d,
          audience: audienceForModule(user?.module),
          assignmentMode: 'rounds',
          assignments: [],
          rounds: result.rounds,
          warnings: result.warnings,
          explanations: result.explanations,
        },
        data.lanes,
      )
    })
  }, [data.history, data.lanes, data.shiftModels, data.workers, user?.module])

  const rebuildRoundsFromSettings = useCallback(
    (opts?: {
      apply?: boolean
      mode?: 'keep' | 'empty'
      rounds?: SelectorRound[]
    }): {
      changed: boolean
      rounds: SelectorRound[]
      fromLabels: string[]
      toLabels: string[]
    } | null => {
      const d = draft
      if (!d || d.signOff?.signedAt || !usesRounds(d)) return null
      const moduleKey = activeModule(user)
      const bounds = selectorRoundBounds(d.shiftType, data.shiftModels, moduleKey)
      const present = selectorStaff(
        data.workers,
        d.presentWorkerIds,
        d.gateManagerWorkerId,
      )
      const fromLabels = (d.rounds ?? []).map((round) => round.label)
      const rebuilt =
        opts?.rounds != null
          ? {
              rounds: opts.rounds,
              changed:
                fromLabels.join('|') !==
                opts.rounds.map((round) => round.label).join('|'),
            }
          : rebuildRoundsPreservingPlacements({
              existing: d.rounds ?? [],
              shiftType: d.shiftType,
              lanes: data.lanes,
              activeLaneIds: d.activeLaneIds,
              workers: present,
              overrides: d.staffingOverrides,
              workerWindows: d.workerWindows,
              bounds,
              roundMinutes: roundMinutesRef.current[moduleKey],
              stagger: staggerRef.current[moduleKey],
              customBoundaries: selectorCustomBoundaries(
                d.shiftType,
                data.shiftModels,
                moduleKey,
                selectorRoundHoursRef.current,
              ),
              preservePlacements: opts?.mode !== 'empty',
            })
      const toLabels = rebuilt.rounds.map((round) => round.label)
      const outcome = {
        changed: rebuilt.changed,
        rounds: rebuilt.rounds,
        fromLabels,
        toLabels,
      }
      if (opts?.apply && rebuilt.changed) {
        setDraft((current) => {
          if (!current || current.signOff?.signedAt || !usesRounds(current)) {
            return current
          }
          return withGateManagerSync(
            {
              ...current,
              audience: audienceForModule(user?.module),
              assignmentMode: 'rounds',
              assignments: [],
              rounds: rebuilt.rounds,
              quality: undefined,
            },
            data.lanes,
          )
        })
      }
      return outcome
    },
    [data.lanes, data.shiftModels, data.workers, draft, user?.module],
  )

  const setWorkerWindow = useCallback(
    (workerId: string, windowId: string | null) => {
      const current = draft
      if (!current) return
      const catalog = mergeWorkerWindowCatalog(
        data.workerWindowPresets,
        current.workerWindowPresets,
      )
      if (
        windowId &&
        !windowFitsShift(windowId, current.shiftType, catalog)
      ) {
        toast.error('השעות האלה לא מתאימות למשמרת הנוכחית')
        return
      }
      setDraft((d) => {
        if (!d) return d
        const workerWindows = { ...(d.workerWindows ?? {}) }
        if (!windowId) delete workerWindows[workerId]
        else workerWindows[workerId] = windowId
        const next = { ...d, workerWindows }
        if (!usesRounds(d) || (d.rounds?.length ?? 0) === 0) return next
        const present = selectorStaff(
          data.workers,
          d.presentWorkerIds,
          d.gateManagerWorkerId,
        )
        const moduleKey = activeModule(user)
        const bounds = selectorRoundBounds(d.shiftType, data.shiftModels, moduleKey)
        const result = assignSelectorRounds({
          shiftType: d.shiftType,
          bounds,
          roundMinutes: roundMinutesRef.current[moduleKey],
          customBoundaries: selectorCustomBoundaries(
            d.shiftType,
            data.shiftModels,
            moduleKey,
            selectorRoundHoursRef.current,
          ),
          stagger: staggerRef.current[moduleKey],
          windowAdjustments: d.windowAdjustments,
          lanes: data.lanes,
          activeLaneIds: d.activeLaneIds,
          workers: present,
          overrides: d.staffingOverrides,
          workerWindows,
          history: data.history,
          date: d.date,
          roster: data.workers,
        })
        return withGateManagerSync(
          {
            ...next,
            audience: audienceForModule(user?.module),
            assignmentMode: 'rounds',
            rounds: result.rounds,
            warnings: result.warnings,
            explanations: result.explanations,
          },
          data.lanes,
        )
      })
    },
    [
      data.history,
      data.lanes,
      data.shiftModels,
      data.workerWindowPresets,
      data.workers,
      draft,
      user?.module,
    ],
  )

  const setWindowAdjustment = useCallback(
    (
      workerId: string,
      patch: { lateMinutes?: number; earlyMinutes?: number },
    ) => {
      setDraft((d) => {
        if (!d) return d
        const current = d.windowAdjustments?.[workerId] ?? {}
        const lateMinutes = patch.lateMinutes ?? current.lateMinutes ?? 0
        const earlyMinutes = patch.earlyMinutes ?? current.earlyMinutes ?? 0
        const windowAdjustments = { ...(d.windowAdjustments ?? {}) }
        if (!lateMinutes && !earlyMinutes) delete windowAdjustments[workerId]
        else windowAdjustments[workerId] = { lateMinutes, earlyMinutes }
        return { ...d, windowAdjustments }
      })
    },
    [],
  )

  const setDefaultLateMinutes = useCallback(
    (minutes: number, applyToPresent = true) => {
      const late = [0, 15, 30, 45, 60].includes(Number(minutes))
        ? Number(minutes)
        : 0
      setDraft((d) => {
        if (!d) return d
        const windowAdjustments = { ...(d.windowAdjustments ?? {}) }
        if (applyToPresent) {
          const gate = d.gateManagerWorkerId?.trim() || ''
          for (const workerId of d.presentWorkerIds) {
            if (!workerId || workerId === gate) continue
            const current = windowAdjustments[workerId] ?? {}
            const earlyMinutes = current.earlyMinutes ?? 0
            if (!late && !earlyMinutes) delete windowAdjustments[workerId]
            else {
              windowAdjustments[workerId] = {
                lateMinutes: late,
                earlyMinutes,
              }
            }
          }
        }
        return {
          ...d,
          defaultLateMinutes: late || undefined,
          windowAdjustments,
        }
      })
    },
    [],
  )

  const setEarlyLeave = useCallback((workerId: string, minutes: number | null) => {
    setDraft((d) => {
      if (!d) return d
      const earlyLeaveAt = { ...(d.earlyLeaveAt ?? {}) }
      if (minutes == null) delete earlyLeaveAt[workerId]
      else earlyLeaveAt[workerId] = minutes
      const cutoff = minutes == null ? null : earlyLeaveCutoff(d.shiftType, minutes)
      const rounds =
        cutoff == null || !usesRounds(d)
          ? d.rounds
          : (d.rounds ?? []).map((round) =>
              round.startMinutes < cutoff
                ? round
                : {
                    ...round,
                    assignments: round.assignments.map((row) => ({
                      ...row,
                      workerIds: row.workerIds.map((id) => (id === workerId ? '' : id)),
                    })),
                  },
            )
      return { ...d, earlyLeaveAt, rounds }
    })
  }, [])

  const recordShiftDrop = useCallback((drop: ShiftDrop) => {
    setDraft((d) => {
      if (!d) return d
      const reason = drop.reason.trim()
      if (!reason) return d
      const laneIds = new Set<string>()
      for (const assignment of d.assignments) {
        if (assignment.workerIds.includes(drop.workerId)) laneIds.add(assignment.laneId)
      }
      for (const round of d.rounds ?? []) {
        for (const assignment of round.assignments) {
          if (assignment.workerIds.includes(drop.workerId)) laneIds.add(assignment.laneId)
        }
      }
      const shiftDrops = [
        ...(d.shiftDrops ?? []).filter((item) => item.workerId !== drop.workerId),
        { ...drop, reason, laneIds: [...laneIds] },
      ]
      const earlyLeaveAt = { ...(d.earlyLeaveAt ?? {}) }
      if (drop.kind === 'leave') {
        earlyLeaveAt[drop.workerId] = drop.minutes
      } else {
        delete earlyLeaveAt[drop.workerId]
      }
      const removed = drop.kind === 'cancel' || drop.kind === 'noshow'
      const cutoff =
        drop.kind === 'leave' ? earlyLeaveCutoff(d.shiftType, drop.minutes) : null
      const clearFromRounds = (rounds: typeof d.rounds, from: number | null) =>
        (rounds ?? []).map((round) =>
          from != null && round.startMinutes < from
            ? round
            : {
                ...round,
                assignments: round.assignments.map((row) => ({
                  ...row,
                  workerIds: row.workerIds.map((id) => (id === drop.workerId ? '' : id)),
                })),
              },
        )
      const rounds = removed
        ? clearFromRounds(d.rounds, null)
        : cutoff == null || !usesRounds(d)
          ? d.rounds
          : clearFromRounds(d.rounds, cutoff)
      const assignments = removed
        ? d.assignments.map((row) => ({
            ...row,
            workerIds: row.workerIds.map((id) => (id === drop.workerId ? '' : id)),
          }))
        : d.assignments
      const presentWorkerIds = removed
        ? d.presentWorkerIds.filter((id) => id !== drop.workerId)
        : d.presentWorkerIds
      const gateManagerWorkerId =
        removed && d.gateManagerWorkerId === drop.workerId
          ? undefined
          : d.gateManagerWorkerId
      return {
        ...d,
        shiftDrops,
        earlyLeaveAt,
        rounds,
        assignments,
        presentWorkerIds,
        gateManagerWorkerId,
      }
    })
  }, [])

  const undoShiftDrop = useCallback((workerId: string) => {
    setDraft((d) => {
      if (!d) return d
      const existing = d.shiftDrops?.find((item) => item.workerId === workerId)
      if (!existing) return d
      const shiftDrops = (d.shiftDrops ?? []).filter((item) => item.workerId !== workerId)
      const earlyLeaveAt = { ...(d.earlyLeaveAt ?? {}) }
      delete earlyLeaveAt[workerId]
      const presentWorkerIds =
        (existing.kind === 'cancel' || existing.kind === 'noshow') &&
        !d.presentWorkerIds.includes(workerId)
          ? [...d.presentWorkerIds, workerId]
          : d.presentWorkerIds
      return { ...d, shiftDrops, earlyLeaveAt, presentWorkerIds }
    })
  }, [])

  const addBoardLane = useCallback((laneId: string) => {
    setDraft((d) => {
      if (!d || d.activeLaneIds.includes(laneId)) return d
      const lane = data.lanes.find((item) => item.id === laneId)
      if (!lane || isGateManagerLane(lane)) return d
      const activeLaneIds = [...d.activeLaneIds, laneId]
      const staffing = effectiveStaffingStandard(lane, d.staffingOverrides)
      const empty = Array.from({ length: staffing }, () => '')
      const rounds = usesRounds(d)
        ? (d.rounds ?? []).map((round) => ({
            ...round,
            assignments: [
              ...round.assignments.filter((row) => row.laneId !== laneId),
              { laneId, workerIds: [...empty] },
            ],
          }))
        : d.rounds
      return withGateManagerSync(
        {
          ...d,
          activeLaneIds,
          assignments: padAssignments(
            d.assignments,
            data.lanes,
            activeLaneIds,
            d.staffingOverrides,
          ),
          rounds,
        },
        data.lanes,
      )
    })
  }, [data.lanes])

  const runAutoAssign = useCallback(async (): Promise<boolean> => {
    const d0 = draft
    if (!d0) return false
    if (assigningRef.current) return false
    assigningRef.current = true
    setAssigning(true)
    setProgress(0)
    const startedAt = Date.now()
    let ok = false
    const compute = async (): Promise<ShiftDraft | undefined> => {
      const d = d0
      const guestIds = new Set(d.guestWorkerIds ?? [])
      const workersById = new Map(data.workers.map((w) => [w.id, w]))
      const trainingPairs = pruneTrainingPairs(
        d.trainingPairs,
        d.presentWorkerIds,
        d.activeLaneIds,
        workersById,
      )
      const manualPlacements = manualsCompatibleWithTraining(
        pruneManualPlacements(
          d.manualPlacements,
          d.presentWorkerIds,
          d.activeLaneIds,
        ),
        trainingPairs,
      )
      const lockedIds = trainingPairLockedIds(trainingPairs)
      const manualIds = manualPlacementLockedIds(manualPlacements)
      if (!usesRounds(d)) {
        const reservedByLane = reservedSeatsByLane(
          trainingPairs,
          manualPlacements,
        )
        const activeLanes = data.lanes
          .filter(
            (lane) =>
              d.activeLaneIds.includes(lane.id) && !isGateManagerLane(lane),
          )
          .flatMap((lane) => {
            const base = effectiveStaffingStandard(lane, d.staffingOverrides)
            const reserved = reservedByLane.get(lane.id) ?? 0
            const remaining = base - reserved
            if (remaining <= 0) return []
            const staffingStandard = Math.min(5, remaining) as StaffingStandard
            return [{ ...lane, staffingStandard }]
          })
        const windowCatalog = mergeWorkerWindowCatalog(
          data.workerWindowPresets,
          d.workerWindowPresets,
        )
        const presentWorkers = data.workers.filter(
          (worker) =>
            d.presentWorkerIds.includes(worker.id) &&
            worker.id !== d.gateManagerWorkerId &&
            worker.status === 'active' &&
            !guestIds.has(worker.id) &&
            !lockedIds.has(worker.id) &&
            !manualIds.has(worker.id) &&
            windowEligibleForSeat(
              d.workerWindows?.[worker.id],
              d.shiftType,
              windowCatalog,
            ),
        )
        // Multi-start search with real progress: thousands of board checks,
        // painted through the assigning loader instead of an instant result.
        const placed = await algorithmForModule(
          activeModule(user),
        ).runSingleWithProgress(
          activeLanes,
          presentWorkers,
          data.history,
          data.lanes,
          { date: d.date, shiftType: d.shiftType, roster: data.workers },
          {
            onProgress: (p) => {
              if (p.startsDone % 10 === 0 || p.startsDone === p.startsTotal) {
                setProgress(p.percent)
              }
            },
          },
        )
        const withTraining = applyTrainingPairsToAssignments(
          padAssignments(
            placed.assignments,
            data.lanes,
            d.activeLaneIds,
            d.staffingOverrides,
          ),
          trainingPairs,
          data.lanes,
          d.staffingOverrides,
        )
        const mergedAssignments = applyManualPlacementsToAssignments(
          withTraining,
          manualPlacements,
          data.lanes,
          d.staffingOverrides,
        )
        const filled = mergedAssignments.reduce(
          (count, row) => count + row.workerIds.filter(Boolean).length,
          0,
        )
        const durationMs = Date.now() - startedAt
        void postAuditEvent(
          'auto_assign',
          `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · שיבוץ אחד למשמרת · ${filled} שיבוצים${
            placed.warnings[0] ? ` · ${placed.warnings[0]}` : ''
          } · durationMs=${durationMs}`,
        )
        const autoScore =
          placed.quality?.legal && placed.quality.score != null
            ? placed.quality.score
            : undefined
        return withGateManagerSync(
          {
            ...d,
            assignmentMode: 'single',
            rounds: [],
            trainingPairs: trainingPairs.length ? trainingPairs : undefined,
            manualPlacements: manualPlacements.length ? manualPlacements : undefined,
            assignments: mergedAssignments,
            warnings: placed.warnings,
            explanations: placed.explanations,
            quality: placed.quality,
            ...(autoScore != null ? { lastAutoQualityScore: autoScore } : {}),
          },
          data.lanes,
        )
      }
      const present = selectorStaff(
        data.workers,
        d.presentWorkerIds.filter(
          (id) => !guestIds.has(id) && !lockedIds.has(id) && !manualIds.has(id),
        ),
        d.gateManagerWorkerId,
      )
      const reservedByLane = reservedSeatsByLane(
        trainingPairs,
        manualPlacements,
      )
      const assignOverrides: StaffingOverrides = {
        ...normalizeStaffingOverrides(d.staffingOverrides),
      }
      const activeLaneIdsForAssign = d.activeLaneIds.filter((laneId) => {
        const lane = data.lanes.find((item) => item.id === laneId)
        if (!lane || isGateManagerLane(lane)) return true
        const base = effectiveStaffingStandard(lane, d.staffingOverrides)
        const reserved = reservedByLane.get(laneId) ?? 0
        const remaining = base - reserved
        if (remaining <= 0) return false
        assignOverrides[laneId] = Math.min(5, remaining) as StaffingStandard
        return true
      })
      // Same multi-start budget as single-mode (~1000 board checks) with progress.
      const moduleKey = activeModule(user)
      const bounds = selectorRoundBounds(d.shiftType, data.shiftModels, moduleKey)
      const result = await algorithmForModule(moduleKey).runRoundsWithProgress(
        {
          shiftType: d.shiftType,
          bounds,
          roundMinutes: roundMinutesRef.current[moduleKey],
          customBoundaries: selectorCustomBoundaries(
            d.shiftType,
            data.shiftModels,
            moduleKey,
            selectorRoundHoursRef.current,
          ),
          stagger: staggerRef.current[moduleKey],
          windowAdjustments: d.windowAdjustments,
          lanes: data.lanes,
          activeLaneIds: activeLaneIdsForAssign,
          workers: present,
          overrides: assignOverrides,
          peakHoursOverrides: d.peakHoursOverrides,
          workerWindows: d.workerWindows,
          history: data.history,
          date: d.date,
          roster: data.workers,
        },
        {
          onProgress: (p) => {
            if (p.startsDone % 10 === 0 || p.startsDone === p.startsTotal) {
              setProgress(p.percent)
            }
          },
        },
      )
      const withTrainingRounds = applyTrainingPairsToRounds(
        result.rounds,
        trainingPairs,
        data.lanes,
        d.staffingOverrides,
      )
      const mergedRounds = applyManualPlacementsToRounds(
        withTrainingRounds,
        manualPlacements,
        data.lanes,
        d.staffingOverrides,
      )
      const filled = mergedRounds.reduce(
        (n, r) =>
          n +
          r.assignments.reduce(
            (m, a) => m + a.workerIds.filter(Boolean).length,
            0,
          ),
        0,
      )
      const durationMs = Date.now() - startedAt
      void postAuditEvent(
        'auto_assign',
        `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · ${mergedRounds.length} סבבים · ${filled} שיבוצים${
          result.warnings[0] ? ` · ${result.warnings[0]}` : ''
        } · starts=${result.searchStats?.starts ?? 1} · durationMs=${durationMs}`,
      )
      return withGateManagerSync(
        {
          ...d,
          trainingPairs: trainingPairs.length ? trainingPairs : undefined,
          manualPlacements: manualPlacements.length ? manualPlacements : undefined,
          audience: audienceForModule(user?.module),
          assignmentMode: 'rounds',
          assignments: [],
          rounds: mergedRounds,
          warnings: result.warnings,
          explanations: result.explanations,
        },
        data.lanes,
      )
    }
    try {
      // Let the progress loader paint before the heavy search starts.
      await new Promise<void>((resolve) => setTimeout(resolve, 40))
      if (assignProgressRef.current < 4) setProgress(4)
      const nextDraft = await compute()
      if (nextDraft) {
        const applied = nextDraft
        setDraft((prev) =>
          prev && prev.id === applied.id && !prev.signOff?.signedAt
            ? applied
            : prev,
        )
        ok = true
        const score = applied.quality?.score
        if (score != null && applied.quality?.legal) {
          const historyScores = collectRecentQualityScores(dataRef.current.history, {
            beforeDate: applied.date,
          })
          const alert = assessBoardQualityAlert(score, historyScores)
          if (alert?.level === 'bad' || alert?.level === 'warn') {
            ensureBoardQualityNotice({
              shiftId: applied.id,
              level: alert.level,
              message: alert.message,
            })
            if (alert.level === 'bad') {
              notify.error('איכות שיבוץ חריגה', alert.message)
            } else {
              notify.warning('איכות שיבוץ נמוכה', alert.message)
            }
          }
        }
      }
      setShiftStep('board')
    } catch (err) {
      console.error('auto assign failed', err)
      reportUserError(err, {
        title: 'שיבוץ אוטומטי נכשל',
        fallback: 'נסו שוב. אם זה חוזר — בדקו נתיבים, נוכחות ותקן.',
      })
      ok = false
    } finally {
      // Keep the loader visible long enough that the result never feels instant.
      const elapsed = Date.now() - startedAt
      const from = assignProgressRef.current
      if (from < 100) {
        const steps = 8
        const gap = Math.max(45, Math.floor(Math.max(0, 900 - elapsed) / steps))
        for (let step = 1; step <= steps; step += 1) {
          setProgress(from + ((100 - from) * step) / steps)
          await new Promise<void>((resolve) => setTimeout(resolve, gap))
        }
      } else if (elapsed < 900) {
        await new Promise<void>((resolve) => setTimeout(resolve, 900 - elapsed))
      }
      setProgress(100)
      await new Promise<void>((resolve) => setTimeout(resolve, 320))
      assigningRef.current = false
      setAssigning(false)
    }
    return ok
  }, [
    draft,
    data.history,
    data.lanes,
    data.shiftModels,
    data.workerWindowPresets,
    data.workers,
    setProgress,
    setShiftStep,
    user?.module,
  ])

  useEffect(() => {
    unfreezeAndReassignRef.current = runAutoAssign
  }, [runAutoAssign])

  const previewBoardOptions = useCallback(() => {
    if (!draft || draft.signOff?.signedAt || usesRounds(draft)) return null
    const activeLanes = data.lanes
      .filter(
        (lane) =>
          draft.activeLaneIds.includes(lane.id) && !isGateManagerLane(lane),
      )
      .map((lane) => ({
        ...lane,
        staffingStandard: effectiveStaffingStandard(lane, draft.staffingOverrides),
      }))
    const guestIds = new Set(draft.guestWorkerIds ?? [])
    const presentWorkers = data.workers.filter(
      (worker) =>
        draft.presentWorkerIds.includes(worker.id) &&
        worker.id !== draft.gateManagerWorkerId &&
        worker.status === 'active' &&
        !guestIds.has(worker.id),
    )
    if (activeLanes.length === 0 || presentWorkers.length === 0) return null
    const shared = {
      date: draft.date,
      shiftType: draft.shiftType,
      roster: data.workers,
    }
    const moduleAlgorithm = algorithmForModule(activeModule(user))
    return {
      loadFair: moduleAlgorithm.runSingle(
        activeLanes,
        presentWorkers,
        data.history,
        data.lanes,
        { ...shared, objective: 'loadFair' },
      ),
      hardExperience: moduleAlgorithm.runSingle(
        activeLanes,
        presentWorkers,
        data.history,
        data.lanes,
        { ...shared, objective: 'hardExperience' },
      ),
    }
  }, [data.history, data.lanes, data.workers, draft])

  const applyBoardOption = useCallback(
    (placed: AssignmentResult, label: string) => {
      if (!draft || draft.signOff?.signedAt || usesRounds(draft)) return
      const filled = placed.assignments.reduce(
        (count, row) => count + row.workerIds.filter(Boolean).length,
        0,
      )
      void postAuditEvent(
        'auto_assign',
        `${draft.date} · ${SHIFT_TYPE_LABELS[draft.shiftType]} · חלופה ${label} · ${filled} שיבוצים`,
      )
      setDraft((current) => {
        if (!current || current.signOff?.signedAt || usesRounds(current)) return current
        const score =
          placed.quality?.legal && placed.quality.score != null
            ? placed.quality.score
            : undefined
        return withGateManagerSync(
          {
            ...current,
            assignmentMode: 'single',
            rounds: [],
            assignments: padAssignments(
              placed.assignments,
              data.lanes,
              current.activeLaneIds,
              current.staffingOverrides,
            ),
            warnings: placed.warnings,
            explanations: placed.explanations,
            quality: placed.quality,
            ...(score != null ? { lastAutoQualityScore: score } : {}),
          },
          data.lanes,
        )
      })
      setShiftStep('board')
    },
    [data.lanes, draft, setShiftStep],
  )

  const startManualAssign = useCallback(() => {
    setDraft((d) => {
      if (!d) return d
      if (usesRounds(d)) {
        void postAuditEvent(
          'manual_assign',
          `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · סלקטורים · טבלת סבבים ריקה · ${d.activeLaneIds.length} נתיבים · ${d.presentWorkerIds.length} נוכחים · ${assignmentFixTag('other')}`,
        )
        return withGateManagerSync(
          {
            ...d,
            assignmentMode: 'rounds',
            assignments: [],
            rounds: emptySelectorRounds(
              d.shiftType,
              data.lanes,
              d.activeLaneIds,
              d.staffingOverrides,
              roundCutsForWindows(
                d.shiftType,
                d.presentWorkerIds.map((id) => d.workerWindows?.[id]),
                data.workerWindowPresets,
              ),
              d.presentWorkerIds.map((id) => d.workerWindows?.[id]),
              roundMinutesRef.current[activeModule(user)],
              selectorRoundBounds(
                d.shiftType,
                data.shiftModels,
                activeModule(user),
              ),
              selectorCustomBoundaries(
                d.shiftType,
                data.shiftModels,
                activeModule(user),
                selectorRoundHoursRef.current,
              ),
            ),
            warnings: [],
            explanations: [],
            quality: undefined,
          },
          data.lanes,
        )
      }
      void postAuditEvent(
        'manual_assign',
        `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · לוח ריק לעריכה ידנית · ${d.activeLaneIds.length} נתיבים · ${d.presentWorkerIds.length} נוכחים · ${assignmentFixTag('other')}`,
      )
      const notesByLane = new Map(
        d.assignments
          .filter((a) => a.notes?.trim())
          .map((a) => [a.laneId, a.notes!] as const),
      )
      const empty = padAssignments(
        [],
        data.lanes,
        d.activeLaneIds,
        d.staffingOverrides,
      ).map((a) =>
        notesByLane.has(a.laneId) ? { ...a, notes: notesByLane.get(a.laneId) } : a,
      )
      return withGateManagerSync(
        {
          ...d,
          assignmentMode: 'single',
          rounds: [],
          assignments: empty,
          warnings: [],
          explanations: [],
          quality: undefined,
        },
        data.lanes,
      )
    })
    setShiftStep('board')
  }, [data.lanes])

  const updateAssignment = useCallback(
    (
      laneId: string,
      slotIndex: number,
      workerId: string | null,
      effectiveAt?: string,
    ) => {
      const operationModels = resolveShiftModels(
        data.shiftModels,
        activeModule(user),
      )
      setDraft((d) => {
        if (!d) return d
        const padded = padAssignments(d.assignments, data.lanes, d.activeLaneIds, d.staffingOverrides).map(
          (a) => ({ ...a, workerIds: [...a.workerIds] }),
        )

        const lane = data.lanes.find((l) => l.id === laneId)
        const laneLabel = lane?.name || laneId
        const prevId = padded.find((a) => a.laneId === laneId)?.workerIds[slotIndex] || ''
        const prevName = prevId
          ? data.workers.find((w) => w.id === prevId)?.fullName ||
            d.guestWorkers?.find((guest) => guest.id === prevId)?.fullName ||
            prevId
          : '(ריק)'
        const nextName = workerId
          ? data.workers.find((w) => w.id === workerId)?.fullName ||
            d.guestWorkers?.find((guest) => guest.id === workerId)?.fullName ||
            workerId
          : '(ריק)'
        const fromLaneId = workerId
          ? padded.find(
              (assignment) =>
                assignment.laneId !== laneId &&
                assignment.workerIds.includes(workerId),
            )?.laneId
          : undefined

        // Where was the incoming worker before (if any)?
        let fromLaneLabel: string | null = null
        if (workerId) {
          for (const a of padded) {
            if (a.workerIds.includes(workerId)) {
              fromLaneLabel =
                data.lanes.find((l) => l.id === a.laneId)?.name || a.laneId
              break
            }
          }
        }

        if (workerId) {
          for (const a of padded) {
            a.workerIds = a.workerIds.map((id) => (id === workerId ? '' : id))
          }
        }

        const target = padded.find((a) => a.laneId === laneId)
        if (target) {
          target.workerIds[slotIndex] = workerId ?? ''
          const std = effectiveStaffingStandard(lane, d.staffingOverrides)
          while (
            target.workerIds.length > std &&
            !target.workerIds[target.workerIds.length - 1]
          ) {
            target.workerIds.pop()
          }
        }

        if (prevId !== (workerId ?? '') && workerId && lane && !isGateManagerLane(lane)) {
          const seated = new Set(
            padded.flatMap((row) => row.workerIds.filter((id) => id && id !== workerId)),
          )
          const warning = rotationOverrideWarning({
            lane,
            worker: data.workers.find((item) => item.id === workerId) ?? {
              id: workerId,
              fullName: nextName,
              phone: '',
              certifications: [],
              status: 'active',
              isInspector: true,
              isManager: false,
            },
            alternatives: data.workers.filter(
              (item) => d.presentWorkerIds.includes(item.id) && !seated.has(item.id),
            ),
            history: data.history,
            lanes: data.lanes,
            shiftType: d.shiftType,
            date: d.date,
          })
          if (warning) notify.warning('השינוי פוגע ברוטציה', warning)
        }

        if (prevId !== (workerId ?? '')) {
          const bits = [`${laneLabel}: ${prevName} → ${nextName}`]
          if (fromLaneLabel && workerId) {
            bits.push(`${nextName} עבר מ${fromLaneLabel}`)
          }
          if (prevId && workerId && fromLaneLabel) {
            // potential displacement already captured as slot replace
          }
          void postAuditEvent(
            'manual_assign',
            `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · ${bits.join(' · ')} · ${fixTagForSeats(
              data.lanes,
              data.history,
              d.date,
              d.shiftType,
              [{ laneId, workerId: workerId || prevId }],
            )}`,
          )
        }

        const operationEvents: ShiftOperationEvent[] = []
        if (
          prevId !== (workerId ?? '') &&
          isRecordableShiftChange(d, effectiveAt, operationModels)
        ) {
          if (prevId) {
            operationEvents.push(
              workerOperationEvent(
                'worker_removed',
                prevId,
                prevName,
                effectiveAt,
                data.lanes,
                laneId,
              ),
            )
          }
          if (workerId) {
            operationEvents.push(
              workerOperationEvent(
                fromLaneId ? 'worker_moved' : 'worker_assigned',
                workerId,
                nextName,
                effectiveAt,
                data.lanes,
                fromLaneId,
                laneId,
              ),
            )
          }
        }

        let occupancy: Pick<ShiftDraft, 'seatSegments' | 'seatSpan'> | null = null
        if (operationEvents.length > 0) {
          let cursor: ShiftDraft = d
          if (prevId) {
            occupancy = withOccupancyPatch(cursor, operationModels, effectiveAt, {
              removed: { workerId: prevId, laneId },
            })
            cursor = { ...cursor, ...occupancy }
          }
          if (workerId && fromLaneId) {
            occupancy = withOccupancyPatch(cursor, operationModels, effectiveAt, {
              removed: { workerId, laneId: fromLaneId },
            })
            cursor = { ...cursor, ...occupancy }
          }
          if (workerId) {
            occupancy = withOccupancyPatch(cursor, operationModels, effectiveAt, {
              added: { workerId, laneId },
            })
          }
        }

        return withGateManagerSync(
          {
            ...d,
            assignments: padded,
            ...(operationEvents.length
              ? {
                  shiftOperationEvents: [
                    ...(d.shiftOperationEvents ?? []),
                    ...operationEvents,
                  ],
                }
              : {}),
            ...(occupancy?.seatSegments
              ? {
                  seatSegments: occupancy.seatSegments,
                  seatSpan: occupancy.seatSpan,
                }
              : {}),
            quality: undefined,
          },
          data.lanes,
        )
      })
    },
    [data.lanes, data.shiftModels, data.workers, user],
  )

  const updateSelectorCell = useCallback(
    (
      roundIndex: number,
      laneId: string,
      slotIndex: number,
      workerId: string | null,
    ) => {
      if (!workerId && draft) {
        const seated = draft.rounds?.[roundIndex]?.assignments.find(
          (row) => row.laneId === laneId,
        )?.workerIds[slotIndex]
        if (seated) {
          beginRemovalRef.current(seated)
          return
        }
      }
      setDraft((d) => {
        if (!d || !usesRounds(d)) return d
        const rounds = setSelectorCell(
          d.rounds ?? [],
          roundIndex,
          laneId,
          slotIndex,
          workerId,
        )
        if (rounds === (d.rounds ?? []) && workerId) {
          notify.error('אי אפשר לשבת באותו נתיב בשני סבבים רצופים')
          return d
        }
        const prevId =
          (d.rounds ?? [])[roundIndex]?.assignments.find((row) => row.laneId === laneId)
            ?.workerIds[slotIndex] || ''
        if ((workerId ?? '') !== prevId) {
          const laneName = data.lanes.find((lane) => lane.id === laneId)?.name || laneId
          void postAuditEvent(
            'manual_assign',
            `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · סבב · ${laneName} · ${fixTagForSeats(
              data.lanes,
              data.history,
              d.date,
              d.shiftType,
              [{ laneId, workerId: workerId || prevId }],
            )}`,
          )
        }
        return withGateManagerSync(
          {
            ...d,
            rounds,
            explanations: [],
            quality: undefined,
          },
          data.lanes,
        )
      })
    },
    [data.history, data.lanes, draft],
  )

  const swapAssignments = useCallback(
    (
      a: { laneId: string; slotIndex: number },
      b: { laneId: string; slotIndex: number },
      effectiveAt?: string,
    ) => {
      const operationModels = resolveShiftModels(
        data.shiftModels,
        activeModule(user),
      )
      setDraft((d) => {
        if (!d) return d
        if (a.laneId === b.laneId && a.slotIndex === b.slotIndex) return d
        const gateLane = findGateManagerLane(data.lanes)
        if (
          gateLane &&
          (a.laneId === gateLane.id || b.laneId === gateLane.id)
        ) {
          // Gate-manager station is locked to the designated manager.
          return d
        }
        const padded = padAssignments(d.assignments, data.lanes, d.activeLaneIds, d.staffingOverrides).map(
          (row) => ({ ...row, workerIds: [...row.workerIds] }),
        )
        const laneA = padded.find((row) => row.laneId === a.laneId)
        const laneB = padded.find((row) => row.laneId === b.laneId)
        if (!laneA || !laneB) return d
        while (laneA.workerIds.length <= a.slotIndex) laneA.workerIds.push('')
        while (laneB.workerIds.length <= b.slotIndex) laneB.workerIds.push('')
        const idA = laneA.workerIds[a.slotIndex] || ''
        const idB = laneB.workerIds[b.slotIndex] || ''
        laneA.workerIds[a.slotIndex] = idB
        laneB.workerIds[b.slotIndex] = idA

        const nameOf = (id: string) =>
          id
            ? data.workers.find((w) => w.id === id)?.fullName ||
              d.guestWorkers?.find((guest) => guest.id === id)?.fullName ||
              id
            : '(ריק)'
        const labelOf = (laneId: string) =>
          data.lanes.find((l) => l.id === laneId)?.name || laneId
        const operationEvents: ShiftOperationEvent[] = []
        if (
          a.laneId !== b.laneId &&
          isRecordableShiftChange(d, effectiveAt, operationModels)
        ) {
          if (idA) {
            operationEvents.push(
              workerOperationEvent(
                idB ? 'worker_moved' : 'worker_removed',
                idA,
                nameOf(idA),
                effectiveAt,
                data.lanes,
                a.laneId,
                idB ? b.laneId : undefined,
              ),
            )
          }
          if (idB) {
            operationEvents.push(
              workerOperationEvent(
                'worker_moved',
                idB,
                nameOf(idB),
                effectiveAt,
                data.lanes,
                b.laneId,
                a.laneId,
              ),
            )
          }
        }

        void postAuditEvent(
          'manual_swap',
          `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · ${nameOf(idA)} ↔ ${nameOf(idB)} (${labelOf(a.laneId)} ↔ ${labelOf(b.laneId)}) · ${fixTagForSeats(
            data.lanes,
            data.history,
            d.date,
            d.shiftType,
            [
              { laneId: a.laneId, workerId: idB },
              { laneId: b.laneId, workerId: idA },
            ],
          )}`,
        )

        const trimTrailing = (row: (typeof padded)[number]) => {
          const lane = data.lanes.find((l) => l.id === row.laneId)
          const std = effectiveStaffingStandard(lane, d.staffingOverrides)
          while (
            row.workerIds.length > std &&
            !row.workerIds[row.workerIds.length - 1]
          ) {
            row.workerIds.pop()
          }
        }
        trimTrailing(laneA)
        trimTrailing(laneB)

        let occupancy: Pick<ShiftDraft, 'seatSegments' | 'seatSpan'> | null = null
        if (operationEvents.length > 0 && a.laneId !== b.laneId) {
          let cursor: ShiftDraft = d
          if (idA) {
            occupancy = withOccupancyPatch(cursor, operationModels, effectiveAt, {
              removed: { workerId: idA, laneId: a.laneId },
              ...(idB ? { added: { workerId: idA, laneId: b.laneId } } : {}),
            })
            cursor = { ...cursor, ...occupancy }
          }
          if (idB) {
            occupancy = withOccupancyPatch(cursor, operationModels, effectiveAt, {
              removed: { workerId: idB, laneId: b.laneId },
              added: { workerId: idB, laneId: a.laneId },
            })
          }
        }

        return withGateManagerSync(
          {
            ...d,
            assignments: padded,
            ...(operationEvents.length
              ? {
                  shiftOperationEvents: [
                    ...(d.shiftOperationEvents ?? []),
                    ...operationEvents,
                  ],
                }
              : {}),
            ...(occupancy?.seatSegments
              ? {
                  seatSegments: occupancy.seatSegments,
                  seatSpan: occupancy.seatSpan,
                }
              : {}),
            quality: undefined,
          },
          data.lanes,
        )
      })
    },
    [data.history, data.lanes, data.shiftModels, data.workers, user],
  )

  const laneNoteAuditTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const laneNoteBaselineRef = useRef<Map<string, string>>(new Map())
  const updateLaneNotes = useCallback(
    (laneId: string, notes: string) => {
      setDraft((d) => {
        if (!d) return d
        const prevNote =
          d.assignments.find((a) => a.laneId === laneId)?.notes?.trim() || ''
        // Preserve internal/trailing newlines while typing (trim() would eat Enter).
        const normalized = notes.replace(/\r\n/g, '\n')
        const nextNote = normalized.trim() === '' ? '' : normalized
        const padded = padAssignments(d.assignments, data.lanes, d.activeLaneIds, d.staffingOverrides).map(
          (a) =>
            a.laneId === laneId
              ? { ...a, notes: nextNote ? nextNote : undefined }
              : a,
        )

        if (prevNote !== nextNote.trim()) {
          if (!laneNoteBaselineRef.current.has(laneId)) {
            laneNoteBaselineRef.current.set(laneId, prevNote)
          }
          const laneLabel =
            data.lanes.find((l) => l.id === laneId)?.name || laneId
          const date = d.date
          const shiftType = d.shiftType
          if (laneNoteAuditTimer.current) clearTimeout(laneNoteAuditTimer.current)
          laneNoteAuditTimer.current = setTimeout(() => {
            const baseline = laneNoteBaselineRef.current.get(laneId) ?? ''
            laneNoteBaselineRef.current.delete(laneId)
            if (baseline === nextNote.trim()) return
            let detail: string
            const shown = nextNote.trim()
            if (!baseline && shown) {
              detail = `${date} · ${SHIFT_TYPE_LABELS[shiftType]} · ${laneLabel}: נוספה הערה «${shown}»`
            } else if (baseline && !shown) {
              detail = `${date} · ${SHIFT_TYPE_LABELS[shiftType]} · ${laneLabel}: הוסרה הערה «${baseline}»`
            } else {
              detail = `${date} · ${SHIFT_TYPE_LABELS[shiftType]} · ${laneLabel}: «${baseline}» → «${shown}»`
            }
            void postAuditEvent('lane_note', detail)
          }, 1200)
        }

        return { ...d, assignments: padded, quality: undefined }
      })
    },
    [data.lanes],
  )

  const replaceLeavingWorker = useCallback(
    (leavingId: string, replacementId: string, effectiveAt?: string) => {
      const operationModels = resolveShiftModels(
        data.shiftModels,
        activeModule(user),
      )
      setDraft((d) => {
        if (!d || usesRounds(d)) return d
        const next = replaceLeavingWorkerSeat({
          leavingId,
          replacementId,
          assignments: d.assignments,
          presentWorkerIds: d.presentWorkerIds,
          gateManagerWorkerId: d.gateManagerWorkerId,
        })
        if (!next) return d
        const leavingName =
          data.workers.find((worker) => worker.id === leavingId)?.fullName ||
          d.guestWorkers?.find((guest) => guest.id === leavingId)?.fullName ||
          leavingId
        const nextName =
          data.workers.find((worker) => worker.id === replacementId)?.fullName ||
          d.guestWorkers?.find((guest) => guest.id === replacementId)?.fullName ||
          replacementId
        const laneId = d.assignments.find((row) =>
          row.workerIds.includes(leavingId),
        )?.laneId
        const laneName = data.lanes.find((lane) => lane.id === laneId)?.name || laneId || ''
        const operationEvents: ShiftOperationEvent[] = []
        if (
          laneId &&
          isRecordableShiftChange(d, effectiveAt, operationModels)
        ) {
          operationEvents.push(
            workerOperationEvent(
              'worker_removed',
              leavingId,
              leavingName,
              effectiveAt,
              data.lanes,
              laneId,
            ),
            workerOperationEvent(
              'worker_assigned',
              replacementId,
              nextName,
              effectiveAt,
              data.lanes,
              undefined,
              laneId,
            ),
          )
        }
        const occupancy =
          laneId && operationEvents.length > 0
            ? withOccupancyPatch(d, operationModels, effectiveAt, {
                removed: { workerId: leavingId, laneId },
                added: { workerId: replacementId, laneId },
              })
            : null
        void postAuditEvent(
          'manual_assign',
          `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · החלפה באמצע משמרת · ${laneName}: ${leavingName} → ${nextName} · ${fixTagForSeats(
            data.lanes,
            data.history,
            d.date,
            d.shiftType,
            [{ laneId: laneId || '', workerId: replacementId }],
          )}`,
        )
        return withGateManagerSync(
          {
            ...d,
            assignments: next.assignments,
            ...(operationEvents.length
              ? {
                  shiftOperationEvents: [
                    ...(d.shiftOperationEvents ?? []),
                    ...operationEvents,
                  ],
                }
              : {}),
            ...(occupancy?.seatSegments
              ? {
                  seatSegments: occupancy.seatSegments,
                  seatSpan: occupancy.seatSpan,
                }
              : {}),
            quality: undefined,
            presentWorkerIds: next.presentWorkerIds,
            gateManagerWorkerId: next.gateManagerWorkerId,
          },
          data.lanes,
        )
      })
    },
    [data.history, data.lanes, data.shiftModels, data.workers, user],
  )

  const addExtraWorkerToLane = useCallback(
    (laneId: string, workerId: string) => {
      setDraft((d) => {
        if (!d) return d
        const padded = padAssignments(d.assignments, data.lanes, d.activeLaneIds, d.staffingOverrides).map(
          (a) => ({
            ...a,
            workerIds: a.workerIds.filter((id) => id !== workerId),
          }),
        )
        const target = padded.find((a) => a.laneId === laneId)
        if (!target) return d
        target.workerIds.push(workerId)

        return {
          ...d,
          assignments: padded,
          quality: undefined,
          unassignedWorkerIds: computeUnassignedWorkerIds(
            d.presentWorkerIds,
            padded,
            d.gateManagerWorkerId,
          ),
        }
      })
    },
    [data.lanes],
  )

  const addEarlyShiftWorker = useCallback(
    (args: {
      workerId: string
      laneId?: string
      windowPreset: WorkerWindowPreset
      windowPresets: WorkerWindowPreset[]
    }) => {
      const operationModels = resolveShiftModels(
        data.shiftModels,
        activeModule(user),
      )
      setDraft((d) => {
        if (
          !d ||
          d.signOff?.signedAt ||
          usesRounds(d) ||
          d.presentWorkerIds.includes(args.workerId)
        ) {
          return d
        }
        const worker = data.workers.find(
          (item) =>
            item.id === args.workerId &&
            item.status === 'active' &&
            item.isInspector,
        )
        if (!worker) return d

        let assignments = d.assignments
        let placedLaneId: string | undefined
        if (args.laneId) {
          const lane = data.lanes.find((item) => item.id === args.laneId)
          if (
            !lane ||
            !d.activeLaneIds.includes(lane.id) ||
            isGateManagerLane(lane) ||
            !isQualified(worker, lane) ||
            d.frozenLaneIds?.includes(lane.id)
          ) {
            return d
          }
          const padded = padAssignments(
            d.assignments,
            data.lanes,
            d.activeLaneIds,
            d.staffingOverrides,
          ).map((row) => ({ ...row, workerIds: [...row.workerIds] }))
          const target = padded.find((row) => row.laneId === lane.id)
          const emptySeat = target?.workerIds.findIndex((id) => !id) ?? -1
          if (!target || emptySeat < 0) return d
          target.workerIds[emptySeat] = args.workerId
          assignments = padded
          placedLaneId = lane.id
        }

        const workerWindowPresets = [
          ...(d.workerWindowPresets ?? []),
          ...args.windowPresets.filter(
            (preset) =>
              !d.workerWindowPresets?.some((local) => local.id === preset.id),
          ),
          ...(!d.workerWindowPresets?.some(
            (local) => local.id === args.windowPreset.id,
          ) && !args.windowPresets.some(
            (preset) => preset.id === args.windowPreset.id,
          )
            ? [args.windowPreset]
            : []),
        ]
        const windowAdjustments = { ...(d.windowAdjustments ?? {}) }
        delete windowAdjustments[args.workerId]
        const earlyLeaveAt = { ...(d.earlyLeaveAt ?? {}) }
        delete earlyLeaveAt[args.workerId]

        const entryAt =
          shiftStartTimestamp(d.date, args.windowPreset.start) ?? undefined
        const operationEvents: ShiftOperationEvent[] = placedLaneId
          ? [
              workerOperationEvent(
                'worker_assigned',
                args.workerId,
                worker.fullName,
                entryAt,
                data.lanes,
                undefined,
                placedLaneId,
              ),
            ]
          : []

        const model = operationModels.find((item) => item.id === d.shiftType)
        const spanEnd = model ? shiftModelAbsoluteEnd(model) : undefined
        const nextWindows = {
          ...(d.workerWindows ?? {}),
          [args.workerId]: args.windowPreset.id,
        }
        const dutyEnd =
          model && spanEnd != null
            ? workerShiftWindowMinutes(
                {
                  date: d.date,
                  shiftType: d.shiftType,
                  workerWindows: nextWindows,
                  workerWindowPresets,
                  windowAdjustments,
                  earlyLeaveAt,
                },
                args.workerId,
                operationModels,
                workerWindowPresets,
              )?.endMinutes ?? spanEnd
            : undefined
        const priorSegments = seatSegmentsAfterReturn(
          d.seatSegments,
          args.workerId,
        )
        const seatSegments =
          placedLaneId && model && spanEnd != null && dutyEnd != null
            ? [
                ...(priorSegments ?? []).filter(
                  (segment) =>
                    !(
                      segment.workerId === args.workerId &&
                      segment.laneId === placedLaneId
                    ),
                ),
                {
                  workerId: args.workerId,
                  laneId: placedLaneId,
                  fromMinutes: Math.max(
                    model.startMinutes,
                    args.windowPreset.start,
                  ),
                  toMinutes: Math.min(spanEnd, dutyEnd),
                },
              ]
            : priorSegments
        const seatSpan =
          seatSegments?.length && model
            ? {
                startMinutes: model.startMinutes,
                endMinutes: spanEnd!,
              }
            : d.seatSpan

        if (placedLaneId) {
          void postAuditEvent(
            'manual_assign',
            `${d.date} · ${SHIFT_TYPE_LABELS[d.shiftType]} · כניסה מוקדמת · ${worker.fullName} → ${
              data.lanes.find((lane) => lane.id === placedLaneId)?.name ||
              placedLaneId
            } מ־${args.windowPreset.label || entryAt || ''}`,
          )
        }

        return withGateManagerSync(
          {
            ...d,
            presentWorkerIds: [...d.presentWorkerIds, args.workerId],
            assignments,
            seatSegments,
            seatSpan: seatSegments?.length ? seatSpan : undefined,
            workerWindows: nextWindows,
            workerWindowPresets,
            windowAdjustments,
            earlyLeaveAt,
            ...(operationEvents.length
              ? {
                  shiftOperationEvents: [
                    ...(d.shiftOperationEvents ?? []),
                    ...operationEvents,
                  ],
                }
              : {}),
            ...(seatSegments?.length
              ? { seatSegments, seatSpan }
              : {}),
            quality: undefined,
          },
          data.lanes,
        )
      })
    },
    [data.lanes, data.shiftModels, data.workers, user],
  )

  const addSlotToLane = useCallback(
    (laneId: string) => {
      setDraft((d) => {
        if (!d) return d
        const padded = padAssignments(d.assignments, data.lanes, d.activeLaneIds, d.staffingOverrides).map(
          (a) => ({ ...a, workerIds: [...a.workerIds] }),
        )
        const target = padded.find((a) => a.laneId === laneId)
        if (!target) return d
        target.workerIds.push('')
        return { ...d, assignments: padded, quality: undefined }
      })
    },
    [data.lanes],
  )

  const removeWorkerFromShift = useCallback(
    (workerId: string) => {
      setDraft((d) => {
        if (!d) return d
        const presentWorkerIds = d.presentWorkerIds.filter((id) => id !== workerId)
        const gateManagerWorkerId =
          d.gateManagerWorkerId === workerId ? undefined : d.gateManagerWorkerId
        const assignments = padAssignments(d.assignments, data.lanes, d.activeLaneIds, d.staffingOverrides).map(
          (a) => {
            const workerIds = a.workerIds.map((id) => (id === workerId ? '' : id))
            const lane = data.lanes.find((l) => l.id === a.laneId)
            const std = effectiveStaffingStandard(lane, d.staffingOverrides)
            while (workerIds.length > std && !workerIds[workerIds.length - 1]) {
              workerIds.pop()
            }
            return { ...a, workerIds }
          },
        )
        return withGateManagerSync(
          {
            ...d,
            presentWorkerIds,
            gateManagerWorkerId,
            assignments,
            quality: undefined,
            rounds: usesRounds(d)
              ? clearWorkerFromRounds(d.rounds ?? [], workerId)
              : [],
          },
          data.lanes,
        )
      })
    },
    [data.lanes],
  )

  const applyHealPlan = useCallback(
    (plan: SelfHealPlan, persist: boolean) => {
      const current = draft
      if (!current) return
      const eventId = uuid()
      const event: ShiftChangeEvent | null = persist
        ? {
            id: eventId,
            at: new Date().toISOString(),
            atMinutes: plan.atMinutes,
            removedWorkerId: plan.removedWorkerId,
            summary: plan.summary,
            lines: plan.lines,
            moves: plan.moves,
          }
        : null
      const next: ShiftDraft = {
        ...current,
        presentWorkerIds: plan.presentWorkerIds,
        gateManagerWorkerId: plan.gateManagerWorkerId,
        assignments: plan.assignments,
        rounds: plan.rounds,
        frozenLaneIds: plan.frozenLaneIds,
        seatSegments: plan.seatSegments ?? current.seatSegments,
        seatSpan: plan.seatSpan ?? current.seatSpan,
        isSelfHealed: persist ? true : current.isSelfHealed,
        shiftEvents: event ? [...(current.shiftEvents ?? []), event] : current.shiftEvents,
        healHighlights: plan.highlights,
        explanations: [
          ...(current.explanations ?? []),
          ...plan.lines.map((line) => ({
            laneId: plan.moves[0]?.toLaneId || plan.highlights[0]?.laneId || current.activeLaneIds[0] || '',
            workerId: plan.moves[0]?.workerId || plan.removedWorkerId,
            reasons: [line],
          })),
        ].filter((item) => item.laneId && item.reasons.length),
      }
      setDraft(next)
      setHealPlan(null)
      // Removals / self-heal stay on the local draft only. Writing seatSegments
      // (e.g. "left at 20:42") to the server happens solely via Save — never from
      // "ערוך ידנית" or "אשר שיקום אוטומטי", which previously bypassed Save.
    },
    [draft],
  )

  const beginRemoval = useCallback(
    (workerId: string) => {
      const current = draft
      if (!current || current.signOff?.signedAt) return
      if (!workerIsSeated(current, workerId)) {
        removeWorkerFromShift(workerId)
        return
      }
      setHealing(true)
      const toastId = toast.loading('מחשב שיבוץ חליפי אופטימלי...')
      window.setTimeout(() => {
        try {
          const moduleKey = activeModule(user)
          const bounds = selectorRoundBounds(
            current.shiftType,
            data.shiftModels,
            moduleKey,
          )
          const start = bounds?.start ?? 6 * 60
          const end = bounds?.end ?? start + 8 * 60
          const plan = planRemoval({
            draft: {
              ...current,
              assignments: current.assignments ?? [],
              rounds: current.rounds ?? [],
            },
            workerId,
            workers: data.workers,
            lanes: data.lanes,
            history: data.history,
            startMinutes: start,
            endMinutes: end,
            atMinutes: removalMinute({
              shiftDate: current.date,
              startMinutes: start,
              endMinutes: end,
            }),
            rounds: usesRounds(current),
            roundMinutes:
              roundMinutesRef.current[moduleKey],
            bounds,
          })
          setHealPlan(plan)
        } catch (error) {
          notify.error(
            'לא הצלחתי לחשב מחליף',
            error instanceof Error ? error.message : 'האדם הוסר מהלוח. אפשר לערוך ידנית.',
          )
          removeWorkerFromShift(workerId)
        } finally {
          setHealing(false)
          toast.dismiss(toastId)
        }
      }, 40)
    },
    [data.history, data.lanes, data.shiftModels, data.workers, draft, removeWorkerFromShift, user?.module],
  )
  beginRemovalRef.current = beginRemoval

  const confirmSelfHeal = useCallback(async () => {
    if (!healPlan) return
    applyHealPlan(healPlan.healed, true)
  }, [applyHealPlan, healPlan])

  const editRemovalManually = useCallback(() => {
    if (!healPlan) return
    applyHealPlan(healPlan.manual, false)
  }, [applyHealPlan, healPlan])

  const dismissSelfHeal = useCallback(() => {
    setHealPlan(null)
  }, [])

  const dismissUnfreezePrompt = useCallback(() => {
    setUnfreezePrompt(null)
  }, [])

  const keepLanesFrozen = useCallback(() => {
    if (!unfreezePrompt || !draft || !user) return

    const model = shiftModelById(
      resolveShiftModels(data.shiftModels, activeModule(user)),
      draft.shiftType,
    )
    
    if (!model) {
      toast.error('לא נמצא מודל משמרת')
      return
    }
    
    const frozenLanes = draft.frozenLanes ?? []
    const currentMinutes = removalMinute({
      shiftDate: draft.date,
      startMinutes: model.startMinutes,
      endMinutes: model.endMinutes,
      now: new Date(),
    })
    
    const updatedFrozenLanes = recordUnfreezeDecision(
      frozenLanes,
      'keep_frozen',
      currentMinutes,
      unfreezePrompt.currentHeadcount,
    )
    
    setDraft((d) => {
      if (!d) return d
      return {
        ...d,
        frozenLanes: updatedFrozenLanes,
      }
    })
    
    setUnfreezePrompt(null)
    toast.info('הנתיבים הקפואים יישארו קפואים עד סוף המשמרת')
  }, [unfreezePrompt, draft, data.shiftModels, user])

  const unfreezeAndReassignRef = useRef<(() => Promise<boolean | void>) | null>(null)
  
  const unfreezeAndReassign = useCallback(async () => {
    if (!unfreezePrompt || !draft || !user) return
    
    const model = shiftModelById(
      resolveShiftModels(data.shiftModels, activeModule(user)),
      draft.shiftType,
    )
    
    if (!model) {
      toast.error('לא נמצא מודל משמרת')
      return
    }
    
    setDraft((d) => {
      if (!d) return d
      return {
        ...d,
        frozenLanes: [],
        frozenLaneIds: [],
      }
    })
    
    setUnfreezePrompt(null)
    toast.success('✅ נתיבים קפואים נפתחו! משבץ מחדש...')
    
    if (unfreezeAndReassignRef.current) {
      await unfreezeAndReassignRef.current()
    }
  }, [unfreezePrompt, draft, data.shiftModels, user])

  const manuallyFreezeLane = useCallback(
    (laneId: string) => {
      if (!draft || draft.signOff?.signedAt) return
      const lane = data.lanes.find((item) => item.id === laneId)
      if (!lane || isGateManagerLane(lane)) return
      if (!draft.activeLaneIds.includes(laneId)) return
      if (draft.frozenLaneIds?.includes(laneId)) return
      const seated =
        draft.assignments
          .find((row) => row.laneId === laneId)
          ?.workerIds.filter(Boolean).length ?? 0
      if (seated > 0) {
        toast.error('אפשר להקפיא רק נתיב ריק')
        return
      }
      const now = new Date()
      const atMinutes = now.getHours() * 60 + now.getMinutes()
      setDraft((d) => {
        if (!d || d.signOff?.signedAt) return d
        if (d.frozenLaneIds?.includes(laneId)) return d
        const stillEmpty =
          (d.assignments
            .find((row) => row.laneId === laneId)
            ?.workerIds.filter(Boolean).length ?? 0) === 0
        if (!stillEmpty || !d.activeLaneIds.includes(laneId)) return d
        const nextFrozenIds = [...(d.frozenLaneIds ?? []), laneId]
        const nextFrozenLanes = [
          ...(d.frozenLanes ?? []).filter((fl) => fl.laneId !== laneId),
          ...createFrozenLanes([laneId], 'הקפאה ידנית', atMinutes),
        ]
        const laneReopenedAt = { ...(d.laneReopenedAt ?? {}) }
        delete laneReopenedAt[laneId]
        return {
          ...d,
          frozenLaneIds: nextFrozenIds,
          frozenLanes: nextFrozenLanes,
          laneReopenedAt:
            Object.keys(laneReopenedAt).length > 0 ? laneReopenedAt : undefined,
        }
      })
      toast.success(`הנתיב ${lane.name} הוקפא — ניתן לשמור את המשמרת`)
    },
    [draft, data.lanes, setDraft],
  )

  const manuallyUnfreezeLane = useCallback(async (laneId: string) => {
    if (!draft || draft.signOff?.signedAt) return
    const reopenedAt = new Date().toISOString()
    setDraft((d) => {
      if (!d || d.signOff?.signedAt) return d
      const frozenLanes = (d.frozenLanes ?? []).filter(
        (fl: FrozenLane) => fl.laneId !== laneId,
      )
      const frozenIds = (d.frozenLaneIds ?? []).filter((id) => id !== laneId)
      return {
        ...d,
        frozenLanes,
        frozenLaneIds: frozenIds.length ? frozenIds : undefined,
        laneReopenedAt: {
          ...(d.laneReopenedAt ?? {}),
          [laneId]: reopenedAt,
        },
      }
    })
    
    const lane = data.lanes.find((l) => l.id === laneId)
    toast.success(`הנתיב ${lane?.name || '?'} נפתח מחדש`)
  }, [draft, data.lanes, setDraft])

  const remindUnfreezeLater = useCallback(() => {
    if (!unfreezePrompt) return
    
    const remindAt = new Date()
    remindAt.setMinutes(remindAt.getMinutes() + 10)
    
    setUnfreezePrompt({
      ...unfreezePrompt,
      show: false,
      remindAt: remindAt.toISOString(),
    })
    
    toast.info('⏰ אזכיר בעוד 10 דקות')
    
    setTimeout(() => {
      setUnfreezePrompt((current) => {
        if (!current || !current.remindAt) return current
        return {
          ...current,
          show: true,
          remindAt: undefined,
        }
      })
    }, 10 * 60 * 1000)
  }, [unfreezePrompt])

  const removeLaneFromShift = useCallback(
    (laneId: string) => {
      setDraft((d) => {
        if (!d) return d
        const lane = data.lanes.find((item) => item.id === laneId)
        if (!lane || isGateManagerLane(lane)) return d
        const staffingOverrides = { ...d.staffingOverrides }
        delete staffingOverrides[laneId]
        return withGateManagerSync(
          {
            ...d,
            activeLaneIds: d.activeLaneIds.filter((id) => id !== laneId),
            assignments: d.assignments.filter((row) => row.laneId !== laneId),
            quality: undefined,
            staffingOverrides,
            explanations: (d.explanations ?? []).filter((item) => item.laneId !== laneId),
            rounds: (d.rounds ?? []).map((round) => ({
              ...round,
              assignments: round.assignments.filter((row) => row.laneId !== laneId),
            })),
          },
          data.lanes,
        )
      })
    },
    [data.lanes],
  )

  const saveCurrentShift = useCallback(async () => {
    if (!draft) return
    if (draft.signOff?.signedAt) {
      const message = 'המשמרת נסגרה וננעלה. לא ניתן לערוך אותה.'
      setError(message)
      throw new Error(message)
    }
    const synced = withGateManagerSync(draft, dataRef.current.lanes)
    if (
      synced.activeLaneIds !== draft.activeLaneIds ||
      synced.assignments !== draft.assignments ||
      synced.unassignedWorkerIds !== draft.unassignedWorkerIds
    ) {
      setDraft(synced)
    }
    const slotConflict = findShiftForSlot(
      dataRef.current.history,
      synced.date,
      synced.shiftType,
      synced.id,
      synced.audience,
    )
    if (slotConflict) {
      const message = shiftSlotConflictMessage(synced.date, synced.shiftType)
      setError(message)
      throw new Error(message)
    }
    const unassigned = synced.unassignedWorkerIds
    if (!usesRounds(synced) && unassigned.length > 0) {
      const message = `לא ניתן לשמור — נשארו ${unassigned.length} אנשים שלא שובצו לעמדה`
      setError(message)
      throw new Error(message)
    }
  const trainingIssues = laneTrainingIssues(
      synced.assignments,
      dataRef.current.workers,
      dataRef.current.lanes,
    )
    if (!usesRounds(synced) && trainingIssues.length > 0) {
      const message = trainingIssues[0]!.message
      setError(message)
      throw new Error(message)
    }
    const previousAutoScore = synced.lastAutoQualityScore
    const currentScore =
      synced.quality?.legal && synced.quality.score != null
        ? synced.quality.score
        : null
    if (previousAutoScore != null) {
      ensureQualityDropAfterManualNotice({
        shiftId: synced.id,
        previousScore: previousAutoScore,
        currentScore,
        date: synced.date,
        shiftType: synced.shiftType,
      })
    }

    const schedule = toSchedule(synced)
    setSyncing(true)
    setError(null)
    try {
      const saved = await runWithFreshRevision((revision) =>
        saveShiftRemote(schedule, revision),
      )
      const prev = dataRef.current
      const savedShifts = [saved.shift, ...(saved.updatedShifts ?? [])]
      const savedById = new Map(savedShifts.map((item) => [item.id, item]))
      const nextHistory = (() => {
        const found = prev.history.some((item) => item.id === saved.shift.id)
        const updated = prev.history.map(
          (item) => savedById.get(item.id) ?? item,
        )
        return found ? updated : [saved.shift, ...updated]
      })()
      const next = {
        ...prev,
        revision: saved.revision,
        history: nextHistory,
      }
      skipNextSync.current = true
      dataRef.current = next
      persistedDataRef.current = next
      setData(next)
      // Defer localStorage write so the save spinner can clear first.
      queueMicrotask(() => saveAppDataCache(next))
      draftBaselineRef.current = snapshotDraft(synced)
      setDraftDirty(false)
      clearDraftStorage()
      // No disk draft after a clean save — only unsaved edits create a draft.

      const hardStreaks = findHardLaneStreaks({
        history: nextHistory,
        lanes: next.lanes,
        audience: synced.audience ?? 'inspector',
        workerIds: synced.presentWorkerIds,
        minStreak: 3,
      })
      if (hardStreaks.length > 0) {
        const nameById = new Map(next.workers.map((w) => [w.id, w.fullName]))
        for (const guest of synced.guestWorkers ?? []) {
          if (!nameById.has(guest.id)) nameById.set(guest.id, guest.fullName)
        }
        ensureHardLaneStreakNotices(
          hardStreaks.map((row) => ({
            ...row,
            workerName: nameById.get(row.workerId) || row.workerId,
          })),
          { shiftId: synced.id },
        )
      }
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        const message = userErrorMessage(e, 'שמירת השיבוץ נכשלה')
        setError(message)
        ensureCrossModuleConflictFromMessage(message, { shiftId: synced.id })
        ensureSaveConflictNotice({ message, shiftId: synced.id })
      }
      throw e
    } finally {
      setSyncing(false)
    }
  }, [draft, toSchedule, runWithFreshRevision])

  const signCurrentShift = useCallback(
    async (signature: string) => {
      if (!draft || draft.signOff?.signedAt) return
      const synced = withGateManagerSync(draft, dataRef.current.lanes)
      const slotConflict = findShiftForSlot(
        dataRef.current.history,
        synced.date,
        synced.shiftType,
        synced.id,
        synced.audience,
      )
      if (slotConflict) {
        const message = shiftSlotConflictMessage(synced.date, synced.shiftType)
        setError(message)
        throw new Error(message)
      }
      if (!usesRounds(synced) && synced.unassignedWorkerIds.length > 0) {
        const message = `לא ניתן לסגור — נשארו ${synced.unassignedWorkerIds.length} אנשים שלא שובצו לעמדה`
        setError(message)
        throw new Error(message)
      }
      const signTraining = laneTrainingIssues(
        synced.assignments,
        dataRef.current.workers,
        dataRef.current.lanes,
      )
      if (!usesRounds(synced) && signTraining.length > 0) {
        const message = signTraining[0]!.message
        setError(message)
        throw new Error(message)
      }
      const pending: ShiftDraft = {
        ...synced,
        signOff: {
          signedAt: new Date().toISOString(),
          signerName: user?.fullName?.trim() || signature.trim(),
          signerId: user?.id ?? '',
          signature: signature.trim(),
        },
      }
      const schedule = toSchedule(pending)
      setSyncing(true)
      setError(null)
      try {
        const saved = await runWithFreshRevision((revision) =>
          saveShiftRemote(schedule, revision),
        )
        const closed: ShiftDraft = {
          ...pending,
          signOff: normalizeSignOff(saved.shift.signOff) ?? pending.signOff,
        }
        const prev = dataRef.current
        const savedShifts = [saved.shift, ...(saved.updatedShifts ?? [])]
        const savedById = new Map(savedShifts.map((item) => [item.id, item]))
        const nextHistory = (() => {
          const found = prev.history.some((item) => item.id === saved.shift.id)
          const updated = prev.history.map(
            (item) => savedById.get(item.id) ?? item,
          )
          return found ? updated : [saved.shift, ...updated]
        })()
        const next = {
          ...prev,
          revision: saved.revision,
          history: nextHistory,
        }
        skipNextSync.current = true
        dataRef.current = next
        persistedDataRef.current = next
        setData(next)
        saveAppDataCache(next)
        draftBaselineRef.current = snapshotDraft(closed)
        setDraft(closed)
        setDraftDirty(false)
        clearDraftStorage()
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401)) {
          setError(userErrorMessage(e, 'סגירת המשמרת נכשלה'))
        }
        throw e
      } finally {
        setSyncing(false)
      }
    },
    [draft, toSchedule, runWithFreshRevision, user?.fullName, user?.id],
  )

  const signOffShifts = useCallback(
    async (ids: string[], signature: string) => {
      const trimmed = signature.trim()
      if (!namesMatchForSignOff(trimmed, user?.fullName)) {
        const message = 'החתימה צריכה להיות השם המלא של המנהל שמחובר.'
        setError(message)
        throw new Error(message)
      }
      const unique = [
        ...new Set(
          ids.map((id) => String(id || '').trim()).filter(Boolean),
        ),
      ]
      if (unique.length === 0) return 0

      setSyncing(true)
      setError(null)
      try {
        const result = await runWithFreshRevision((revision) =>
          signOffShiftsRemote(unique, trimmed, revision),
        )
        const saved = result.data
        const locked = result.locked
        skipNextSync.current = true
        dataRef.current = saved
        persistedDataRef.current = saved
        setData(saved)
        saveAppDataCache(saved)

        const closedIds = new Set(unique)
        setDraft((current) => {
          if (!current || !closedIds.has(current.id)) return current
          const stored = saved.history.find((shift) => shift.id === current.id)
          const signOff = normalizeSignOff(stored?.signOff)
          if (!signOff) return current
          const closed: ShiftDraft = { ...current, signOff }
          draftBaselineRef.current = snapshotDraft(closed)
          setDraftDirty(false)
          clearDraftStorage()
          return closed
        })
        return locked
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401)) {
          setError(userErrorMessage(e, 'נעילת המשמרות נכשלה'))
        }
        throw e
      } finally {
        setSyncing(false)
      }
    },
    [runWithFreshRevision, user?.fullName],
  )

  const loadShiftFromHistory = useCallback(
    (id: string) => {
      const item = dataRef.current.history.find((shift) => shift.id === id)
      if (!item) {
        notify.error('השיבוץ לא נמצא')
        return
      }
      const replace = /^\/history\/[^/]+\/?$/.test(location.pathname)
      const startedAt = window.location.pathname
      const generation = ++openShiftGenerationRef.current
      openingShiftRef.current = true
      void (async () => {
        if (historyNeedsDetails(dataRef.current.history)) {
          await ensureHistoryDetails()
        }
        const ready = dataRef.current.history.find((shift) => shift.id === id) ?? item
        const signedOff = Boolean(ready.signOff?.signedAt)
        if (!signedOff) {
          const locked = await claimShiftEditLock({
            date: ready.date,
            shiftType: ready.shiftType,
            audience: parseShiftAudience(ready.audience),
            shiftId: ready.id,
          })
          if (generation !== openShiftGenerationRef.current) return
          if (!locked) {
            openingShiftRef.current = false
            navigate('/', { replace: true })
            return
          }
        }
        if (generation !== openShiftGenerationRef.current) return
        if (window.location.pathname !== startedAt) {
          openingShiftRef.current = false
          return
        }
        adoptCleanDraft(draftFromHistoryItem(ready, dataRef.current.lanes))
        setShiftStep('board')
        navigate('/shift', replace ? { replace: true } : undefined)
      })()
    },
    [
      adoptCleanDraft,
      claimShiftEditLock,
      draftFromHistoryItem,
      ensureHistoryDetails,
      location.pathname,
      navigate,
      setShiftStep,
    ],
  )
  loadShiftFromHistoryRef.current = loadShiftFromHistory

  const deleteHistoryItem = useCallback(async (id: string) => {
    setSyncing(true)
    try {
      const saved = await runWithFreshRevision(async (revision) => {
        const next = await deleteShiftRemote(id, revision)
        if (!next.history.some((shift) => shift.id === id)) return next
        return next
      })
      skipNextSync.current = true
      dataRef.current = saved
      persistedDataRef.current = saved
      setData(saved)
      saveAppDataCache(saved)
      setError(null)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        setError(userErrorMessage(e, 'מחיקת השיבוץ נכשלה'))
      }
    } finally {
      setSyncing(false)
    }
  }, [runWithFreshRevision])

  const restoreHistoryVersion = useCallback(async (shiftId: string, versionId: string) => {
    setSyncing(true)
    try {
      const saved = await runWithFreshRevision((revision) =>
        restoreShiftVersionRemote(shiftId, versionId, revision),
      )
      skipNextSync.current = true
      dataRef.current = saved
      persistedDataRef.current = saved
      setData(saved)
      saveAppDataCache(saved)
      setError(null)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        setError(userErrorMessage(e, 'שחזור הגרסה נכשל'))
      }
      throw e
    } finally {
      setSyncing(false)
    }
  }, [runWithFreshRevision])

  const addWorker = useCallback(
    (w: Omit<Worker, 'id'>) => {
      const module = activeModule(userRef.current)
      const created = normalizeWorkerRoles(
        {
          ...w,
          id: uuid(),
          isManager: Boolean(w.isManager),
          isInspector: Boolean(w.isInspector) || !w.isManager,
        },
        staffKindForModule(module),
      )
      const previous = dataRef.current
      const optimistic: AppData = {
        ...previous,
        workers: [...previous.workers, created],
      }
      dataRef.current = optimistic
      setData(optimistic)
      if (created.isManager || created.isOrgManager) {
        ensureNewManagerNotice({
          workerId: created.id,
          workerName: created.fullName,
        })
      }
      void (async () => {
        try {
          await flushPersist()
          const saved = await upsertWorkerRemote(created)
          applyRemoteData(saved)
          setError(null)
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) return
          dataRef.current = previous
          setData(previous)
          setError(userErrorMessage(e, 'שמירת העובד נכשלה'))
          void refreshFromServer()
        }
      })()
    },
    [applyRemoteData, flushPersist, refreshFromServer],
  )

  const updateWorker = useCallback(
    (w: Worker) => {
      const module = activeModule(userRef.current)
      const next = normalizeWorkerRoles(w, staffKindForModule(module))
      const previous = dataRef.current
      const before = previous.workers.find((x) => x.id === next.id)
      const wasManager = Boolean(before?.isManager || before?.isOrgManager)
      const isManagerNow = Boolean(next.isManager || next.isOrgManager)
      const optimistic: AppData = {
        ...previous,
        workers: previous.workers.map((x) => (x.id === next.id ? next : x)),
      }
      dataRef.current = optimistic
      setData(optimistic)
      if (!wasManager && isManagerNow) {
        ensureNewManagerNotice({
          workerId: next.id,
          workerName: next.fullName,
        })
      }
      void (async () => {
        try {
          await flushPersist()
          const saved = await upsertWorkerRemote(next)
          applyRemoteData(saved)
          setError(null)
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) return
          dataRef.current = previous
          setData(previous)
          setError(userErrorMessage(e, 'שמירת העובד נכשלה'))
          void refreshFromServer()
        }
      })()
    },
    [applyRemoteData, flushPersist, refreshFromServer],
  )

  const deleteWorker = useCallback(
    (id: string) => {
      const previous = dataRef.current
      const optimistic: AppData = {
        ...previous,
        workers: previous.workers.filter((w) => w.id !== id),
      }
      dataRef.current = optimistic
      setData(optimistic)
      void (async () => {
        try {
          await flushPersist()
          const saved = await deleteWorkerRemote(id)
          applyRemoteData(saved)
          setError(null)
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) return
          dataRef.current = previous
          setData(previous)
          setError(userErrorMessage(e, 'מחיקת העובד נכשלה'))
          void refreshFromServer()
        }
      })()
    },
    [applyRemoteData, flushPersist, refreshFromServer],
  )

  const addLane = useCallback(
    (l: Omit<Lane, 'id'>) => {
      if (isGateManagerLane(l)) return
      patchData((prev) => ({
        ...prev,
        lanes: [
          ...prev.lanes,
          {
            ...l,
            id: uuid(),
            staffingStandard: clampStaffingStandard(l.staffingStandard),
          },
        ],
      }))
    },
    [patchData],
  )

  const updateLane = useCallback(
    (l: Lane) => {
      patchData((prev) => {
        const existing = prev.lanes.find((x) => x.id === l.id)
        if (!existing) return prev
        if (isGateManagerLane(existing)) return prev
        if (isGateManagerLane(l)) return prev
        return {
          ...prev,
          lanes: prev.lanes.map((x) =>
            x.id === l.id
              ? { ...l, staffingStandard: clampStaffingStandard(l.staffingStandard) }
              : x,
          ),
        }
      })
    },
    [patchData],
  )

  const deleteLane = useCallback(
    (id: string) => {
      patchData((prev) => {
        const target = prev.lanes.find((l) => l.id === id)
        if (target && isGateManagerLane(target)) return prev
        return {
          ...prev,
          lanes: prev.lanes.filter((l) => l.id !== id),
        }
      })
    },
    [patchData],
  )

  const reorderLanes = useCallback(
    (orderedManagedIds: string[]) => {
      patchData((prev) => {
        const gates = prev.lanes.filter((l) => isGateManagerLane(l))
        const byId = new Map(
          prev.lanes
            .filter((l) => !isGateManagerLane(l))
            .map((l) => [l.id, l] as const),
        )
        const ordered: Lane[] = []
        for (const id of orderedManagedIds) {
          const lane = byId.get(id)
          if (lane) {
            ordered.push(lane)
            byId.delete(id)
          }
        }
        for (const lane of byId.values()) ordered.push(lane)
        return { ...prev, lanes: [...gates, ...ordered] }
      })
    },
    [patchData],
  )

  const addCertification = useCallback(
    (name: string) => {
      const trimmed = name.trim()
      if (!trimmed) return
      patchData((prev) => {
        if (prev.certificationsCatalog.includes(trimmed)) return prev
        return {
          ...prev,
          certificationsCatalog: [...prev.certificationsCatalog, trimmed],
        }
      })
    },
    [patchData],
  )

  const removeCertification = useCallback(
    (name: string) => {
      patchData((prev) => ({
        ...prev,
        certificationsCatalog: prev.certificationsCatalog.filter((c) => c !== name),
      }))
    },
    [patchData],
  )

  const upsertBriefingSection = useCallback(
    (
      section: Omit<BriefingSection, 'id' | 'updatedAt' | 'order'> & {
        id?: string
        order?: number
      },
    ) => {
      const title = section.title.trim()
      const body = section.body.trim()
      if (!title) return
      const now = new Date().toISOString()
      const by = userRef.current?.fullName
      patchData((prev) => {
        const list = normalizeBriefingSections(prev.briefingSections)
        if (section.id) {
          const current = list.find((s) => s.id === section.id)
          const starred =
            section.starred === undefined
              ? Boolean(current?.starred)
              : section.starred
          const starChanged = Boolean(current?.starred) !== starred
          const mapped = list.map((s) => {
            if (s.id !== section.id) return s
            const next: BriefingSection = {
              ...s,
              title,
              body,
              updatedAt: now,
              ...(by ? { updatedBy: by } : {}),
            }
            if (starred) next.starred = true
            else delete next.starred
            return next
          })
          return {
            ...prev,
            briefingSections: starChanged
              ? applyBriefingStar(mapped, section.id, starred)
              : sortBriefingSections(mapped),
          }
        }
        const next: BriefingSection = {
          id: uuid(),
          title,
          body,
          ...(section.starred ? { starred: true } : {}),
          order:
            section.order ??
            (list.length === 0
              ? 0
              : Math.max(...list.map((s) => s.order)) + 1),
          updatedAt: now,
          ...(by ? { updatedBy: by } : {}),
        }
        const added = [...list, next]
        return {
          ...prev,
          briefingSections: next.starred
            ? applyBriefingStar(added, next.id, true)
            : normalizeBriefingSections(added),
        }
      })
    },
    [patchData],
  )

  const deleteBriefingSection = useCallback(
    (id: string) => {
      patchData((prev) => ({
        ...prev,
        briefingSections: reindexOrders(
          normalizeBriefingSections(prev.briefingSections).filter(
            (s) => s.id !== id,
          ),
        ),
      }))
    },
    [patchData],
  )

  const upsertIncident = useCallback(
    (incident: {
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
    }) => {
      const title = incident.title.trim()
      const description = incident.description.trim()
      if (!title || !description) return
      const now = new Date().toISOString()
      const actor = userRef.current?.fullName || 'מנהל'
      patchData((prev) => {
        const list = prev.incidents ?? []
        const existing = incident.id ? list.find((item) => item.id === incident.id) : undefined
        const next: IncidentRecord = {
          id: existing?.id ?? uuid(),
          kind: incident.kind,
          title,
          description,
          severity: incident.severity,
          status: incident.status,
          ...(incident.laneId ? { laneId: incident.laneId } : {}),
          ...(incident.shiftDate ? { shiftDate: incident.shiftDate } : {}),
          ...(incident.shiftType ? { shiftType: incident.shiftType } : {}),
          ...(incident.handlingNotes?.trim() ? { handlingNotes: incident.handlingNotes.trim() } : {}),
          ...(existing?.reportedByWorkerId
            ? { reportedByWorkerId: existing.reportedByWorkerId }
            : {}),
          ...(existing?.reportedByName ? { reportedByName: existing.reportedByName } : {}),
          ...(existing?.approvedBy ? { approvedBy: existing.approvedBy } : {}),
          ...(existing?.approvedAt ? { approvedAt: existing.approvedAt } : {}),
          ...(existing?.rejectedBy ? { rejectedBy: existing.rejectedBy } : {}),
          ...(existing?.rejectedAt ? { rejectedAt: existing.rejectedAt } : {}),
          ...(existing?.rejectionReason
            ? { rejectionReason: existing.rejectionReason }
            : {}),
          createdAt: existing?.createdAt ?? now,
          createdBy: existing?.createdBy ?? actor,
          updatedAt: now,
          updatedBy: actor,
        }
        return {
          ...prev,
          incidents: existing
            ? list.map((item) => (item.id === existing.id ? next : item))
            : [next, ...list],
        }
      })
    },
    [patchData],
  )

  const reviewWorkerFault = useCallback(
    async (
      id: string,
      decision: 'approve' | 'reject',
      rejectionReason?: string,
    ) => {
      const result = await reviewWorkerFaultRemote(id, {
        decision,
        ...(rejectionReason?.trim()
          ? { rejectionReason: rejectionReason.trim() }
          : {}),
      })
      applyRemoteData(result.data)
      notify.success(
        decision === 'approve'
          ? 'התקלה אושרה ונשלחה התראה לעובד'
          : 'הדיווח נדחה ונשלחה התראה לעובד',
      )
    },
    [applyRemoteData],
  )

  const deleteIncident = useCallback(
    (id: string) => {
      patchData((prev) => ({
        ...prev,
        incidents: (prev.incidents ?? []).filter((item) => item.id !== id),
      }))
    },
    [patchData],
  )

  const reorderBriefingSections = useCallback(
    (orderedIds: string[]) => {
      patchData((prev) => {
        const map = new Map(
          normalizeBriefingSections(prev.briefingSections).map((s) => [
            s.id,
            s,
          ]),
        )
        const next = orderedIds
          .map((id) => map.get(id))
          .filter((s): s is BriefingSection => s != null)
        for (const s of map.values()) {
          if (!orderedIds.includes(s.id)) next.push(s)
        }
        return { ...prev, briefingSections: reindexOrders(next) }
      })
    },
    [patchData],
  )

  const setBriefingSectionStarred = useCallback(
    (id: string, starred: boolean) => {
      patchData((prev) => ({
        ...prev,
        briefingSections: applyBriefingStar(
          normalizeBriefingSections(prev.briefingSections),
          id,
          starred,
        ),
      }))
    },
    [patchData],
  )

  const upsertInspectorQuestion = useCallback(
    (
      question: Omit<InspectorQuestion, 'id' | 'updatedAt' | 'order'> & {
        id?: string
        order?: number
      },
    ) => {
      const prompt = question.prompt.trim()
      const answer = question.answer.trim()
      if (!prompt || !answer) return
      const now = new Date().toISOString()
      const by = userRef.current?.fullName
      patchData((prev) => {
        const list = normalizeQuestionBank(prev.questionBank)
        if (question.id) {
          return {
            ...prev,
            questionBank: list.map((q) =>
              q.id === question.id
                ? {
                    ...q,
                    prompt,
                    answer,
                    updatedAt: now,
                    ...(by ? { updatedBy: by } : {}),
                  }
                : q,
            ),
          }
        }
        const next: InspectorQuestion = {
          id: uuid(),
          prompt,
          answer,
          order:
            question.order ??
            (list.length === 0
              ? 0
              : Math.max(...list.map((q) => q.order)) + 1),
          updatedAt: now,
          ...(by ? { updatedBy: by } : {}),
        }
        return {
          ...prev,
          questionBank: normalizeQuestionBank([...list, next]),
        }
      })
    },
    [patchData],
  )

  const deleteInspectorQuestion = useCallback(
    (id: string) => {
      patchData((prev) => ({
        ...prev,
        questionBank: reindexOrders(
          normalizeQuestionBank(prev.questionBank).filter((q) => q.id !== id),
        ),
      }))
    },
    [patchData],
  )

  const reorderInspectorQuestions = useCallback(
    (orderedIds: string[]) => {
      patchData((prev) => {
        const map = new Map(
          normalizeQuestionBank(prev.questionBank).map((q) => [q.id, q]),
        )
        const next = orderedIds
          .map((id) => map.get(id))
          .filter((q): q is InspectorQuestion => q != null)
        for (const q of map.values()) {
          if (!orderedIds.includes(q.id)) next.push(q)
        }
        return { ...prev, questionBank: reindexOrders(next) }
      })
    },
    [patchData],
  )

  const saveShiftModels = useCallback(
    (models: ShiftModel[]) => {
      patchData((prev) => ({
        ...prev,
        shiftModels: models.map((model, order) => ({ ...model, order })),
      }))
    },
    [patchData],
  )

  const saveWorkerWindowPresets = useCallback(
    async (presets: WorkerWindowPreset[]) => {
      await flushPersist()
      try {
        const saved = await saveWorkerWindowPresetsRemote(
          presets.map((preset, order) => ({ ...preset, order })),
          dataRef.current.revision ?? 0,
        )
        applyRemoteData(saved)
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          handleAuthFailure()
        } else if (
          error instanceof ApiError &&
          error.status === 409 &&
          error.current
        ) {
          applyRemoteData(error.current)
        }
        throw error
      }
    },
    [flushPersist, applyRemoteData, handleAuthFailure],
  )

  const upsertCustomsBroker = useCallback(
    (broker: { id?: string; name: string }) => {
      const name = broker.name.trim()
      if (!name) return
      patchData((prev) => {
        const list = normalizeCustomsBrokers(prev.customsBrokers)
        if (broker.id) {
          return {
            ...prev,
            customsBrokers: normalizeCustomsBrokers(
            list.map((b) => (b.id === broker.id ? { ...b, name, updatedAt: new Date().toISOString() } : b)),
            ),
          }
        }
        const next: CustomsBroker = { id: uuid(), name, contacts: [], updatedAt: new Date().toISOString() }
        return {
          ...prev,
          customsBrokers: normalizeCustomsBrokers([...list, next]),
        }
      })
    },
    [patchData],
  )

  const deleteCustomsBroker = useCallback(
    (id: string) => {
      patchData((prev) => ({
        ...prev,
        customsBrokers: normalizeCustomsBrokers(
          (prev.customsBrokers ?? []).filter((b) => b.id !== id),
        ),
      }))
    },
    [patchData],
  )

  const upsertCustomsBrokerContact = useCallback(
    (brokerId: string, contact: { id?: string; name: string; phone: string }) => {
      const digits = normalizeBrokerPhoneDigits(contact.phone)
      if (!digits) return
      const name = contact.name.trim()
      const phone = formatBrokerPhone(digits)
      patchData((prev) => {
        const list = normalizeCustomsBrokers(prev.customsBrokers)
        return {
          ...prev,
          customsBrokers: normalizeCustomsBrokers(
            list.map((b) => {
              if (b.id !== brokerId) return b
              if (contact.id) {
                return {
                  ...b,
                  contacts: b.contacts.map((c) =>
                    c.id === contact.id
                      ? { ...c, name, phone, phoneDigits: digits, updatedAt: new Date().toISOString() }
                      : c,
                  ),
                }
              }
              if (b.contacts.some((c) => c.phoneDigits === digits)) {
                return {
                  ...b,
                  contacts: b.contacts.map((c) =>
                    c.phoneDigits === digits
                      ? { ...c, name: name || c.name, phone, phoneDigits: digits, updatedAt: new Date().toISOString() }
                      : c,
                  ),
                }
              }
              const next: CustomsBrokerContact = {
                id: uuid(),
                name,
                phone,
                phoneDigits: digits,
                favorite: false,
                updatedAt: new Date().toISOString(),
              }
              return { ...b, contacts: [...b.contacts, next] }
            }),
          ),
        }
      })
    },
    [patchData],
  )

  const toggleCustomsBrokerContactFavorite = useCallback(
    (brokerId: string, contactId: string) => {
      patchData((prev) => ({
        ...prev,
        customsBrokers: normalizeCustomsBrokers(
          (prev.customsBrokers ?? []).map((b) => b.id === brokerId
            ? { ...b, contacts: b.contacts.map((c) => c.id === contactId
              ? { ...c, favorite: !c.favorite, updatedAt: new Date().toISOString() }
              : c) }
            : b),
        ),
      }))
    },
    [patchData],
  )

  const deleteCustomsBrokerContact = useCallback(
    (brokerId: string, contactId: string) => {
      patchData((prev) => ({
        ...prev,
        customsBrokers: normalizeCustomsBrokers(
          (prev.customsBrokers ?? []).map((b) =>
            b.id === brokerId
              ? { ...b, contacts: b.contacts.filter((c) => c.id !== contactId) }
              : b,
          ),
        ),
      }))
    },
    [patchData],
  )

  const resetToSeed = useCallback(async () => {
    setSyncing(true)
    try {
      const seeded = await runWithFreshRevision((revision) =>
        seedAppDataRemote(revision),
      )
      skipNextSync.current = true
      dataRef.current = seeded
      persistedDataRef.current = seeded
      setData(seeded)
      saveAppDataCache(seeded)
      draftBaselineRef.current = null
      setDraftDirty(false)
      setDraft(null)
      clearDraftStorage()
      setShiftStepState('lanes')
      setView('home')
      setError(null)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) handleAuthFailure()
      if (e instanceof ApiError && e.status === 409 && e.current) {
        applyRemoteData(e.current)
      }
      setError(userErrorMessage(e, 'איפוס הנתונים נכשל'))
      throw e
    } finally {
      setSyncing(false)
    }
  }, [runWithFreshRevision, handleAuthFailure, applyRemoteData, setView])

  const value = useMemo<AppContextValue>(
    () => ({
      data,
      loading,
      refreshing,
      syncing,
      error,
      user,
      assigning,
      assignProgress,
      module: activeModule(user),
      setModule,
      assignmentModes,
      saveAssignmentModes,
      roundMinutes,
      saveRoundMinutes,
      staggerRounds: staggerRoundsSetting,
      saveStaggerRounds,
      selectorRoundHours,
      saveSelectorRoundHours,
      orgProfile,
      saveOrgProfile,
      login,
      verifyLoginCode,
      checkLogin,
      requestPasswordReset,
      resendManagerTempPassword,
      updateOwnAvatar,
      logout,
      view,
      setView,
      shiftStep,
      setShiftStep,
      draft,
      draftDirty,
      restoreDraftSnapshot,
      startShift,
      discardDraft,
      updateDraftMeta,
      toggleLane,
      applyLaneSelection,
      applyPresentSelection,
      setLaneStaffingStandard,
      toggleWorker,
      setTrainingPair,
      setManualPlacement,
      addGuestWorkers,
      rememberGuestWorkers,
      setWorkerWindow,
      setWindowAdjustment,
      setDefaultLateMinutes,
      setEarlyLeave,
      recordShiftDrop,
      undoShiftDrop,
      addBoardLane,
      setGateManager,
      setAllActiveLanes,
      setAllActiveWorkers,
      runAutoAssign,
      previewBoardOptions,
      applyBoardOption,
      commitSelectorBoard,
      rebuildRoundsFromSettings,
      startManualAssign,
      updateAssignment,
      updateSelectorCell,
      swapAssignments,
      removeWorkerFromShift,
      beginRemoval,
      confirmSelfHeal,
      editRemovalManually,
      dismissSelfHeal,
      healing,
      healPlan,
      unfreezePrompt,
      dismissUnfreezePrompt,
      keepLanesFrozen,
      unfreezeAndReassign,
      manuallyFreezeLane,
      manuallyUnfreezeLane,
      remindUnfreezeLater,
      replaceLeavingWorker,
      removeLaneFromShift,
      updateLaneNotes,
      addExtraWorkerToLane,
      addEarlyShiftWorker,
      addSlotToLane,
      saveCurrentShift,
      signCurrentShift,
      signOffShifts,
      loadShiftFromHistory,
      deleteHistoryItem,
      restoreHistoryVersion,
      addWorker,
      updateWorker,
      deleteWorker,
      addLane,
      updateLane,
      deleteLane,
      reorderLanes,
      addCertification,
      removeCertification,
      upsertBriefingSection,
      deleteBriefingSection,
      upsertIncident,
      reviewWorkerFault,
      deleteIncident,
      reorderBriefingSections,
      setBriefingSectionStarred,
      upsertInspectorQuestion,
      deleteInspectorQuestion,
      reorderInspectorQuestions,
      saveShiftModels,
      saveWorkerWindowPresets,
      upsertCustomsBroker,
      deleteCustomsBroker,
      upsertCustomsBrokerContact,
      toggleCustomsBrokerContactFavorite,
      deleteCustomsBrokerContact,
      resetToSeed,
      refreshFromServer,
      flushPersist,
    }),
    [
      data,
      loading,
      refreshing,
      syncing,
      error,
      user,
      assignmentModes,
      saveAssignmentModes,
      roundMinutes,
      saveRoundMinutes,
      staggerRoundsSetting,
      saveStaggerRounds,
      selectorRoundHours,
      saveSelectorRoundHours,
      orgProfile,
      saveOrgProfile,
      setModule,
      assigning,
      assignProgress,
      login,
      verifyLoginCode,
      checkLogin,
      requestPasswordReset,
      resendManagerTempPassword,
      updateOwnAvatar,
      logout,
      view,
      setView,
      shiftStep,
      setShiftStep,
      draft,
      draftDirty,
      restoreDraftSnapshot,
      startShift,
      discardDraft,
      updateDraftMeta,
      toggleLane,
      applyLaneSelection,
      applyPresentSelection,
      setLaneStaffingStandard,
      toggleWorker,
      setTrainingPair,
      setManualPlacement,
      addGuestWorkers,
      rememberGuestWorkers,
      setWorkerWindow,
      setWindowAdjustment,
      setDefaultLateMinutes,
      setEarlyLeave,
      recordShiftDrop,
      undoShiftDrop,
      addBoardLane,
      setGateManager,
      setAllActiveLanes,
      setAllActiveWorkers,
      runAutoAssign,
      previewBoardOptions,
      applyBoardOption,
      commitSelectorBoard,
      rebuildRoundsFromSettings,
      startManualAssign,
      updateAssignment,
      updateSelectorCell,
      swapAssignments,
      removeWorkerFromShift,
      beginRemoval,
      confirmSelfHeal,
      editRemovalManually,
      dismissSelfHeal,
      healing,
      healPlan,
      unfreezePrompt,
      dismissUnfreezePrompt,
      keepLanesFrozen,
      unfreezeAndReassign,
      manuallyFreezeLane,
      manuallyUnfreezeLane,
      remindUnfreezeLater,
      replaceLeavingWorker,
      removeLaneFromShift,
      updateLaneNotes,
      addExtraWorkerToLane,
      addEarlyShiftWorker,
      addSlotToLane,
      saveCurrentShift,
      signCurrentShift,
      signOffShifts,
      loadShiftFromHistory,
      deleteHistoryItem,
      restoreHistoryVersion,
      addWorker,
      updateWorker,
      deleteWorker,
      addLane,
      updateLane,
      deleteLane,
      reorderLanes,
      addCertification,
      removeCertification,
      upsertBriefingSection,
      deleteBriefingSection,
      upsertIncident,
      reviewWorkerFault,
      deleteIncident,
      reorderBriefingSections,
      setBriefingSectionStarred,
      upsertInspectorQuestion,
      deleteInspectorQuestion,
      reorderInspectorQuestions,
      saveShiftModels,
      saveWorkerWindowPresets,
      upsertCustomsBroker,
      deleteCustomsBroker,
      upsertCustomsBrokerContact,
      toggleCustomsBrokerContactFavorite,
      deleteCustomsBrokerContact,
      resetToSeed,
      refreshFromServer,
      flushPersist,
    ],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
