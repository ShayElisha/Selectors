import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  fetchRosterPeriodRemote,
  fetchRosterPoolWorkersRemote,
  generateRosterPeriodRemote,
  publishRosterPeriodRemote,
  saveRosterAssignmentsRemote,
  type RosterAssignment,
  type RosterPeriod,
  type RosterPoolWorker,
  type RosterReport,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, Ltr, SectionCard } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  normalizeRosterDepartment,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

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

export function RosterBoardPage() {
  const { periodId = '' } = useParams()
  const { data, module } = useApp()

  const [period, setPeriod] = useState<RosterPeriod | null>(null)
  const [assignments, setAssignments] = useState<RosterAssignment[]>([])
  const [report, setReport] = useState<RosterReport | null>(null)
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
  const [busy, setBusy] = useState(false)

  const department = normalizeRosterDepartment(period?.department)
  const models = useMemo(() => {
    if (poolModels.length > 0) return resolveShiftModels(poolModels, department)
    if (department === 'rostering' || department === module) {
      return resolveShiftModels(data.shiftModels, module)
    }
    return defaultShiftModels(department)
  }, [poolModels, data.shiftModels, department, module])

  const workersById = useMemo(() => {
    const map = new Map<string, { fullName: string }>()
    for (const w of poolWorkers) map.set(w.id, w)
    for (const w of data.workers) {
      if (!map.has(w.id)) map.set(w.id, w)
    }
    return map
  }, [data.workers, poolWorkers])

  const reload = async () => {
    if (!periodId) return
    try {
      const bundle = await fetchRosterPeriodRemote(periodId)
      setPeriod(bundle.period)
      setAssignments(bundle.assignments)
      setReport(bundle.period.lastReport || null)
      const dept = normalizeRosterDepartment(bundle.period.department)
      const pool = await fetchRosterPoolWorkersRemote(dept).catch(() => null)
      if (pool) {
        setPoolWorkers(pool.items)
        setPoolModels(pool.shiftModels || [])
      }
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת הלוח נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [periodId])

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

  const generate = async () => {
    if (!periodId) return
    setBusy(true)
    try {
      const result = await generateRosterPeriodRemote(periodId, {
        keepLocked: true,
      })
      setPeriod(result.period)
      setAssignments(result.assignments)
      setReport(result.report)
      notify.success(`סידור נוצר · כיסוי ${result.report.coveragePct}%`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'הרצת האלגוריתם נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const publish = async () => {
    if (!periodId) return
    if (!confirm('לפרסם את הסידור לעובדים?')) return
    setBusy(true)
    try {
      const result = await publishRosterPeriodRemote(periodId)
      setPeriod(result.period)
      notify.success('הסידור פורסם')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'פרסום נכשל')
    } finally {
      setBusy(false)
    }
  }

  const toggleLock = async (row: RosterAssignment) => {
    const next = assignments.map((item) =>
      item.id === row.id
        ? {
            ...item,
            locked: !item.locked,
            source: !item.locked ? ('locked' as const) : item.source,
          }
        : item,
    )
    setAssignments(next)
    try {
      await saveRosterAssignmentsRemote(periodId, next)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
      void reload()
    }
  }

  if (!period) {
    return (
      <SectionCard title="לוח סידור">
        <EmptyState title="טוען תקופה…" text="או שהתקופה לא נמצאה." />
      </SectionCard>
    )
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title={period.name}
        subtitle={`${rosterDepartmentLabel(period.department)} · ${period.fromDate} – ${period.toDate} · ${period.status}`}
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy || period.status === 'published'}
            onClick={() => void generate()}
          >
            הרץ אלגוריתם
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-ghost"
            disabled={busy || period.status === 'published'}
            onClick={() => void publish()}
          >
            פרסום
          </button>
          <Link to="/roster/periods" className="ui-btn ui-btn-ghost">
            כל התקופות
          </Link>
        </div>
        {report ? (
          <p className="mt-3 text-sm text-ink-soft">
            כיסוי {report.coveragePct}% ({report.filled}/{report.required})
            {report.warnings.length
              ? ` · ${report.warnings.length} אזהרות`
              : ''}
          </p>
        ) : null}
      </SectionCard>

      <div className="overflow-x-auto rounded-xl border border-line/70 bg-card">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-line/60 bg-surface/60 text-right">
              <th className="px-3 py-2 font-semibold">תאריך</th>
              {models.map((model) => (
                <th key={model.id} className="px-3 py-2 font-semibold">
                  {model.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dates.map((date) => (
              <tr key={date} className="border-b border-line/40 align-top">
                <td className="whitespace-nowrap px-3 py-2 text-ink-soft">
                  <Ltr>{date}</Ltr>
                </td>
                {models.map((model) => {
                  const rows = bySlot.get(`${date}::${model.id}`) || []
                  return (
                    <td key={model.id} className="px-2 py-2">
                      {rows.length === 0 ? (
                        <span className="text-[12px] text-ink-soft">—</span>
                      ) : (
                        <ul className="space-y-1">
                          {rows.map((row) => {
                            const worker = workersById.get(row.workerId)
                            return (
                              <li key={row.id}>
                                <button
                                  type="button"
                                  className={`rounded-lg px-2 py-1 text-right text-[12px] ${
                                    row.locked
                                      ? 'bg-brand/15 text-brand'
                                      : 'bg-surface text-ink'
                                  }`}
                                  title={
                                    row.locked
                                      ? 'לחיצה לביטול נעילה'
                                      : 'לחיצה לנעילה'
                                  }
                                  disabled={period.status === 'published'}
                                  onClick={() => void toggleLock(row)}
                                >
                                  {worker?.fullName || row.workerId}
                                  {row.locked ? ' 🔒' : ''}
                                </button>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
