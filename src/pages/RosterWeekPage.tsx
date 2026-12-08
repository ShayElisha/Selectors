import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchRosterPeriodRemote,
  fetchRosterPeriodsRemote,
  fetchRosterPoolWorkersRemote,
  type RosterAssignment,
  type RosterDepartment,
  type RosterPeriod,
  type RosterPoolWorker,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, Ltr, SectionCard } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  ROSTER_DEPARTMENTS,
  normalizeRosterDepartment,
  rosterDepartmentLabel,
  type RosterDepartment as Dept,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

function enabledDepartments(modules: Record<string, boolean> | undefined): Dept[] {
  return ROSTER_DEPARTMENTS.filter((id) => {
    if (id === 'rostering') return true
    return Boolean(modules?.[id])
  })
}

function startOfWeekISO(base = new Date()) {
  const d = new Date(base)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  return toISO(d)
}

function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function addDaysISO(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + days)
  return toISO(d)
}

function weekDates(from: string) {
  return Array.from({ length: 7 }, (_, i) => addDaysISO(from, i))
}

const DAY_LABELS = ['ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳', 'א׳']

export function RosterWeekPage() {
  const { data, module, user } = useApp()
  const departments = useMemo(
    () => enabledDepartments(user?.modules),
    [user?.modules],
  )
  const [department, setDepartment] = useState<RosterDepartment | 'all'>('all')
  const [weekStart, setWeekStart] = useState(startOfWeekISO)
  const [period, setPeriod] = useState<RosterPeriod | null>(null)
  const [assignments, setAssignments] = useState<RosterAssignment[]>([])
  const [poolWorkers, setPoolWorkers] = useState<RosterPoolWorker[]>([])
  const [poolModels, setPoolModels] = useState<
    Array<{
      id: string
      name: string
      startMinutes: number
      endMinutes: number
      order: number
    }>
  >([])
  const [loading, setLoading] = useState(true)

  const models = useMemo(() => {
    if (department !== 'all' && poolModels.length > 0) {
      return resolveShiftModels(poolModels, department)
    }
    if (department === 'all' || department === 'rostering' || department === module) {
      return resolveShiftModels(data.shiftModels, module)
    }
    return defaultShiftModels(department)
  }, [poolModels, data.shiftModels, department, module])

  const dates = useMemo(() => weekDates(weekStart), [weekStart])
  const weekEnd = dates[6] || weekStart

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const [periods, pool] = await Promise.all([
          fetchRosterPeriodsRemote(),
          fetchRosterPoolWorkersRemote(
            department === 'all' ? undefined : department,
          ).catch(() => null),
        ])
        if (cancelled) return
        if (pool) {
          setPoolWorkers(pool.items)
          setPoolModels(pool.shiftModels || [])
        } else {
          setPoolWorkers([])
          setPoolModels([])
        }
        const scoped =
          department === 'all'
            ? periods.items
            : periods.items.filter(
                (p) =>
                  normalizeRosterDepartment(p.department) === department,
              )
        const match =
          scoped.find(
            (p) =>
              (p.status === 'published' || p.status === 'ready') &&
              p.fromDate <= weekEnd &&
              p.toDate >= weekStart,
          ) ||
          scoped.find(
            (p) => p.fromDate <= weekEnd && p.toDate >= weekStart,
          ) ||
          null
        setPeriod(match)
        if (match) {
          const bundle = await fetchRosterPeriodRemote(match.id)
          if (!cancelled) setAssignments(bundle.assignments)
        } else {
          setAssignments([])
        }
      } catch (e) {
        if (!cancelled) {
          notify.error(e instanceof Error ? e.message : 'טעינת הלוח נכשלה')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [weekStart, weekEnd, department])

  const bySlot = useMemo(() => {
    const map = new Map<string, RosterAssignment[]>()
    for (const row of assignments) {
      if (row.date < weekStart || row.date > weekEnd) continue
      const key = `${row.date}::${row.shiftModelId}`
      const list = map.get(key) || []
      list.push(row)
      map.set(key, list)
    }
    return map
  }, [assignments, weekStart, weekEnd])

  const nameOf = (workerId: string) =>
    poolWorkers.find((w) => w.id === workerId)?.fullName || workerId

  const workersByModule = useMemo(() => {
    const groups = new Map<string, RosterPoolWorker[]>()
    for (const w of poolWorkers) {
      const key = w.sourceModule || 'other'
      const list = groups.get(key) || []
      list.push(w)
      groups.set(key, list)
    }
    return [...groups.entries()]
  }, [poolWorkers])

  return (
    <div className="space-y-4">
      <SectionCard
        title="לוח משמרות שבועי"
        subtitle="תצוגה לפי מחלקה — כל מחלקה עם סידור ודרישות משמרת משלה"
      >
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <FieldLabel htmlFor="week-dept">מחלקה</FieldLabel>
            <select
              id="week-dept"
              className="ui-field"
              value={department}
              onChange={(e) => {
                const v = e.target.value
                setDepartment(
                  v === 'all' ? 'all' : normalizeRosterDepartment(v),
                )
              }}
            >
              <option value="all">הכל</option>
              {departments.map((id) => (
                <option key={id} value={id}>
                  {rosterDepartmentLabel(id)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="week-start">תחילת שבוע</FieldLabel>
            <input
              id="week-start"
              type="date"
              className="ui-field"
              value={weekStart}
              onChange={(e) => setWeekStart(startOfWeekISO(new Date(`${e.target.value}T12:00:00`)))}
            />
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-ghost"
            onClick={() => setWeekStart(startOfWeekISO())}
          >
            השבוע הנוכחי
          </button>
          <Link to="/roster/periods" className="ui-btn ui-btn-ghost">
            תקופות סידור
          </Link>
          <Link to="/roster/coverage" className="ui-btn ui-btn-ghost">
            דרישות משמרת
          </Link>
        </div>
        {period ? (
          <p className="mt-3 text-sm text-ink-soft">
            מציג «{period.name}» · {rosterDepartmentLabel(period.department)} (
            {period.status})
          </p>
        ) : (
          <p className="mt-3 text-sm text-ink-soft">
            אין תקופת סידור חופפת לשבוע הזה —{' '}
            <Link to="/roster/periods" className="text-brand underline">
              צרו תקופה למחלקה
            </Link>
          </p>
        )}
      </SectionCard>

      <div className="overflow-x-auto rounded-xl border border-line/70 bg-card">
        {loading ? (
          <p className="p-4 text-sm text-ink-soft">טוען לוח…</p>
        ) : (
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-line/60 bg-surface/60 text-right">
                <th className="px-3 py-2 font-semibold">משמרת</th>
                {dates.map((date, i) => (
                  <th key={date} className="px-3 py-2 font-semibold">
                    {DAY_LABELS[i]}
                    <div className="text-[11px] font-normal text-ink-soft">
                      <Ltr>{date.slice(5)}</Ltr>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {models.map((model) => (
                <tr key={model.id} className="border-b border-line/40 align-top">
                  <td className="whitespace-nowrap px-3 py-2 font-medium">
                    {model.name}
                  </td>
                  {dates.map((date) => {
                    const rows = bySlot.get(`${date}::${model.id}`) || []
                    return (
                      <td key={date} className="px-2 py-2">
                        {rows.length === 0 ? (
                          <span className="text-[12px] text-ink-soft">—</span>
                        ) : (
                          <ul className="space-y-1">
                            {rows.map((row) => (
                              <li
                                key={row.id}
                                className="rounded-lg bg-surface px-2 py-1 text-[12px]"
                              >
                                {nameOf(row.workerId)}
                                {row.locked ? ' 🔒' : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <SectionCard
        title="עובדים ממסדי המחלקות"
        subtitle="נמשכים חי ממסדי Mongo של סלקטורים / בודקים / מאבטחים / סידור"
      >
        {poolWorkers.length === 0 ? (
          <EmptyState
            title="אין עובדים"
            text="בדקו שמודולי המחלקות פתוחים ויש עובדים פעילים במסדים שלהם."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {workersByModule.map(([mod, list]) => (
              <div key={mod} className="rounded-xl border border-line/70 p-3">
                <h3 className="mb-2 text-sm font-bold text-ink">
                  {rosterDepartmentLabel(mod)}
                  <span className="ms-1 font-normal text-ink-soft">
                    ({list.length})
                  </span>
                </h3>
                <ul className="space-y-1 text-[13px] text-ink-soft">
                  {list.slice(0, 12).map((w) => (
                    <li key={w.id}>{w.fullName}</li>
                  ))}
                  {list.length > 12 ? (
                    <li>ועוד {list.length - 12}…</li>
                  ) : null}
                </ul>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
