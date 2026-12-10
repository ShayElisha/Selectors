import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileEdit,
  Filter,
  History,
  Info,
  Layers,
  Loader2,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  Printer,
  Redo2,
  Search,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Undo2,
  Users,
  X,
} from 'lucide-react'
import {
  deleteRosterPeriodRemote,
  downloadRosterPeriodCsvRemote,
  fetchRosterCoverageRemote,
  fetchRosterPeriodRemote,
  fetchRosterPoolWorkersRemote,
  fetchRosterVersionsRemote,
  generateRosterPeriodRemote,
  publishRosterPeriodRemote,
  restoreRosterVersionRemote,
  saveRosterAssignmentsRemote,
  type RosterAssignment,
  type RosterCoverageRule,
  type RosterPeriod,
  type RosterPoolWorker,
  type RosterReport,
  type RosterVersionMeta,
} from '../api'
import { useApp } from '../context/AppContext'
import { AssignmentChip, EmptyAddSlot } from '../components/AssignmentChip'
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  ModalDialog,
  OverflowMenu,
  SegmentedControl,
  formatHebrewDateRange,
  type OverflowMenuItem,
  type Tone,
} from '../components/DesignSystem'
import { FieldLabel, Ltr } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  normalizeRosterDepartment,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { resolveWorkerName } from '../lib/rosterWorkerDisplay'
import { notify } from '../lib/notify'

const HEB_DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'] as const

function dateList(fromDate: string, toDate: string): string[] {
  const out: string[] = []
  const cur = new Date(`${fromDate}T12:00:00`)
  const end = new Date(`${toDate}T12:00:00`)
  while (cur <= end) {
    const y = cur.getFullYear()
    const m = String(cur.getMonth() + 1).padStart(2, '0')
    const d = String(cur.getDate()).padStart(2, '0')
    out.push(`${y}-${m}-${d}`)
    cur.setDate(cur.getDate() + 1)
  }
  return out
}

function todayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function formatDayHeader(iso: string): { dayLabel: string; shortDate: string; weekday: number } {
  const d = new Date(`${iso}T12:00:00`)
  const weekday = d.getDay()
  const dayLabel = `יום ${HEB_DAYS[weekday]}`
  const shortDate = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
  return { dayLabel, shortDate, weekday }
}

function formatMinutesRange(startMinutes?: number, endMinutes?: number): string {
  if (typeof startMinutes !== 'number' || typeof endMinutes !== 'number') return ''
  const fmt = (m: number) => {
    const wrapped = ((m % 1440) + 1440) % 1440
    const hh = String(Math.floor(wrapped / 60)).padStart(2, '0')
    const mm = String(wrapped % 60).padStart(2, '0')
    return `${hh}:${mm}`
  }
  return `${fmt(startMinutes)}–${fmt(endMinutes)}`
}

const STATUS_META: Record<
  string,
  { label: string; tone: Tone; icon: typeof CheckCircle2 }
> = {
  draft: { label: 'טיוטה', tone: 'neutral', icon: FileEdit },
  computing: { label: 'מחשב סידור…', tone: 'info', icon: Loader2 },
  ready: { label: 'מוכן לפרסום', tone: 'warn', icon: CheckCircle2 },
  published: { label: 'פורסם', tone: 'ok', icon: Send },
  archived: { label: 'ארכיון', tone: 'neutral', icon: Archive },
}

type DraftEdit = {
  id: string
  workerId: string
  date: string
  shiftModelId: string
  overrideStartTime?: string
  overrideEndTime?: string
}

type DragPayload = {
  kind: 'assignment' | 'pool'
  assignmentId?: string
  workerId: string
  workerName: string
}

export function RosterBoardPage() {
  const { periodId = '' } = useParams()
  const navigate = useNavigate()
  const { data, module } = useApp()

  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState<RosterPeriod | null>(null)
  const [assignments, setAssignments] = useState<RosterAssignment[]>([])
  const [report, setReport] = useState<RosterReport | null>(null)
  const [coverageRules, setCoverageRules] = useState<RosterCoverageRule[]>([])
  const [poolWorkers, setPoolWorkers] = useState<RosterPoolWorker[]>([])
  const [poolModels, setPoolModels] = useState<
    Array<{
      id: string
      name: string
      startMinutes: number
      endMinutes: number
      order: number
      isSpecial?: boolean
    }>
  >([])

  const [busy, setBusy] = useState(false)
  const [runningAlgo, setRunningAlgo] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [undoStack, setUndoStack] = useState<RosterAssignment[][]>([])
  const [redoStack, setRedoStack] = useState<RosterAssignment[][]>([])
  const [undoToast, setUndoToast] = useState<{ label: string; prev: RosterAssignment[] } | null>(null)

  // Modals & drawers
  const [editing, setEditing] = useState<DraftEdit | null>(null)
  const [adding, setAdding] = useState<{ date: string; shiftModelId: string } | null>(null)
  const [addSearch, setAddSearch] = useState('')
  const [borrowMode, setBorrowMode] = useState(false)
  const [borrowedWorkers, setBorrowedWorkers] = useState<RosterPoolWorker[]>([])
  const [versions, setVersions] = useState<RosterVersionMeta[]>([])
  const [showVersions, setShowVersions] = useState(false)
  const [showWarnings, setShowWarnings] = useState(false)
  const [showAlgoInfo, setShowAlgoInfo] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false)

  // View controls & filters
  const [viewMode, setViewMode] = useState<'day' | 'worker'>('day')
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable')
  const [onlyIssues, setOnlyIssues] = useState(false)
  const [fitMode, setFitMode] = useState<'fit' | 'wide'>('fit')
  const [poolOpen, setPoolOpen] = useState(true)
  const [poolSearch, setPoolSearch] = useState('')
  const [poolFilter, setPoolFilter] = useState<'all' | 'lowLoad' | 'unassigned'>('all')
  const [poolCert, setPoolCert] = useState('')
  const [highlightedCell, setHighlightedCell] = useState<string | null>(null)

  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null)
  const [hoveredCell, setHoveredCell] = useState<string | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const today = useMemo(() => todayIso(), [])

  const department = normalizeRosterDepartment(period?.department)
  const readOnly = period?.status === 'archived'
  const isPublished = period?.status === 'published'
  const compact = density === 'compact'

  const models = useMemo(() => {
    if (poolModels.length > 0) return resolveShiftModels(poolModels, department)
    if (department === module) return resolveShiftModels(data.shiftModels, module)
    return defaultShiftModels(department)
  }, [poolModels, data.shiftModels, department, module])

  const activeWorkers = useMemo(
    () =>
      [...poolWorkers].sort((a, b) => a.fullName.localeCompare(b.fullName, 'he')),
    [poolWorkers],
  )

  const workersById = useMemo(() => {
    const map = new Map<string, { fullName: string; certifications?: string[] }>()
    for (const w of poolWorkers) {
      map.set(w.id, { fullName: w.fullName, certifications: w.certifications || [] })
    }
    for (const w of data.workers) {
      if (!map.has(w.id)) {
        map.set(w.id, { fullName: w.fullName, certifications: w.certifications || [] })
      }
    }
    return map
  }, [data.workers, poolWorkers])

  const allCerts = useMemo(() => {
    const set = new Set<string>()
    for (const w of poolWorkers) {
      for (const c of w.certifications || []) if (c) set.add(c)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'he'))
  }, [poolWorkers])

  const resolveWorker = useCallback(
    (row: RosterAssignment) => {
      const live = workersById.get(row.workerId)
      const named = resolveWorkerName(row.workerId, {
        fullName: live?.fullName,
        workerName: row.workerName,
      })
      return {
        fullName: named.displayName,
        unresolved: named.unresolved,
        rawId: named.rawId,
        certifications:
          live?.certifications && live.certifications.length > 0
            ? live.certifications
            : row.certifications || [],
      }
    },
    [workersById],
  )

  const reloadVersions = useCallback(async () => {
    if (!periodId) return
    try {
      const res = await fetchRosterVersionsRemote(periodId)
      setVersions(res.items)
    } catch {
      setVersions([])
    }
  }, [periodId])

  const reload = useCallback(async () => {
    if (!periodId) return
    setLoading(true)
    try {
      const [bundle, covRes] = await Promise.all([
        fetchRosterPeriodRemote(periodId),
        fetchRosterCoverageRemote().catch(() => ({ items: [] as RosterCoverageRule[] })),
      ])
      setPeriod(bundle.period)
      setAssignments(bundle.assignments)
      setReport(bundle.period.lastReport || null)
      setCoverageRules(covRes.items || [])
      const dept = normalizeRosterDepartment(bundle.period.department)
      const pool = await fetchRosterPoolWorkersRemote(dept).catch(() => null)
      if (pool) {
        setPoolWorkers(pool.items)
        setPoolModels(pool.shiftModels || [])
      }
      void reloadVersions()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת הלוח נכשלה')
    } finally {
      setLoading(false)
    }
  }, [periodId, reloadVersions])

  useEffect(() => {
    void reload()
  }, [reload])

  const dates = useMemo(
    () => (period ? dateList(period.fromDate, period.toDate) : []),
    [period],
  )

  const bySlot = useMemo(() => {
    const map = new Map<string, RosterAssignment[]>()
    for (const row of assignments) {
      const key = `${row.date}::${row.shiftModelId}`
      const list = map.get(key) || []
      list.push(row)
      map.set(key, list)
    }
    return map
  }, [assignments])

  const loadByWorker = useMemo(() => {
    const daysByWorker = new Map<string, Set<string>>()
    for (const row of assignments) {
      let set = daysByWorker.get(row.workerId)
      if (!set) {
        set = new Set<string>()
        daysByWorker.set(row.workerId, set)
      }
      set.add(row.date)
    }
    const map = new Map<string, number>()
    for (const [id, set] of daysByWorker) {
      map.set(id, set.size)
    }
    return map
  }, [assignments])

  const requiredForCell = useCallback(
    (date: string, shiftModelId: string): { required: number; target: number } => {
      const weekday = new Date(`${date}T12:00:00`).getDay()
      const rule = coverageRules.find((r) => {
        if (r.shiftModelId !== shiftModelId) return false
        if (Array.isArray(r.weekdays) && r.weekdays.length > 0) {
          return r.weekdays.includes(weekday)
        }
        return r.weekday === weekday
      })
      const req = rule?.requiredCount ?? 0
      const target = rule?.preferredCount ?? req
      return { required: req, target: Math.max(req, target) }
    },
    [coverageRules],
  )

  const warningsByCell = useMemo(() => {
    const map = new Map<string, NonNullable<RosterReport['warnings']>>()
    for (const w of report?.warnings || []) {
      const key = `${w.date || ''}::${w.shiftModelId || ''}`
      const list = map.get(key) || []
      list.push(w)
      map.set(key, list)
    }
    return map
  }, [report])

  const showUndoBanner = (label: string, prev: RosterAssignment[]) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    setUndoToast({ label, prev })
    toastTimerRef.current = window.setTimeout(() => {
      setUndoToast(null)
    }, 6000)
  }

  const persist = useCallback(
    async (
      next: RosterAssignment[],
      okMessage?: string,
      opts?: { skipHistory?: boolean },
    ) => {
      if (!periodId) return
      const prev = assignments
      if (!opts?.skipHistory) {
        setUndoStack((s) => [...s.slice(-19), prev])
        setRedoStack([])
      }
      setBusy(true)
      setSaveState('saving')
      setAssignments(next)
      try {
        const saved = await saveRosterAssignmentsRemote(periodId, next)
        setAssignments(saved.assignments)
        setPeriod(saved.period)
        setSaveState('saved')
        if (okMessage && !opts?.skipHistory) {
          showUndoBanner(okMessage, prev)
        }
      } catch (e) {
        setAssignments(prev)
        setSaveState('idle')
        notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
      } finally {
        setBusy(false)
      }
    },
    [assignments, periodId],
  )

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0 || busy || readOnly) return
    const prev = undoStack[undoStack.length - 1]
    setUndoStack((s) => s.slice(0, -1))
    setRedoStack((s) => [...s.slice(-19), assignments])
    setUndoToast(null)
    await persist(prev, undefined, { skipHistory: true })
    notify.success('הפעולה בוטלה')
  }, [assignments, busy, persist, readOnly, undoStack])

  const handleRedo = useCallback(async () => {
    if (redoStack.length === 0 || busy || readOnly) return
    const next = redoStack[redoStack.length - 1]
    setRedoStack((s) => s.slice(0, -1))
    setUndoStack((s) => [...s.slice(-19), assignments])
    await persist(next, undefined, { skipHistory: true })
    notify.success('הפעולה שוחזרה')
  }, [assignments, busy, persist, readOnly, redoStack])

  const generate = useCallback(async () => {
    if (!periodId || busy || readOnly || isPublished) return
    setBusy(true)
    setRunningAlgo(true)
    try {
      const result = await generateRosterPeriodRemote(periodId, { keepLocked: true })
      setPeriod(result.period)
      setAssignments(result.assignments)
      setReport(result.report)
      setSaveState('saved')
      notify.success(`סידור נוצר · כיסוי ${result.report.coveragePct}%`)
      void reloadVersions()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'הרצת האלגוריתם נכשלה')
    } finally {
      setRunningAlgo(false)
      setBusy(false)
    }
  }, [busy, isPublished, periodId, readOnly, reloadVersions])

  const publish = useCallback(async () => {
    if (!periodId || busy || readOnly || isPublished) return
    setConfirmPublishOpen(false)
    setBusy(true)
    try {
      const result = await publishRosterPeriodRemote(periodId)
      setPeriod(result.period)
      notify.success(
        result.notified
          ? `הסידור פורסם · נשלחו ${result.notified} התראות`
          : 'הסידור פורסם',
      )
      void reloadVersions()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'פרסום נכשל')
    } finally {
      setBusy(false)
    }
  }, [busy, isPublished, periodId, readOnly, reloadVersions])

  // Keyboard shortcuts: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z redo, R run, P publish
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) void handleRedo()
        else void handleUndo()
        return
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key.toLowerCase() === 'r' && !busy && !readOnly && !isPublished) {
          e.preventDefault()
          void generate()
        } else if (
          e.key.toLowerCase() === 'p' &&
          !busy &&
          !readOnly &&
          !isPublished &&
          assignments.length > 0
        ) {
          e.preventDefault()
          setConfirmPublishOpen(true)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [assignments.length, busy, generate, handleRedo, handleUndo, isPublished, readOnly])

  const exportCsv = async () => {
    if (!periodId || !period) return
    setBusy(true)
    try {
      await downloadRosterPeriodCsvRemote(periodId, period.name)
      notify.success('קובץ CSV הורד')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'ייצוא נכשל')
    } finally {
      setBusy(false)
    }
  }

  const restoreVersion = async (versionId: string) => {
    if (!periodId || readOnly) return
    setBusy(true)
    try {
      const result = await restoreRosterVersionRemote(periodId, versionId)
      setPeriod(result.period)
      setAssignments(result.assignments)
      setShowVersions(false)
      notify.success('הגרסה שוחזרה')
      void reloadVersions()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שחזור נכשל')
    } finally {
      setBusy(false)
    }
  }

  const deleteUnlockedPeriod = async () => {
    if (!periodId || !period) return
    setConfirmDeleteOpen(false)
    setBusy(true)
    try {
      await deleteRosterPeriodRemote(periodId)
      notify.success('הסידור נמחק')
      navigate('/roster/periods', { replace: true })
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
      setBusy(false)
    }
  }

  // Evaluate whether a dragged worker can be dropped into (date, shiftModelId)
  const dragDropCheck = useCallback(
    (
      payload: DragPayload | null,
      date: string,
      shiftModelId: string,
      slotLocked: boolean,
    ): { valid: boolean; reason?: string } => {
      if (!payload) return { valid: true }
      if (readOnly) return { valid: false, reason: 'הסידור בארכיון (קריאה בלבד)' }
      if (slotLocked) return { valid: false, reason: 'המשמרת נעולה' }
      const withoutMoved = payload.assignmentId
        ? assignments.filter((a) => a.id !== payload.assignmentId)
        : assignments
      if (
        withoutMoved.some(
          (a) =>
            a.date === date &&
            a.shiftModelId === shiftModelId &&
            a.workerId === payload.workerId,
        )
      ) {
        return { valid: false, reason: 'העובד כבר משובץ במשבצת זו' }
      }
      if (
        withoutMoved.some(
          (a) => a.date === date && a.workerId === payload.workerId,
        )
      ) {
        return { valid: false, reason: 'העובד כבר משובץ במשמרת אחרת באותו יום' }
      }
      return { valid: true }
    },
    [assignments, readOnly],
  )

  const placeWorkerOnSlot = async (
    workerId: string,
    date: string,
    shiftModelId: string,
    movingAssignmentId?: string,
  ) => {
    if (readOnly || !periodId) return
    const slotLocked = assignments.some(
      (item) => item.date === date && item.shiftModelId === shiftModelId && item.locked,
    )
    const check = dragDropCheck(
      {
        kind: movingAssignmentId ? 'assignment' : 'pool',
        assignmentId: movingAssignmentId,
        workerId,
        workerName: workersById.get(workerId)?.fullName || workerId,
      },
      date,
      shiftModelId,
      slotLocked,
    )
    if (!check.valid) {
      notify.error(check.reason || 'לא ניתן לשבץ כאן')
      return
    }
    const withoutMoved = movingAssignmentId
      ? assignments.filter((item) => item.id !== movingAssignmentId)
      : assignments
    const picked = workersById.get(workerId)
    const row: RosterAssignment = {
      id: `${date}:${shiftModelId}:${workerId}`,
      periodId,
      date,
      shiftModelId,
      workerId,
      workerName: picked?.fullName || workerId,
      certifications: picked?.certifications || [],
      source: 'manual',
      locked: false,
    }
    await persist(
      [...withoutMoved, row],
      movingAssignmentId ? 'העובד הועבר' : 'העובד שובץ',
    )
  }

  const toggleSlotLock = async (date: string, shiftModelId: string) => {
    if (readOnly) return
    const rows = assignments.filter(
      (item) => item.date === date && item.shiftModelId === shiftModelId,
    )
    if (rows.length === 0) {
      notify.error('אין שיבוצים במשמרת לנעילה')
      return
    }
    const locked = !rows.every((item) => item.locked)
    const next = assignments.map((item) =>
      item.date === date && item.shiftModelId === shiftModelId
        ? {
            ...item,
            locked,
            source: locked
              ? ('locked' as const)
              : item.source === 'locked'
                ? 'manual'
                : item.source,
          }
        : item,
    )
    await persist(next, locked ? 'המשמרת ננעלה' : 'נעילת המשמרת בוטלה')
  }

  const removeAssignment = async (row: RosterAssignment) => {
    if (readOnly) return
    if (row.locked) {
      notify.error('המשמרת נעולה — שחררו נעילה לפני מחיקה')
      return
    }
    const name = resolveWorker(row).fullName
    await persist(
      assignments.filter((item) => item.id !== row.id),
      `השיבוץ של ${name} הוסר`,
    )
  }

  const toggleAssignmentLock = async (row: RosterAssignment) => {
    if (readOnly) return
    const nextLocked = !row.locked
    const next = assignments.map((item) =>
      item.id === row.id
        ? {
            ...item,
            locked: nextLocked,
            source: nextLocked
              ? ('locked' as const)
              : item.source === 'locked'
                ? 'manual'
                : item.source,
          }
        : item,
    )
    await persist(next, nextLocked ? 'השיבוץ ננעל' : 'נעילת השיבוץ בוטלה')
  }

  const startEdit = (row: RosterAssignment) => {
    if (readOnly) return
    if (row.locked) {
      notify.error('השיבוץ נעול — שחררו נעילה לפני עריכה')
      return
    }
    setAdding(null)
    setEditing({
      id: row.id,
      workerId: row.workerId,
      date: row.date,
      shiftModelId: row.shiftModelId,
      overrideStartTime: row.overrideStartTime ?? '',
      overrideEndTime: row.overrideEndTime ?? '',
    })
  }

  const saveEdit = async () => {
    if (!editing) return
    if (!editing.workerId) {
      notify.error('נא לבחור עובד')
      return
    }
    const sameDayOther = assignments.some(
      (item) =>
        item.id !== editing.id &&
        item.date === editing.date &&
        item.workerId === editing.workerId,
    )
    if (sameDayOther) {
      notify.error('העובד כבר משובץ במשמרת אחרת באותו יום')
      return
    }
    const picked = workersById.get(editing.workerId)
    const next = assignments.map((item) =>
      item.id === editing.id
        ? {
            ...item,
            workerId: editing.workerId,
            workerName: picked?.fullName || editing.workerId,
            certifications: picked?.certifications || [],
            date: editing.date,
            shiftModelId: editing.shiftModelId,
            overrideStartTime: editing.overrideStartTime?.trim() || undefined,
            overrideEndTime: editing.overrideEndTime?.trim() || undefined,
            source: 'manual' as const,
            id: `${editing.date}:${editing.shiftModelId}:${editing.workerId}`,
          }
        : item,
    )
    setEditing(null)
    await persist(next, 'השיבוץ עודכן')
  }

  const startAdd = (date: string, shiftModelId: string) => {
    if (readOnly) return
    const slotLocked = assignments.some(
      (item) => item.date === date && item.shiftModelId === shiftModelId && item.locked,
    )
    if (slotLocked) {
      notify.error('המשמרת נעולה — שחררו נעילה לפני הוספה')
      return
    }
    setEditing(null)
    setAddSearch('')
    setAdding({ date, shiftModelId })
  }

  const quickAssignWorker = async (workerId: string) => {
    if (!adding || !periodId) return
    const picked =
      workersById.get(workerId) || borrowedWorkers.find((w) => w.id === workerId)
    const row: RosterAssignment = {
      id: `${adding.date}:${adding.shiftModelId}:${workerId}`,
      periodId,
      date: adding.date,
      shiftModelId: adding.shiftModelId,
      workerId,
      workerName: picked?.fullName || workerId,
      certifications: picked?.certifications || [],
      source: 'manual',
      locked: false,
    }
    setAdding(null)
    await persist([...assignments, row], `${picked?.fullName || 'עובד'} שובץ`)
  }

  const jumpToCell = (date?: string, shiftModelId?: string) => {
    if (!date) return
    setShowWarnings(false)
    setViewMode('day')
    const key = `${date}::${shiftModelId || ''}`
    setHighlightedCell(key)
    window.setTimeout(() => {
      const el = document.querySelector(`[data-cell-key="${key}"]`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' })
    }, 60)
    window.setTimeout(() => setHighlightedCell(null), 2600)
  }

  // Filtered worker pool
  const filteredPool = useMemo(() => {
    const q = poolSearch.trim().toLowerCase()
    const hoveredDate = hoveredCell?.split('::')[0]
    return activeWorkers
      .filter((w) => {
        if (q && !w.fullName.toLowerCase().includes(q)) return false
        if (poolCert && !(w.certifications || []).includes(poolCert)) return false
        const load = loadByWorker.get(w.id) || 0
        if (poolFilter === 'lowLoad' && load >= 4) return false
        if (poolFilter === 'unassigned' && load > 0) return false
        return true
      })
      .map((w) => ({
        worker: w,
        load: loadByWorker.get(w.id) || 0,
        busyOnHover: hoveredDate
          ? assignments.some((a) => a.date === hoveredDate && a.workerId === w.id)
          : false,
      }))
      .sort((a, b) => a.load - b.load || a.worker.fullName.localeCompare(b.worker.fullName, 'he'))
  }, [activeWorkers, assignments, hoveredCell, loadByWorker, poolCert, poolFilter, poolSearch])

  // Eligible workers for quick-assign modal
  const eligibleForAdd = useMemo(() => {
    if (!adding) return []
    const q = addSearch.trim().toLowerCase()
    const sourceList =
      borrowMode && borrowedWorkers.length > 0 ? borrowedWorkers : activeWorkers
    const busyToday = new Set(
      assignments.filter((a) => a.date === adding.date).map((a) => a.workerId),
    )
    return sourceList
      .filter((w) => !busyToday.has(w.id))
      .filter((w) => !q || w.fullName.toLowerCase().includes(q))
      .map((w) => ({ worker: w, load: loadByWorker.get(w.id) || 0 }))
      .sort((a, b) => a.load - b.load || a.worker.fullName.localeCompare(b.worker.fullName, 'he'))
  }, [activeWorkers, addSearch, adding, assignments, borrowMode, borrowedWorkers, loadByWorker])

  // Computed coverage totals
  const coverageSummary = useMemo(() => {
    const warnings = report?.warnings || []
    const missingTotal = warnings.reduce((sum, w) => sum + (w.missing || 0), 0)
    const filled = report?.filled ?? assignments.length
    const required = report?.required ?? 0
    const target = report?.target ?? required
    const denom = target > 0 ? target : required
    const pct =
      report?.coveragePct ??
      (denom > 0 ? Math.min(100, Math.round((filled / denom) * 100)) : 100)
    const minMarkerPct = denom > 0 && required > 0 && required < denom
      ? Math.round((required / denom) * 100)
      : null
    return {
      pct,
      filled,
      required,
      target: denom,
      minMarkerPct,
      warningsCount: warnings.length,
      missingTotal,
    }
  }, [assignments.length, report])

  // Overflow menu items
  const overflowItems: OverflowMenuItem[] = useMemo(() => {
    const items: OverflowMenuItem[] = [
      {
        id: 'csv',
        label: 'ייצוא CSV',
        icon: Download,
        disabled: busy,
        onClick: () => void exportCsv(),
      },
      {
        id: 'print',
        label: 'הדפסה / PDF לתלייה',
        icon: Printer,
        disabled: busy,
        onClick: () => window.print(),
      },
      {
        id: 'versions',
        label: `גרסאות (${versions.length})`,
        icon: History,
        disabled: busy,
        onClick: () => {
          setShowVersions(true)
          void reloadVersions()
        },
      },
      {
        id: 'periods',
        label: 'כל התקופות',
        icon: Calendar,
        onClick: () => navigate('/roster/periods'),
      },
      {
        id: 'history',
        label: 'היסטוריה',
        icon: Layers,
        onClick: () => navigate('/roster/history'),
      },
      {
        id: 'settings',
        label: 'הגדרות סידור',
        icon: Settings,
        onClick: () => navigate('/roster/settings'),
      },
    ]
    if (!isPublished && !readOnly) {
      items.push({
        id: 'delete',
        label: 'מחיקת סידור',
        icon: Trash2,
        danger: true,
        disabled: busy,
        onClick: () => setConfirmDeleteOpen(true),
      })
    }
    return items
  }, [busy, isPublished, navigate, readOnly, reloadVersions, versions.length])

  // Visible dates (supports "הצג רק בעיות" filter)
  const visibleDates = useMemo(() => {
    if (!onlyIssues) return dates
    return dates.filter((date) => {
      const hasWarn = (report?.warnings || []).some((w) => w.date === date)
      if (hasWarn) return true
      return models.some((m) => {
        const { required } = requiredForCell(date, m.id)
        const count = (bySlot.get(`${date}::${m.id}`) || []).length
        return required > 0 && count < required
      })
    })
  }, [bySlot, dates, models, onlyIssues, report, requiredForCell])

  // Loading Skeleton
  if (loading && !period) {
    return (
      <div className="space-y-4 ui-page-enter">
        <div className="ui-card space-y-3 p-5">
          <div className="h-4 w-32 animate-pulse rounded bg-surface-2" />
          <div className="h-7 w-72 animate-pulse rounded bg-surface-2" />
          <div className="h-3 w-full max-w-md animate-pulse rounded bg-surface-2" />
        </div>
        <div className="ui-card grid grid-cols-4 gap-3 p-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-surface-2/70" />
          ))}
        </div>
      </div>
    )
  }

  if (!period) {
    return (
      <div className="ui-card p-6">
        <CompactEmpty
          icon={Calendar}
          title="התקופה לא נמצאה"
          hint="ייתכן שהסידור נמחק או שהקישור שגוי."
          action={
            <Link to="/roster/periods" className="ui-btn ui-btn-primary">
              חזרה לסידורים
            </Link>
          }
        />
      </div>
    )
  }

  const statusMeta = STATUS_META[period.status] || STATUS_META.draft
  const publishDisabledReason = readOnly
    ? 'סידור בארכיון (קריאה בלבד)'
    : isPublished
      ? 'הסידור כבר פורסם'
      : assignments.length === 0
        ? 'אין שיבוצים לפרסום — הריצו אלגוריתם תחילה'
        : undefined

  return (
    <div className="space-y-4 ui-page-enter">
      {/* Clean Print / PDF Wall-Schedule Table (names only, no badges/icons/clutter) */}
      <div className="hidden print:block text-right">
        <div className="mb-4 border-b border-black/40 pb-2">
          <h1 className="text-xl font-bold text-black">
            סידור עבודה — {rosterDepartmentLabel(period.department)}
          </h1>
          <p className="mt-0.5 text-sm text-black/80">
            {formatHebrewDateRange(period.fromDate, period.toDate)}
          </p>
        </div>
        <table className="w-full border-collapse text-right text-xs text-black">
          <thead>
            <tr>
              <th className="border border-black/40 bg-black/5 px-2.5 py-2 font-bold">
                יום ותאריך
              </th>
              {models.map((model) => {
                const timeRange = formatMinutesRange(
                  model.startMinutes,
                  model.endMinutes,
                )
                return (
                  <th
                    key={model.id}
                    className="border border-black/40 bg-black/5 px-2.5 py-2 font-bold"
                  >
                    <div>{model.name}</div>
                    {timeRange ? (
                      <div className="text-[10px] font-normal text-black/70">
                        <Ltr>{timeRange}</Ltr>
                      </div>
                    ) : null}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {dates.map((date) => {
              const { dayLabel, shortDate } = formatDayHeader(date)
              return (
                <tr key={date} className="align-top">
                  <td className="whitespace-nowrap border border-black/40 px-2.5 py-2 font-bold">
                    {dayLabel} {shortDate}
                  </td>
                  {models.map((model) => {
                    const rows = bySlot.get(`${date}::${model.id}`) || []
                    return (
                      <td
                        key={model.id}
                        className="border border-black/40 px-2.5 py-2 leading-relaxed"
                      >
                        {rows.length > 0 ? (
                          <ul className="space-y-0.5">
                            {rows.map((row) => (
                              <li key={row.id} className="list-none">
                                {resolveWorker(row).fullName}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* 1) PAGE HEADER + 2) ACTION BAR */}
      <header className="ui-card p-4 sm:p-5 print:hidden">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Link
              to="/roster/periods"
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft transition hover:text-ink"
            >
              <ArrowRight className="size-3.5" aria-hidden />
              חזרה לסידורים
            </Link>

            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink sm:text-2xl">
                {rosterDepartmentLabel(period.department)} ·{' '}
                {formatHebrewDateRange(period.fromDate, period.toDate)}
              </h1>
              <Badge tone={statusMeta.tone} icon={statusMeta.icon}>
                {statusMeta.label}
              </Badge>
              {saveState === 'saving' ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-ink-soft">
                  <Loader2 className="size-3 animate-spin" aria-hidden />
                  שומר…
                </span>
              ) : saveState === 'saved' ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-ok">
                  <CheckCircle2 className="size-3" aria-hidden />
                  נשמר לפני רגע
                </span>
              ) : null}
            </div>
          </div>

          {/* Grouped Action Bar */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Undo / Redo */}
            {!readOnly ? (
              <div className="flex items-center rounded-xl border border-line/70 bg-surface p-0.5">
                <button
                  type="button"
                  title="ביטול פעולה (Ctrl+Z)"
                  aria-label="ביטול פעולה"
                  disabled={undoStack.length === 0 || busy}
                  onClick={() => void handleUndo()}
                  className="inline-flex size-8 items-center justify-center rounded-lg text-ink-soft transition hover:bg-card hover:text-ink disabled:opacity-35"
                >
                  <Undo2 className="size-4" aria-hidden />
                </button>
                <button
                  type="button"
                  title="שחזור פעולה (Ctrl+Shift+Z)"
                  aria-label="שחזור פעולה"
                  disabled={redoStack.length === 0 || busy}
                  onClick={() => void handleRedo()}
                  className="inline-flex size-8 items-center justify-center rounded-lg text-ink-soft transition hover:bg-card hover:text-ink disabled:opacity-35"
                >
                  <Redo2 className="size-4" aria-hidden />
                </button>
              </div>
            ) : null}

            {/* Primary CTA: Run Algorithm */}
            <button
              type="button"
              title="הרץ אלגוריתם שיבוץ אוטומטי (קיצור: R)"
              className="ui-btn ui-btn-primary gap-1.5"
              disabled={busy || readOnly || isPublished}
              onClick={() => void generate()}
            >
              {runningAlgo ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  מריץ אלגוריתם…
                </>
              ) : (
                <>
                  <Sparkles className="size-4" aria-hidden />
                  הרץ אלגוריתם
                </>
              )}
            </button>

            {/* Secondary CTA: Publish */}
            <button
              type="button"
              title={publishDisabledReason || 'פרסם סידור לצוות (קיצור: P)'}
              className="ui-btn ui-btn-ghost gap-1.5"
              disabled={busy || Boolean(publishDisabledReason)}
              onClick={() => setConfirmPublishOpen(true)}
            >
              <Send className="size-4" aria-hidden />
              פרסום
            </button>

            {/* Overflow Menu ⋯ */}
            <OverflowMenu items={overflowItems} ariaLabel="פעולות נוספות לסידור" />
          </div>
        </div>

        {/* 3) COVERAGE SUMMARY BAR */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-line/60 pt-4">
          <div className="flex min-w-[240px] flex-1 items-center gap-4">
            <div className="shrink-0">
              <span className="font-display text-2xl font-extrabold tabular-nums text-ink">
                {coverageSummary.pct}%
              </span>
              <span className="block text-[11px] text-ink-soft">כיסוי סידור</span>
            </div>

            <div className="min-w-0 flex-1 max-w-md">
              <div className="mb-1 flex items-center justify-between text-[11px] tabular-nums text-ink-soft">
                <span>
                  <strong className="text-ink">{coverageSummary.filled}</strong>
                  {coverageSummary.target > 0 ? ` / ${coverageSummary.target}` : ''} משבצות
                </span>
                {coverageSummary.minMarkerPct !== null ? (
                  <span>מינ׳ {coverageSummary.required}</span>
                ) : null}
              </div>
              <div className="relative h-2 overflow-hidden rounded-full bg-surface-2">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    coverageSummary.pct >= 95
                      ? 'bg-ok'
                      : coverageSummary.pct >= 75
                        ? 'bg-warn'
                        : 'bg-hard'
                  }`}
                  style={{ width: `${Math.min(100, coverageSummary.pct)}%` }}
                />
                {coverageSummary.minMarkerPct !== null ? (
                  <div
                    title={`סף מינימום: ${coverageSummary.required}`}
                    className="absolute inset-y-0 w-0.5 bg-ink/50"
                    style={{ insetInlineStart: `${coverageSummary.minMarkerPct}%` }}
                  />
                ) : null}
              </div>
            </div>
          </div>

          {/* Interactive Stat Chips */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowWarnings(true)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                coverageSummary.warningsCount > 0
                  ? 'border-warn/40 bg-warn/10 text-warn hover:bg-warn/15'
                  : 'border-line/70 bg-surface text-ink-soft hover:text-ink'
              }`}
            >
              <AlertTriangle className="size-3.5" aria-hidden />
              <span className="tabular-nums">{coverageSummary.warningsCount}</span> אזהרות
            </button>

            <button
              type="button"
              onClick={() => setOnlyIssues((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                coverageSummary.missingTotal > 0
                  ? 'border-hard/35 bg-hard/10 text-hard hover:bg-hard/15'
                  : 'border-ok/30 bg-ok/10 text-ok'
              }`}
            >
              <span className="tabular-nums">{coverageSummary.missingTotal}</span> חוסרים
            </button>

            <button
              type="button"
              onClick={() => setShowAlgoInfo((v) => !v)}
              aria-expanded={showAlgoInfo}
              title="איך האלגוריתם עובד"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                showAlgoInfo
                  ? 'border-brand/40 bg-brand/10 text-brand'
                  : 'border-line/70 bg-surface text-ink-soft hover:text-ink'
              }`}
            >
              <Info className="size-3.5" aria-hidden />
              איך זה עובד
            </button>
          </div>
        </div>

        {/* Collapsible algorithm info */}
        {showAlgoInfo ? (
          <div className="mt-3 rounded-xl border border-line/70 bg-surface p-3 text-xs leading-relaxed text-ink-soft">
            האלגוריתם ממלא תחילה משמרות מיוחדות, שואף ליעד המועדף בכל משבצת, מפזר ימי חופש על
            פני 7 ימי השבוע ואוכף מנוחה דו-כיוונית (8 שעות) והסמכות. ניתן לגרור עובדים מהמאגר או
            בין משבצות, לנעול שיבוץ בודד או משמרת שלמה, ולערוך שעות פרטניות בלחיצה.
          </div>
        ) : null}
      </header>

      {/* Optimistic Undo Toast */}
      {undoToast ? (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-line bg-card px-4 py-2 text-xs font-medium text-ink shadow-lg print:hidden"
        >
          <span>{undoToast.label}</span>
          <button
            type="button"
            onClick={() => void handleUndo()}
            className="font-bold text-brand underline-offset-2 hover:underline"
          >
            ביטול
          </button>
          <button
            type="button"
            aria-label="סגירה"
            onClick={() => setUndoToast(null)}
            className="text-ink-soft hover:text-ink"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      ) : null}

      {/* View Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            ariaLabel="תצוגת לוח"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'day', label: 'לפי יום' },
              { value: 'worker', label: 'לפי עובד' },
            ]}
          />
          <SegmentedControl
            ariaLabel="צפיפות תצוגה"
            value={density}
            onChange={setDensity}
            options={[
              { value: 'comfortable', label: 'נוח' },
              { value: 'compact', label: 'קומפקטי' },
            ]}
          />
          <button
            type="button"
            onClick={() => setOnlyIssues((v) => !v)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
              onlyIssues
                ? 'border-hard/40 bg-hard/10 text-hard'
                : 'border-line/70 bg-card text-ink-soft hover:text-ink'
            }`}
          >
            <Filter className="size-3.5" aria-hidden />
            הצג רק בעיות
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFitMode((m) => (m === 'fit' ? 'wide' : 'fit'))}
            title={fitMode === 'fit' ? 'תצוגה רחבה' : 'התאם לרוחב המסך'}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line/70 bg-card px-3 text-xs font-medium text-ink-soft transition hover:text-ink"
          >
            {fitMode === 'fit' ? (
              <>
                <Maximize2 className="size-3.5" aria-hidden />
                רחב
              </>
            ) : (
              <>
                <Minimize2 className="size-3.5" aria-hidden />
                התאם למסך
              </>
            )}
          </button>

          {!readOnly ? (
            <button
              type="button"
              onClick={() => setPoolOpen((v) => !v)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                poolOpen
                  ? 'border-brand/40 bg-brand/10 text-brand'
                  : 'border-line/70 bg-card text-ink-soft hover:text-ink'
              }`}
            >
              <Users className="size-3.5" aria-hidden />
              מאגר עובדים ({activeWorkers.length})
              {poolOpen ? (
                <ChevronRight className="size-3.5" aria-hidden />
              ) : (
                <ChevronLeft className="size-3.5" aria-hidden />
              )}
            </button>
          ) : null}
        </div>
      </div>

      {/* Main Split: Sticky Worker Pool (right in RTL) + Board Grid */}
      <div
        className={`grid items-start gap-4 print:hidden ${
          !readOnly && poolOpen
            ? 'lg:grid-cols-[270px_minmax(0,1fr)]'
            : 'grid-cols-1'
        }`}
      >
        {/* 4) STICKY COLLAPSIBLE WORKER POOL */}
        {!readOnly && poolOpen ? (
          <aside className="ui-card flex max-h-[calc(100dvh-120px)] flex-col gap-3 p-3.5 lg:sticky lg:top-20 print:hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Users className="size-4 text-brand" aria-hidden />
                <h2 className="font-display text-sm font-bold text-ink">
                  מאגר עובדים לגרירה
                </h2>
              </div>
              <span className="tabular-nums text-[11px] font-semibold text-ink-soft">
                {filteredPool.length}/{activeWorkers.length}
              </span>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-soft"
                aria-hidden
              />
              <input
                type="search"
                value={poolSearch}
                onChange={(e) => setPoolSearch(e.target.value)}
                placeholder="חיפוש עובד…"
                className="ui-field h-8 w-full ps-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'הכל' },
                  { id: 'lowLoad', label: 'פחות עומס' },
                  { id: 'unassigned', label: 'לא שובץ' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setPoolFilter(f.id)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                    poolFilter === f.id
                      ? 'bg-brand text-white'
                      : 'bg-surface text-ink-soft hover:text-ink'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              {allCerts.length > 0 ? (
                <select
                  aria-label="סינון לפי הסמכה"
                  value={poolCert}
                  onChange={(e) => setPoolCert(e.target.value)}
                  className="ui-field h-6 rounded-full px-2 py-0 text-[11px]"
                >
                  <option value="">כל ההסמכות</option>
                  {allCerts.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto pe-0.5">
              {filteredPool.length === 0 ? (
                <p className="py-4 text-center text-xs text-ink-soft">
                  לא נמצאו עובדים תואמים
                </p>
              ) : (
                filteredPool.map(({ worker, load, busyOnHover }) => {
                  const pct = Math.min(100, Math.round((load / 5) * 100))
                  return (
                    <div
                      key={worker.id}
                      draggable
                      title={`${worker.fullName} · ${load}/5 משמרות${busyOnHover ? ' · משובץ ביום זה' : ''}`}
                      onDragStart={() =>
                        setDragPayload({
                          kind: 'pool',
                          workerId: worker.id,
                          workerName: worker.fullName,
                        })
                      }
                      onDragEnd={() => {
                        setDragPayload(null)
                        setHoveredCell(null)
                      }}
                      className="flex h-9 cursor-grab items-center gap-2 rounded-[10px] border border-line/70 bg-surface px-2 transition hover:border-brand/45 hover:bg-card active:cursor-grabbing"
                    >
                      <AvatarInitials name={worker.fullName} size="xs" />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink">
                        {worker.fullName}
                      </span>
                      {busyOnHover ? (
                        <span
                          title="כבר משובץ ביום המרחף"
                          className="size-2 shrink-0 rounded-full bg-warn"
                        />
                      ) : null}
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="tabular-nums text-[10px] font-semibold text-ink-soft">
                          {load}/5
                        </span>
                        <div className="h-1 w-8 overflow-hidden rounded-full bg-surface-2">
                          <div
                            className={`h-full rounded-full ${
                              load >= 5 ? 'bg-warn' : 'bg-brand'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </aside>
        ) : null}

        {/* 5) THE BOARD GRID */}
        <div className="min-w-0">
          {assignments.length === 0 && !loading ? (
            <div className="ui-card p-8">
              <CompactEmpty
                icon={Sparkles}
                title="הלוח ריק עדיין"
                hint="הריצו את אלגוריתם השיבוץ האוטומטי כדי למלא את התקופה, או גררו עובדים ידנית מהמאגר."
                action={
                  !readOnly && !isPublished ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-primary gap-1.5"
                      disabled={busy}
                      onClick={() => void generate()}
                    >
                      <Sparkles className="size-4" aria-hidden />
                      הרץ אלגוריתם
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : viewMode === 'day' ? (
            /* DAY × SHIFT MATRIX */
            <div className="overflow-x-auto rounded-2xl border border-line/80 bg-card shadow-sm print:border-0 print:shadow-none">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line/80 bg-surface text-right">
                    <th className="sticky start-0 top-0 z-20 min-w-[132px] border-e border-line/70 bg-surface px-3 py-3 text-xs font-bold text-ink">
                      יום וכיסוי
                    </th>
                    {models.map((model) => {
                      const timeRange = formatMinutesRange(
                        model.startMinutes,
                        model.endMinutes,
                      )
                      return (
                        <th
                          key={model.id}
                          className={`sticky top-0 z-10 border-e border-line/50 bg-surface px-3 py-2.5 text-right last:border-e-0 ${
                            fitMode === 'wide' ? 'min-w-[230px]' : 'min-w-[175px]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-display text-xs font-bold text-ink">
                              {model.name}
                            </span>
                            {model.isSpecial ? (
                              <span
                                title="משמרת מיוחדת / חופפת"
                                className="inline-flex items-center gap-0.5 rounded-md bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand"
                              >
                                <Sparkles className="size-2.5" aria-hidden />
                                מיוחדת
                              </span>
                            ) : null}
                          </div>
                          {timeRange ? (
                            <div className="mt-0.5 flex items-center gap-1 tabular-nums text-[11px] font-normal text-ink-soft">
                              <Clock className="size-3" aria-hidden />
                              <Ltr>{timeRange}</Ltr>
                            </div>
                          ) : null}
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visibleDates.length === 0 ? (
                    <tr>
                      <td
                        colSpan={models.length + 1}
                        className="p-8 text-center text-sm text-ink-soft"
                      >
                        אין ימים עם בעיות או חוסרים בסידור זה.
                      </td>
                    </tr>
                  ) : (
                    visibleDates.map((date) => {
                      const { dayLabel, shortDate } = formatDayHeader(date)
                      const isToday = date === today
                      let dayAssigned = 0
                      for (const m of models) {
                        dayAssigned += (bySlot.get(`${date}::${m.id}`) || []).length
                      }
                      const dayMissing = (report?.warnings || [])
                        .filter((u) => u.date === date && (u.missing || 0) > 0)
                        .reduce((sum, u) => sum + (u.missing || 0), 0)

                      return (
                        <tr
                          key={date}
                          className="border-b border-line/70 align-top last:border-b-0"
                        >
                          {/* Sticky Day Column */}
                          <td
                            className={`sticky start-0 z-10 border-e border-line/70 px-3 py-3 ${
                              isToday
                                ? 'bg-[color-mix(in_srgb,var(--color-brand)_8%,var(--color-card))]'
                                : 'bg-card'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              {isToday ? (
                                <span
                                  title="היום"
                                  className="size-2 rounded-full bg-brand"
                                />
                              ) : null}
                              <span className="font-display text-xs font-bold text-ink">
                                {dayLabel}
                              </span>
                              <span className="tabular-nums text-xs text-ink-soft">
                                {shortDate}
                              </span>
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-1 print:hidden">
                              <span className="rounded-md bg-surface px-1.5 py-0.5 tabular-nums text-[10px] font-semibold text-ink-soft">
                                {dayAssigned} משובצים
                              </span>
                              {dayMissing > 0 ? (
                                <span className="rounded-md bg-hard/15 px-1.5 py-0.5 tabular-nums text-[10px] font-bold text-hard">
                                  {dayMissing} חסרים
                                </span>
                              ) : dayAssigned > 0 ? (
                                <span className="rounded-md bg-ok/15 px-1.5 py-0.5 text-[10px] font-semibold text-ok">
                                  מלא
                                </span>
                              ) : null}
                            </div>
                          </td>

                          {/* Shift Cells */}
                          {models.map((model) => {
                            const cellKey = `${date}::${model.id}`
                            const rows = bySlot.get(cellKey) || []
                            const slotLocked =
                              rows.length > 0 && rows.every((row) => row.locked)
                            const { required, target } = requiredForCell(date, model.id)
                            const cellWarns = warningsByCell.get(cellKey) || []
                            const warnMissing = cellWarns.reduce(
                              (sum, w) => sum + (w.missing || 0),
                              0,
                            )
                            // Include overlapping special-shift coverage numerically inside regular shift count.
                            let specialExtra = 0
                            if (!model.isSpecial) {
                              const mStart = model.startMinutes
                              const mEnd =
                                model.endMinutes <= mStart
                                  ? model.endMinutes + 1440
                                  : model.endMinutes
                              const mDur = Math.max(1, mEnd - mStart)
                              let coveredMins = 0
                              for (const sm of models) {
                                if (!sm.isSpecial) continue
                                const sStart = sm.startMinutes
                                const sEnd =
                                  sm.endMinutes <= sStart
                                    ? sm.endMinutes + 1440
                                    : sm.endMinutes
                                const overlap =
                                  Math.min(mEnd, sEnd) - Math.max(mStart, sStart)
                                if (overlap <= 0) continue
                                const spCount = (bySlot.get(`${date}::${sm.id}`) || []).length
                                coveredMins += overlap * spCount
                              }
                              specialExtra = Math.floor(coveredMins / mDur)
                            }
                            const effectiveCount = rows.length + specialExtra
                            const effectiveReq = Math.max(
                              required,
                              effectiveCount + warnMissing,
                            )
                            const missingCount = Math.max(0, effectiveReq - effectiveCount)
                            const ratio =
                              effectiveReq > 0
                                ? Math.min(
                                    100,
                                    Math.round((effectiveCount / effectiveReq) * 100),
                                  )
                                : effectiveCount > 0
                                  ? 100
                                  : 0
                            const toneBar =
                              missingCount > 0
                                ? 'bg-hard'
                                : target > required && effectiveCount < target
                                  ? 'bg-warn'
                                  : effectiveCount > 0
                                    ? 'bg-ok'
                                    : 'bg-line'
                            const dropCheck = dragDropCheck(
                              dragPayload,
                              date,
                              model.id,
                              slotLocked,
                            )
                            const isHovered = hoveredCell === cellKey
                            const isHighlighted = highlightedCell === cellKey

                            return (
                              <td
                                key={model.id}
                                data-cell-key={cellKey}
                                title={
                                  dragPayload && !dropCheck.valid
                                    ? dropCheck.reason
                                    : undefined
                                }
                                className={`group/cell border-e border-line/50 last:border-e-0 transition-colors duration-150 ${
                                  compact ? 'p-1.5' : 'p-2.5'
                                } ${
                                  isHighlighted
                                    ? 'bg-warn/20 ring-2 ring-inset ring-warn'
                                    : dragPayload
                                      ? dropCheck.valid
                                        ? isHovered
                                          ? 'bg-ok/15 ring-2 ring-inset ring-ok/60'
                                          : 'bg-ok/[0.04]'
                                        : isHovered
                                          ? 'bg-hard/15 ring-2 ring-inset ring-hard/60'
                                          : 'bg-hard/[0.03]'
                                      : slotLocked
                                        ? 'bg-[color-mix(in_srgb,var(--color-brand)_4%,transparent)]'
                                        : ''
                                }`}
                                onDragOver={(e) => {
                                  setHoveredCell(cellKey)
                                  if (!dropCheck.valid) return
                                  e.preventDefault()
                                }}
                                onDragLeave={() => {
                                  if (hoveredCell === cellKey) setHoveredCell(null)
                                }}
                                onDrop={(e) => {
                                  e.preventDefault()
                                  setHoveredCell(null)
                                  if (!dragPayload || !dropCheck.valid) {
                                    if (dropCheck.reason) notify.error(dropCheck.reason)
                                    setDragPayload(null)
                                    return
                                  }
                                  const payload = dragPayload
                                  setDragPayload(null)
                                  void placeWorkerOnSlot(
                                    payload.workerId,
                                    date,
                                    model.id,
                                    payload.kind === 'assignment'
                                      ? payload.assignmentId
                                      : undefined,
                                  )
                                }}
                              >
                                {/* Cell Header: 7/10 + mini progress bar + cell lock & warning */}
                                {effectiveReq > 0 || rows.length > 0 || cellWarns.length > 0 ? (
                                  <div className="mb-1.5 flex items-center justify-between gap-1.5 print:hidden">
                                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                      <span
                                        title={
                                          specialExtra > 0
                                            ? `${rows.length} רגילות + ${specialExtra} מהשלמות מיוחדות`
                                            : undefined
                                        }
                                        className={`tabular-nums text-[11px] font-bold ${
                                          missingCount > 0
                                            ? 'text-hard'
                                            : effectiveCount > 0
                                              ? 'text-ink-soft'
                                              : 'text-ink-soft/60'
                                        }`}
                                      >
                                        {effectiveReq > 0
                                          ? `${effectiveCount}/${effectiveReq}`
                                          : `${effectiveCount}`}
                                      </span>
                                      {effectiveReq > 0 ? (
                                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-2">
                                          <div
                                            className={`h-full rounded-full transition-all duration-200 ${toneBar}`}
                                            style={{ width: `${ratio}%` }}
                                          />
                                        </div>
                                      ) : null}
                                    </div>

                                    <div className="flex shrink-0 items-center gap-0.5">
                                      {cellWarns.length > 0 ? (
                                        <span
                                          title={cellWarns
                                            .map((w) =>
                                              w.missing
                                                ? `חסרים ${w.missing} עובדים`
                                                : w.type || 'אזהרת כיסוי',
                                            )
                                            .join(' · ')}
                                          className="inline-flex size-5 items-center justify-center rounded text-warn"
                                        >
                                          <AlertTriangle className="size-3.5" aria-hidden />
                                        </span>
                                      ) : null}
                                      {!readOnly && rows.length > 0 ? (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          title={
                                            slotLocked
                                              ? 'שחרור נעילת משמרת'
                                              : 'נעילת כל המשמרת'
                                          }
                                          aria-label={
                                            slotLocked
                                              ? 'שחרור נעילת משמרת'
                                              : 'נעילת כל המשמרת'
                                          }
                                          onClick={() => void toggleSlotLock(date, model.id)}
                                          className={`inline-flex size-5 items-center justify-center rounded transition ${
                                            slotLocked
                                              ? 'text-brand'
                                              : 'text-ink-soft/50 opacity-0 hover:bg-surface hover:text-ink group-hover/cell:opacity-100'
                                          }`}
                                        >
                                          {slotLocked ? (
                                            <LockOpen className="size-3" aria-hidden />
                                          ) : (
                                            <Lock className="size-3" aria-hidden />
                                          )}
                                        </button>
                                      ) : null}
                                    </div>
                                  </div>
                                ) : null}

                                {/* Assignment Cards */}
                                <ul className={`flex flex-col ${compact ? 'gap-1' : 'gap-1.5'}`}>
                                  {rows.map((row) => {
                                    const worker = resolveWorker(row)
                                    const chipLocked = Boolean(slotLocked || row.locked)
                                    const specialBadge =
                                      row.overrideStartTime && row.overrideEndTime
                                        ? `${row.overrideStartTime}–${row.overrideEndTime}`
                                        : row.overrideEndTime
                                          ? `עד ${row.overrideEndTime}`
                                          : row.overrideStartTime
                                            ? `מ-${row.overrideStartTime}`
                                            : row.source === 'manual' && !row.locked
                                              ? 'ידני'
                                              : undefined

                                    return (
                                      <li key={row.id} className="min-w-0 list-none">
                                        <AssignmentChip
                                          displayName={worker.fullName}
                                          unresolved={worker.unresolved}
                                          debugId={worker.rawId}
                                          compact={compact}
                                          specialBadge={specialBadge}
                                          locked={chipLocked}
                                          disabled={readOnly || busy}
                                          draggable={!readOnly && !slotLocked && !row.locked}
                                          onOpenProfile={() =>
                                            navigate(`/roster/workers/${row.workerId}`)
                                          }
                                          onDragStart={() => {
                                            if (readOnly || slotLocked || row.locked) return
                                            setDragPayload({
                                              kind: 'assignment',
                                              assignmentId: row.id,
                                              workerId: row.workerId,
                                              workerName: worker.fullName,
                                            })
                                          }}
                                          onDragEnd={() => {
                                            setDragPayload(null)
                                            setHoveredCell(null)
                                          }}
                                          onEdit={() => startEdit(row)}
                                          onToggleLock={() => void toggleAssignmentLock(row)}
                                          onDelete={() => void removeAssignment(row)}
                                        />
                                      </li>
                                    )
                                  })}
                                </ul>

                                {!readOnly && !slotLocked ? (
                                  <div className="print:hidden">
                                    <EmptyAddSlot
                                      disabled={busy}
                                      compact={compact}
                                      missingCount={missingCount}
                                      onClick={() => startAdd(date, model.id)}
                                    />
                                  </div>
                                ) : rows.length === 0 ? (
                                  <span className="text-[11px] text-ink-soft/60">—</span>
                                ) : null}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            /* WORKER × DAY MATRIX */
            <div className="overflow-x-auto rounded-2xl border border-line/80 bg-card shadow-sm">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line/80 bg-surface text-right">
                    <th className="sticky start-0 top-0 z-20 min-w-[180px] border-e border-line/70 bg-surface px-3 py-3 text-xs font-bold text-ink">
                      עובד ועומס
                    </th>
                    {dates.map((date) => {
                      const { dayLabel, shortDate } = formatDayHeader(date)
                      const isToday = date === today
                      return (
                        <th
                          key={date}
                          className={`sticky top-0 z-10 min-w-[125px] border-e border-line/50 px-2.5 py-2.5 text-center text-xs font-bold last:border-e-0 ${
                            isToday
                              ? 'bg-[color-mix(in_srgb,var(--color-brand)_10%,var(--color-surface))] text-brand'
                              : 'bg-surface text-ink'
                          }`}
                        >
                          <div>{dayLabel}</div>
                          <div className="tabular-nums text-[11px] font-normal text-ink-soft">
                            {shortDate}
                          </div>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {activeWorkers.map((worker) => {
                    const load = loadByWorker.get(worker.id) || 0
                    return (
                      <tr
                        key={worker.id}
                        className="border-b border-line/60 last:border-b-0 hover:bg-surface/40"
                      >
                        <td className="sticky start-0 z-10 border-e border-line/70 bg-card px-3 py-2">
                          <div className="flex items-center gap-2">
                            <AvatarInitials name={worker.fullName} size="xs" />
                            <div className="min-w-0 flex-1">
                              <Link
                                to={`/roster/workers/${worker.id}`}
                                className="block truncate text-xs font-semibold text-ink hover:text-brand"
                              >
                                {worker.fullName}
                              </Link>
                              <span className="tabular-nums text-[10px] text-ink-soft">
                                {load} משמרות
                              </span>
                            </div>
                          </div>
                        </td>
                        {dates.map((date) => {
                          const dayRows = assignments.filter(
                            (a) => a.date === date && a.workerId === worker.id,
                          )
                          return (
                            <td
                              key={date}
                              className="border-e border-line/40 p-1.5 text-center last:border-e-0"
                            >
                              {dayRows.length > 0 ? (
                                <div className="flex flex-col gap-1">
                                  {dayRows.map((row) => {
                                    const m = models.find((x) => x.id === row.shiftModelId)
                                    return (
                                      <button
                                        key={row.id}
                                        type="button"
                                        disabled={readOnly}
                                        onClick={() => startEdit(row)}
                                        className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                                          row.locked
                                            ? 'border-brand/40 bg-brand/10 text-brand'
                                            : 'border-line/70 bg-surface text-ink hover:border-brand/40'
                                        }`}
                                      >
                                        {m?.name || row.shiftModelId}
                                      </button>
                                    )
                                  })}
                                </div>
                              ) : (
                                <span className="text-[11px] text-ink-soft/40">—</span>
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Quick-Assign Modal */}
      <ModalDialog
        open={Boolean(adding)}
        onClose={() => setAdding(null)}
        title={
          adding
            ? `הוספת עובד · ${formatDayHeader(adding.date).dayLabel} ${formatDayHeader(adding.date).shortDate} · ${
                models.find((m) => m.id === adding.shiftModelId)?.name || adding.shiftModelId
              }`
            : ''
        }
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-soft"
              aria-hidden
            />
            <input
              type="search"
              autoFocus
              value={addSearch}
              onChange={(e) => setAddSearch(e.target.value)}
              placeholder="חפש עובד פנוי…"
              className="ui-field w-full ps-9"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ink-soft">
            <input
              type="checkbox"
              checked={borrowMode}
              onChange={(e) => {
                const next = e.target.checked
                setBorrowMode(next)
                if (next && borrowedWorkers.length === 0) {
                  void fetchRosterPoolWorkersRemote(undefined)
                    .then((res) => setBorrowedWorkers(res.items || []))
                    .catch(() => undefined)
                }
              }}
            />
            <span>השאלה זמנית ממחלקה אחרת (הצג עובדים מכל המחלקות)</span>
          </label>

          <div className="max-h-72 space-y-1.5 overflow-y-auto pe-1">
            {eligibleForAdd.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-soft">
                אין עובדים פנויים מתאימים ליום זה.
              </p>
            ) : (
              eligibleForAdd.map(({ worker, load }) => (
                <button
                  key={worker.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void quickAssignWorker(worker.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface px-3 py-2 text-right transition hover:border-brand/50 hover:bg-card"
                >
                  <div className="flex items-center gap-2.5">
                    <AvatarInitials name={worker.fullName} size="sm" />
                    <div>
                      <span className="block text-sm font-semibold text-ink">
                        {worker.fullName}
                      </span>
                      {borrowMode &&
                      worker.department &&
                      worker.department !== period.department ? (
                        <span className="text-[11px] text-brand">
                          השאלה מ־{rosterDepartmentLabel(worker.department)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className="rounded-full bg-card px-2.5 py-0.5 tabular-nums text-xs font-semibold text-ink-soft ring-1 ring-line/60">
                    {load} משמרות
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </ModalDialog>

      {/* Edit Assignment Modal */}
      <ModalDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="עריכת שיבוץ ושעות"
        maxWidthClass="max-w-lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={busy}
              onClick={() => setEditing(null)}
            >
              ביטול
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={busy}
              onClick={() => void saveEdit()}
            >
              שמירה
            </button>
          </div>
        }
      >
        {editing ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <FieldLabel htmlFor="edit-worker">עובד</FieldLabel>
              <select
                id="edit-worker"
                className="ui-field w-full"
                value={editing.workerId}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, workerId: e.target.value } : prev,
                  )
                }
              >
                {activeWorkers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="edit-date">תאריך</FieldLabel>
              <select
                id="edit-date"
                className="ui-field w-full"
                value={editing.date}
                onChange={(e) =>
                  setEditing((prev) => (prev ? { ...prev, date: e.target.value } : prev))
                }
              >
                {dates.map((d) => (
                  <option key={d} value={d}>
                    {formatDayHeader(d).dayLabel} {formatDayHeader(d).shortDate} ({d})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="edit-shift">משמרת</FieldLabel>
              <select
                id="edit-shift"
                className="ui-field w-full"
                value={editing.shiftModelId}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, shiftModelId: e.target.value } : prev,
                  )
                }
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="edit-override-start">התחלה מותאמת (אופציונלי)</FieldLabel>
              <input
                id="edit-override-start"
                type="time"
                className="ui-field w-full"
                value={editing.overrideStartTime ?? ''}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, overrideStartTime: e.target.value } : prev,
                  )
                }
              />
            </div>
            <div>
              <FieldLabel htmlFor="edit-override-end">סיום / הארכה (אופציונלי)</FieldLabel>
              <input
                id="edit-override-end"
                type="time"
                className="ui-field w-full"
                value={editing.overrideEndTime ?? ''}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, overrideEndTime: e.target.value } : prev,
                  )
                }
              />
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Warnings & Recommendations Modal with Deep-Links + 1-Click Assign */}
      <ModalDialog
        open={showWarnings}
        onClose={() => setShowWarnings(false)}
        title={`אזהרות, חוסרים והמלצות (${coverageSummary.warningsCount})`}
        maxWidthClass="max-w-xl"
      >
        {(report?.warnings || []).length === 0 ? (
          <CompactEmpty
            icon={CheckCircle2}
            title="אין אזהרות בסידור"
            hint="כל התקנים והכללים עומדים ביעד."
          />
        ) : (
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pe-1">
            <ul className="space-y-2">
              {(report?.warnings || []).map((w, idx) => {
                const mName =
                  models.find((m) => m.id === w.shiftModelId)?.name || w.shiftModelId || ''
                const dInfo = w.date ? formatDayHeader(w.date) : null
                return (
                  <li
                    key={`${w.date}-${w.shiftModelId}-${idx}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-warn/30 bg-warn/[0.05] px-3 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-bold text-ink">
                        {dInfo ? `${dInfo.dayLabel} ${dInfo.shortDate}` : 'כללי'}
                        {mName ? ` · ${mName}` : ''}
                      </p>
                      <p className="mt-0.5 text-ink-soft">
                        {w.missing ? `חסרים ${w.missing} עובדים` : w.type || 'אזהרת כיסוי'}
                      </p>
                    </div>
                    {w.date ? (
                      <button
                        type="button"
                        onClick={() => jumpToCell(w.date, w.shiftModelId)}
                        className="ui-btn ui-btn-sm ui-btn-ghost shrink-0"
                      >
                        הצג משבצת
                      </button>
                    ) : null}
                  </li>
                )
              })}
            </ul>

            {/* Extra 6th-shift manual candidates */}
            {(report?.recommendations?.extraShiftCandidates?.length || 0) > 0 ? (
              <div className="space-y-2 border-t border-line/70 pt-3">
                <h4 className="font-display text-xs font-bold text-ink">
                  המלצה: עובדים שזמינים לאישור משמרת נוספת ידנית
                </h4>
                <ul className="space-y-1.5">
                  {report!.recommendations!.extraShiftCandidates!.map((cand) => {
                    const firstSlot = cand.slots[0]
                    const dInfo = firstSlot ? formatDayHeader(firstSlot.date) : null
                    const mName =
                      models.find((m) => m.id === firstSlot?.shiftModelId)?.name ||
                      firstSlot?.shiftModelId ||
                      ''
                    return (
                      <li
                        key={cand.workerId}
                        className="flex items-center justify-between gap-2 rounded-xl border border-line/70 bg-surface px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-ink">{cand.fullName}</span>
                          <span className="text-ink-soft">
                            {' '}
                            · {cand.currentShifts} משמרות · יכול לסגור {cand.slots.length} חוסרים
                            {dInfo ? ` (למשל ${dInfo.dayLabel} ${dInfo.shortDate} ${mName})` : ''}
                          </span>
                        </div>
                        {!readOnly && firstSlot ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setShowWarnings(false)
                              void placeWorkerOnSlot(
                                cand.workerId,
                                firstSlot.date,
                                firstSlot.shiftModelId,
                              )
                            }}
                            className="ui-btn ui-btn-sm ui-btn-primary shrink-0"
                          >
                            שבץ ידנית
                          </button>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}

            {/* Cross-department borrow suggestions */}
            {(report?.recommendations?.borrowSuggestions?.length || 0) > 0 ? (
              <div className="space-y-2 border-t border-line/70 pt-3">
                <h4 className="font-display text-xs font-bold text-ink">
                  המלצה: השאלת עובדים פנויים ממחלקות אחרות
                </h4>
                <ul className="space-y-1.5">
                  {report!.recommendations!.borrowSuggestions!.map((b, i) => {
                    const dInfo = formatDayHeader(b.date)
                    const mName =
                      models.find((m) => m.id === b.shiftModelId)?.name || b.shiftModelId
                    return (
                      <li
                        key={`${b.workerId}-${b.date}-${i}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-line/70 bg-surface px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-ink">{b.fullName}</span>
                          <span className="text-ink-soft">
                            {' '}
                            ({rosterDepartmentLabel(b.department)}) · {dInfo.dayLabel}{' '}
                            {dInfo.shortDate} · {mName}
                          </span>
                        </div>
                        {!readOnly ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setShowWarnings(false)
                              void placeWorkerOnSlot(b.workerId, b.date, b.shiftModelId)
                            }}
                            className="ui-btn ui-btn-sm ui-btn-ghost shrink-0"
                          >
                            השאל ושבץ
                          </button>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}

            {/* Top blocking availability constraints */}
            {(report?.recommendations?.topBlockingConstraints?.length || 0) > 0 ? (
              <div className="space-y-1.5 border-t border-line/70 pt-3">
                <h4 className="font-display text-xs font-bold text-ink">
                  חסימות זמינות שיצרו הכי הרבה חוסרים
                </h4>
                <ul className="space-y-1">
                  {report!.recommendations!.topBlockingConstraints!.map((bc, i) => {
                    const dInfo = formatDayHeader(bc.date)
                    const mName =
                      models.find((m) => m.id === bc.shiftModelId)?.name || bc.shiftModelId
                    return (
                      <li
                        key={`${bc.date}-${bc.shiftModelId}-${i}`}
                        className="flex items-center justify-between rounded-lg bg-surface px-3 py-1.5 text-xs text-ink-soft"
                      >
                        <span>
                          <strong className="text-ink">
                            {dInfo.dayLabel} {dInfo.shortDate} · {mName}
                          </strong>{' '}
                          — {bc.blockedWorkers} עובדים חסמו זמינות
                        </span>
                        <span className="font-semibold text-hard">
                          {bc.missing} חסרים
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </ModalDialog>

      {/* Versions Modal */}
      <ModalDialog
        open={showVersions}
        onClose={() => setShowVersions(false)}
        title="גרסאות שמורות"
        maxWidthClass="max-w-lg"
      >
        {versions.length === 0 ? (
          <p className="py-4 text-center text-sm text-ink-soft">
            אין גרסאות שמורות עדיין.
          </p>
        ) : (
          <ul className="max-h-96 space-y-2 overflow-y-auto pe-1">
            {versions.map((v) => (
              <li
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-surface px-3 py-2.5 text-xs"
              >
                <div>
                  <div className="font-bold text-ink">
                    {v.reason === 'generate'
                      ? 'הרצת אלגוריתם'
                      : v.reason === 'publish'
                        ? 'פרסום'
                        : v.reason === 'restore'
                          ? 'שחזור'
                          : 'עריכה ידנית'}
                    {' · '}
                    <span className="tabular-nums">{v.assignmentCount}</span> שיבוצים
                  </div>
                  <div className="mt-0.5 text-ink-soft">
                    {v.createdAt.replace('T', ' ').slice(0, 19)}
                    {v.createdBy ? ` · ${v.createdBy}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="ui-btn ui-btn-sm ui-btn-ghost"
                  disabled={busy || readOnly}
                  onClick={() => void restoreVersion(v.id)}
                >
                  שחזור
                </button>
              </li>
            ))}
          </ul>
        )}
      </ModalDialog>

      {/* Confirm Publish Modal */}
      <ModalDialog
        open={confirmPublishOpen}
        onClose={() => setConfirmPublishOpen(false)}
        title="פרסום הסידור לצוות"
        maxWidthClass="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              onClick={() => setConfirmPublishOpen(false)}
            >
              ביטול
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-primary gap-1.5"
              disabled={busy}
              onClick={() => void publish()}
            >
              <Send className="size-4" aria-hidden />
              אשר ופרסם
            </button>
          </div>
        }
      >
        <p className="text-sm text-ink-soft">
          לפרסם את הסידור של{' '}
          <strong className="text-ink">{rosterDepartmentLabel(period.department)}</strong> (
          {formatHebrewDateRange(period.fromDate, period.toDate)})? העובדים המשובצים יקבלו עדכון
          ויכולו לצפות במשמרות שלהם.
        </p>
      </ModalDialog>

      {/* Confirm Delete Modal */}
      <ModalDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title="מחיקת סידור"
        maxWidthClass="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              onClick={() => setConfirmDeleteOpen(false)}
            >
              ביטול
            </button>
            <button
              type="button"
              className="ui-btn bg-hard text-white hover:opacity-90"
              disabled={busy}
              onClick={() => void deleteUnlockedPeriod()}
            >
              מחק סידור
            </button>
          </div>
        }
      >
        <p className="text-sm text-ink-soft">
          הפעולה תמחק לצמיתות את טיוטת הסידור{' '}
          <strong className="text-ink">
            {rosterDepartmentLabel(period.department)} ·{' '}
            {formatHebrewDateRange(period.fromDate, period.toDate)}
          </strong>{' '}
          ואת כל <strong className="text-ink">{assignments.length}</strong> השיבוצים שבה. לא
          ניתן לבטל פעולה זו.
        </p>
      </ModalDialog>
    </div>
  )
}
