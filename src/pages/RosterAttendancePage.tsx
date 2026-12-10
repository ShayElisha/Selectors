import { useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  Hourglass,
  UserCheck,
  UserX,
} from 'lucide-react'
import {
  fetchRosterAttendanceRemote,
  saveRosterAttendanceRemote,
  type AttendanceStatus,
  type RosterAttendanceRow,
  type RosterDepartment,
} from '../api'
import { useApp } from '../context/AppContext'
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  PageHeader,
  SkeletonList,
  StatTile,
  type Tone,
} from '../components/DesignSystem'
import { FieldLabel, Ltr, SectionCard } from '../components/ui'
import {
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const STATUS_META: Record<
  AttendanceStatus,
  { label: string; tone: Tone }
> = {
  pending: { label: 'ממתין לאישור', tone: 'neutral' },
  present: { label: 'נוכח', tone: 'ok' },
  late: { label: 'איחור', tone: 'warn' },
  absent: { label: 'נעדר', tone: 'hard' },
  cancelled: { label: 'ביטל', tone: 'hard' },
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
    <div className="space-y-6">
      <PageHeader
        title="נוכחות לכלל המחלקות"
        description="אישור נוכחות יומי ע״י מנהלים וסנכרון אוטומטי לדוחות ההיעדרויות"
        badge={
          <Badge tone="brand">
            <Ltr>{date}</Ltr>
          </Badge>
        }
      />

      <SectionCard title="סינון יומי">
        <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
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
      </SectionCard>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="נוכחים"
          value={counts.present}
          icon={CheckCircle2}
          tone="ok"
        />
        <StatTile
          label="איחורים"
          value={counts.late}
          icon={Clock}
          tone="warn"
        />
        <StatTile
          label="נעדרים / ביטולים"
          value={counts.absent}
          icon={UserX}
          tone="hard"
        />
        <StatTile
          label="ממתינים לאישור"
          value={counts.pending}
          icon={Hourglass}
          tone="neutral"
        />
      </div>

      <SectionCard
        title={`משובצים (${items.length})`}
        subtitle="סמנו את סטטוס הנוכחות לכל עובד"
      >
        {loading ? (
          <SkeletonList rows={4} />
        ) : items.length === 0 ? (
          <CompactEmpty
            icon={UserCheck}
            title="אין משובצים לתאריך זה"
            hint="לא נמצאו שיבוצים פעילים במחלקה ובתאריך שנבחרו."
          />
        ) : (
          <div className="-mx-4 overflow-x-auto sm:-mx-6">
            <table className="ui-table w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className="ps-4 sm:ps-6">עובד</th>
                  <th>מחלקה · משמרת</th>
                  <th>סטטוס</th>
                  <th className="pe-4 text-end sm:pe-6">סימון מהיר</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => {
                  const meta = STATUS_META[row.status]
                  const disabled = savingId === row.id
                  return (
                    <tr key={row.id}>
                      <td className="ps-4 sm:ps-6">
                        <div className="flex items-center gap-2.5">
                          <AvatarInitials name={row.workerName} size="sm" />
                          <div>
                            <div className="font-semibold text-ink">
                              {row.workerName}
                            </div>
                            {row.approvedBy ? (
                              <div className="text-[11px] text-ink-soft">
                                אושר ע״י {row.approvedBy}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="text-ink-soft">
                        {rosterDepartmentLabel(row.department)} · {row.shiftModelId}
                      </td>
                      <td>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </td>
                      <td className="pe-4 text-end sm:pe-6">
                        <div className="inline-flex flex-wrap justify-end gap-1">
                          {(['present', 'late', 'absent', 'cancelled'] as const).map(
                            (st) => (
                              <button
                                key={st}
                                type="button"
                                disabled={disabled}
                                className={`ui-btn ui-btn-sm ${
                                  row.status === st
                                    ? 'ui-btn-primary'
                                    : 'ui-btn-secondary'
                                }`}
                                onClick={() => void mark(row, st)}
                              >
                                {STATUS_META[st].label}
                              </button>
                            ),
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
