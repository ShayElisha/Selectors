import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Lock, LockOpen, Pencil, Plus, Trash2, X } from 'lucide-react'
import {
  deleteRosterPeriodRemote,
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
import { EmptyState, FieldLabel, Ltr, SectionCard } from '../components/ui'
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

type DraftEdit = {
  id: string
  workerId: string
  date: string
  shiftModelId: string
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
  const [editing, setEditing] = useState<DraftEdit | null>(null)
  const [adding, setAdding] = useState<{
    date: string
    shiftModelId: string
  } | null>(null)
  const [addWorkerId, setAddWorkerId] = useState('')

  const department = normalizeRosterDepartment(period?.department)
  const readOnly = period?.status === 'archived'
  const models = useMemo(() => {
    if (poolModels.length > 0) return resolveShiftModels(poolModels, department)
    if (department === 'rostering' || department === module) {
      return resolveShiftModels(data.shiftModels, module)
    }
    return defaultShiftModels(department)
  }, [poolModels, data.shiftModels, department, module])

  const activeWorkers = useMemo(
    () =>
      [...poolWorkers].sort((a, b) =>
        a.fullName.localeCompare(b.fullName, 'he'),
      ),
    [poolWorkers],
  )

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

  const persist = async (next: RosterAssignment[], okMessage?: string) => {
    if (!periodId) return
    setBusy(true)
    const prev = assignments
    setAssignments(next)
    try {
      const saved = await saveRosterAssignmentsRemote(periodId, next)
      setAssignments(saved.assignments)
      setPeriod(saved.period)
      if (okMessage) notify.success(okMessage)
    } catch (e) {
      setAssignments(prev)
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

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

  const deleteUnlockedPeriod = async () => {
    if (!periodId || !period) return
    if (period.status === 'published' || period.status === 'archived') {
      notify.error('סידור נעול (פורסם) — לא ניתן למחוק')
      return
    }
    if (!confirm(`למחוק את הסידור «${period.name}»? השיבוצים יימחקו.`)) {
      return
    }
    setBusy(true)
    try {
      await deleteRosterPeriodRemote(periodId)
      notify.success('הסידור נמחק')
      window.location.assign('/roster/periods')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
      setBusy(false)
    }
  }

  const toggleLock = async (row: RosterAssignment) => {
    if (readOnly) return
    const locked = !row.locked
    const next = assignments.map((item) =>
      item.id === row.id
        ? {
            ...item,
            locked,
            source: locked ? ('locked' as const) : item.source === 'locked' ? 'manual' : item.source,
          }
        : item,
    )
    await persist(next, locked ? 'השיבוץ ננעל' : 'הנעילה בוטלה')
  }

  const removeAssignment = async (row: RosterAssignment) => {
    if (readOnly) return
    if (row.locked) {
      notify.error('יש לבטל נעילה לפני מחיקה')
      return
    }
    if (!confirm(`למחוק את השיבוץ של ${workersById.get(row.workerId)?.fullName || row.workerId}?`)) {
      return
    }
    await persist(
      assignments.filter((item) => item.id !== row.id),
      'השיבוץ נמחק',
    )
  }

  const startEdit = (row: RosterAssignment) => {
    if (readOnly) return
    if (row.locked) {
      notify.error('יש לבטל נעילה לפני עריכה')
      return
    }
    setAdding(null)
    setEditing({
      id: row.id,
      workerId: row.workerId,
      date: row.date,
      shiftModelId: row.shiftModelId,
    })
  }

  const saveEdit = async () => {
    if (!editing) return
    if (!editing.workerId) {
      notify.error('נא לבחור עובד')
      return
    }
    const duplicate = assignments.some(
      (item) =>
        item.id !== editing.id &&
        item.date === editing.date &&
        item.shiftModelId === editing.shiftModelId &&
        item.workerId === editing.workerId,
    )
    if (duplicate) {
      notify.error('העובד כבר משובץ במשבצת הזו')
      return
    }
    const sameDayOtherShift = assignments.some(
      (item) =>
        item.id !== editing.id &&
        item.date === editing.date &&
        item.workerId === editing.workerId,
    )
    if (sameDayOtherShift) {
      notify.error('העובד כבר משובץ במשמרת אחרת באותו יום')
      return
    }
    const next = assignments.map((item) =>
      item.id === editing.id
        ? {
            ...item,
            workerId: editing.workerId,
            date: editing.date,
            shiftModelId: editing.shiftModelId,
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
    setEditing(null)
    setAdding({ date, shiftModelId })
    const assignedToday = new Set(
      assignments.filter((a) => a.date === date).map((a) => a.workerId),
    )
    const firstFree = activeWorkers.find((w) => !assignedToday.has(w.id))
    setAddWorkerId(firstFree?.id || activeWorkers[0]?.id || '')
  }

  const saveAdd = async () => {
    if (!adding || !addWorkerId) {
      notify.error('נא לבחור עובד')
      return
    }
    const duplicate = assignments.some(
      (item) =>
        item.date === adding.date &&
        item.shiftModelId === adding.shiftModelId &&
        item.workerId === addWorkerId,
    )
    if (duplicate) {
      notify.error('העובד כבר משובץ במשבצת הזו')
      return
    }
    const sameDayOtherShift = assignments.some(
      (item) => item.date === adding.date && item.workerId === addWorkerId,
    )
    if (sameDayOtherShift) {
      notify.error('העובד כבר משובץ במשמרת אחרת באותו יום')
      return
    }
    const row: RosterAssignment = {
      id: `${adding.date}:${adding.shiftModelId}:${addWorkerId}`,
      periodId,
      date: adding.date,
      shiftModelId: adding.shiftModelId,
      workerId: addWorkerId,
      source: 'manual',
      locked: false,
    }
    setAdding(null)
    await persist([...assignments, row], 'שיבוץ נוסף')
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
            disabled={busy || readOnly || period.status === 'published'}
            onClick={() => void generate()}
          >
            הרץ אלגוריתם
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-ghost"
            disabled={busy || readOnly || period.status === 'published'}
            onClick={() => void publish()}
          >
            פרסום
          </button>
          {period.status !== 'published' &&
          period.status !== 'archived' ? (
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={busy}
              onClick={() => void deleteUnlockedPeriod()}
            >
              מחיקת סידור
            </button>
          ) : null}
          <Link to="/roster/periods" className="ui-btn ui-btn-ghost">
            כל התקופות
          </Link>
          <Link to="/roster/history" className="ui-btn ui-btn-ghost">
            היסטוריה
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
        <p className="mt-2 text-[12px] text-ink-soft">
          אפשר להוסיף / לערוך / לנעול / למחוק שיבוצים ידנית בכל משבצת.
          נעולים לא יידרסו בהרצת אלגוריתם מחדש.
        </p>
      </SectionCard>

      {editing ? (
        <SectionCard title="עריכת שיבוץ">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto] lg:items-end">
            <div>
              <FieldLabel htmlFor="edit-worker">עובד</FieldLabel>
              <select
                id="edit-worker"
                className="ui-field"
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
                className="ui-field"
                value={editing.date}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, date: e.target.value } : prev,
                  )
                }
              >
                {dates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="edit-shift">משמרת</FieldLabel>
              <select
                id="edit-shift"
                className="ui-field"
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
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={busy}
              onClick={() => void saveEdit()}
            >
              שמירה
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-ghost gap-1"
              disabled={busy}
              onClick={() => setEditing(null)}
            >
              <X className="size-4" aria-hidden />
              ביטול
            </button>
          </div>
        </SectionCard>
      ) : null}

      {adding ? (
        <SectionCard
          title={`הוספת שיבוץ · ${adding.date} · ${
            models.find((m) => m.id === adding.shiftModelId)?.name ||
            adding.shiftModelId
          }`}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <div>
              <FieldLabel htmlFor="add-worker">עובד</FieldLabel>
              <select
                id="add-worker"
                className="ui-field"
                value={addWorkerId}
                onChange={(e) => setAddWorkerId(e.target.value)}
              >
                {activeWorkers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={busy || !addWorkerId}
              onClick={() => void saveAdd()}
            >
              הוספה
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={busy}
              onClick={() => setAdding(null)}
            >
              ביטול
            </button>
          </div>
        </SectionCard>
      ) : null}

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
                    <td key={model.id} className="min-w-[11rem] px-2 py-2">
                      <ul className="space-y-1.5">
                        {rows.map((row) => {
                          const worker = workersById.get(row.workerId)
                          return (
                            <li
                              key={row.id}
                              className={`rounded-lg border px-2 py-1.5 ${
                                row.locked
                                  ? 'border-brand/40 bg-brand/10'
                                  : 'border-line/60 bg-surface'
                              }`}
                            >
                              <div className="text-[12px] font-medium text-ink">
                                {worker?.fullName || row.workerId}
                                {row.locked ? ' 🔒' : ''}
                              </div>
                              {!readOnly ? (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <button
                                    type="button"
                                    className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] text-ink-soft hover:bg-card hover:text-ink"
                                    title="עריכה"
                                    disabled={busy}
                                    onClick={() => startEdit(row)}
                                  >
                                    <Pencil className="size-3" aria-hidden />
                                    עריכה
                                  </button>
                                  <button
                                    type="button"
                                    className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] text-ink-soft hover:bg-card hover:text-ink"
                                    title={row.locked ? 'ביטול נעילה' : 'נעילה'}
                                    disabled={busy}
                                    onClick={() => void toggleLock(row)}
                                  >
                                    {row.locked ? (
                                      <LockOpen className="size-3" aria-hidden />
                                    ) : (
                                      <Lock className="size-3" aria-hidden />
                                    )}
                                    {row.locked ? 'שחרור' : 'נעילה'}
                                  </button>
                                  <button
                                    type="button"
                                    className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] text-red-600 hover:bg-card"
                                    title="מחיקה"
                                    disabled={busy}
                                    onClick={() => void removeAssignment(row)}
                                  >
                                    <Trash2 className="size-3" aria-hidden />
                                    מחיקה
                                  </button>
                                </div>
                              ) : null}
                            </li>
                          )
                        })}
                      </ul>
                      {!readOnly ? (
                        <button
                          type="button"
                          className="mt-1.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-brand hover:bg-brand/10"
                          disabled={busy}
                          onClick={() => startAdd(date, model.id)}
                        >
                          <Plus className="size-3" aria-hidden />
                          הוספה
                        </button>
                      ) : rows.length === 0 ? (
                        <span className="text-[12px] text-ink-soft">—</span>
                      ) : null}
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
