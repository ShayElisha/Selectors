import { useEffect, useMemo, useState } from 'react'
import {
  fetchRosterAttendanceRemote,
  saveRosterAttendanceRemote,
  type AttendanceStatus,
  type RosterAttendanceRow,
  type RosterDepartment,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const STATUS_META: Record<
  AttendanceStatus,
  { label: string; badge: string }
> = {
  pending: { label: 'ממתין לאישור', badge: 'bg-surface text-ink-soft border-line' },
  present: {
    label: 'נוכח',
    badge: 'bg-emerald-500/15 text-emerald-800 border-emerald-500/40 dark:text-emerald-200',
  },
  late: { label: 'איחור', badge: 'bg-warn/15 text-ink border-warn/40' },
  absent: { label: 'נעדר', badge: 'bg-hard/15 text-hard border-hard/40' },
  cancelled: { label: 'ביטל', badge: 'bg-hard/15 text-hard border-hard/40' },
}

export function RosterAttendancePage() {
  const { module, user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [department, setDepartment] = useState<RosterDepartment | 'all'>(() =>
    module !== 'rostering' ? module : 'all',
  )
  const [items, setItems] = useState<RosterAttendanceRow[]>([])
  const [loading, setLoading] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const res = await fetchRosterAttendanceRemote({ date, department })
      setItems(res.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת נוכחות נכשלה')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [date, department])

  const mark = async (row: RosterAttendanceRow, status: AttendanceStatus) => {
    setSavingId(row.id)
    try {
      const saved = await saveRosterAttendanceRemote({
        date: row.date,
        department: row.department,
        shiftModelId: row.shiftModelId,
        workerId: row.workerId,
        workerName: row.workerName,
        status,
        note: row.note,
      })
      setItems((prev) =>
        prev.map((it) => (it.id === row.id ? { ...it, ...saved.item } : it)),
      )
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירת נוכחות נכשלה')
    } finally {
      setSavingId(null)
    }
  }

  const counts = useMemo(() => {
    let present = 0
    let late = 0
    let absent = 0
    let pending = 0
    for (const it of items) {
      if (it.status === 'present') present += 1
      else if (it.status === 'late') late += 1
      else if (it.status === 'absent' || it.status === 'cancelled') absent += 1
      else pending += 1
    }
    return { present, late, absent, pending }
  }, [items])

  return (
    <div className="space-y-4">
      <SectionCard
        title="נוכחות לכלל המחלקות"
        subtitle="אישור נוכחות ע״י מנהלים ומעקב ישיר בסידור העבודה ובדוח ההיעדרויות"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="att-date">תאריך</FieldLabel>
            <input
              id="att-date"
              type="date"
              className="ui-field"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="att-dept">מחלקה</FieldLabel>
            <select
              id="att-dept"
              className="ui-field"
              value={department}
              onChange={(e) =>
                setDepartment(e.target.value as RosterDepartment | 'all')
              }
            >
              <option value="all">כל המחלקות</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {rosterDepartmentLabel(d)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-medium text-emerald-800 dark:text-emerald-200">
            נוכחים: {counts.present}
          </span>
          <span className="rounded-full border border-warn/40 bg-warn/15 px-3 py-1 font-medium text-ink">
            איחורים: {counts.late}
          </span>
          <span className="rounded-full border border-hard/40 bg-hard/15 px-3 py-1 font-medium text-hard">
            נעדרים / ביטולים: {counts.absent}
          </span>
          <span className="rounded-full border border-line bg-surface px-3 py-1 font-medium text-ink-soft">
            ממתינים לאישור: {counts.pending}
          </span>
        </div>
      </SectionCard>

      <SectionCard title={`משובצים לתאריך ${date} (${items.length})`}>
        {loading ? (
          <p className="text-sm text-ink-soft">טוען…</p>
        ) : items.length === 0 ? (
          <EmptyState
            title="אין משובצים לתאריך זה"
            text="לא נמצאו שיבוצים פעילים במחלקה ובתאריך שנבחרו."
          />
        ) : (
          <div className="divide-y divide-line/60">
            {items.map((row) => {
              const meta = STATUS_META[row.status]
              const disabled = savingId === row.id
              return (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink">{row.workerName}</span>
                      <span className="text-xs text-ink-soft">
                        {rosterDepartmentLabel(row.department)} · {row.shiftModelId}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.badge}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    {row.approvedBy ? (
                      <div className="mt-0.5 text-[11px] text-ink-muted">
                        אושר ע״י {row.approvedBy}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['present', 'late', 'absent', 'cancelled'] as const).map(
                      (st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={disabled}
                          className={`ui-btn px-2.5 py-1 text-xs ${
                            row.status === st ? 'ui-btn-primary' : 'ui-btn-ghost'
                          }`}
                          onClick={() => void mark(row, st)}
                        >
                          {STATUS_META[st].label}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
