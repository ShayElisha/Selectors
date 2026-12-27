import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Download,
  MinusCircle,
  Search,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { computeWorkerLaneStats } from '../algorithm'
import type { WorkerLaneStats } from '../algorithm'
import { Ltr } from '../components/ui'
import type { RangePresetId } from '../components/RangeBar'
import { LoadExplainer } from '../components/LoadExplainer'
import { SHIFT_TYPE_LABELS } from '../constants'
import { useApp } from '../context/AppContext'
import { isGateManagerLane } from '../lib/gateManager'
import { formatShiftDate } from '../lib/hebrew'
import { downloadTrackingExcel } from '../lib/trackingExport'
import {
  compareTrackingRows,
  filterLanesByIntensity,
  formatLoadOneDecimal,
  formatShiftShare,
  formatVisitRecency,
  laneReturnKey,
  listWorkerLaneVisits,
  teamAverages,
  workerLaneReturnKeys,
  workerMatchesSearch,
  workerMonthlyTrend,
  workerShiftSplit,
  type SortDir,
  type TrackingSortKey,
} from '../lib/trackingHeatmap'
import type { Intensity, Worker } from '../types'

type IntensityFilter = Intensity | 'all'

const RANGE_OPTIONS: { id: RangePresetId; label: string }[] = [
  { id: '14', label: '14 ימים' },
  { id: '30', label: '30 ימים' },
  { id: 'all', label: 'הכול' },
  { id: 'custom', label: 'טווח מותאם' },
]

const INTENSITY_OPTIONS: { id: IntensityFilter; label: string }[] = [
  { id: 'all', label: 'הכול' },
  { id: 'easy', label: 'קל' },
  { id: 'medium', label: 'בינוני' },
  { id: 'hard', label: 'קשה' },
]

const SORT_OPTIONS: { id: TrackingSortKey; label: string }[] = [
  { id: 'name', label: 'שם' },
  { id: 'total', label: 'סה״כ ימים' },
  { id: 'hard', label: 'קשה' },
  { id: 'load', label: 'עומס כולל' },
]

const INTENSITY_BAR: Record<Intensity, string> = {
  hard: '#dc2626',
  medium: '#f59e0b',
  easy: '#10b981',
}

function daysAgoISO(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function todayISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y!, m! - 1, 1).toLocaleDateString('he-IL', {
    month: 'short',
  })
}

function Pill({
  active,
  onClick,
  children,
  label,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  label?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
        active
          ? 'brand-gradient text-white shadow-[0_6px_16px_var(--hero-shadow)]'
          : 'bg-card text-ink-soft shadow-sm ring-1 ring-line hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

function IntensityTags({ s }: { s: WorkerLaneStats }) {
  return (
    <div className="flex flex-wrap gap-1.5 text-[12px]">
      <span className="inline-flex items-center gap-1 rounded-full bg-hard-soft px-2.5 py-1 font-semibold text-ink ring-1 ring-hard/20">
        <AlertTriangle className="size-3.5 text-hard" aria-hidden />
        קשה <Ltr>{formatShiftShare(s.hardCount)}</Ltr> ימים
      </span>
      <span className="inline-flex items-center gap-1 rounded-full bg-mid-soft px-2.5 py-1 font-semibold text-ink ring-1 ring-mid/20">
        <MinusCircle className="size-3.5 text-mid" aria-hidden />
        בינוני <Ltr>{formatShiftShare(s.mediumCount)}</Ltr>
      </span>
      <span
        className="inline-flex items-center gap-1 rounded-full bg-easy-soft px-2.5 py-1 font-semibold text-ink ring-1 ring-easy/20"
        title="נתיב קל בבוקר או בצהריים. קל בבוקר מוסיף 1.5, קל בצהריים 0.5, קל בלילה לא נספר כאן."
      >
        <CheckCircle2 className="size-3.5 text-easy" aria-hidden />
        קל יום <Ltr>{formatShiftShare(s.dayEasyCount)}</Ltr>
      </span>
    </div>
  )
}

function LoadDistributionBar({ s }: { s: WorkerLaneStats }) {
  const total = Math.max(s.totalAssignments, 0)
  const rest = Math.max(
    total - s.hardCount - s.mediumCount - s.dayEasyCount,
    0,
  )
  const pct = (v: number) => (total > 0 ? (v / total) * 100 : 0)
  return (
    <div
      className="flex h-3 overflow-hidden rounded-full bg-surface ring-1 ring-line/70"
      role="img"
      aria-label={`חלוקת עומס: קשה ${formatShiftShare(s.hardCount)} ימים, בינוני ${formatShiftShare(s.mediumCount)}, קל יום ${formatShiftShare(s.dayEasyCount)} מתוך ${formatShiftShare(total)} ימים משוקללים`}
    >
      <div style={{ width: `${pct(s.hardCount)}%`, background: INTENSITY_BAR.hard }} />
      <div style={{ width: `${pct(s.mediumCount)}%`, background: INTENSITY_BAR.medium }} />
      <div style={{ width: `${pct(s.dayEasyCount)}%`, background: INTENSITY_BAR.easy }} />
      <div style={{ width: `${pct(rest)}%`, background: '#cbd5e1' }} />
    </div>
  )
}

function CompareTag({
  label,
  value,
  average,
  unit,
}: {
  label: string
  value: number
  average: number
  unit: string
}) {
  const diff = Math.round((value - average) * 10) / 10
  const tone =
    diff > 0.05
      ? 'bg-hard-soft text-ink ring-hard/20'
      : diff < -0.05
        ? 'bg-easy-soft text-ink ring-easy/20'
        : 'bg-surface text-ink-soft ring-line'
  const word = diff > 0.05 ? 'מעל' : diff < -0.05 ? 'מתחת' : 'כמו'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold ring-1 ${tone}`}
    >
      {diff > 0.05 ? (
        <ArrowUp className="size-3.5" aria-hidden />
      ) : diff < -0.05 ? (
        <ArrowDown className="size-3.5" aria-hidden />
      ) : null}
      {label}: {word} ממוצע הצוות (
      <Ltr>
        {formatShiftShare(value)} {unit}
      </Ltr>{' '}
      מול ממוצע{' '}
      <Ltr>
        {formatShiftShare(average)} {unit}
      </Ltr>
      )
    </span>
  )
}

export function TrackingPage() {
  const { data } = useApp()
  const [range, setRange] = useState<RangePresetId>('all')
  const [customFrom, setCustomFrom] = useState(() => daysAgoISO(30))
  const [customTo, setCustomTo] = useState(() => todayISO())
  const [search, setSearch] = useState('')
  const [workerPage, setWorkerPage] = useState(0)
  const [intensityFilter, setIntensityFilter] =
    useState<IntensityFilter>('all')
  const [sortKey, setSortKey] = useState<TrackingSortKey>('name')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const [expandedWorkerId, setExpandedWorkerId] = useState<string | null>(
    null,
  )
  const [openLaneId, setOpenLaneId] = useState<string | null>(null)

  const activeWorkers = useMemo(
    () =>
      data.workers
        .filter((w) => w.status === 'active' && w.isInspector)
        .slice()
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'he')),
    [data.workers],
  )

  const lanes = useMemo(
    () => data.lanes.slice().sort((a, b) => a.name.localeCompare(b.name, 'he')),
    [data.lanes],
  )

  const visibleLanes = useMemo(
    () => filterLanesByIntensity(lanes, intensityFilter),
    [lanes, intensityFilter],
  )

  const laneIntensity = useMemo(
    () => new Map(lanes.map((l) => [l.id, l.intensity])),
    [lanes],
  )

  const { fromDate, toDate } = useMemo(() => {
    if (range === '14') return { fromDate: daysAgoISO(13), toDate: todayISO() }
    if (range === '30') return { fromDate: daysAgoISO(29), toDate: todayISO() }
    if (range === 'custom') {
      const from = customFrom || undefined
      const to = customTo || undefined
      if (from && to && from > to) return { fromDate: to, toDate: from }
      return { fromDate: from, toDate: to }
    }
    return {
      fromDate: undefined as string | undefined,
      toDate: undefined as string | undefined,
    }
  }, [range, customFrom, customTo])

  const stats = useMemo(
    () =>
      computeWorkerLaneStats(activeWorkers, lanes, data.history, {
        fromDate,
        toDate,
      }),
    [activeWorkers, lanes, data.history, fromDate, toDate],
  )

  const statsByWorker = useMemo(
    () => new Map<string, WorkerLaneStats>(stats.map((s) => [s.workerId, s])),
    [stats],
  )

  const filteredWorkers = useMemo(() => {
    const matched = activeWorkers.filter((w) =>
      workerMatchesSearch(w.fullName, search),
    )
    return matched
      .slice()
      .sort((a, b) =>
        compareTrackingRows(a, b, sortKey, sortDir, statsByWorker),
      )
  }, [activeWorkers, search, sortKey, sortDir, statsByWorker])

  const shiftsInRange = useMemo(
    () =>
      data.history.filter((h) => {
        if (fromDate && h.date < fromDate) return false
        if (toDate && h.date > toDate) return false
        return true
      }).length,
    [data.history, fromDate, toDate],
  )

  const averages = useMemo(() => teamAverages(stats), [stats])

  const returnKeys = useMemo(
    () => workerLaneReturnKeys(data.history, { fromDate, toDate }),
    [data.history, fromDate, toDate],
  )

  const handleExport = () => {
    downloadTrackingExcel(activeWorkers, lanes, statsByWorker, {
      fromDate,
      toDate,
    })
  }

  const selectPreset = (id: RangePresetId) => {
    setRange(id)
    setWorkerPage(0)
    if (id === 'custom') {
      setCustomFrom(daysAgoISO(30))
      setCustomTo(todayISO())
    }
  }

  const toggleSort = (key: TrackingSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'name' ? 'asc' : 'desc')
    }
  }

  const rangeLabel =
    range === 'all'
      ? 'כל ההיסטוריה'
      : range === 'custom'
        ? 'טווח מותאם'
        : RANGE_OPTIONS.find((o) => o.id === range)?.label

  const TRACKING_PAGE = 15
  const workerPages = Math.max(
    1,
    Math.ceil(filteredWorkers.length / TRACKING_PAGE),
  )
  const safeWorkerPage = Math.min(workerPage, workerPages - 1)
  const pageWorkers = filteredWorkers.slice(
    safeWorkerPage * TRACKING_PAGE,
    safeWorkerPage * TRACKING_PAGE + TRACKING_PAGE,
  )

  const workerLaneRows = (s: WorkerLaneStats) =>
    visibleLanes
      .map((lane) => ({ lane, n: s.byLane[lane.id] ?? 0 }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)

  const renderExpanded = (w: Worker, s: WorkerLaneStats) => {
    const rows = workerLaneRows(s)
    const maxLane = Math.max(...rows.map((r) => r.n), 0)
    const groups: { intensity: Intensity; rows: typeof rows }[] = (
      ['hard', 'medium', 'easy'] as Intensity[]
    )
      .map((intensity) => ({
        intensity,
        rows: rows.filter((r) => r.lane.intensity === intensity),
      }))
      .filter((g) => g.rows.length > 0)
    const gateLaneIds = new Set(
      lanes.filter(isGateManagerLane).map((lane) => lane.id),
    )
    const split = workerShiftSplit(data.history, w.id, {
      fromDate,
      toDate,
      gateLaneIds,
    })
    const trend = workerMonthlyTrend(data.history, w.id, laneIntensity, {
      months: 6,
      endDate: toDate,
      gateLaneIds,
    })
    const trendMax = Math.max(...trend.map((t) => t.total), 0)

    return (
      <div className="mt-4 space-y-5 rounded-[18px] bg-surface/70 p-3.5 ring-1 ring-line/60 sm:p-4">
        <section aria-label="פירוט לפי נתיב">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-ink">
              פירוט לפי נתיב
            </h4>
            <span className="rounded-full bg-brand-soft px-2.5 py-1 text-[11px] font-semibold text-brand-deep ring-1 ring-brand/15">
              כל הנתיבים · ממוין מהעמוס לקל
            </span>
          </div>
          {groups.length === 0 ? (
            <p className="py-2 text-[13px] text-ink-soft">
              אין שיבוצים בטווח הנבחר
            </p>
          ) : (
            groups.map((group) => (
              <div key={group.intensity} className="mt-3">
                <p
                  className="mb-1 text-[12px] font-extrabold"
                  style={{ color: INTENSITY_BAR[group.intensity] }}
                >
                  {group.intensity === 'hard' ? '● נתיבים קשים' : group.intensity === 'medium' ? '● נתיבים בינוניים' : '● נתיבים קלים'}
                </p>
                <ul>
                  {group.rows.map(({ lane, n }) => {
                    const laneOpen = openLaneId === lane.id
                    const visits = laneOpen
                      ? listWorkerLaneVisits(data.history, w.id, lane.id, {
                          fromDate,
                          toDate,
                        })
                      : []
                    return (
                      <li
                        key={lane.id}
                        className="border-t border-line/60 first:border-t-0"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenLaneId(laneOpen ? null : lane.id)
                          }
                          aria-expanded={laneOpen}
                          className="flex w-full items-center gap-2 py-2 text-start text-sm"
                          title="לחצו לפירוט הביקורים והסבבים"
                        >
                          <span className="w-28 shrink-0 truncate font-medium text-ink">
                            {lane.name}
                            {returnKeys.has(laneReturnKey(w.id, lane.id)) ? (
                              <span
                                className="ms-1.5 inline-block size-1.5 rounded-full bg-accent align-middle"
                                title="יצא וחזר לנתיב באותה משמרת"
                              />
                            ) : null}
                          </span>
                          <span className="h-2 flex-1 overflow-hidden rounded-full bg-line/50">
                            <span
                              className="block h-full rounded-full"
                              style={{
                                width: `${maxLane > 0 ? (n / maxLane) * 100 : 0}%`,
                                background: INTENSITY_BAR[lane.intensity],
                              }}
                            />
                          </span>
                          <Ltr className="w-12 shrink-0 text-end font-bold tabular-nums text-ink">
                            {formatShiftShare(n)}
                          </Ltr>
                          <ChevronDown
                            className={`size-4 shrink-0 text-ink-soft transition ${laneOpen ? 'rotate-180' : ''}`}
                            aria-hidden
                          />
                        </button>
                        {laneOpen ? (
                          visits.length === 0 ? (
                            <p className="pb-2 ps-1 text-[12px] text-ink-soft">
                              אין ביקורים בטווח
                            </p>
                          ) : (
                            <ul className="space-y-1 pb-2.5 ps-1">
                              {visits.map((v) => (
                                <li
                                  key={v.id}
                                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-ink-soft"
                                >
                                  <span className="font-medium text-ink">
                                    <Ltr>{formatShiftDate(v.date)}</Ltr> ·{' '}
                                    {SHIFT_TYPE_LABELS[v.shiftType] ??
                                      v.shiftType}
                                  </span>
                                  <span>{formatVisitRecency(v.daysAgo)}</span>
                                  <Ltr className="font-semibold text-ink">
                                    {formatShiftShare(v.share)}
                                  </Ltr>
                                  {v.rounds.length > 0 ? (
                                    <Ltr>{v.rounds.join(' · ')}</Ltr>
                                  ) : null}
                                  {v.returned ? (
                                    <span className="rounded bg-accent-soft px-1 font-semibold text-accent">
                                      יצא וחזר
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          )
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-ink-soft">
            הערך הוא ימים משוקללים בנתיב (1 = משמרת מלאה). נקודה כתומה מסמנת
            יציאה וחזרה באמצע אותה משמרת. לחיצה על נתיב מציגה תאריכים
            וסבבים.
          </p>
        </section>

        <section aria-label="לפי סוג משמרת">
          <h4 className="mb-2 text-sm font-extrabold text-ink">
            לפי סוג משמרת{' '}
            <span className="text-[11px] font-medium text-ink-soft">
              (ימים משוקללים בטווח)
            </span>
          </h4>
          <div className="grid grid-cols-3 gap-2 text-center">
            {(
              [
                { label: 'בוקר', value: split.morning },
                { label: 'צהריים', value: split.afternoon },
                { label: 'לילה', value: split.night },
              ] as const
            ).map((cell) => (
              <div
                key={cell.label}
                className="rounded-2xl bg-card px-2 py-2.5 ring-1 ring-line/60"
              >
                <p className="text-lg font-extrabold tabular-nums text-ink">
                  <Ltr>{formatShiftShare(cell.value)}</Ltr>
                </p>
                <p className="text-[11px] text-ink-soft">{cell.label}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-ink-soft">
            עומס כולל הוא סכום שלושת המאזנים, כל אחד 14 ימים עד סוף הטווח: בוקר{' '}
            <Ltr className="font-semibold text-ink">
              {formatLoadOneDecimal(s.morningLoad)}
            </Ltr>{' '}
            · צהריים{' '}
            <Ltr className="font-semibold text-ink">
              {formatLoadOneDecimal(s.afternoonLoad)}
            </Ltr>{' '}
            · לילה{' '}
            <Ltr className="font-semibold text-ink">
              {formatLoadOneDecimal(s.nightLoad)}
            </Ltr>
          </p>
        </section>

        <section aria-label="מגמה והשוואה לצוות">
          <h4 className="mb-2 text-sm font-extrabold text-ink">
            מגמה והשוואה לצוות
          </h4>
          <div
            className="flex h-20 items-end gap-1.5 px-1"
            role="img"
            aria-label={`מגמה חודשית: ${trend
              .map((t) => `${monthLabel(t.month)} ${formatShiftShare(t.total)} ימים`)
              .join(', ')}`}
          >
            {trend.map((t, i) => (
              <div
                key={t.month}
                className="flex flex-1 flex-col items-center justify-end gap-1"
                title={`${monthLabel(t.month)}: ${formatShiftShare(t.total)} ימים משוקללים, מהם קשה ${formatShiftShare(t.hard)}`}
              >
                <span className="text-[10px] font-semibold tabular-nums text-ink-soft">
                  <Ltr>{formatShiftShare(t.total)}</Ltr>
                </span>
                <div
                  className="w-full overflow-hidden rounded-t-md bg-line/40"
                  style={{
                    height: `${trendMax > 0 ? Math.max((t.total / trendMax) * 48, t.total > 0 ? 4 : 2) : 2}px`,
                  }}
                >
                  <div
                    className="w-full"
                    style={{
                      height: `${t.total > 0 ? (t.hard / t.total) * 100 : 0}%`,
                      background: INTENSITY_BAR.hard,
                    }}
                  />
                  <div
                    className="w-full flex-1"
                    style={{
                      height: `${t.total > 0 ? ((t.total - t.hard) / t.total) * 100 : 100}%`,
                      background:
                        i === trend.length - 1 ? '#0f766e' : '#3b82f6',
                      opacity: 0.45 + (i / Math.max(trend.length - 1, 1)) * 0.55,
                    }}
                  />
                </div>
                <span className="text-[10px] text-ink-soft">
                  {monthLabel(t.month)}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-ink-soft">
            ימים משוקללים ב־6 החודשים האחרונים. החלק האדום בעמודה הוא נתיבים
            קשים.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <CompareTag
              label="סה״כ"
              value={s.totalAssignments}
              average={averages.total}
              unit="ימים"
            />
            <CompareTag
              label="קשה"
              value={s.hardCount}
              average={averages.hard}
              unit="ימים"
            />
            <CompareTag
              label="עומס כולל"
              value={s.effectiveLoad}
              average={averages.load}
              unit="נק׳"
            />
          </div>
        </section>

        <Link
          to="/history"
          className="block rounded-2xl bg-brand-deep px-4 py-3 text-center text-sm font-bold text-white shadow-sm transition hover:opacity-90"
        >
          כל השיבוצים בהיסטוריה
        </Link>
      </div>
    )
  }

  const renderWorkerCard = (w: Worker) => {
    const s = statsByWorker.get(w.id)!
    const expanded = expandedWorkerId === w.id
    const topLanes = workerLaneRows(s).slice(0, 3)
    return (
      <li
        key={w.id}
        className={`rounded-[22px] bg-card p-4 shadow-[0_8px_24px_rgb(15_42_107/0.08)] ring-1 transition ${
          expanded ? 'ring-2 ring-brand' : 'ring-line/60'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setExpandedWorkerId(expanded ? null : w.id)
            setOpenLaneId(null)
          }}
          aria-expanded={expanded}
          className="block w-full text-start"
        >
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block truncate text-[17px] font-extrabold text-ink">
                {w.fullName}
              </span>
              <span className="mt-0.5 block text-[12px] font-semibold text-brand">
                {expanded ? 'סגירת פירוט ▴' : 'לחיצה לפירוט מלא ▾'}
              </span>
            </span>
            <span className="shrink-0 text-end">
              <span className="block text-[28px] font-extrabold leading-none tabular-nums text-brand-deep">
                <Ltr>{formatShiftShare(s.totalAssignments)}</Ltr>
              </span>
              <span className="mt-1 block text-[11px] text-ink-soft">
                ימים משוקללים
              </span>
            </span>
          </span>
          <span className="mt-3 block">
            <LoadDistributionBar s={s} />
          </span>
        </button>
        <div className="mt-2.5">
          <IntensityTags s={s} />
        </div>
        {!expanded ? (
          topLanes.length > 0 ? (
            <ul className="mt-3 space-y-1 text-[13px] text-ink-soft">
              {topLanes.map(({ lane, n }) => (
                <li key={lane.id} className="flex justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: INTENSITY_BAR[lane.intensity] }}
                      aria-hidden
                    />
                    {lane.name}
                    {returnKeys.has(laneReturnKey(w.id, lane.id)) ? (
                      <span
                        className="size-1.5 rounded-full bg-accent"
                        title="יצא וחזר לנתיב באותה משמרת"
                      />
                    ) : null}
                  </span>
                  <span className="tabular-nums">
                    <Ltr className="font-bold text-ink">
                      {formatShiftShare(n)}
                    </Ltr>{' '}
                    ימים
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-[13px] text-ink-soft">
              אין שיבוצים בטווח הנבחר
            </p>
          )
        ) : (
          renderExpanded(w, s)
        )}
      </li>
    )
  }

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-[26px] hero-gradient p-4 text-white sm:p-5">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-14 -top-20 size-52 rounded-full hero-glow-a blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 right-14 size-52 rounded-full hero-glow-b blur-3xl"
        />
        <div className="relative">
          <p className="text-[12px] font-semibold text-white/85">
            כמה כל בודק עבד בכל נתיב
          </p>
          <h2 className="mt-0.5 font-display text-[27px] font-extrabold leading-tight tracking-tight">
            מעקב נתיבים
          </h2>
          <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-white/90">
            המספרים הם ימי עבודה משוקללים: סבב נספר כחלק מהמשמרת, לא כמשמרת
            שלמה. לחיצה על בודק פותחת פירוט מלא, מגמה והשוואה לצוות.
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-2xl bg-white/10 px-3 py-2.5 text-center ring-1 ring-white/20">
              <p className="text-[22px] font-extrabold leading-none tabular-nums">
                <Ltr>{String(shiftsInRange)}</Ltr>
              </p>
              <p className="mt-1 text-[11px] text-white/85">שיבוצים בטווח</p>
            </div>
            <div className="rounded-2xl bg-white/10 px-3 py-2.5 text-center ring-1 ring-white/20">
              <p className="truncate text-[22px] font-extrabold leading-none">
                {rangeLabel}
              </p>
              <p className="mt-1 text-[11px] text-white/85">
                {fromDate || toDate ? (
                  <Ltr>
                    {fromDate ? formatShiftDate(fromDate) : '…'} →{' '}
                    {toDate ? formatShiftDate(toDate) : '…'}
                  </Ltr>
                ) : (
                  'טווח נבחר'
                )}
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 px-3 py-2.5 text-center ring-1 ring-white/20">
              <p className="text-[22px] font-extrabold leading-none tabular-nums">
                <Ltr>{formatShiftShare(averages.total)}</Ltr>
              </p>
              <p className="mt-1 text-[11px] text-white/85">
                ממוצע צוות, ימים לבודק
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExport}
              disabled={activeWorkers.length === 0 || lanes.length === 0}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-white px-4 py-2.5 text-sm font-bold hero-ink shadow-sm transition hover:bg-white/90 disabled:opacity-40 sm:flex-none"
            >
              <Download className="size-4" aria-hidden />
              ייצוא לאקסל
            </button>
            <a
              href="#load-explainer"
              className="inline-flex flex-1 items-center justify-center rounded-2xl bg-white/10 px-4 py-2.5 text-sm font-bold text-white ring-1 ring-white/35 transition hover:bg-white/20 sm:flex-none"
            >
              איך מחושב העומס?
            </a>
          </div>
        </div>
      </section>

      <div id="load-explainer">
        <LoadExplainer />
      </div>

      <div className="space-y-2.5">
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label="בחירת טווח תאריכים"
        >
          {RANGE_OPTIONS.map((opt) => (
            <Pill
              key={opt.id}
              active={range === opt.id}
              onClick={() => selectPreset(opt.id)}
            >
              {opt.id === 'custom' ? (
                <Calendar className="size-3.5" aria-hidden />
              ) : null}
              {opt.label}
            </Pill>
          ))}
        </div>
        {range === 'custom' ? (
          <div className="flex flex-wrap items-end gap-3 rounded-[18px] bg-card px-3.5 py-3 ring-1 ring-line/60">
            <label className="text-[13px]">
              <span className="mb-1 block text-ink-soft">מתאריך</span>
              <input
                type="date"
                className="rounded-xl border border-line bg-card px-2.5 py-1.5"
                value={customFrom}
                max={customTo || undefined}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </label>
            <label className="text-[13px]">
              <span className="mb-1 block text-ink-soft">עד תאריך</span>
              <input
                type="date"
                className="rounded-xl border border-line bg-card px-2.5 py-1.5"
                value={customTo}
                min={customFrom || undefined}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </label>
            {customFrom && customTo ? (
              <p className="pb-1.5 text-[13px] text-ink-soft">
                <Ltr>
                  {formatShiftDate(customFrom)} – {formatShiftDate(customTo)}
                </Ltr>
              </p>
            ) : null}
          </div>
        ) : null}

        <label className="relative block">
          <span className="sr-only">חיפוש בודק</span>
          <Search
            className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft"
            aria-hidden
          />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setWorkerPage(0)
            }}
            placeholder="חיפוש בודק…"
            className="w-full rounded-full border border-line bg-card py-2.5 pe-4 ps-10 text-sm shadow-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/25"
          />
        </label>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="סינון לפי עצימות נתיב"
          >
            {INTENSITY_OPTIONS.map((opt) => (
              <Pill
                key={opt.id}
                active={intensityFilter === opt.id}
                onClick={() => setIntensityFilter(opt.id)}
              >
                {opt.id !== 'all' ? (
                  <span
                    className="size-2 rounded-full"
                    style={{ background: INTENSITY_BAR[opt.id] }}
                    aria-hidden
                  />
                ) : null}
                {opt.label}
              </Pill>
            ))}
          </div>
          <span className="ms-auto text-[11px] text-ink-soft">
            המספרים הם ימים משוקללים
          </span>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="מיון בודקים"
        >
          <span className="text-[12px] font-semibold text-ink-soft">
            מיון:
          </span>
          {SORT_OPTIONS.map((opt) => (
            <Pill
              key={opt.id}
              active={sortKey === opt.id}
              onClick={() => toggleSort(opt.id)}
              label={`מיון לפי ${opt.label}`}
            >
              {opt.label}
              {sortKey === opt.id ? (
                sortDir === 'asc' ? (
                  <ArrowUp className="size-3.5" aria-hidden />
                ) : (
                  <ArrowDown className="size-3.5" aria-hidden />
                )
              ) : null}
            </Pill>
          ))}
        </div>
      </div>

      {data.history.length === 0 ? (
        <div className="ui-empty">
          <p className="ui-empty-title">אין שיבוצים שמורים</p>
          <p className="ui-empty-text">
            אחרי שמירת משמרות יופיע כאן מעקב הנתיבים.
          </p>
        </div>
      ) : activeWorkers.length === 0 || lanes.length === 0 ? (
        <div className="ui-empty">
          <p className="ui-empty-title">אין מספיק נתונים להצגה</p>
          <p className="ui-empty-text">חסרים בודקים פעילים או נתיבים.</p>
        </div>
      ) : filteredWorkers.length === 0 ? (
        <div className="ui-empty">
          <p className="ui-empty-title">אין בודקים שתואמים לחיפוש</p>
        </div>
      ) : (
        <>
          <p className="text-center text-[12px] leading-relaxed text-ink-soft">
            פס הצבעים מראה את חלוקת העומס: אדום קשה, כתום בינוני, ירוק קל
            יום, אפור השאר. ככה רואים במבט אחד מי סוחב את הנתיבים הקשים.
          </p>
          <ul className="grid items-start gap-3 xl:grid-cols-2">
            {pageWorkers.map(renderWorkerCard)}
          </ul>
        </>
      )}

      {workerPages > 1 ? (
        <div className="flex items-center justify-between gap-2 text-[13px]">
          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            disabled={safeWorkerPage === 0}
            onClick={() => setWorkerPage((page) => Math.max(0, page - 1))}
          >
            הקודם
          </button>
          <span className="text-ink-soft">
            עמוד <Ltr>{String(safeWorkerPage + 1)}</Ltr> מתוך{' '}
            <Ltr>{String(workerPages)}</Ltr>
          </span>
          <button
            type="button"
            className="ui-btn ui-btn-secondary"
            disabled={safeWorkerPage + 1 >= workerPages}
            onClick={() =>
              setWorkerPage((page) => Math.min(workerPages - 1, page + 1))
            }
          >
            הבא
          </button>
        </div>
      ) : null}
    </div>
  )
}
