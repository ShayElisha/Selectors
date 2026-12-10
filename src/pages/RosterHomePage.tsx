import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Bus,
  CalendarDays,
  CalendarOff,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  ExternalLink,
  FileEdit,
  Globe,
  History,
  Loader2,
  Palmtree,
  Plus,
  Send,
  Shield,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import {
  deleteRosterPeriodRemote,
  downloadRosterPeriodCsvRemote,
  fetchRosterAuditRemote,
  fetchRosterAvailabilityRemote,
  fetchRosterPeriodRemote,
  fetchRosterPeriodsRemote,
  fetchRosterSwapsRemote,
  publishRosterPeriodRemote,
  saveRosterAssignmentsRemote,
  upsertRosterPeriodRemote,
  type RosterAuditEntry,
  type RosterAvailability,
  type RosterDepartment,
  type RosterPeriod,
  type RosterSwapRequest,
} from '../api'
import { useApp } from '../context/AppContext'
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  DateRangePicker,
  OverflowMenu,
  PageHeader,
  SegmentedControl,
  SkeletonList,
  formatHebrewDateRange,
  type Tone,
} from '../components/DesignSystem'
import { FieldLabel, Ltr } from '../components/ui'
import {
  enabledRosterDepartments,
  normalizeRosterDepartment,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

function todayISO() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function addDaysISO(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function rangesOverlap(aFrom: string, aTo: string, bFrom: string, bTo: string) {
  return aFrom <= bTo && bFrom <= aTo
}

function relativeTimeHe(iso: string): string {
  const diffSec = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (!Number.isFinite(diffSec)) return ''
  if (diffSec < 60) return 'לפני רגע'
  const min = Math.floor(diffSec / 60)
  if (min < 60) return `לפני ${min} דק׳`
  const hrs = Math.floor(min / 60)
  if (hrs < 24) return `לפני ${hrs} שע׳`
  const days = Math.floor(hrs / 24)
  return days === 1 ? 'אתמול' : `לפני ${days} ימים`
}

const STATUS_META: Record<
  RosterPeriod['status'],
  { label: string; tone: Tone; Icon: typeof FileEdit }
> = {
  draft: { label: 'טיוטה', tone: 'neutral', Icon: FileEdit },
  computing: { label: 'מחשב…', tone: 'info', Icon: Loader2 },
  ready: { label: 'מוכן', tone: 'warn', Icon: CheckCircle2 },
  published: { label: 'פורסם', tone: 'ok', Icon: Globe },
  archived: { label: 'בארכיון', tone: 'neutral', Icon: Archive },
}

const DEPT_ICON: Record<RosterDepartment, typeof Users> = {
  selectors: Users,
  inspectors: ClipboardCheck,
  security: Shield,
}

const ACTION_LABELS: Record<string, string> = {
  generate: 'הרצת אלגוריתם',
  publish: 'פרסום סידור',
  manual_edit: 'עריכה ידנית',
  restore: 'שחזור גרסה',
  settings: 'עדכון הגדרות',
}

type PresetKey = 'thisWeek' | 'nextWeek' | 'twoWeeks' | 'custom'

function coverageBarColor(pct: number): string {
  if (pct >= 85) return 'bg-ok'
  if (pct >= 60) return 'bg-warn'
  return 'bg-hard'
}

function coverageTextColor(pct: number): string {
  if (pct >= 85) return 'text-ok'
  if (pct >= 60) return 'text-warn'
  return 'text-hard'
}

export function RosterHomePage() {
  const { user } = useApp()
  const navigate = useNavigate()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [items, setItems] = useState<RosterPeriod[]>([])
  const [swaps, setSwaps] = useState<RosterSwapRequest[]>([])
  const [audit, setAudit] = useState<RosterAuditEntry[]>([])
  const [upcomingConstraints, setUpcomingConstraints] = useState<
    RosterAvailability[]
  >([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [busyPeriodId, setBusyPeriodId] = useState<string | null>(null)
  const [department, setDepartment] = useState<RosterDepartment>('selectors')
  const [fromDate, setFromDate] = useState(() => todayISO())
  const [toDate, setToDate] = useState(() => addDaysISO(todayISO(), 6))

  useEffect(() => {
    if (!departments.includes(department) && departments[0]) {
      setDepartment(departments[0])
    }
  }, [departments, department])

  const reload = async () => {
    setLoading(true)
    const today = todayISO()
    const nextWeek = addDaysISO(today, 6)
    try {
      const [periodsRes, swapsRes, auditRes, availRes] = await Promise.all([
        fetchRosterPeriodsRemote(),
        fetchRosterSwapsRemote().catch(() => ({ items: [] as RosterSwapRequest[] })),
        fetchRosterAuditRemote({ limit: 5 }).catch(() => ({ items: [] as RosterAuditEntry[] })),
        fetchRosterAvailabilityRemote({
          from: today,
          to: nextWeek,
        }).catch(() => ({ items: [] as RosterAvailability[] })),
      ])
      setItems(periodsRes.items)
      setSwaps(swapsRes.items)
      setAudit(auditRes.items)
      setUpcomingConstraints(
        availRes.items.filter(
          (row) => row.kind === 'vacation' || row.kind === 'off',
        ),
      )
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת תקופות נכשלה')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const openDraft = useMemo(
    () =>
      items.find(
        (p) =>
          normalizeRosterDepartment(p.department) === department &&
          (p.status === 'draft' || p.status === 'computing'),
      ) || null,
    [items, department],
  )

  const activeItems = useMemo(
    () => items.filter((p) => p.status !== 'archived').slice(0, 8),
    [items],
  )

  const archivedCount = useMemo(
    () => items.filter((p) => p.status === 'archived').length,
    [items],
  )

  const activePreset = useMemo<PresetKey>(() => {
    const start = todayISO()
    if (fromDate === start && toDate === addDaysISO(start, 6)) return 'thisWeek'
    const nextStart = addDaysISO(start, 7)
    if (fromDate === nextStart && toDate === addDaysISO(nextStart, 6))
      return 'nextWeek'
    if (fromDate === start && toDate === addDaysISO(start, 13)) return 'twoWeeks'
    return 'custom'
  }, [fromDate, toDate])

  const applyPresetRange = (preset: 'thisWeek' | 'nextWeek' | 'twoWeeks') => {
    const start = todayISO()
    if (preset === 'thisWeek') {
      setFromDate(start)
      setToDate(addDaysISO(start, 6))
      return
    }
    if (preset === 'nextWeek') {
      const next = addDaysISO(start, 7)
      setFromDate(next)
      setToDate(addDaysISO(next, 6))
      return
    }
    setFromDate(start)
    setToDate(addDaysISO(start, 13))
  }

  const createWeek = async () => {
    if (openDraft) {
      navigate(`/roster/periods/${openDraft.id}`)
      return
    }
    if (!fromDate || !toDate) {
      notify.error('נא לבחור טווח תאריכים')
      return
    }
    if (fromDate > toDate) {
      notify.error('תאריך ההתחלה אחרי תאריך הסיום')
      return
    }
    setCreating(true)
    try {
      const overlap = items.find(
        (p) =>
          normalizeRosterDepartment(p.department) === department &&
          ['draft', 'computing', 'ready', 'published'].includes(p.status) &&
          rangesOverlap(fromDate, toDate, p.fromDate, p.toDate),
      )
      if (overlap) {
        notify.error(
          `כבר קיים סידור למחלקה בטווח חופף (${formatHebrewDateRange(overlap.fromDate, overlap.toDate)})`,
        )
        return
      }
      const label = rosterDepartmentLabel(department)
      const { period } = await upsertRosterPeriodRemote({
        name: `${label} · ${fromDate} – ${toDate}`,
        fromDate,
        toDate,
        department,
        status: 'draft',
      })
      notify.success(`תקופת סידור ל${label} נוצרה`)
      navigate(`/roster/periods/${period.id}`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'יצירה נכשלה')
    } finally {
      setCreating(false)
    }
  }

  const deleteUnlockedPeriod = async (period: RosterPeriod) => {
    if (period.status === 'published' || period.status === 'archived') {
      notify.error('סידור נעול (פורסם) — לא ניתן למחוק מכאן')
      return
    }
    setBusyPeriodId(period.id)
    try {
      await deleteRosterPeriodRemote(period.id)
      notify.success('הסידור נמחק')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
    } finally {
      setBusyPeriodId(null)
    }
  }

  const publishPeriod = async (period: RosterPeriod) => {
    setBusyPeriodId(period.id)
    try {
      await publishRosterPeriodRemote(period.id)
      notify.success(`סידור ${rosterDepartmentLabel(period.department)} פורסם לעובדים`)
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'פרסום נכשל')
    } finally {
      setBusyPeriodId(null)
    }
  }

  const duplicatePeriod = async (source: RosterPeriod) => {
    setBusyPeriodId(source.id)
    try {
      const bundle = await fetchRosterPeriodRemote(source.id)
      const daySpan = Math.max(
        1,
        Math.round(
          (new Date(`${source.toDate}T12:00:00`).getTime() -
            new Date(`${source.fromDate}T12:00:00`).getTime()) /
            86_400_000,
        ) + 1,
      )
      const nextFrom = addDaysISO(source.toDate, 1)
      const nextTo = addDaysISO(nextFrom, daySpan - 1)
      const dept = normalizeRosterDepartment(source.department)
      const label = rosterDepartmentLabel(dept)
      const { period: created } = await upsertRosterPeriodRemote({
        name: `${label} · ${nextFrom} – ${nextTo}`,
        fromDate: nextFrom,
        toDate: nextTo,
        department: dept,
        status: 'draft',
      })
      const shifted = (bundle.assignments || []).map((row) => {
        const nextDate = addDaysISO(row.date, daySpan)
        return {
          ...row,
          id: `${nextDate}:${row.shiftModelId}:${row.workerId}`,
          periodId: created.id,
          date: nextDate,
          locked: false,
          source: 'manual' as const,
        }
      })
      if (shifted.length > 0) {
        await saveRosterAssignmentsRemote(created.id, shifted)
      }
      notify.success(`שוכפל סידור ${label} לשבוע הבא`)
      navigate(`/roster/periods/${created.id}`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שכפול הסידור נכשל')
    } finally {
      setBusyPeriodId(null)
    }
  }

  const exportCsv = async (period: RosterPeriod) => {
    try {
      await downloadRosterPeriodCsvRemote(
        period.id,
        `roster-${period.department}-${period.fromDate}`,
      )
      notify.success('קובץ CSV הורד')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'ייצוא נכשל')
    }
  }

  // Computed side-column analytics from real fetched data
  const weekStats = useMemo(() => {
    let unfilled = 0
    let warnings = 0
    let filled = 0
    for (const p of activeItems) {
      const r = p.lastReport
      if (!r) continue
      const target = r.target ?? r.required ?? 0
      const got = r.filled ?? 0
      filled += got
      unfilled += Math.max(0, target - got)
      warnings += (r.warnings || []).length
    }
    const pendingSwaps = swaps.filter(
      (s) => s.status === 'pending' || s.status === 'awaiting_peer',
    ).length
    return { unfilled, filled, pendingSwaps, warnings }
  }, [activeItems, swaps])

  const attentionItems = useMemo(() => {
    const out: Array<{
      id: string
      title: string
      hint: string
      to: string
      tone: Tone
    }> = []
    if (weekStats.pendingSwaps > 0) {
      out.push({
        id: 'swaps',
        title: `${weekStats.pendingSwaps} בקשות החלפה ממתינות`,
        hint: 'לאישור סידור העבודה',
        to: '/roster/swaps',
        tone: 'warn',
      })
    }
    for (const p of activeItems) {
      const deptLabel = rosterDepartmentLabel(p.department)
      if (p.status === 'ready') {
        out.push({
          id: `pub-${p.id}`,
          title: `סידור ${deptLabel} מוכן וטרם פורסם`,
          hint: formatHebrewDateRange(p.fromDate, p.toDate),
          to: `/roster/periods/${p.id}`,
          tone: 'brand',
        })
      }
      const missing = Math.max(
        0,
        (p.lastReport?.required ?? 0) - (p.lastReport?.filled ?? 0),
      )
      if (missing > 0) {
        out.push({
          id: `gap-${p.id}`,
          title: `${missing} משמרות חיוניות חסרות ב${deptLabel}`,
          hint: formatHebrewDateRange(p.fromDate, p.toDate),
          to: `/roster/periods/${p.id}`,
          tone: 'hard',
        })
      }
    }
    return out.slice(0, 5)
  }, [activeItems, weekStats.pendingSwaps])

  const deptCoverage = useMemo(() => {
    const map = new Map<
      RosterDepartment,
      { pct: number; filled: number; target: number; periodId: string }
    >()
    for (const p of activeItems) {
      const dept = normalizeRosterDepartment(p.department)
      if (map.has(dept)) continue
      const r = p.lastReport
      if (!r) continue
      const target = r.target ?? r.required ?? 0
      const filled = r.filled ?? 0
      map.set(dept, {
        pct: r.coveragePct ?? (target ? Math.round((filled / target) * 100) : 0),
        filled,
        target,
        periodId: p.id,
      })
    }
    return [...map.entries()]
  }, [activeItems])

  const latestPeriod = activeItems[0] || null
  const dateInvalid = Boolean(fromDate && toDate && toDate < fromDate)

  return (
    <div className="space-y-6">
      <PageHeader
        title="סידור משמרות"
        description="יצירה, מעקב ופרסום סידורי עבודה לכלל המחלקות במקום אחד"
        actions={
          <Link
            to="/roster/history"
            className="ui-btn ui-btn-ghost gap-2"
          >
            <Archive className="size-4" aria-hidden />
            <span>ארכיון</span>
            {archivedCount > 0 ? (
              <Badge tone="neutral">{archivedCount}</Badge>
            ) : null}
          </Link>
        }
      />

      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* Main Column (2/3) */}
        <div className="space-y-6 lg:col-span-8">
          {/* Creation Card */}
          <section className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-panel)] sm:p-6">
            <div className="grid gap-3 md:grid-cols-[minmax(9rem,11.5rem)_1fr_auto] md:items-end">
              <div>
                <FieldLabel htmlFor="home-dept">מחלקה</FieldLabel>
                <select
                  id="home-dept"
                  className="ui-field !min-h-[44px]"
                  value={department}
                  onChange={(e) =>
                    setDepartment(normalizeRosterDepartment(e.target.value))
                  }
                >
                  {departments.map((id) => (
                    <option key={id} value={id}>
                      {rosterDepartmentLabel(id)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <FieldLabel htmlFor="home-range">טווח תאריכים</FieldLabel>
                <DateRangePicker
                  id="home-range"
                  fromDate={fromDate}
                  toDate={toDate}
                  disabled={Boolean(openDraft)}
                  onChange={(f, t) => {
                    setFromDate(f)
                    setToDate(t)
                  }}
                />
              </div>

              <button
                type="button"
                className="ui-btn ui-btn-lg ui-btn-primary gap-2 whitespace-nowrap"
                disabled={creating || (!openDraft && dateInvalid)}
                onClick={() => void createWeek()}
              >
                {creating ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : openDraft ? (
                  <Sparkles className="size-4" aria-hidden />
                ) : (
                  <Plus className="size-4" aria-hidden />
                )}
                <span>
                  {openDraft
                    ? `המשך טיוטה · ${rosterDepartmentLabel(department)}`
                    : `סידור חדש · ${rosterDepartmentLabel(department)}`}
                </span>
              </button>
            </div>

            {!openDraft ? (
              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
                <SegmentedControl
                  size="sm"
                  ariaLabel="קיצורי טווח תאריכים"
                  value={activePreset === 'custom' ? 'thisWeek' : activePreset}
                  onChange={(v) =>
                    applyPresetRange(v as 'thisWeek' | 'nextWeek' | 'twoWeeks')
                  }
                  options={[
                    { value: 'thisWeek', label: 'שבוע מהיום' },
                    { value: 'nextWeek', label: 'שבוע הבא' },
                    { value: 'twoWeeks', label: 'שבועיים' },
                  ]}
                />
                <span className="text-[11.5px] text-ink-soft">
                  טיוטה אחת פעילה לכל מחלקה בו־זמנית
                </span>
              </div>
            ) : (
              <p className="mt-3 text-xs text-ink-soft">
                קיימת טיוטה פתוחה ל{rosterDepartmentLabel(department)} (
                <Ltr>{formatHebrewDateRange(openDraft.fromDate, openDraft.toDate)}</Ltr>
                ) — לחיצה תפתח אותה להמשך עריכה.
              </p>
            )}
          </section>

          {/* Active Schedules */}
          <section className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-panel)] sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="ui-title">סידורים פעילים</h2>
                <p className="ui-subtitle">
                  לחצו על סידור לפתיחת הלוח, חישוב אוטומטי או פרסום
                </p>
              </div>
              {activeItems.length > 0 ? (
                <Badge tone="neutral">{activeItems.length} פעילים</Badge>
              ) : null}
            </div>

            {loading ? (
              <SkeletonList rows={3} />
            ) : activeItems.length === 0 ? (
              <CompactEmpty
                icon={CalendarDays}
                title="אין עדיין סידורים פעילים"
                hint="בחרו מחלקה וטווח תאריכים למעלה כדי לפתוח סידור ראשון."
                action={
                  <button
                    type="button"
                    className="ui-btn ui-btn-sm ui-btn-primary gap-1.5"
                    disabled={creating}
                    onClick={() => void createWeek()}
                  >
                    <Plus className="size-3.5" aria-hidden />
                    סידור חדש · {rosterDepartmentLabel(department)}
                  </button>
                }
              />
            ) : (
              <div className="space-y-3">
                {activeItems.map((period) => {
                  const dept = normalizeRosterDepartment(period.department)
                  const DeptIcon = DEPT_ICON[dept] || Users
                  const status = STATUS_META[period.status]
                  const report = period.lastReport
                  const pct = report?.coveragePct ?? null
                  const target = report?.target ?? report?.required ?? 0
                  const filled = report?.filled ?? 0
                  const openSlots = Math.max(0, target - filled)
                  const warningsCount = (report?.warnings || []).length
                  const isBusy = busyPeriodId === period.id
                  const isLocked =
                    period.status === 'published' || period.status === 'archived'

                  return (
                    <div
                      key={period.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => navigate(`/roster/periods/${period.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          navigate(`/roster/periods/${period.id}`)
                        }
                      }}
                      className="group flex flex-col gap-4 rounded-xl border border-line bg-surface/35 p-4 transition duration-150 hover:border-brand/35 hover:bg-card hover:shadow-[var(--shadow-panel)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:flex-row sm:items-center sm:justify-between"
                    >
                      {/* Start: Dept avatar + title & formatted date */}
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand ring-1 ring-brand/20">
                          <DeptIcon className="size-[18px]" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-display text-[15px] font-bold text-ink group-hover:text-brand">
                              {rosterDepartmentLabel(dept)}
                            </span>
                            <span className="text-ink-soft/50" aria-hidden>
                              ·
                            </span>
                            <span className="text-[13px] font-medium text-ink-soft tabular-nums">
                              {formatHebrewDateRange(period.fromDate, period.toDate)}
                            </span>
                          </div>

                          {/* Middle: Progress bar + meta */}
                          {pct !== null ? (
                            <div className="mt-2 flex flex-wrap items-center gap-3">
                              <div className="flex items-center gap-2">
                                <div className="h-2 w-24 overflow-hidden rounded-full bg-surface ring-1 ring-line/80">
                                  <div
                                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                    className={`h-full rounded-full transition-all ${coverageBarColor(pct)}`}
                                  />
                                </div>
                                <span
                                  className={`text-xs font-bold tabular-nums ${coverageTextColor(pct)}`}
                                >
                                  {pct}% כיסוי
                                </span>
                              </div>
                              <span className="text-xs text-ink-soft tabular-nums">
                                <Ltr>
                                  {filled}/{target}
                                </Ltr>{' '}
                                משובצים
                              </span>
                              {openSlots > 0 ? (
                                <span className="text-xs font-semibold text-hard tabular-nums">
                                  {openSlots} חסרים
                                </span>
                              ) : null}
                              {warningsCount > 0 ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-warn tabular-nums">
                                  <AlertTriangle className="size-3" aria-hidden />
                                  {warningsCount} אזהרות
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <p className="mt-1 text-xs text-ink-soft">
                              טרם הורץ חישוב אוטומטי
                            </p>
                          )}
                        </div>
                      </div>

                      {/* End: Status badge + contextual CTA + overflow menu */}
                      <div
                        className="flex shrink-0 flex-wrap items-center justify-end gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Badge tone={status.tone} icon={status.Icon}>
                          {status.label}
                        </Badge>

                        {period.status === 'ready' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void publishPeriod(period)}
                            className="ui-btn ui-btn-sm ui-btn-primary gap-1.5"
                          >
                            {isBusy ? (
                              <Loader2 className="size-3.5 animate-spin" aria-hidden />
                            ) : (
                              <Send className="size-3.5" aria-hidden />
                            )}
                            פרסום
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => navigate(`/roster/periods/${period.id}`)}
                            className="ui-btn ui-btn-sm ui-btn-secondary gap-1.5"
                          >
                            פתיחה
                            <ArrowLeft className="size-3.5" aria-hidden />
                          </button>
                        )}

                        <OverflowMenu
                          ariaLabel={`פעולות לסידור ${rosterDepartmentLabel(dept)}`}
                          items={[
                            {
                              id: 'open',
                              label: 'פתיחת לוח הסידור',
                              icon: ExternalLink,
                              onClick: () => navigate(`/roster/periods/${period.id}`),
                            },
                            {
                              id: 'duplicate',
                              label: 'שכפול לשבוע הבא',
                              icon: Copy,
                              disabled: isBusy,
                              onClick: () => duplicatePeriod(period),
                            },
                            {
                              id: 'export',
                              label: 'ייצוא CSV',
                              icon: Download,
                              onClick: () => exportCsv(period),
                            },
                            ...(!isLocked
                              ? [
                                  {
                                    id: 'delete',
                                    label: 'מחיקת סידור',
                                    icon: Trash2,
                                    danger: true,
                                    confirmLabel: 'אישור מחיקה',
                                    disabled: isBusy,
                                    onClick: () => deleteUnlockedPeriod(period),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>

        {/* Side Column (1/3) — Contextual Widgets A–F */}
        <aside className="space-y-6 lg:col-span-4">
          {/* A. סטטוס השבוע */}
          {activeItems.length > 0 || weekStats.pendingSwaps > 0 ? (
            <section className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-panel)]">
              <h2 className="ui-title mb-3.5">סטטוס השבוע</h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-line bg-surface/40 p-3">
                  <p className="text-[11.5px] font-medium text-ink-soft">
                    משמרות לא מכוסות
                  </p>
                  <p
                    className={`mt-1 font-display text-xl font-bold tabular-nums ${
                      weekStats.unfilled > 0 ? 'text-hard' : 'text-ok'
                    }`}
                  >
                    {weekStats.unfilled}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface/40 p-3">
                  <p className="text-[11.5px] font-medium text-ink-soft">
                    שיבוצים פעילים
                  </p>
                  <p className="mt-1 font-display text-xl font-bold text-ink tabular-nums">
                    {weekStats.filled}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface/40 p-3">
                  <p className="text-[11.5px] font-medium text-ink-soft">
                    בקשות ממתינות
                  </p>
                  <p
                    className={`mt-1 font-display text-xl font-bold tabular-nums ${
                      weekStats.pendingSwaps > 0 ? 'text-warn' : 'text-ink'
                    }`}
                  >
                    {weekStats.pendingSwaps}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface/40 p-3">
                  <p className="text-[11.5px] font-medium text-ink-soft">
                    התנגשויות ואזהרות
                  </p>
                  <p
                    className={`mt-1 font-display text-xl font-bold tabular-nums ${
                      weekStats.warnings > 0 ? 'text-warn' : 'text-ok'
                    }`}
                  >
                    {weekStats.warnings}
                  </p>
                </div>
              </div>
            </section>
          ) : null}

          {/* B. דורש תשומת לב */}
          {attentionItems.length > 0 ? (
            <section className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-panel)]">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="ui-title">דורש תשומת לב</h2>
                <Badge tone="warn">{attentionItems.length}</Badge>
              </div>
              <ul className="space-y-2">
                {attentionItems.map((it) => (
                  <li key={it.id}>
                    <Link
                      to={it.to}
                      className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-surface/35 px-3 py-2.5 text-sm transition hover:border-brand/35 hover:bg-card"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">
                          {it.title}
                        </p>
                        <p className="text-[11.5px] text-ink-soft">{it.hint}</p>
                      </div>
                      <ArrowLeft
                        className="size-4 shrink-0 text-ink-soft"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* C. סיכום כיסוי לפי מחלקה */}
          {deptCoverage.length > 0 ? (
            <section className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-panel)]">
              <h2 className="ui-title mb-3.5">סיכום כיסוי לפי מחלקה</h2>
              <div className="space-y-3">
                {deptCoverage.map(([dept, stats]) => (
                  <Link
                    key={dept}
                    to={`/roster/periods/${stats.periodId}`}
                    className="block rounded-lg p-1.5 transition hover:bg-surface/60"
                  >
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink">
                        {rosterDepartmentLabel(dept)}
                      </span>
                      <span className="tabular-nums text-ink-soft">
                        <strong className={coverageTextColor(stats.pct)}>
                          {stats.pct}%
                        </strong>{' '}
                        ·{' '}
                        <Ltr>
                          {stats.filled}/{stats.target}
                        </Ltr>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface ring-1 ring-line/70">
                      <div
                        style={{
                          width: `${Math.min(100, Math.max(0, stats.pct))}%`,
                        }}
                        className={`h-full rounded-full ${coverageBarColor(stats.pct)}`}
                      />
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* E. פעולות מהירות */}
          <section className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-panel)]">
            <h2 className="ui-title mb-3">פעולות מהירות</h2>
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/roster/vacation"
                className="ui-btn ui-btn-sm ui-btn-secondary justify-start gap-1.5"
              >
                <Palmtree className="size-3.5 text-brand" aria-hidden />
                הוספת חופשה
              </Link>
              <Link
                to="/roster/availability"
                className="ui-btn ui-btn-sm ui-btn-secondary justify-start gap-1.5"
              >
                <CalendarOff className="size-3.5 text-brand" aria-hidden />
                הזנת אילוץ
              </Link>
              <button
                type="button"
                disabled={!latestPeriod || busyPeriodId === latestPeriod?.id}
                onClick={() => latestPeriod && void duplicatePeriod(latestPeriod)}
                className="ui-btn ui-btn-sm ui-btn-secondary justify-start gap-1.5"
              >
                <Copy className="size-3.5 text-brand" aria-hidden />
                שכפול סידור
              </button>
              <Link
                to="/roster/shuttles"
                className="ui-btn ui-btn-sm ui-btn-secondary justify-start gap-1.5"
              >
                <Bus className="size-3.5 text-brand" aria-hidden />
                ייצוא להסעות
              </Link>
            </div>
          </section>

          {/* F. אילוצים ופערים קרובים (7 ימים) */}
          {upcomingConstraints.length > 0 ? (
            <section className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-panel)]">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="ui-title">אילוצים קרובים (7 ימים)</h2>
                <Badge tone="neutral">{upcomingConstraints.length}</Badge>
              </div>
              <ul className="divide-y divide-line/60 text-xs">
                {upcomingConstraints.slice(0, 5).map((row) => (
                  <li
                    key={row.id}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-ink tabular-nums">
                        <Ltr>{row.date}</Ltr>
                      </span>
                      {row.note ? (
                        <span className="ms-1.5 text-ink-soft">· {row.note}</span>
                      ) : null}
                    </div>
                    <Badge tone={row.kind === 'vacation' ? 'warn' : 'hard'}>
                      {row.kind === 'vacation' ? 'חופשה' : 'חסימה'}
                    </Badge>
                  </li>
                ))}
              </ul>
              <Link
                to="/roster/availability"
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
              >
                לכל האילוצים
                <ArrowLeft className="size-3" aria-hidden />
              </Link>
            </section>
          ) : null}

          {/* D. פעילות אחרונה */}
          {audit.length > 0 ? (
            <section className="rounded-2xl border border-line bg-card p-5 shadow-[var(--shadow-panel)]">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="ui-title flex items-center gap-1.5">
                  <History className="size-4 text-ink-soft" aria-hidden />
                  פעילות אחרונה
                </h2>
                <Link
                  to="/roster/settings"
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  ליומן המלא
                </Link>
              </div>
              <ul className="space-y-2.5">
                {audit.slice(0, 5).map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <AvatarInitials
                        name={entry.actorName || 'מנהל'}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <span className="font-semibold text-ink">
                          {entry.actorName || 'מנהל'}
                        </span>
                        <span className="ms-1 text-ink-soft">
                          · {ACTION_LABELS[entry.action] || entry.action}
                        </span>
                      </div>
                    </div>
                    <span
                      className="shrink-0 text-[11px] text-ink-soft tabular-nums"
                      title={new Date(entry.at).toLocaleString('he-IL')}
                    >
                      {relativeTimeHe(entry.at)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
