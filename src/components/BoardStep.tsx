import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  MessageCircle,
  MoreHorizontal,
  Download,
  Plus,
  Save,
  Shield,
  Sparkles,
  StickyNote,
  Trash2,
  UserMinus,
  UserPlus,
  UserX,
  X,
  Lock,
  LayoutList,
  Table2,
} from 'lucide-react'
import {
  afternoonHandoffTier,
  isQualified,
  needsAfternoonNightRecovery,
  type SameDayMorningContext,
} from '../algorithm'
import {
  AssignmentExplainDialog,
  groupExplanations,
} from './AssignmentExplainDialog'
import { IntensityBadge, Ltr, TimingBadges, WorkerHoursChip } from './ui'
import { LateMinutesControl } from './LateMinutesControl'
import { LaneStaffingControl } from './LaneStaffingControl'
import {
  timingBadgesForWorker,
} from '../lib/shiftTimingBadges'
import {
  mergeWorkerWindowCatalog,
  presetsOverlappingShift,
  windowEligibleForSeat,
} from '../lib/shiftCatalog'
import { workerShiftEnd } from '../lib/workerShiftStatus'
import {
  currentShiftModel,
  formatMinutes,
  resolveShiftModels,
} from '../lib/shiftModels'
import { explainWhyNotSelected } from '../lib/whyNotSelected'
import { SHIFT_TYPE_LABELS, shiftSlotConflictMessage } from '../constants'
import type { PeopleLabels } from '../auth'
import type { ShiftDraft } from '../context/AppContext'
import {
  boardsEqual,
  formatOptimizationInfo,
  LANE_NOTE_MAX_LENGTH,
  missingCertsForLane,
  partitionWarnings,
  snapshotBoard,
  staffingChipKind,
  validateBoard,
  type BoardSnapshot,
} from '../lib/boardHelpers'
import {
  buildWhatsAppText,
  downloadBoardImage,
  openWhatsAppShare,
  shareBoardImage,
  type ExportLaneLine,
} from '../lib/export'
import { exportBlockedReason } from '../lib/exportGate'
import { pluralizeHe } from '../lib/hebrew'
import { ShiftDropDialog, ShiftDropSummary } from './ShiftDropDialog'
import {
  activeAttendanceWorkers,
  findGateManagerLane,
  isGateManagerLane,
  managedLanes,
} from '../lib/gateManager'
import { notify } from '../lib/notify'
import {
  fromLocalDateTimeInput,
  shiftStartTimestamp,
} from '../lib/shiftOperationTime'
import {
  effectiveStaffingStandard,
  shiftHeadcountSnapshot,
} from '../lib/shiftStaffing'
import { laneLiveStatus } from '../lib/laneLiveStatus'
import { earlyShiftRecommendations } from '../lib/earlyShiftRecommendations'
import { usesRounds } from '../lib/assignmentMode'
import { postAuditEvent } from '../api'
import { formatSetupDateLine, shiftWindowDisplay } from '../lib/shiftWizard'
import { useApp } from '../context/AppContext'
import type { AppData, LaneAssignment, ShiftType, Worker } from '../types'
import { mergeShiftRoster } from '../lib/guestWorkers'
import { WorkerCombobox } from './WorkerCombobox'
import {
  buildBoardScoreProfiles,
  computeBoardScore,
} from '../lib/boardScore'
import {
  BoardScoreBreakdown,
  BoardScoreRing,
  scoreColor,
  useScoreDelta,
} from './BoardScore'

export interface BoardStepProps {
  draft: ShiftDraft
  data: AppData
  people: PeopleLabels
  morningCtx: SameDayMorningContext | null
  exportLines: ExportLaneLine[]
  unassignedNames: string[]
  slotConflict: { id: string; date: string; shiftType: ShiftType } | null
  saveFlash: boolean
  lastSavedAt: Date | null
  baselineKey: number
  requestExplainModal: boolean
  onClearExplainRequest: () => void
  onSave: () => void | Promise<void>
  onSignOff?: () => void
  onCompare?: () => void
  onReassign: () => void | Promise<void>
  onEditSettings: () => void
  onRequestDiscard: () => void
  onOpenExtraPick: (laneId?: string, workerId?: string) => void
  onBackToAttendance: () => void
  onExplainModalOpenChange?: (open: boolean) => void
  /** Workers from other modules (guest attendance). */
  extraWorkers?: Worker[]
}

function placeFloatingMenu(anchor: HTMLElement, width: number, height = 88) {
  const rect = anchor.getBoundingClientRect()
  let left = rect.left
  if (left + width > window.innerWidth - 8) left = rect.right - width
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8))
  let top = rect.bottom + 4
  if (top + height > window.innerHeight - 8) {
    top = Math.max(8, rect.top - height - 4)
  }
  return { top, left }
}

function workerLaneNameElsewhere(
  workerId: string,
  assignments: LaneAssignment[],
  lanes: AppData['lanes'],
  exceptLaneId: string,
): string | null {
  for (const a of assignments) {
    if (a.laneId === exceptLaneId) continue
    if (a.workerIds.includes(workerId)) {
      return lanes.find((l) => l.id === a.laneId)?.name ?? a.laneId
    }
  }
  return null
}

export function BoardStep({
  draft,
  data,
  people,
  morningCtx,
  exportLines,
  unassignedNames,
  slotConflict,
  saveFlash,
  lastSavedAt,
  baselineKey,
  requestExplainModal,
  onClearExplainRequest,
  onSave,
  onSignOff,
  onCompare,
  onReassign,
  onEditSettings,
  onRequestDiscard,
  onOpenExtraPick,
  onBackToAttendance,
  onExplainModalOpenChange,
  extraWorkers = [],
}: BoardStepProps) {
  const guestIds = useMemo(
    () => new Set(draft.guestWorkerIds ?? []),
    [draft.guestWorkerIds],
  )
  const rosterWorkers = useMemo(
    () => mergeShiftRoster(data.workers, extraWorkers),
    [data.workers, extraWorkers],
  )
  const rosterName = (id: string) =>
    rosterWorkers.find((w) => w.id === id)?.fullName ??
    draft.guestWorkers?.find((guest) => guest.id === id)?.fullName ??
    id
  const rosterWorker = (id: string) =>
    rosterWorkers.find((w) => w.id === id)
  const workerWindowPresets = useMemo(
    () =>
      mergeWorkerWindowCatalog(
        data.workerWindowPresets,
        draft.workerWindowPresets,
      ),
    [data.workerWindowPresets, draft.workerWindowPresets],
  )
  const assignableWindowPresets = useMemo(
    () => presetsOverlappingShift(draft.shiftType, workerWindowPresets),
    [draft.shiftType, workerWindowPresets],
  )
  const [laneStatusNow, setLaneStatusNow] = useState(() => Date.now())
  const [dismissedEarlyIds, setDismissedEarlyIds] = useState<Set<string>>(
    () => new Set(),
  )
  useEffect(() => {
    const timer = window.setInterval(() => setLaneStatusNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const {
    updateAssignment,
    swapAssignments,
    beginRemoval,
    recordShiftDrop,
    undoShiftDrop,
    addBoardLane,
    toggleWorker,
    addEarlyShiftWorker,
    replaceLeavingWorker,
    removeLaneFromShift,
    addSlotToLane,
    updateLaneNotes,
    setGateManager,
    setWindowAdjustment,
    setWorkerWindow,
    setLaneStaffingStandard,
    manuallyFreezeLane,
    manuallyUnfreezeLane,
    user,
    module,
    draftDirty,
    restoreDraftSnapshot,
    assigning,
  } = useApp()

  const laneStatusModels = useMemo(
    () => resolveShiftModels(data.shiftModels, module),
    [data.shiftModels, module],
  )
  const earlyRecommendations = useMemo(() => {
    if (draft.signOff?.signedAt || usesRounds(draft)) return []
    return earlyShiftRecommendations({
      current: draft,
      history: data.history,
      workers: data.workers,
      lanes: data.lanes,
      models: laneStatusModels,
      presets: data.workerWindowPresets ?? [],
      now: laneStatusNow,
    }).filter((item) => !dismissedEarlyIds.has(item.workerId))
  }, [
    data.history,
    data.lanes,
    data.workerWindowPresets,
    data.workers,
    dismissedEarlyIds,
    draft,
    laneStatusModels,
    laneStatusNow,
  ])
  // Ended/auto-close markers are only for the live current clock shift —
  // history / other slots stay a normal roster view.
  const trackLiveEnds = useMemo(() => {
    if (draft.signOff?.signedAt) return false
    const clock = currentShiftModel(laneStatusModels, new Date(laneStatusNow))
    return (
      draft.date === clock.date && draft.shiftType === clock.model.id
    )
  }, [
    draft.date,
    draft.shiftType,
    draft.signOff?.signedAt,
    laneStatusModels,
    laneStatusNow,
  ])
  const liveLaneStatuses = useMemo(
    () =>
      new Map(
        draft.activeLaneIds.flatMap((laneId) => {
          const lane = data.lanes.find((item) => item.id === laneId)
          return lane
            ? [
                [
                  laneId,
                  laneLiveStatus({
                    shift: draft,
                    history: data.history,
                    lane,
                    models: laneStatusModels,
                    presets: data.workerWindowPresets ?? [],
                    now: laneStatusNow,
                    trackLiveEnds,
                  }),
                ] as const,
              ]
            : []
        }),
      ),
    [
      data.history,
      data.lanes,
      data.workerWindowPresets,
      draft,
      laneStatusModels,
      laneStatusNow,
      trackLiveEnds,
    ],
  )
  const endedNowWorkerIds = new Set(
    [...liveLaneStatuses.values()].flatMap(
      (status) => status.currentShiftEndedWorkerIds,
    ),
  )

  const draftRef = useRef(draft)
  draftRef.current = draft

  const runWithUndo = useCallback(
    (message: string, action: () => void, major = false) => {
      const current = draftRef.current
      if (!current || current.signOff?.signedAt) {
        action()
        return
      }
      const snapshot = JSON.parse(JSON.stringify(current)) as typeof current
      action()
      notify.undoable(message, () => restoreDraftSnapshot(snapshot), {
        major,
      })
    },
    [restoreDraftSnapshot],
  )

  const [boardBaseline, setBoardBaseline] = useState<BoardSnapshot>(() =>
    snapshotBoard(draft.assignments),
  )
  const [healthOpen, setHealthOpen] = useState(false)
  const [explainModalOpen, setExplainModalOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [dropWorkerId, setDropWorkerId] = useState<string | null>(null)
  const [addPicker, setAddPicker] = useState<'lane' | 'worker' | null>(null)
  const [summaryMenuOpen, setSummaryMenuOpen] = useState(false)
  const [boardLayout, setBoardLayout] = useState<'cards' | 'table'>('cards')
  const [laneActionMenu, setLaneActionMenu] = useState<string | null>(null)
  const [laneActionPos, setLaneActionPos] = useState<{ top: number; left: number } | null>(null)
  const [expandedNotes, setExpandedNotes] = useState<Set<string>>(() => new Set())
  const [swapTarget, setSwapTarget] = useState<{
    laneId: string
    slotIndex: number
    workerId: string
  } | null>(null)
  const [leaveTarget, setLeaveTarget] = useState<{
    laneId: string
    workerId: string
  } | null>(null)
  const [pendingAssignment, setPendingAssignment] = useState<{
    laneId: string
    slotIndex: number
    workerId: string
  } | null>(null)
  const [operationTime, setOperationTime] = useState('')
  const [operationTimeUnknown, setOperationTimeUnknown] = useState(true)
  const setOperationTimeEnabled = (enabled: boolean) => {
    setOperationTimeUnknown(!enabled)
    setOperationTime('')
  }

  const explainTriggerRef = useRef<HTMLButtonElement | null>(null)
  const shareRootRef = useRef<HTMLDivElement | null>(null)
  const laneActionMenuRef = useRef<HTMLDivElement | null>(null)
  const laneActionButtonRef = useRef<HTMLButtonElement | null>(null)
  const summaryMenuRef = useRef<HTMLDivElement | null>(null)
  const summaryBtnRef = useRef<HTMLButtonElement | null>(null)
  const summaryPanelRef = useRef<HTMLDivElement | null>(null)
  const [summaryPos, setSummaryPos] = useState<{ top: number; left: number } | null>(
    null,
  )

  const currentSnapshot = useMemo(
    () => snapshotBoard(draft.assignments),
    [draft.assignments],
  )
  const boardDirty = !boardsEqual(boardBaseline, currentSnapshot)
  const historyIds = useMemo(
    () => data.history.map((h) => h.id),
    [data.history],
  )
  const exportBlock = useMemo(
    () =>
      exportBlockedReason({
        draftId: draft.id,
        historyIds,
        draftDirty,
        boardDirty,
      }),
    [draft.id, historyIds, draftDirty, boardDirty],
  )

  useEffect(() => {
    setBoardBaseline(snapshotBoard(draft.assignments))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when parent bumps baselineKey
  }, [baselineKey])

  // After a successful save the parent clears draftDirty — align board baseline
  // so export is not blocked by a stale boardDirty flag.
  useEffect(() => {
    if (!draftDirty) {
      setBoardBaseline(snapshotBoard(draft.assignments))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when save-clean flips
  }, [draftDirty])

  useEffect(() => {
    if (!requestExplainModal) return
    if ((draft.explanations?.length ?? 0) > 0) {
      setExplainModalOpen(true)
    }
    onClearExplainRequest()
  }, [requestExplainModal, draft.explanations, onClearExplainRequest])

  useEffect(() => {
    if (explainModalOpen && (draft.explanations?.length ?? 0) === 0) {
      setExplainModalOpen(false)
    }
  }, [explainModalOpen, draft.explanations])

  useEffect(() => {
    onExplainModalOpenChange?.(explainModalOpen)
  }, [explainModalOpen, onExplainModalOpenChange])

  useEffect(() => {
    const dirty = boardDirty || draftDirty
    if (!dirty || draft.signOff?.signedAt) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [boardDirty, draftDirty, draft.signOff?.signedAt])

  useEffect(() => {
    if (!shareOpen && !summaryMenuOpen && !laneActionMenu) return
    const onDoc = (e: MouseEvent) => {
      if (shareOpen && shareRootRef.current && !shareRootRef.current.contains(e.target as Node)) {
        setShareOpen(false)
      }
      if (
        summaryMenuOpen &&
        summaryMenuRef.current &&
        !summaryMenuRef.current.contains(e.target as Node) &&
        !summaryPanelRef.current?.contains(e.target as Node)
      ) {
        setSummaryMenuOpen(false)
      }
      if (
        laneActionMenu &&
        !laneActionMenuRef.current?.contains(e.target as Node) &&
        !laneActionButtonRef.current?.contains(e.target as Node)
      ) {
        setLaneActionMenu(null)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShareOpen(false)
        setSummaryMenuOpen(false)
        setLaneActionMenu(null)
      }
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [shareOpen, summaryMenuOpen, laneActionMenu])

  useLayoutEffect(() => {
    if (!laneActionMenu) {
      setLaneActionPos(null)
      return
    }
    const place = () => {
      const anchor = laneActionButtonRef.current
      if (!anchor) return
      setLaneActionPos(placeFloatingMenu(anchor, 224, 280))
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [laneActionMenu])

  useLayoutEffect(() => {
    if (!summaryMenuOpen) {
      setSummaryPos(null)
      return
    }
    const place = () => {
      const anchor = summaryBtnRef.current
      if (!anchor) return
      setSummaryPos(placeFloatingMenu(anchor, 176))
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [summaryMenuOpen])

  const showToast = useCallback((msg: string) => {
    notify.success(msg)
  }, [])

  const explanationGroups = useMemo(
    () =>
      groupExplanations(
        draft.explanations ?? [],
        data.lanes,
        mergeShiftRoster(
          data.workers,
          (draft.guestWorkers ?? []).map((guest) => ({
            id: guest.id,
            fullName: guest.fullName,
            phone: '',
            certifications: [],
            status: 'active' as const,
            isInspector: true,
            isManager: false,
          })),
        ).map((worker) =>
          rosterWorkers.find((item) => item.id === worker.id) ?? worker,
        ),
      ),
    [draft.explanations, draft.guestWorkers, data.lanes, data.workers, rosterWorkers],
  )

  const whyNotByLane = useMemo(() => {
    const present = data.workers.filter((w) =>
      draft.presentWorkerIds.includes(w.id),
    )
    return managedLanes(data.lanes)
      .filter((lane) => draft.activeLaneIds.includes(lane.id))
      .map((lane) => {
      const selected =
        draft.assignments.find((a) => a.laneId === lane.id)?.workerIds ?? []
      const ranking = (draft.explanations ?? []).find(
        (row) => row.laneId === lane.id && row.candidateRanking?.length,
      )?.candidateRanking
      const people = explainWhyNotSelected({
        lane,
        presentWorkers: present,
        selectedWorkerIds: selected,
        windowAdjustments: draft.windowAdjustments,
        candidateRanking: ranking,
        limit: 6,
      }).map((row) => ({
        workerName: row.workerName,
        reasons: row.reasons,
      }))
      return { laneId: lane.id, laneName: lane.name, people }
    })
  }, [
    data.lanes,
    data.workers,
    draft.activeLaneIds,
    draft.assignments,
    draft.explanations,
    draft.presentWorkerIds,
    draft.windowAdjustments,
  ])

  const partitioned = useMemo(
    () => partitionWarnings(draft.warnings),
    [draft.warnings],
  )

  const boardIssues = useMemo(
    () =>
      validateBoard({
        assignments: draft.assignments,
        lanes: data.lanes,
        workers: data.workers,
        history: data.history,
        date: draft.date,
        shiftType: draft.shiftType,
        overrides: draft.staffingOverrides,
        frozenLaneIds: draft.frozenLaneIds,
        gateManagerWorkerId: draft.gateManagerWorkerId,
      }),
    [draft, data],
  )

  const optimizationInfo = useMemo(() => {
    for (const w of partitioned.info) {
      const formatted = formatOptimizationInfo(w)
      if (formatted) return formatted
    }
    return null
  }, [partitioned.info])

  const healthItems = useMemo(() => {
    const items: {
      severity: 'error' | 'warning'
      message: string
      laneId?: string
    }[] = []
    for (const m of partitioned.errors) {
      items.push({ severity: 'error', message: m })
    }
    for (const m of partitioned.warnings) {
      items.push({ severity: 'warning', message: m })
    }
    for (const issue of boardIssues) {
      items.push({
        severity: issue.severity,
        message: issue.message,
        laneId: issue.laneId,
      })
    }
    if (slotConflict) {
      items.push({
        severity: 'error',
        message: shiftSlotConflictMessage(draft.date, draft.shiftType),
      })
    }
    return items
  }, [
    partitioned,
    boardIssues,
    slotConflict,
    draft.date,
    draft.shiftType,
  ])

  const hasBoardErrors = boardIssues.some((i) => i.severity === 'error')
  const locked = Boolean(draft.signOff?.signedAt)
  const gateLane = findGateManagerLane(data.lanes)
  const orderedActiveLaneIds = useMemo(
    () =>
      [...draft.activeLaneIds].sort((a, b) => {
        const ia = data.lanes.findIndex((l) => l.id === a)
        const ib = data.lanes.findIndex((l) => l.id === b)
        if (ia < 0 || ib < 0) return a.localeCompare(b)
        return ia - ib
      }),
    [draft.activeLaneIds, data.lanes],
  )
  const tableSeatCount = useMemo(() => {
    let max = 1
    for (const laneId of orderedActiveLaneIds) {
      const lane = data.lanes.find((l) => l.id === laneId)
      if (!lane) continue
      const std = effectiveStaffingStandard(lane, draft.staffingOverrides)
      const assignment = draft.assignments.find((a) => a.laneId === laneId)
      const filled = (assignment?.workerIds ?? []).filter(Boolean).length
      max = Math.max(max, std, filled)
    }
    return Math.min(5, max)
  }, [
    orderedActiveLaneIds,
    data.lanes,
    draft.staffingOverrides,
    draft.assignments,
  ])
  const shiftManagers = useMemo(
    () =>
      data.workers
        .filter((worker) => worker.status === 'active' && worker.isManager)
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'he')),
    [data.workers],
  )
  const chooseGateManager = (workerId: string) => {
    if (locked) return
    runWithUndo(
      workerId ? 'נבחר מנהל משמרת' : 'הוסר מנהל משמרת',
      () => setGateManager(workerId || null),
    )
  }
  const gateManagerSelect = (
    <WorkerCombobox
      options={shiftManagers.map((worker) => ({ worker }))}
      value={draft.gateManagerWorkerId ?? ''}
      placeholder={
        shiftManagers.length === 0
          ? `אין מנהל שהוא גם ${people.singular}`
          : 'מנהל משמרת (אופציונלי)'
      }
      ariaLabel="בחירת מנהל משמרת (אופציונלי)"
      searchNoun={people.singular}
      disabled={locked || shiftManagers.length === 0}
      onChange={(workerId) => chooseGateManager(workerId ?? '')}
    />
  )
  const saveBlocked =
    Boolean(slotConflict) ||
    draft.unassignedWorkerIds.length > 0 ||
    hasBoardErrors
  const saveBlockedReason = slotConflict
    ? 'כבר קיים שיבוץ לאותו תאריך ומשמרת'
    : draft.unassignedWorkerIds.length > 0
      ? `יש ${draft.unassignedWorkerIds.length} ${people.plural} שלא שובצו — שבצו את כולם לפני השמירה`
      : hasBoardErrors
        ? 'יש שגיאות בלוח שצריך לתקן לפני השמירה'
        : null

  const trySave = () => {
    if (saveBlockedReason) {
      notify.error('לא ניתן לשמור', saveBlockedReason)
      return
    }
    void onSave()
  }

  const trySignOff = () => {
    if (saveBlockedReason) {
      notify.error(
        'לא ניתן לסגור משמרת',
        saveBlockedReason === 'יש שגיאות בלוח שצריך לתקן לפני השמירה'
          ? 'יש שגיאות בלוח שצריך לתקן לפני הסגירה'
          : saveBlockedReason.includes('לא שובצו')
            ? 'אפשר לסגור רק כשכולם משובצים'
            : saveBlockedReason,
      )
      return
    }
    onSignOff?.()
  }

  const handleSelectWorker = (
    laneId: string,
    slotIndex: number,
    workerId: string | null,
  ) => {
    if (locked) return
    if (!workerId) {
      const seated =
        draft.assignments.find((row) => row.laneId === laneId)?.workerIds[slotIndex]
      if (seated) {
        runWithUndo('הוסרה ישיבה מהנתיב', () => beginRemoval(seated))
        return
      }
    }
    if (workerId) {
      const windowId = draft.workerWindows?.[workerId]
      if (
        !windowEligibleForSeat(windowId, draft.shiftType, workerWindowPresets)
      ) {
        const name =
          rosterName(workerId)
        notify.error('מחוץ לשעות', `${name} לא זמין/ה במשמרת הזו לפי השעות שנבחרו`)
        return
      }
      const other = workerLaneNameElsewhere(
        workerId,
        draft.assignments,
        data.lanes,
        laneId,
      )
      if (other) {
        const name =
          rosterName(workerId)
        showToast(`${name} הועבר/ה מנתיב ${other}`)
      }
      const currentWorkerId =
        draft.assignments.find((row) => row.laneId === laneId)?.workerIds[
          slotIndex
        ] || ''
      if (
        workerId !== currentWorkerId &&
        data.history.some((item) => item.id === draft.id)
      ) {
        setOperationTime('')
        setOperationTimeUnknown(true)
        setPendingAssignment({ laneId, slotIndex, workerId })
        return
      }
    }
    runWithUndo(
      workerId ? 'השיבוץ עודכן' : 'השיבוץ נוקה',
      () => updateAssignment(laneId, slotIndex, workerId),
    )
  }

  const confirmPendingAssignment = () => {
    if (!pendingAssignment) return
    const effectiveAt = operationTimeUnknown
      ? shiftStartTimestamp(
          draft.date,
          laneStatusModels.find((model) => model.id === draft.shiftType)
            ?.startMinutes ?? Number.NaN,
        )
      : fromLocalDateTimeInput(operationTime)
    runWithUndo('השינוי נרשם', () =>
      updateAssignment(
        pendingAssignment.laneId,
        pendingAssignment.slotIndex,
        pendingAssignment.workerId,
        effectiveAt ?? undefined,
      ),
    )
    setPendingAssignment(null)
  }

  const scrollToLane = (laneId: string) => {
    document
      .getElementById(`board-lane-${laneId}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  const confirmReassign = () => {
    if (assigning) return
    // Preview Apply/Cancel (+ restore on failure) is handled by ShiftPage.
    void onReassign()
  }

  const gateManagerName = useMemo(() => {
    const id = draft.gateManagerWorkerId
    if (!id) return undefined
    return rosterName(id)
  }, [draft.gateManagerWorkerId, data.workers])

  const runShare = async (mode: 'whatsapp' | 'download') => {
    if (exportBlock) {
      notify.error('לא ניתן לייצא', exportBlock)
      setShareOpen(false)
      return
    }
    const meta = {
      preparedBy: user?.fullName,
      organizationName: user?.orgName || undefined,
      ...(gateManagerName ? { gateManagerName } : {}),
    }
    try {
      if (mode === 'download') {
        await downloadBoardImage(
          draft.date,
          draft.shiftType,
          exportLines,
          unassignedNames,
          undefined,
          meta,
        )
        void postAuditEvent(
          'export_board',
          `${draft.date} · ${SHIFT_TYPE_LABELS[draft.shiftType]} · ייצוא מסמך · ${exportLines.length} נתיבים`,
        )
        notify.success('המסמך יוצא בהצלחה')
      } else {
        const text = buildWhatsAppText(
          draft.date,
          draft.shiftType,
          exportLines.map((l) => ({
            laneName: l.laneName,
            workers: l.workers,
            notes: l.notes,
          })),
          gateManagerName ? { gateManagerName } : undefined,
        )
        const shareMode = await shareBoardImage(
          draft.date,
          draft.shiftType,
          exportLines,
          unassignedNames,
          meta,
          text,
        )
        void postAuditEvent(
          'export_board',
          `${draft.date} · ${SHIFT_TYPE_LABELS[draft.shiftType]} · שיתוף WhatsApp (${shareMode}) · ${exportLines.length} נתיבים`,
        )
        if (shareMode === 'text') openWhatsAppShare(text)
        notify.success('השיתוף הוכן')
      }
    } catch {
      notify.error(
        mode === 'download'
          ? 'ייצוא המסמך נכשל. נסו שוב.'
          : 'שיתוף המסמך נכשל.',
      )
      if (mode === 'whatsapp') {
        const text = buildWhatsAppText(
          draft.date,
          draft.shiftType,
          exportLines.map((l) => ({
            laneName: l.laneName,
            workers: l.workers,
            notes: l.notes,
          })),
          gateManagerName ? { gateManagerName } : undefined,
        )
        openWhatsAppShare(text)
      }
    } finally {
      setShareOpen(false)
    }
  }

  const saveStatusText =
    draftDirty || boardDirty
      ? 'שינויים שלא נשמרו'
      : saveFlash
        ? lastSavedAt
          ? `נשמר · ${lastSavedAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`
          : 'נשמר'
        : lastSavedAt
          ? `נשמר · ${lastSavedAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`
          : 'טרם נשמר'
  const isSaved = !draftDirty && !boardDirty && Boolean(lastSavedAt)
  // The hero tiles measure people against the whole-shift headcount
  // standard (תקן משמרת), never against the sum of lane standards:
  // 8 present on 8 lanes says nothing about the shift target. When no
  // headcount standard is set, the tiles say so instead of inventing a
  // denominator, and the progress bar falls back to lane-slot coverage.
  const headcount = useMemo(
    () =>
      shiftHeadcountSnapshot({
        presentWorkerIds: draft.presentWorkerIds,
        headcountStandard: draft.headcountStandard,
      }),
    [draft.presentWorkerIds, draft.headcountStandard],
  )
  const laneCoverage = useMemo(() => {
    let filledSlots = 0
    let standardTotal = 0
    for (const laneId of orderedActiveLaneIds) {
      const lane = data.lanes.find((l) => l.id === laneId)
      if (!lane) continue
      const std = effectiveStaffingStandard(lane, draft.staffingOverrides)
      const filled = (draft.assignments.find((a) => a.laneId === laneId)?.workerIds ?? []).filter(Boolean).length
      standardTotal += std
      filledSlots += Math.min(filled, std)
    }
    return standardTotal > 0 ? filledSlots / standardTotal : 0
  }, [orderedActiveLaneIds, data.lanes, draft.staffingOverrides, draft.assignments])
  const heroProgress = headcount.tracked && headcount.standard
    ? Math.min(1, headcount.present / headcount.standard)
    : laneCoverage

  // Live board score: history profiles are built once per present roster,
  // then each board edit only re-runs the cheap evaluation.
  const scoreWorkers = useMemo(
    () =>
      rosterWorkers.filter(
        (worker) =>
          draft.presentWorkerIds.includes(worker.id) &&
          worker.id !== draft.gateManagerWorkerId,
      ),
    [rosterWorkers, draft.presentWorkerIds, draft.gateManagerWorkerId],
  )
  const scoreProfiles = useMemo(
    () =>
      buildBoardScoreProfiles({
        workers: scoreWorkers,
        history: data.history,
        date: draft.date,
        shiftType: draft.shiftType,
        allLanes: data.lanes,
      }),
    [scoreWorkers, data.history, draft.date, draft.shiftType, data.lanes],
  )
  const boardScore = useMemo(() => {
    const frozen = new Set(draft.frozenLaneIds ?? [])
    const lanes = data.lanes
      .filter(
        (lane) =>
          draft.activeLaneIds.includes(lane.id) &&
          !isGateManagerLane(lane) &&
          !frozen.has(lane.id),
      )
      .map((lane) => ({
        ...lane,
        staffingStandard: effectiveStaffingStandard(
          lane,
          draft.staffingOverrides,
        ),
      }))
    return computeBoardScore({
      assignments: draft.assignments,
      lanes,
      workers: scoreWorkers,
      history: data.history,
      date: draft.date,
      shiftType: draft.shiftType,
      morning: morningCtx,
      profiles: scoreProfiles,
    })
  }, [
    draft.assignments,
    draft.activeLaneIds,
    draft.frozenLaneIds,
    draft.staffingOverrides,
    draft.date,
    draft.shiftType,
    data.lanes,
    data.history,
    scoreWorkers,
    scoreProfiles,
    morningCtx,
  ])
  const scoreDelta = useScoreDelta(
    boardScore.score,
    `${draft.date}|${draft.shiftType}|${baselineKey}`,
  )

  const renderWorkerSelect = (
    lane: (typeof data.lanes)[number],
    laneId: string,
    slotIndex: number,
    workerId: string,
    std: number,
  ) => {
    const present = rosterWorkers.filter(
      (w) =>
        draft.presentWorkerIds.includes(w.id) &&
        !endedNowWorkerIds.has(w.id) &&
        w.isInspector &&
        (w.id === workerId ||
          windowEligibleForSeat(
            draft.workerWindows?.[w.id],
            draft.shiftType,
            workerWindowPresets,
          )),
    )
    const workers = present
      .slice()
      .sort((a, b) => {
        const qa = isQualified(a, lane) ? 0 : 1
        const qb = isQualified(b, lane) ? 0 : 1
        if (qa !== qb) return qa - qb
        if (
          lane.afternoonHandoff &&
          (draft.shiftType === 'afternoon' ||
            draft.shiftType === 'afternoonA' ||
            draft.shiftType === 'afternoonB')
        ) {
          const aNight = needsAfternoonNightRecovery(
            a.id,
            data.history,
            draft.date,
            draft.shiftType,
          )
          const bNight = needsAfternoonNightRecovery(
            b.id,
            data.history,
            draft.date,
            draft.shiftType,
          )
          const ta = afternoonHandoffTier(a.id, laneId, morningCtx, aNight)
          const tb = afternoonHandoffTier(b.id, laneId, morningCtx, bNight)
          if (ta !== tb) return ta - tb
        }
        return a.fullName.localeCompare(b.fullName, 'he')
      })
    const selectedWorker = workerId
      ? rosterWorkers.find((w) => w.id === workerId)
      : null
    if (selectedWorker && !workers.some((worker) => worker.id === selectedWorker.id)) {
      workers.push(selectedWorker)
    }

    const isExtra = slotIndex >= std
    const selectedLacksCert =
      selectedWorker != null && !isQualified(selectedWorker, lane)

    const optionDescription = (w: Worker) => {
      const details: string[] = []
      const elsewhere = workerLaneNameElsewhere(
        w.id,
        draft.assignments,
        data.lanes,
        laneId,
      )
      if (
        lane.afternoonHandoff &&
        (draft.shiftType === 'afternoon' ||
          draft.shiftType === 'afternoonA' ||
          draft.shiftType === 'afternoonB')
      ) {
        const afterNight = needsAfternoonNightRecovery(
          w.id,
          data.history,
          draft.date,
          draft.shiftType,
        )
        const tier = morningCtx?.found
          ? afternoonHandoffTier(w.id, laneId, morningCtx, afterNight)
          : afterNight
            ? 0
            : null
        if (tier === 0) details.push('אחרי לילה')
        else if (tier === 1) details.push('צהריים בלבד')
        else if (tier === 2) details.push('ממשיך — היה כאן בבוקר')
        else if (tier === 3) details.push('ממשיך מבוקר')
      }
      if (elsewhere && w.id !== workerId) {
        details.push(`כעת בנתיב ${elsewhere}`)
      }
      if (!isQualified(w, lane)) {
        const missing = missingCertsForLane(w, lane)
        details.push(
          missing.length
            ? `ללא הסמכה · חסר: ${missing.join(' · ')}`
            : 'ללא הסמכה',
        )
      }
      if (w.trainingRole === 'trainee') {
        details.unshift('מתלמד')
      }
      const timing = timingBadgesForWorker({
        workerId: w.id,
        windowAdjustments: draft.windowAdjustments,
        defaultLateMinutes: draft.defaultLateMinutes,
        earlyLeaveAt: draft.earlyLeaveAt,
        workerWindows: draft.workerWindows,
      })
      for (const badge of timing) details.push(badge.shortLabel)
      return details.join(' · ')
    }

    const selectedTiming = workerId
      ? timingBadgesForWorker({
          workerId,
          windowAdjustments: draft.windowAdjustments,
          defaultLateMinutes: draft.defaultLateMinutes,
          earlyLeaveAt: draft.earlyLeaveAt,
          workerWindows: draft.workerWindows,
        })
      : []

    return (
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {locked ? (
          <WorkerCombobox
            options={workers.map((worker) => ({
              worker,
              guest: guestIds.has(worker.id),
              description: optionDescription(worker),
            }))}
            value={workerId}
            placeholder="פנוי"
            ariaLabel={`${people.singular} בנתיב ${lane.name}`}
            searchNoun={people.singular}
            disabled
            onChange={() => undefined}
          />
        ) : (
          <div
            className={
              selectedLacksCert
                ? 'min-w-40 flex-1 rounded-xl ring-1 ring-warn/40'
                : selectedTiming.some(
                      (badge) =>
                        badge.kind === 'late' ||
                        badge.kind === 'early' ||
                        badge.kind === 'left',
                    )
                  ? 'min-w-40 flex-1 rounded-xl ring-1 ring-warn/30'
                  : isExtra
                    ? 'min-w-40 flex-1 rounded-xl ring-1 ring-accent/30'
                    : 'min-w-40 flex-1'
            }
          >
            <WorkerCombobox
              options={workers.map((worker) => ({
                worker,
                guest: guestIds.has(worker.id),
                description: optionDescription(worker),
              }))}
              value={workerId}
              placeholder={`בחר ${people.singular}`}
              ariaLabel={`${people.singular} בנתיב ${lane.name}${std > 1 ? ` משבצת ${slotIndex + 1}` : ''}`}
              searchNoun={people.singular}
              onChange={(nextWorkerId) =>
                handleSelectWorker(laneId, slotIndex, nextWorkerId)
              }
            />
          </div>
        )}
        {workerId && !locked ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <WorkerHoursChip
              value={draft.workerWindows?.[workerId]}
              presets={assignableWindowPresets}
              onChange={(windowId) => setWorkerWindow(workerId, windowId)}
              label="שעות משמרת"
            />
            <LateMinutesControl
              variant="board"
              ariaLabel={`איחור של ${selectedWorker?.fullName || people.singular}`}
              value={draft.windowAdjustments?.[workerId]?.lateMinutes ?? 0}
              onChange={(lateMinutes) =>
                setWindowAdjustment(workerId, { lateMinutes })
              }
            />
            {selectedTiming.filter((badge) => badge.kind !== 'late').length ? (
              <TimingBadges
                badges={selectedTiming.filter((badge) => badge.kind !== 'late')}
              />
            ) : null}
          </div>
        ) : selectedTiming.length ? (
          <TimingBadges badges={selectedTiming} />
        ) : null}
        {selectedLacksCert ? (
          <span className="inline-flex w-fit items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-bold text-warn ring-1 ring-warn/25">
            ללא הסמכה
            {missingCertsForLane(selectedWorker!, lane).length > 0
              ? ` · חסר: ${missingCertsForLane(selectedWorker!, lane).join(' · ')}`
              : null}
          </span>
        ) : null}
      </div>
    )
  }

  const renderEndedWorkerDetails = (workerIds: string[]) => {
    const uniqueWorkerIds = [...new Set(workerIds)]
    if (uniqueWorkerIds.length === 0) return null

    return (
      <div className="mt-3 rounded-xl border border-warn/20 bg-warn-soft/35 p-2.5">
        <p className="mb-2 text-[11px] font-bold text-ink-soft">
          עובדים ששעות המשמרת שלהם הסתיימו
        </p>
        <ul className="space-y-2">
          {uniqueWorkerIds.map((workerId) => {
            const worker = rosterWorker(workerId)
            const end = workerShiftEnd(
              draft,
              workerId,
              laneStatusModels,
              data.workerWindowPresets ?? [],
            )
            const recordedLeave = draft.shiftDrops?.find(
              (drop) => drop.workerId === workerId && drop.kind === 'leave',
            )
            const hasRecordedEnd =
              Boolean(recordedLeave) || draft.earlyLeaveAt?.[workerId] != null
            const endLabel = end
              ? `${formatMinutes(end.minutes)}${end.dayOffset > 0 ? ' · למחרת' : ''}`
              : 'לא זמין'

            return (
              <li
                key={workerId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card/80 px-2.5 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-ink">
                    {worker?.fullName ?? rosterName(workerId)}
                    {guestIds.has(workerId) ? (
                      <span className="ms-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent">
                        אורח
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-soft">
                    {hasRecordedEnd
                      ? 'שעת יציאה מתועדת'
                      : 'חלון שעות המשמרת הסתיים'}{' '}
                    ב־
                    <Ltr>{endLabel}</Ltr>
                  </p>
                </div>
                {!locked ? (
                  hasRecordedEnd ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-secondary !min-h-8 !px-2.5 !py-1 text-[11px]"
                      onClick={() => setDropWorkerId(workerId)}
                    >
                      עדכון שעת יציאה
                    </button>
                  ) : (
                    <WorkerHoursChip
                      value={draft.workerWindows?.[workerId]}
                      presets={assignableWindowPresets}
                      onChange={(windowId) => setWorkerWindow(workerId, windowId)}
                      label="עדכון שעות המשמרת"
                    />
                  )
                ) : null}
              </li>
            )
          })}
        </ul>
        {!locked ? (
          <p className="mt-2 text-[10px] leading-relaxed text-ink-soft">
            אפשר לעדכן את השעות או לפתוח מחדש את הנתיב לאחר בדיקת האיוש.
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <section className="board-print-root space-y-4 touch-pan-y pb-24 sm:space-y-5 lg:pb-20">
      <div className="relative overflow-hidden rounded-[26px] hero-gradient p-4 text-white no-print sm:p-5">
        <div aria-hidden className="pointer-events-none absolute -left-12 -top-16 size-44 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-20 right-16 size-44 rounded-full hero-glow-b blur-2xl" />
        <div className="relative flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-[12px] font-semibold text-white/85">
            <Ltr>{formatSetupDateLine(draft.date)}</Ltr>
            {user?.orgName ? <span className="hidden sm:inline">{` · ${user.orgName}`}</span> : null}
          </p>
          <div className="flex shrink-0 items-center gap-1">
        <div
          className="inline-flex shrink-0 rounded-xl border border-white/30 bg-white/15 p-0.5 no-print"
          role="group"
          aria-label="סוג תצוגה"
        >
          <button
            type="button"
            onClick={() => setBoardLayout('cards')}
            className={`inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              boardLayout === 'cards'
                ? 'bg-white hero-ink shadow-sm'
                : 'text-white/85 hover:text-white'
            }`}
            aria-pressed={boardLayout === 'cards'}
            title="תצוגת רשימה"
          >
            <LayoutList className="size-4" aria-hidden />
            <span className="hidden sm:inline">רשימה</span>
          </button>
          <button
            type="button"
            onClick={() => setBoardLayout('table')}
            className={`inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              boardLayout === 'table'
                ? 'bg-white hero-ink shadow-sm'
                : 'text-white/85 hover:text-white'
            }`}
            aria-pressed={boardLayout === 'table'}
            title="תצוגת טבלה"
          >
            <Table2 className="size-4" aria-hidden />
            <span className="hidden sm:inline">טבלה</span>
          </button>
        </div>
        {!locked ? (
        <div className="relative" ref={summaryMenuRef}>
          <button
            ref={summaryBtnRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={summaryMenuOpen}
            onClick={() => setSummaryMenuOpen((o) => !o)}
            className="inline-flex size-11 items-center justify-center rounded-xl text-white/90 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            aria-label="עוד פעולות"
          >
            <MoreHorizontal className="size-5" aria-hidden />
          </button>
          {summaryMenuOpen && summaryPos
            ? createPortal(
                <div
                  ref={summaryPanelRef}
                  role="menu"
                  className="fixed z-[200] min-w-[12rem] overflow-hidden rounded-xl border border-line bg-card py-1 shadow-[var(--shadow-panel-hover)]"
                  style={{ top: summaryPos.top, left: summaryPos.left }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
                    onClick={() => {
                      setSummaryMenuOpen(false)
                      setAddPicker('lane')
                    }}
                  >
                    הוספת נתיב
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
                    onClick={() => {
                      setSummaryMenuOpen(false)
                      setAddPicker('worker')
                    }}
                  >
                    הוספת {people.singular}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
                    onClick={() => {
                      setSummaryMenuOpen(false)
                      onEditSettings()
                    }}
                  >
                    עריכת הגדרות
                  </button>
                  {onSignOff ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
                      onClick={() => {
                        setSummaryMenuOpen(false)
                        trySignOff()
                      }}
                    >
                      סגירת משמרת
                    </button>
                  ) : null}
                  {onCompare ? (
                    <button
                      type="button"
                      role="menuitem"
                      className="flex w-full px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
                      onClick={() => {
                        setSummaryMenuOpen(false)
                        onCompare()
                      }}
                    >
                      השוואת חלופות
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
                    onClick={() => {
                      setSummaryMenuOpen(false)
                      if (exportBlock) {
                        notify.error('לא ניתן לייצא', exportBlock)
                        return
                      }
                      void runShare('whatsapp')
                    }}
                  >
                    <MessageCircle className="size-3.5" aria-hidden />
                    WhatsApp
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
                    onClick={() => {
                      setSummaryMenuOpen(false)
                      if (exportBlock) {
                        notify.error('לא ניתן לייצא', exportBlock)
                        return
                      }
                      void runShare('download')
                    }}
                  >
                    <Download className="size-3.5" aria-hidden />
                    ייצוא מסמך
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full px-3 py-2.5 text-start text-[13px] font-semibold text-hard hover:bg-hard-soft"
                    onClick={() => {
                      setSummaryMenuOpen(false)
                      onRequestDiscard()
                    }}
                  >
                    ביטול טיוטה
                  </button>
                </div>,
                document.body,
              )
            : null}
        </div>
        ) : null}
          </div>
        </div>
        <div className="relative mt-1 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="whitespace-nowrap font-display text-[26px] font-extrabold leading-tight tracking-tight sm:text-[30px]">
              שיבוץ {SHIFT_TYPE_LABELS[draft.shiftType]}
            </h3>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-white/90">
              <span className="whitespace-nowrap"><Ltr>{shiftWindowDisplay(draft.shiftType)}</Ltr></span>
              <span aria-hidden className="text-white/50">·</span>
              <span className="whitespace-nowrap">
                {pluralizeHe(draft.activeLaneIds.length, { one: 'נתיב אחד', two: 'שני נתיבים', many: 'נתיבים' })}
              </span>
              <span aria-hidden className="text-white/50">·</span>
              <span className="whitespace-nowrap">
                {pluralizeHe(draft.presentWorkerIds.length, { one: 'נוכח אחד', two: 'שני נוכחים', many: 'נוכחים' })}
              </span>
              {gateManagerName ? (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/35 bg-white/15 px-2.5 py-1 text-[12px] font-bold">
                  <Shield className="size-3.5" aria-hidden />
                  {gateManagerName}
                </span>
              ) : null}
            </p>
          </div>
          <BoardScoreRing score={boardScore.score} delta={scoreDelta} />
        </div>
        <div className="relative mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5">
            <p className="font-display text-[21px] font-extrabold leading-none tabular-nums">
              {headcount.present}
              {headcount.tracked ? (
                <span className="text-[13px] font-bold text-white/80">/{headcount.standard}</span>
              ) : null}
            </p>
            <p className="mt-1 text-[11.5px] leading-snug text-white/90">
              {headcount.tracked
                ? 'נוכחים מתוך תקן משמרת'
                : 'נוכחים · לא הוגדר תקן משמרת'}
            </p>
          </div>
          <div className={`rounded-2xl border px-3 py-2.5 ${headcount.tracked && headcount.deficit > 0 ? 'border-amber-300/50 bg-amber-400/20' : 'border-white/20 bg-white/[0.13]'}`}>
            <p className={`font-display text-[21px] font-extrabold leading-none tabular-nums ${headcount.tracked && headcount.deficit > 0 ? 'text-amber-200' : ''}`}>
              {headcount.tracked ? headcount.deficit : '—'}
            </p>
            <p className="mt-1 text-[11.5px] leading-snug text-white/90">
              {!headcount.tracked
                ? 'לא הוגדר תקן משמרת'
                : headcount.deficit > 0
                  ? `${people.plural} חסרים לפי תקן משמרת`
                  : 'אין חוסרים לפי תקן משמרת'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => healthItems.length > 0 && setHealthOpen((o) => !o)}
            disabled={healthItems.length === 0}
            aria-expanded={healthOpen}
            className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5 text-start transition hover:bg-white/20 disabled:cursor-default disabled:hover:bg-white/[0.13] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <p className="font-display text-[21px] font-extrabold leading-none tabular-nums">{healthItems.length}</p>
            <p className="mt-1 text-[11.5px] text-white/90">
              {healthItems.length === 0 ? 'הכול תקין' : healthOpen ? 'סגירת התראות' : 'התראות · לפירוט'}
            </p>
          </button>
        </div>
        <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-white/25" aria-hidden>
          <div
            className="h-full rounded-full bg-gradient-to-l from-amber-400 to-emerald-400 transition-[width] duration-300"
            style={{ width: `${Math.round(heroProgress * 100)}%` }}
          />
        </div>
      </div>

      <BoardScoreBreakdown data={boardScore} />

      <div
        className={`rounded-[22px] border px-3.5 py-3 shadow-[var(--shadow-panel)] sm:px-4 ${
          healthItems.length === 0
            ? 'border-ok/20 bg-ok-soft/80'
            : 'border-warn/25 bg-warn-soft/80'
        }`}
        role="status"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => healthItems.length > 0 && setHealthOpen((o) => !o)}
            className={`flex items-center gap-2.5 text-sm font-bold tracking-tight sm:text-[15px] ${
              healthItems.length === 0 ? 'text-ok cursor-default' : 'text-warn'
            }`}
            aria-expanded={healthOpen}
            disabled={healthItems.length === 0}
          >
            <span
              className={`inline-flex size-8 items-center justify-center rounded-full ${
                healthItems.length === 0 ? 'bg-card text-ok shadow-sm' : 'bg-card text-warn shadow-sm'
              }`}
            >
              {healthItems.length === 0 ? (
                <CheckCircle2 className="size-4" aria-hidden />
              ) : (
                <AlertTriangle className="size-4" aria-hidden />
              )}
            </span>
            {healthItems.length === 0 ? (
              'השיבוץ עומד בכל הכללים'
            ) : (
              <>
                התראות ואימות לוח
                <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                  {healthItems.length}
                </span>
                {healthOpen ? (
                  <ChevronUp className="size-3.5 opacity-70" />
                ) : (
                  <ChevronDown className="size-3.5 opacity-70" />
                )}
              </>
            )}
          </button>
          {explanationGroups.length > 0 ? (
            <button
              ref={explainTriggerRef}
              type="button"
              onClick={() => setExplainModalOpen(true)}
              className="rounded-full bg-card px-3 py-1.5 text-[12px] font-semibold text-brand shadow-sm ring-1 ring-brand/15 transition hover:ring-brand/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              הסבר השיבוץ
            </button>
          ) : null}
        </div>
        {optimizationInfo ? (
          <p className="mt-1 text-[11px] text-ink-soft sm:text-xs">{optimizationInfo}</p>
        ) : null}
        {healthOpen && healthItems.length > 0 ? (
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-[11px] sm:text-xs">
            {healthItems.map((item, i) => (
              <li key={`${item.message}-${i}`} className="flex items-start gap-2">
                <span
                  className={
                    item.severity === 'error' ? 'text-hard' : 'text-warn'
                  }
                >
                  {item.message}
                </span>
                {item.laneId ? (
                  <button
                    type="button"
                    onClick={() => scrollToLane(item.laneId!)}
                    className="shrink-0 text-[10px] font-semibold text-brand underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    לנתיב
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {!healthOpen && healthItems.length > 0 ? (
          <p className="mt-1 text-[11px] text-warn/90 sm:text-xs">
            {healthItems[0]?.message}
            {healthItems.length > 1 ? ` · ועוד ${healthItems.length - 1}` : ''}
          </p>
        ) : null}
      </div>

      {earlyRecommendations.length > 0 ? (
        <div
          className="rounded-2xl border border-brand/20 bg-brand/[0.04] px-3.5 py-3 shadow-[var(--shadow-panel)] sm:px-4"
          role="region"
          aria-label="המלצות הוספה ממשמרת מאוחרת"
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-card text-brand shadow-sm">
              <UserPlus className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold tracking-tight text-ink">
                הצעה להוספה למשמרת
              </p>
              <p className="mt-0.5 text-[12px] text-ink-soft">
                עובדים ממשמרת מאוחרת שמתחילים בשעות האלה — רק אם תבחרו להוסיף.
              </p>
              <ul className="mt-2.5 space-y-2">
                {earlyRecommendations.map((item) => (
                  <li
                    key={item.workerId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-card px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {item.workerName}
                      </p>
                      <p className="text-[11px] text-ink-soft">
                        מגיע ב־
                        <Ltr>{item.startsAt}</Ltr>
                        {' · '}
                        שעות {item.windowPreset.label}
                        {' · '}
                        {item.sourceShiftName}
                        {item.laneName ? ` · מוצע ל${item.laneName}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        className="rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-ink-soft transition hover:bg-surface hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        onClick={() =>
                          setDismissedEarlyIds((prev) => {
                            const next = new Set(prev)
                            next.add(item.workerId)
                            return next
                          })
                        }
                      >
                        לא עכשיו
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]"
                        onClick={() => {
                          runWithUndo(
                            `נוסף ${item.workerName} עם שעות ${item.windowPreset.label}`,
                            () =>
                              addEarlyShiftWorker({
                                workerId: item.workerId,
                                laneId: item.laneId,
                                windowPreset: item.windowPreset,
                                windowPresets: item.windowPresets,
                              }),
                          )
                        }}
                      >
                        <UserPlus className="size-3.5" aria-hidden />
                        הוסף לשיבוץ
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      <div>
        {boardLayout === 'table' ? (
          <div className="max-w-full overflow-hidden rounded-2xl border border-line/70 bg-card shadow-[var(--shadow-panel)]">
            <div className="max-w-full overflow-x-auto overscroll-x-contain">
              <table className="w-max min-w-full border-collapse text-right text-[13px]">
                <thead>
                  <tr className="border-b border-line/70 bg-gradient-to-l from-brand/[0.07] via-surface to-surface">
                    <th className="sticky right-0 z-10 bg-surface/95 px-3 py-2.5 text-[11px] font-semibold tracking-wide text-ink-soft">
                      נתיב
                    </th>
                    <th className="px-3 py-2.5 text-[11px] font-semibold tracking-wide text-ink-soft">
                      סטטוס
                    </th>
                    {Array.from({ length: tableSeatCount }, (_, i) => (
                      <th
                        key={i}
                        className="px-3 py-2.5 text-[11px] font-semibold tracking-wide text-ink-soft tabular-nums"
                      >
                        {i + 1}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {gateLane && !draft.activeLaneIds.includes(gateLane.id) ? (
                    <tr className="bg-card">
                      <th className="sticky right-0 z-10 whitespace-nowrap bg-card px-3 py-2.5 text-start font-semibold text-ink">
                        <span className="inline-flex items-center gap-1.5">
                          <Shield className="size-3.5 text-brand" aria-hidden />
                          מנהל שער
                        </span>
                      </th>
                      <td className="px-3 py-2 text-ink-soft">—</td>
                      <td
                        className="px-3 py-2"
                        colSpan={tableSeatCount}
                      >
                        {gateManagerSelect}
                      </td>
                    </tr>
                  ) : null}
                  {orderedActiveLaneIds.map((laneId) => {
                    const lane = data.lanes.find((l) => l.id === laneId)
                    if (!lane) return null
                    const isGateLane = isGateManagerLane(lane)
                    const std = effectiveStaffingStandard(
                      lane,
                      draft.staffingOverrides,
                    )
                    const assignment = draft.assignments.find(
                      (a) => a.laneId === laneId,
                    )
                    const assignmentSlots = [...(assignment?.workerIds ?? [])]
                    const liveStatus = liveLaneStatuses.get(laneId)
                    const endedIds = new Set(
                      liveStatus?.currentShiftEndedWorkerIds ?? [],
                    )
                    const endedWorkers = assignmentSlots.filter((id) =>
                      endedIds.has(id),
                    )
                    const slots = assignmentSlots.map((id) =>
                      endedIds.has(id) ? '' : id,
                    )
                    while (slots.length < Math.max(std, tableSeatCount)) {
                      slots.push('')
                    }
                    const filled = slots.filter(Boolean).length
                    const chipKind = staffingChipKind(filled, std)
                    const autoClosed = liveStatus?.autoClosed ?? false
                    const emptyLane = filled === 0
                    const manuallyFrozen =
                      emptyLane && Boolean(draft.frozenLaneIds?.includes(laneId))
                    const frozen = autoClosed || manuallyFrozen
                    return (
                      <tr key={laneId} className="bg-card align-top">
                        <th className="sticky right-0 z-10 min-w-[8.5rem] bg-card px-3 py-2.5 text-start font-semibold text-ink">
                          <div className="flex flex-col items-start gap-1">
                            <span className="inline-flex items-center gap-1.5">
                              {isGateLane ? (
                                <Shield
                                  className="size-3.5 text-brand"
                                  aria-hidden
                                />
                              ) : null}
                              {lane.name}
                            </span>
                            {autoClosed ? (
                              <span className="rounded-md bg-hard-soft px-1.5 py-0.5 text-[10px] font-bold text-hard ring-1 ring-hard/30">
                                הנתיב הוקפא אוטומטית
                              </span>
                            ) : manuallyFrozen ? (
                              <span className="rounded-md bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold text-warn ring-1 ring-warn/30">
                                נתיב מוקפא
                              </span>
                            ) : null}
                            {isGateLane ? null : (
                              <IntensityBadge intensity={lane.intensity} />
                            )}
                          </div>
                        </th>
                        <td className="px-3 py-2">
                          {isGateLane ? (
                            <span className="text-xs font-semibold text-ok">
                              מאויש
                            </span>
                          ) : (
                            <LaneStaffingControl
                              lane={lane}
                              value={std}
                              filled={filled}
                              chipKind={chipKind}
                              editable={!locked}
                              onChange={(standard) =>
                                runWithUndo('עודכן תקן נתיב', () =>
                                  setLaneStaffingStandard(lane.id, standard),
                                )
                              }
                            />
                          )}
                          {autoClosed && (liveStatus?.missing ?? 0) > 0 ? (
                            <p className="mt-1 text-[10px] font-semibold text-ink-soft">
                              {liveStatus?.activeWorkerIds.length === 0
                                ? 'פנוי לשיבוץ'
                                : (liveStatus?.missing ?? 0) === 1
                                  ? 'נותרה משבצת פנויה'
                                  : `${liveStatus?.missing} משבצות פנויות`}
                            </p>
                          ) : null}
                          {frozen && !locked ? (
                            <button
                              type="button"
                              className="mt-1 rounded-md border border-hard/30 px-2 py-1 text-[10px] font-bold text-hard transition hover:bg-hard-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                              onClick={() =>
                                runWithUndo('הנתיב נפתח מחדש', () => {
                                  void manuallyUnfreezeLane(laneId)
                                })
                              }
                            >
                              פתיחת הנתיב מחדש
                            </button>
                          ) : null}
                          {!isGateLane &&
                          emptyLane &&
                          !frozen &&
                          !locked ? (
                            <button
                              type="button"
                              className="mt-1 inline-flex items-center gap-1 rounded-md border border-warn/40 px-2 py-1 text-[10px] font-bold text-warn transition hover:bg-warn-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                              onClick={() =>
                                runWithUndo('הנתיב הוקפא', () => {
                                  manuallyFreezeLane(laneId)
                                })
                              }
                            >
                              <Lock className="size-3" aria-hidden />
                              הקפאת נתיב
                            </button>
                          ) : null}
                          {!isGateLane && !locked && !frozen && filled < std ? (
                  <button
                    type="button"
                    onClick={() => onOpenExtraPick(laneId)}
                    className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-2xl border-[1.5px] border-dashed border-hard/50 bg-card/70 px-3 py-2.5 text-[13px] font-bold text-hard transition hover:bg-hard-soft/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand no-print"
                  >
                    <Plus className="size-4" aria-hidden />
                    הוסף {people.singular} חסר לנתיב
                  </button>
                ) : null}

                {renderEndedWorkerDetails(endedWorkers)}
                        </td>
                        {Array.from({ length: tableSeatCount }, (_, slotIndex) => {
                          const workerId = slots[slotIndex] ?? ''
                          const inStandard = slotIndex < std || Boolean(workerId)
                          if (!inStandard) {
                            return (
                              <td
                                key={slotIndex}
                                className="bg-surface/40 px-3 py-2 text-ink-soft"
                              >
                                —
                              </td>
                            )
                          }
                          return (
                            <td
                              key={slotIndex}
                              className="min-w-[11rem] px-2 py-2"
                            >
                              {isGateLane ? (
                                gateManagerSelect
                              ) : (
                                <div className="flex min-w-0 items-start gap-1">
                                  {renderWorkerSelect(
                                    lane,
                                    laneId,
                                    slotIndex,
                                    workerId,
                                    std,
                                  )}
                                  {workerId && !locked ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOperationTime('')
                                        setOperationTimeUnknown(true)
                                        setSwapTarget({
                                          laneId,
                                          slotIndex,
                                          workerId,
                                        })
                                      }}
                                      className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] text-brand transition hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand no-print"
                                      title="החלפה"
                                      aria-label={`החלפה ל${rosterName(workerId)}`}
                                    >
                                      <ArrowLeftRight
                                        className="size-3.5"
                                        aria-hidden
                                      />
                                    </button>
                                  ) : null}
                                </div>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                  {orderedActiveLaneIds.length === 0 ? (
                    <tr>
                      <td
                        colSpan={2 + tableSeatCount}
                        className="px-3 py-8 text-center text-sm text-ink-soft"
                      >
                        אין נתיבים במשמרת. חזרו לבחירת נתיבים כדי להוסיף.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
        <div className="grid touch-pan-y grid-cols-1 gap-3 min-[900px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {gateLane && !draft.activeLaneIds.includes(gateLane.id) ? (
            <div className="board-lane-card board-lane-card--gate relative rounded-[22px] border border-line/80 bg-card p-3.5 shadow-[0_10px_26px_rgb(15_23_42/0.06)]">
              <h4 className="inline-flex items-center gap-1.5 font-display text-base font-semibold text-ink">
                <Shield className="size-4 text-brand" aria-hidden />
                מנהל שער
              </h4>
              <div className="mt-3">{gateManagerSelect}</div>
              <p className="mt-2 truncate text-xs text-ink-soft">
                לא סומן מנהל בתחילת המשמרת. הבחירה כאן מוסיפה אותו ללוח.
              </p>
            </div>
          ) : null}
          {orderedActiveLaneIds
            .map((laneId, laneIndex) => {
            const lane = data.lanes.find((l) => l.id === laneId)
            if (!lane) return null
            const isGateLane = isGateManagerLane(lane)
            const std = effectiveStaffingStandard(lane, draft.staffingOverrides)
            const assignment = draft.assignments.find((a) => a.laneId === laneId)
            const assignmentSlots = [...(assignment?.workerIds ?? [])]
            const liveStatus = liveLaneStatuses.get(laneId)
            const endedIds = new Set(
              liveStatus?.currentShiftEndedWorkerIds ?? [],
            )
            const endedWorkers = assignmentSlots.filter((id) => endedIds.has(id))
            const slots = assignmentSlots.map((id) =>
              endedIds.has(id) ? '' : id,
            )
            while (slots.length < std) slots.push('')
            const filled = slots.filter(Boolean).length
            const chipKind = staffingChipKind(filled, std)
            const notesOpen = expandedNotes.has(laneId)
            const noteText = assignment?.notes?.trim() ?? ''

            const emptyLane = !slots.some(Boolean)
            const healedTone = draft.healHighlights?.find((item) => item.laneId === laneId)?.tone
            const autoClosed = liveStatus?.autoClosed ?? false
            const frozen =
              autoClosed ||
              (emptyLane && draft.frozenLaneIds?.includes(laneId))
            return (
              <div
                key={laneId}
                id={`board-lane-${laneId}`}
                style={{ animationDelay: `${laneIndex * 20}ms` }}
                className={`board-lane-card board-lane-card--${isGateLane ? 'gate' : lane.intensity} group relative scroll-mt-24 rounded-[22px] border p-3.5 shadow-[0_10px_26px_rgb(15_23_42/0.06)] transition-shadow duration-150 hover:shadow-[0_14px_32px_rgb(15_23_42/0.1)] motion-reduce:animate-none ${
                  !isGateLane && filled < std && !frozen
                    ? 'border-hard/30 bg-gradient-to-b from-hard-soft/60 to-card'
                    : 'border-line/80 bg-card'
                } ${
                  healedTone === 'filled'
                    ? 'ring-2 ring-ok'
                    : frozen || healedTone === 'frozen'
                      ? 'ring-2 ring-warn'
                      : ''
                }`}
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        aria-hidden
                        className={`size-2.5 shrink-0 rounded-full ${
                          isGateLane
                            ? 'bg-brand shadow-[0_0_0_5px_rgb(47_91_255/0.15)]'
                            : lane.intensity === 'hard'
                              ? 'bg-hard shadow-[0_0_0_5px_rgb(220_38_38/0.13)]'
                              : lane.intensity === 'medium'
                                ? 'bg-warn shadow-[0_0_0_5px_rgb(217_119_6/0.15)]'
                                : 'bg-ok shadow-[0_0_0_5px_rgb(22_163_74/0.14)]'
                        }`}
                      />
                      <h4 className="min-w-0 font-display text-base font-bold tracking-tight text-ink sm:text-[17px]">
                        {isGateLane ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Shield className="size-4 text-brand" aria-hidden />
                            {lane.name}
                          </span>
                        ) : (
                          lane.name
                        )}
                      </h4>
                      {autoClosed ? (
                        <span className="rounded-md bg-hard-soft px-1.5 py-0.5 text-[10px] font-bold text-hard ring-1 ring-hard/30">
                          הנתיב הוקפא אוטומטית
                        </span>
                      ) : frozen ? (
                        <span className="rounded-md bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold text-warn ring-1 ring-warn/30">
                          נתיב מוקפא
                        </span>
                      ) : liveStatus?.manuallyReopened ? (
                        <span className="rounded-md bg-ok-soft px-1.5 py-0.5 text-[10px] font-bold text-ok ring-1 ring-ok/30">
                          נפתח מחדש
                        </span>
                      ) : null}
                      {autoClosed && (liveStatus?.missing ?? 0) > 0 ? (
                        <span className="rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft ring-1 ring-line/70">
                          {liveStatus?.activeWorkerIds.length === 0
                            ? 'פנוי לשיבוץ'
                            : (liveStatus?.missing ?? 0) === 1
                              ? 'נותרה משבצת פנויה'
                              : `${liveStatus?.missing} משבצות פנויות`}
                        </span>
                      ) : null}
                      {frozen && !locked ? (
                        <button
                          type="button"
                          className="rounded-md border border-hard/30 px-2 py-1 text-[10px] font-bold text-hard transition hover:bg-hard-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                          onClick={() =>
                            runWithUndo('הנתיב נפתח מחדש', () => {
                              void manuallyUnfreezeLane(laneId)
                            })
                          }
                        >
                          פתיחת הנתיב מחדש
                        </button>
                      ) : null}
                      {!isGateLane && emptyLane && !frozen && !locked ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-md border border-warn/40 px-2 py-1 text-[10px] font-bold text-warn transition hover:bg-warn-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                          onClick={() =>
                            runWithUndo('הנתיב הוקפא', () => {
                              manuallyFreezeLane(laneId)
                            })
                          }
                        >
                          <Lock className="size-3" aria-hidden />
                          הקפאת נתיב
                        </button>
                      ) : null}
                      {isGateLane ? (
                        <span className="rounded-md bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                          {locked ? 'שובץ אוטומטית' : 'בחירה בלוח'}
                        </span>
                      ) : (
                        <IntensityBadge intensity={lane.intensity} />
                      )}
                      {draft.shiftType === 'afternoon' && lane.afternoonHandoff ? (
                        <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent">
                          החלפת צהריים
                        </span>
                      ) : null}
                      {!isGateLane ? (
                        <LaneStaffingControl
                          lane={lane}
                          value={std}
                          filled={filled}
                          chipKind={chipKind}
                          editable={!locked}
                          onChange={(standard) =>
                            runWithUndo('עודכן תקן נתיב', () =>
                              setLaneStaffingStandard(lane.id, standard),
                            )
                          }
                        />
                      ) : filled >= std ? (
                        <span className="inline-flex items-center" role="img" aria-label="מאויש" title="מאויש">
                          <span className="size-2 rounded-full bg-ok" aria-hidden />
                        </span>
                      ) : (
                        <span className="inline-flex min-h-6 items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn ring-1 ring-warn/20">
                          <Ltr>
                            {filled}/{std}
                          </Ltr>
                        </span>
                      )}
                    </div>
                  </div>
                  {!locked ? (
                    <div className="flex shrink-0 items-center gap-0.5 no-print">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedNotes((current) => {
                            const next = new Set(current)
                            if (next.has(laneId)) next.delete(laneId)
                            else next.add(laneId)
                            return next
                          })
                        }
                        className="relative inline-flex size-9 items-center justify-center rounded-[10px] text-ink-soft transition hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        title="הערה לנתיב"
                        aria-label={notesOpen ? 'הסתר הערה לנתיב' : 'הערה לנתיב'}
                        aria-expanded={notesOpen}
                      >
                        <StickyNote className="size-4" aria-hidden />
                        {noteText ? (
                          <span className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-brand" aria-label="יש הערה" />
                        ) : null}
                      </button>
                      {!isGateLane ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              runWithUndo('נוסף מקום בנתיב', () => addSlotToLane(laneId))
                            }
                            className="lane-card-action inline-flex size-9 items-center justify-center rounded-[10px] text-ink-soft transition hover:bg-surface hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                            title="הוסף משבצת"
                            aria-label={`הוסף משבצת בנתיב ${lane.name}`}
                          >
                            <Plus className="size-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const parked = assignmentSlots.filter(Boolean).map(
                                (id) =>
                                  rosterName(id),
                              )
                              runWithUndo(
                                parked.length > 0
                                  ? `${lane.name} הוסר. ${parked.join(', ')} ממתינים לשיבוץ`
                                  : `${lane.name} הוסר מהמשמרת`,
                                () => removeLaneFromShift(laneId),
                                true,
                              )
                            }}
                            className="ui-btn-danger-ghost lane-card-action inline-flex size-11 items-center justify-center rounded-[10px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                            title="הסר נתיב מהמשמרת"
                            aria-label={`הסר נתיב ${lane.name} מהמשמרת`}
                          >
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        </>
                      ) : null}
                      <div className="relative">
                        <button
                          ref={laneActionMenu === laneId ? laneActionButtonRef : null}
                          type="button"
                          onClick={() =>
                            setLaneActionMenu((current) =>
                              current === laneId ? null : laneId,
                            )
                          }
                          className="inline-flex size-9 items-center justify-center rounded-[10px] text-ink-soft transition hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                          title="פעולות נתיב"
                          aria-label={`פעולות נתיב ${lane.name}`}
                          aria-haspopup="menu"
                          aria-expanded={laneActionMenu === laneId}
                        >
                          <MoreHorizontal className="size-4" aria-hidden />
                        </button>
                        {laneActionMenu === laneId && laneActionPos
                          ? createPortal(
                            <div
                            ref={laneActionMenuRef}
                            role="menu"
                            className="fixed z-[1000] max-h-[min(70vh,280px)] min-w-56 overflow-y-auto rounded-xl border border-line bg-card p-1.5 shadow-[var(--shadow-panel-hover)]"
                            style={{ top: laneActionPos.top, left: laneActionPos.left }}
                          >
                            {!isGateLane ? (
                              <button
                                type="button"
                                role="menuitem"
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm font-semibold text-ink hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                                onClick={() => {
                                  setLaneActionMenu(null)
                                  onOpenExtraPick(laneId)
                                }}
                              >
                                <Plus className="size-4" aria-hidden />
                                הוספת {people.singular}
                              </button>
                            ) : null}
                            {slots.filter(Boolean).map((id) => {
                              const worker = rosterWorker(id)
                              const name = worker?.fullName ?? rosterName(id)
                              return (
                                <div key={id} className="border-t border-line/70 px-2 py-2 first:border-t-0">
                                  <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-ink-soft">
                                    <span className="truncate">{name}</span>
                                    {worker?.trainingRole === 'trainee' ? (
                                      <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent ring-1 ring-accent/25">
                                        מתלמד
                                      </span>
                                    ) : null}
                                    {guestIds.has(id) ? (
                                      <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent ring-1 ring-accent/25">
                                        אורח
                                      </span>
                                    ) : null}
                                  </p>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-start text-sm font-semibold text-ink-soft hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                                    onClick={() => {
                                      setLaneActionMenu(null)
                                      setOperationTime('')
                                      setOperationTimeUnknown(true)
                                      setLeaveTarget({ laneId, workerId: id })
                                    }}
                                  >
                                    <ArrowLeftRight className="size-4" aria-hidden />
                                    החלפה באמצע משמרת
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-start text-sm font-semibold text-bad hover:bg-bad-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                                    onClick={() => {
                                      setLaneActionMenu(null)
                                      setDropWorkerId(id)
                                    }}
                                  >
                                    <UserMinus className="size-4" aria-hidden />
                                    הורדה ממשמרת
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="flex w-full items-center gap-2 rounded-lg px-1 py-1.5 text-start text-sm font-semibold text-ink-soft hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                                    onClick={() => {
                                      setLaneActionMenu(null)
                                      runWithUndo('הוסרה ישיבה מהנתיב', () =>
                                        beginRemoval(id),
                                      )
                                    }}
                                  >
                                    <UserX className="size-4" aria-hidden />
                                    הסרת {people.singular}
                                  </button>
                                </div>
                              )
                            })}
                            {slots.filter(Boolean).length === 0 && isGateLane ? (
                              <p className="px-2.5 py-2 text-sm text-ink-soft">אין פעולות זמינות</p>
                            ) : null}
                            </div>,
                            document.body,
                          )
                          : null}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="mt-3 space-y-2">
                  {slots.map((workerId, slotIndex) => {
                    if (isGateLane) {
                      const gateId = draft.gateManagerWorkerId
                      const gateTiming = gateId
                        ? timingBadgesForWorker({
                            workerId: gateId,
                            windowAdjustments: draft.windowAdjustments,
                            defaultLateMinutes: draft.defaultLateMinutes,
                            earlyLeaveAt: draft.earlyLeaveAt,
                            workerWindows: draft.workerWindows,
                          })
                        : []
                      return (
                        <div key={slotIndex} className="flex min-w-0 flex-col gap-1.5">
                          {gateManagerSelect}
                          {gateId && !locked ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <WorkerHoursChip
                                value={draft.workerWindows?.[gateId]}
                                presets={assignableWindowPresets}
                                onChange={(windowId) => setWorkerWindow(gateId, windowId)}
                                label="שעות משמרת מנהל שער"
                              />
                              <LateMinutesControl
                                variant="board"
                                ariaLabel={`איחור של מנהל שער`}
                                value={
                                  draft.windowAdjustments?.[gateId]
                                    ?.lateMinutes ?? 0
                                }
                                onChange={(lateMinutes) =>
                                  setWindowAdjustment(gateId, { lateMinutes })
                                }
                              />
                              {gateTiming.filter((badge) => badge.kind !== 'late')
                                .length ? (
                                <TimingBadges
                                  badges={gateTiming.filter(
                                    (badge) => badge.kind !== 'late',
                                  )}
                                />
                              ) : null}
                            </div>
                          ) : gateTiming.length ? (
                            <TimingBadges badges={gateTiming} />
                          ) : null}
                        </div>
                      )
                    }
                    return (
                      <div key={slotIndex} className="flex min-w-0 items-center gap-2">
                        {std > 1 ? (
                          <span className="w-4 shrink-0 text-[11px] text-ink-soft tabular-nums">
                            {slotIndex + 1}.
                          </span>
                        ) : null}
                        {renderWorkerSelect(lane, laneId, slotIndex, workerId, std)}
                        {workerId && !locked ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOperationTime('')
                              setOperationTimeUnknown(true)
                              setSwapTarget({ laneId, slotIndex, workerId })
                            }}
                            className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-brand transition hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand no-print"
                            title="החלפה"
                            aria-label={`החלפה ל${rosterName(workerId)}`}
                          >
                            <ArrowLeftRight className="size-4" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                    )
                  })}
                </div>

                {renderEndedWorkerDetails(endedWorkers)}

                {!notesOpen && noteText ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedNotes((current) => new Set(current).add(laneId))
                    }
                    className="mt-2 block max-w-full truncate text-start text-xs text-ink-soft hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand no-print"
                    title={noteText}
                    aria-label="הצגת הערת הנתיב"
                  >
                    {noteText}
                  </button>
                ) : null}
                {notesOpen ? (
                  <div className="mt-2 no-print">
                      <textarea
                        className="ui-field min-h-[3.5rem] resize-y whitespace-pre-wrap !py-2 text-xs sm:text-sm"
                        rows={3}
                        maxLength={LANE_NOTE_MAX_LENGTH}
                        placeholder={"הערה בכמה שורות…\nתופיע גם בוואטסאפ ובייצוא"}
                        value={assignment?.notes ?? ''}
                        readOnly={locked}
                        onChange={(e) => {
                          if (locked) return
                          updateLaneNotes(laneId, e.target.value)
                        }}
                        aria-describedby={`lane-note-hint-${laneId}`}
                      />
                      <p
                        id={`lane-note-hint-${laneId}`}
                        className="mt-0.5 text-[10px] text-ink-soft sm:text-[11px]"
                      >
                        אפשר Enter לשורה חדשה · עד {LANE_NOTE_MAX_LENGTH} תווים ·{' '}
                        {(assignment?.notes ?? '').length}/{LANE_NOTE_MAX_LENGTH}
                      </p>
                  </div>
                ) : null}
              </div>
            )
          })}
          {orderedActiveLaneIds.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-sm text-ink-soft min-[900px]:col-span-2">
              אין נתיבים במשמרת. חזרו לבחירת נתיבים כדי להוסיף.
            </p>
          ) : null}
        </div>
        )}

        {draft.unassignedWorkerIds.length > 0 ? (
          <div className="mt-3 rounded-[22px] border border-line/70 bg-card px-3 py-3 shadow-sm sm:px-5">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-ink-soft">
              <UserMinus className="size-3.5" aria-hidden />
              ממתינים לשיבוץ
            </p>
            <ul className="flex flex-wrap gap-1.5 no-print">
              {draft.unassignedWorkerIds.map((id) => {
                const worker = rosterWorker(id)
                const name = worker?.fullName ?? rosterName(id)
                return (
                  <li
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full border border-line/80 bg-card px-2.5 py-1 text-xs text-ink shadow-sm"
                  >
                    <span>{name}</span>
                    {guestIds.has(id) ? (
                      <span className="rounded-md bg-accent-soft px-1 py-0.5 text-[10px] font-bold text-accent ring-1 ring-accent/25">
                        אורח
                      </span>
                    ) : null}
                    {worker?.trainingRole === 'trainee' ? (
                      <span className="rounded-md bg-accent-soft px-1 py-0.5 text-[10px] font-bold text-accent ring-1 ring-accent/25">
                        מתלמד
                      </span>
                    ) : null}
                    {!locked ? (
                      <>
                    <button
                      type="button"
                      onClick={() => onOpenExtraPick(undefined, id)}
                      className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-brand hover:bg-brand/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      הוספה לנתיב
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runWithUndo(
                          `הוסר ${people.singular} מהממתינים`,
                          () => beginRemoval(id),
                        )
                      }
                      className="inline-flex size-5 items-center justify-center rounded-md text-hard hover:bg-hard-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      title={`הסר את ${name} מהממתינים`}
                      aria-label={`הסר את ${name}`}
                    >
                      <UserX className="size-3.5" aria-hidden />
                    </button>
                      </>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>
        ) : null}
      </div>

      {!locked ? (
      <button
        type="button"
        onClick={onBackToAttendance}
        className="inline-flex size-11 items-center justify-center rounded-xl text-ink-soft hover:bg-surface hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand no-print"
        aria-label="חזרה לנוכחות"
        title="חזרה לנוכחות"
      >
        <ChevronRight className="size-5" aria-hidden />
      </button>
      ) : null}

      <ShiftDropSummary
        drops={draft.shiftDrops ?? []}
        workers={rosterWorkers}
        onUndo={undoShiftDrop}
      />

      {createPortal(
      <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[45] flex items-center gap-2 rounded-[24px] border border-white/70 bg-card/95 p-2.5 shadow-[0_20px_42px_rgb(15_23_42/0.2)] backdrop-blur-xl no-print sm:inset-x-4 lg:bottom-4 lg:inset-x-6">
        <div
          className={`flex shrink-0 items-center gap-1.5 ${
            isSaved ? 'text-ok' : 'text-warn'
          }`}
          role="status"
          aria-label={isSaved ? saveStatusText : 'יש שינויים שלא נשמרו'}
          title={saveStatusText}
        >
          {isSaved ? (
            <CheckCircle2 className="size-4" aria-hidden />
          ) : (
            <span className="size-2 rounded-full bg-warn" aria-hidden />
          )}
          <span className="hidden text-[11px] font-semibold sm:inline">
            {isSaved ? 'נשמר' : 'לא נשמר'}
          </span>
        </div>

        <div
          className="shrink-0 px-1 text-center"
          role="status"
          aria-label={`ציון שיבוץ ${boardScore.score} מתוך 100`}
          title={boardScore.mainReason ?? 'ציון שיבוץ'}
        >
          <p
            className="font-display text-[20px] font-extrabold leading-none tabular-nums"
            style={{ color: scoreColor(boardScore.score) }}
          >
            {boardScore.score}
            {scoreDelta != null && scoreDelta !== 0 ? (
              <span className="ms-1 text-[11px] font-bold">
                {scoreDelta > 0 ? `▲+${scoreDelta}` : `▼${scoreDelta}`}
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 text-[9px] font-semibold text-ink-soft">
            ציון שיבוץ
          </p>
        </div>

        {locked ? (
          <span className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 text-[13px] font-semibold text-ok">
            <Lock className="size-4" aria-hidden />
            הלוח נעול
          </span>
        ) : (
          <>
            <button
              type="button"
              onClick={trySave}
              disabled={isSaved}
              aria-disabled={saveBlocked || isSaved}
              title={
                isSaved
                  ? 'אין שינויים לשמירה'
                  : (saveBlockedReason ?? undefined)
              }
              className={`ui-btn !h-12 flex-1 gap-1.5 !rounded-[17px] brand-gradient text-[15px] font-extrabold text-white shadow-[0_12px_24px_var(--hero-shadow)] transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                saveBlocked || isSaved ? 'cursor-not-allowed opacity-40' : ''
              } ${saveFlash ? '!bg-ok hover:!bg-ok' : ''}`}
            >
              {saveFlash ? (
                <Check className="size-4" aria-hidden />
              ) : (
                <Save className="size-4" aria-hidden />
              )}
              {isSaved ? 'שמירה' : 'שמירה · יש שינויים'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (exportBlock) {
                  notify.error('לא ניתן לשתף', exportBlock)
                  return
                }
                void runShare('whatsapp')
              }}
              disabled={Boolean(exportBlock)}
              title={exportBlock ?? 'שיתוף בוואטסאפ'}
              aria-label="שיתוף"
              className="ui-btn ui-btn-secondary !h-11 shrink-0 gap-1.5 !px-3"
            >
              <MessageCircle className="size-4" aria-hidden />
              <span className="hidden sm:inline">שיתוף</span>
            </button>
            {onSignOff ? (
              <button
                type="button"
                onClick={trySignOff}
                title="סגירת משמרת"
                aria-label="סגירת משמרת"
                className="ui-btn !h-11 shrink-0 gap-1.5 !bg-ok-soft !px-3 !font-semibold !text-ok hover:!bg-ok/15"
              >
                <Lock className="size-4" aria-hidden />
                <span className="hidden sm:inline">סגירה</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={confirmReassign}
              disabled={assigning}
              className="ui-btn !h-11 shrink-0 gap-2 !rounded-xl !bg-brand-soft !font-semibold !text-brand transition hover:!bg-brand/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
              title="שיבוץ אוטומטי"
              aria-label="שיבוץ אוטומטי"
            >
              <Sparkles className="size-4" aria-hidden />
              <span className="hidden sm:inline">שיבוץ אוטומטי</span>
            </button>
          </>
        )}
      </div>,
      document.body,
      )}

      {pendingAssignment
        ? (() => {
            const worker = rosterWorker(pendingAssignment.workerId)
            const lane = data.lanes.find(
              (item) => item.id === pendingAssignment.laneId,
            )
            return createPortal(
              <div className="fixed inset-0 z-[210] flex items-center justify-center bg-ink/40 p-3 no-print sm:items-center sm:p-4">
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="assignment-effective-time-title"
                  className="w-full max-w-md animate-fade-up rounded-2xl border border-line bg-card p-4 shadow-xl sm:p-5"
                >
                  <h3
                    id="assignment-effective-time-title"
                    className="mb-1 font-display text-base font-bold text-ink"
                  >
                    תיעוד שינוי בשיבוץ
                  </h3>
                  <p className="mb-3 text-sm text-ink-soft">
                    {worker?.fullName ?? rosterName(pendingAssignment.workerId)}
                    {guestIds.has(pendingAssignment.workerId) ? ' · אורח' : ''} · {lane?.name ?? 'העמדה'}
                  </p>
                  <label className="mb-3 flex items-start gap-2 text-xs text-ink-soft">
                    <input
                      type="checkbox"
                      checked={!operationTimeUnknown}
                      onChange={(event) =>
                        setOperationTimeEnabled(event.target.checked)
                      }
                      className="mt-0.5 accent-brand"
                    />
                    <span>בחירת שעה מדויקת (ברירת מחדל: מתחילת המשמרת)</span>
                  </label>
                  {!operationTimeUnknown ? (
                    <label className="mb-3 block text-xs font-medium text-ink-soft">
                      מתי השינוי נכנס לתוקף?
                      <input
                        type="datetime-local"
                        value={operationTime}
                        onChange={(event) => setOperationTime(event.target.value)}
                        className="ui-field mt-1 !py-2 text-sm"
                      />
                    </label>
                  ) : null}
                  <p className="mb-4 text-xs text-ink-soft">
                    ללא בחירת שעה, השינוי יישמר בשיבוץ אך לא יוצג בתיעוד השינויים.
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      className="ui-btn ui-btn-secondary"
                      onClick={() => setPendingAssignment(null)}
                    >
                      ביטול
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn-primary"
                      onClick={confirmPendingAssignment}
                    >
                      אישור ותיעוד
                    </button>
                  </div>
                </div>
              </div>,
              document.body,
            )
          })()
        : null}

      {/* Swap modal */}
      {swapTarget
        ? (() => {
            const lane = data.lanes.find((l) => l.id === swapTarget.laneId)
            const current = rosterWorker(swapTarget.workerId)
            if (!lane) return null

            type SwapOption = {
              laneId: string
              slotIndex: number
              workerId: string
              laneName: string
              workerName: string
              lacksCertHere: boolean
              currentLacksThere: boolean
            }

            const options: SwapOption[] = []
            for (const otherLaneId of draft.activeLaneIds) {
              const otherLane = data.lanes.find((l) => l.id === otherLaneId)
              if (!otherLane) continue
              const assignment = draft.assignments.find(
                (a) => a.laneId === otherLaneId,
              )
              const slotList = assignment?.workerIds ?? []
              slotList.forEach((wid, slotIndex) => {
                if (!wid) return
                if (
                  otherLaneId === swapTarget.laneId &&
                  slotIndex === swapTarget.slotIndex
                ) {
                  return
                }
                const otherWorker = rosterWorker(wid)
                options.push({
                  laneId: otherLaneId,
                  slotIndex,
                  workerId: wid,
                  laneName: otherLane.name,
                  workerName: otherWorker?.fullName ?? rosterName(wid),
                  lacksCertHere: otherWorker
                    ? !isQualified(otherWorker, lane)
                    : false,
                  currentLacksThere: current
                    ? !isQualified(current, otherLane)
                    : false,
                })
              })
            }
            options.sort((a, b) => {
              const byLane = a.laneName.localeCompare(b.laneName, 'he')
              if (byLane !== 0) return byLane
              return a.slotIndex - b.slotIndex
            })

            return createPortal(
              <div className="fixed inset-0 z-[200] flex items-center justify-center bg-ink/40 p-3 no-print sm:items-center sm:p-4">
                <div
                  role="dialog"
                  aria-modal="true"
                  className="w-full max-w-md animate-fade-up rounded-2xl border border-line bg-card p-4 shadow-xl sm:p-5"
                >
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="flex size-8 items-center justify-center rounded-xl bg-brand/10 text-brand">
                        <ArrowLeftRight className="size-4" aria-hidden />
                      </span>
                      <div>
                        <h3 className="font-display text-base font-bold text-ink">
                          החלפה בין נתיבים
                        </h3>
                        <p className="text-xs text-ink-soft">
                          {lane.name} · {current?.fullName ?? '—'}
                          {current && guestIds.has(current.id) ? ' · אורח' : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSwapTarget(null)}
                      className="rounded-lg p-1.5 text-ink-soft hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      aria-label="סגור"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </div>
                  {data.history.some((item) => item.id === draft.id) ? (
                    <div className="mb-3">
                      <label className="flex items-start gap-2 text-xs text-ink-soft">
                        <input
                          type="checkbox"
                          checked={!operationTimeUnknown}
                          onChange={(event) =>
                            setOperationTimeEnabled(event.target.checked)
                          }
                          className="mt-0.5 accent-brand"
                        />
                        <span>בחירת שעה מדויקת (ברירת מחדל: מתחילת המשמרת)</span>
                      </label>
                      {!operationTimeUnknown ? (
                      <label className="block text-xs font-medium text-ink-soft">
                        מתי השינוי נכנס לתוקף?
                        <input
                          type="datetime-local"
                          value={operationTime}
                          onChange={(event) => setOperationTime(event.target.value)}
                          className="ui-field mt-1 !py-2 text-sm"
                        />
                      </label>
                      ) : null}
                      <span className="mt-1 block text-xs text-ink-soft">
                        ללא בחירת שעה, השינוי יישמר בשיבוץ אך לא יוצג בתיעוד השינויים.
                      </span>
                    </div>
                  ) : null}
                  {options.length === 0 ? (
                    <p className="rounded-xl bg-surface px-3 py-3 text-sm text-ink-soft">
                      אין כרגע {people.plural} משובצים בנתיבים אחרים להחלפה.
                    </p>
                  ) : (
                    <ul className="max-h-72 space-y-1.5 overflow-y-auto">
                      {options.map((opt) => (
                        <li key={`${opt.laneId}-${opt.slotIndex}`}>
                          <button
                            type="button"
                            onClick={() => {
                              const isSavedShift = data.history.some(
                                (item) => item.id === draft.id,
                              )
                              const effectiveAt = isSavedShift
                                ? operationTimeUnknown
                                  ? shiftStartTimestamp(
                                      draft.date,
                                      laneStatusModels.find(
                                        (model) => model.id === draft.shiftType,
                                      )?.startMinutes ?? Number.NaN,
                                    )
                                  : fromLocalDateTimeInput(operationTime)
                                : undefined
                              runWithUndo('החלפה בין נתיבים', () =>
                                swapAssignments(
                                  {
                                    laneId: swapTarget.laneId,
                                    slotIndex: swapTarget.slotIndex,
                                  },
                                  {
                                    laneId: opt.laneId,
                                    slotIndex: opt.slotIndex,
                                  },
                                  effectiveAt ?? undefined,
                                ),
                              )
                              setSwapTarget(null)
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-right transition hover:border-brand hover:bg-brand/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                          >
                            <span className="min-w-0">
                              <span className="block text-sm font-bold text-ink">
                                {opt.laneName}
                                <span className="mx-1.5 font-normal text-ink-soft">·</span>
                                {opt.workerName}
                              </span>
                              {(opt.lacksCertHere || opt.currentLacksThere) && (
                                <span className="mt-0.5 block text-[10px] font-medium text-warn">
                                  {opt.lacksCertHere && opt.currentLacksThere
                                    ? `שימו לב: לשני ה${people.plural} חסרה הסמכה מלאה אחרי ההחלפה`
                                    : opt.lacksCertHere
                                      ? `שימו לב: ל${opt.workerName} חסרה הסמכה מלאה ל${lane.name}`
                                      : `שימו לב: ל${current?.fullName ?? people.singular} חסרה הסמכה מלאה ל${opt.laneName}`}
                                </span>
                              )}
                            </span>
                            <ArrowLeftRight className="size-3.5 shrink-0 text-brand" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>,
              document.body,
            )
          })()
        : null}

      {leaveTarget
        ? (() => {
            const lane = data.lanes.find((item) => item.id === leaveTarget.laneId)
            const current = rosterWorker(leaveTarget.workerId)
            const seated = new Set(
              draft.assignments.flatMap((row) => row.workerIds.filter(Boolean)),
            )
            seated.delete(leaveTarget.workerId)
            const options = rosterWorkers
              .filter(
                (worker) =>
                  worker.status === 'active' &&
                  worker.isInspector &&
                  worker.id !== leaveTarget.workerId &&
                  worker.id !== draft.gateManagerWorkerId &&
                  !seated.has(worker.id) &&
                  (!guestIds.has(worker.id) || draft.presentWorkerIds.includes(worker.id)) &&
                  (!extraWorkers.some((guest) => guest.id === worker.id) ||
                    draft.presentWorkerIds.includes(worker.id)) &&
                  lane != null &&
                  isQualified(worker, lane),
              )
              .sort((a, b) => a.fullName.localeCompare(b.fullName, 'he'))
            return createPortal(
              <div className="fixed inset-0 z-[200] flex items-center justify-center bg-ink/40 p-3 no-print sm:items-center sm:p-4">
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="leave-replace-title"
                  className="w-full max-w-md animate-fade-up rounded-2xl border border-line bg-card p-4 shadow-xl sm:p-5"
                >
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <h3 id="leave-replace-title" className="font-display text-base font-bold text-ink">
                        החלפה באמצע משמרת
                      </h3>
                      <p className="text-xs text-ink-soft">
                        {current?.fullName ?? '—'}
                        {current && guestIds.has(current.id) ? ' · אורח' : ''} יוצא מ{lane?.name ?? 'הנתיב'}. שאר האנשים נשארים במקום.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLeaveTarget(null)}
                      className="rounded-lg p-1.5 text-ink-soft hover:bg-surface"
                      aria-label="סגור"
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </div>
                  {data.history.some((item) => item.id === draft.id) ? (
                    <div className="mb-3">
                      <label className="flex items-start gap-2 text-xs text-ink-soft">
                        <input
                          type="checkbox"
                          checked={!operationTimeUnknown}
                          onChange={(event) =>
                            setOperationTimeEnabled(event.target.checked)
                          }
                          className="mt-0.5 accent-brand"
                        />
                        <span>בחירת שעה מדויקת (ברירת מחדל: מתחילת המשמרת)</span>
                      </label>
                      {!operationTimeUnknown ? (
                      <label className="block text-xs font-medium text-ink-soft">
                        מתי השינוי נכנס לתוקף?
                        <input
                          type="datetime-local"
                          value={operationTime}
                          onChange={(event) => setOperationTime(event.target.value)}
                          className="ui-field mt-1 !py-2 text-sm"
                        />
                      </label>
                      ) : null}
                      <span className="mt-1 block text-xs text-ink-soft">
                        ללא בחירת שעה, השינוי יישמר בשיבוץ אך לא יוצג בתיעוד השינויים.
                      </span>
                    </div>
                  ) : null}
                  {options.length === 0 ? (
                    <p className="rounded-xl bg-surface px-3 py-3 text-sm text-ink-soft">
                      אין מי כשיר ופנוי להיכנס במקומו. מי שכבר יושב בנתיב אחר לא מוזז.
                    </p>
                  ) : (
                    <ul className="max-h-64 space-y-1 overflow-y-auto">
                      {options.map((worker) => (
                        <li key={worker.id}>
                          <button
                            type="button"
                            className="flex w-full rounded-xl px-3 py-2 text-start text-sm font-semibold text-ink hover:bg-surface"
                            onClick={() => {
                              const isSavedShift = data.history.some(
                                (item) => item.id === draft.id,
                              )
                              const effectiveAt = isSavedShift
                                ? operationTimeUnknown
                                  ? shiftStartTimestamp(
                                      draft.date,
                                      laneStatusModels.find(
                                        (model) => model.id === draft.shiftType,
                                      )?.startMinutes ?? Number.NaN,
                                    )
                                  : fromLocalDateTimeInput(operationTime)
                                : undefined
                              runWithUndo(
                                `${worker.fullName} נכנס במקום ${current?.fullName ?? ''}`,
                                () =>
                                  replaceLeavingWorker(
                                    leaveTarget.workerId,
                                    worker.id,
                                    effectiveAt ?? undefined,
                                  ),
                              )
                              setLeaveTarget(null)
                            }}
                          >
                            {worker.fullName}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>,
              document.body,
            )
          })()
        : null}

      <AssignmentExplainDialog
        open={explainModalOpen && explanationGroups.length > 0}
        onClose={() => setExplainModalOpen(false)}
        date={draft.date}
        shiftType={draft.shiftType}
        groups={explanationGroups}
        whyNotByLane={whyNotByLane}
        returnFocusRef={explainTriggerRef}
      />
      {dropWorkerId
        ? (() => {
            const worker = rosterWorker(dropWorkerId)
            if (!worker) return null
            return (
              <ShiftDropDialog
                worker={worker}
                shiftType={draft.shiftType}
                initial={
                  (draft.shiftDrops ?? []).find((item) => item.workerId === worker.id) ??
                  (draft.earlyLeaveAt?.[worker.id] != null
                    ? {
                        workerId: worker.id,
                        kind: 'leave' as const,
                        minutes: draft.earlyLeaveAt[worker.id]!,
                        reason: 'עדכון שעת יציאה',
                      }
                    : null)
                }
                onClose={() => setDropWorkerId(null)}
                onConfirm={(drop) => {
                  runWithUndo('נרשמה יציאה מהמשמרת', () => recordShiftDrop(drop))
                  setDropWorkerId(null)
                }}
              />
            )
          })()
        : null}
      {addPicker ? createPortal(
        <div className="fixed inset-0 z-[400] flex items-center justify-center bg-ink/40 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl border border-line bg-card p-4 shadow-xl">
            <h3 className="font-display text-lg font-bold text-ink">
              {addPicker === 'lane' ? 'הוספת נתיב' : `הוספת ${people.singular}`}
            </h3>
            <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto">
              {(addPicker === 'lane'
                ? managedLanes(data.lanes).filter((lane) => !draft.activeLaneIds.includes(lane.id))
                : (() => {
                    const earlyById = new Map(
                      earlyRecommendations.map((item) => [item.workerId, item]),
                    )
                    const pool = activeAttendanceWorkers(data.workers).filter(
                      (worker) => !draft.presentWorkerIds.includes(worker.id),
                    )
                    return [...pool].sort((left, right) => {
                      const leftEarly = earlyById.has(left.id) ? 0 : 1
                      const rightEarly = earlyById.has(right.id) ? 0 : 1
                      if (leftEarly !== rightEarly) return leftEarly - rightEarly
                      return left.fullName.localeCompare(right.fullName, 'he')
                    })
                  })()
              ).map((item) => {
                const early =
                  addPicker === 'worker' && 'fullName' in item
                    ? earlyRecommendations.find((row) => row.workerId === item.id)
                    : undefined
                return (
                <li key={item.id}>
                  <button
                    type="button"
                    className="w-full rounded-xl px-3 py-2 text-right text-sm font-semibold text-ink hover:bg-surface"
                    onClick={() => {
                      if (addPicker === 'lane') {
                        runWithUndo('נוסף נתיב למשמרת', () => addBoardLane(item.id))
                      } else if (early) {
                        runWithUndo(
                          `נוסף ${early.workerName} עם שעות ${early.windowPreset.label} ממשמרת ${early.sourceShiftName}`,
                          () =>
                            addEarlyShiftWorker({
                              workerId: early.workerId,
                              windowPreset: early.windowPreset,
                              windowPresets: early.windowPresets,
                            }),
                        )
                      } else {
                        runWithUndo(
                          `נוסף ${people.singular} לנוכחות`,
                          () => toggleWorker(item.id),
                        )
                      }
                      setAddPicker(null)
                    }}
                  >
                    {'fullName' in item ? item.fullName : item.name}
                    {early ? (
                      <span className="mt-0.5 block text-[11px] font-medium text-brand">
                        ממשמרת {early.sourceShiftName} · מ־
                        <Ltr>{early.startsAt}</Ltr>
                        {' · '}
                        {early.windowPreset.label}
                      </span>
                    ) : null}
                  </button>
                </li>
                )
              })}
            </ul>
            <button type="button" className="ui-btn ui-btn-secondary mt-3" onClick={() => setAddPicker(null)}>
              סגירה
            </button>
          </div>
        </div>,
        document.body,
      ) : null}
    </section>
  )
}
