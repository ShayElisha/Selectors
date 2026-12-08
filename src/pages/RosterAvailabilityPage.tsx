import { useEffect, useMemo, useState } from 'react'
import {
  deleteRosterAvailabilityRemote,
  fetchRosterAvailabilityRemote,
  fetchRosterPoolWorkersRemote,
  upsertRosterAvailabilityRemote,
  type RosterAvailability,
  type RosterDepartment,
  type RosterPoolWorker,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  ROSTER_DEPARTMENTS,
  normalizeRosterDepartment,
  rosterDepartmentLabel,
  type RosterDepartment as Dept,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const KINDS: { id: RosterAvailability['kind']; label: string }[] = [
  { id: 'off', label: 'לא זמין' },
  { id: 'prefer_off', label: 'מעדיף לא' },
  { id: 'prefer_on', label: 'מעדיף כן' },
  { id: 'must_work', label: 'חייב לעבוד' },
]

function enabledDepartments(modules: Record<string, boolean> | undefined): Dept[] {
  return ROSTER_DEPARTMENTS.filter((id) => {
    if (id === 'rostering') return true
    return Boolean(modules?.[id])
  })
}

export function RosterAvailabilityPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledDepartments(user?.modules),
    [user?.modules],
  )
  const [department, setDepartment] = useState<RosterDepartment>('rostering')
  const [workers, setWorkers] = useState<RosterPoolWorker[]>([])
  const [items, setItems] = useState<RosterAvailability[]>([])
  const [workerId, setWorkerId] = useState('')
  const [date, setDate] = useState('')
  const [kind, setKind] = useState<RosterAvailability['kind']>('off')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!departments.includes(department) && departments[0]) {
      setDepartment(departments[0])
    }
  }, [departments, department])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await fetchRosterPoolWorkersRemote(department)
        if (cancelled) return
        setWorkers(data.items)
        setWorkerId((prev) =>
          data.items.some((w) => w.id === prev)
            ? prev
            : data.items[0]?.id || '',
        )
      } catch (e) {
        if (!cancelled) {
          notify.error(
            e instanceof Error ? e.message : 'טעינת עובדים מהמחלקה נכשלה',
          )
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [department])

  const reload = async () => {
    try {
      const data = await fetchRosterAvailabilityRemote()
      setItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת זמינות נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const nameOf = (id: string) =>
    workers.find((w) => w.id === id)?.fullName || id

  const add = async () => {
    if (!workerId || !date) {
      notify.error('נא לבחור עובד ותאריך')
      return
    }
    setBusy(true)
    try {
      await upsertRosterAvailabilityRemote({ workerId, date, kind })
      notify.success('הזמינות נשמרה')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    setBusy(true)
    try {
      await deleteRosterAvailabilityRemote(id)
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="זמינות עובדים"
        subtitle="עובדים נמשכים ממסד הנתונים של המחלקה שנבחרה"
      >
        <div className="mb-3 max-w-xs">
          <FieldLabel htmlFor="av-dept">מחלקה</FieldLabel>
          <select
            id="av-dept"
            className="ui-field"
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
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
          <div>
            <FieldLabel htmlFor="av-worker">עובד</FieldLabel>
            <select
              id="av-worker"
              className="ui-field"
              value={workerId}
              onChange={(e) => setWorkerId(e.target.value)}
            >
              {workers.length === 0 ? (
                <option value="">אין עובדים במחלקה</option>
              ) : (
                workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="av-date">תאריך</FieldLabel>
            <input
              id="av-date"
              type="date"
              className="ui-field"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="av-kind">סוג</FieldLabel>
            <select
              id="av-kind"
              className="ui-field"
              value={kind}
              onChange={(e) =>
                setKind(e.target.value as RosterAvailability['kind'])
              }
            >
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy || !workerId}
            onClick={() => void add()}
          >
            הוספה
          </button>
        </div>
      </SectionCard>

      <SectionCard title="רשומות">
        {items.length === 0 ? (
          <EmptyState title="אין רשומות זמינות" text="הוסיפו חסימה או העדפה למעלה." />
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-2 text-sm"
              >
                <span>
                  {nameOf(item.workerId)} · {item.date} ·{' '}
                  {KINDS.find((k) => k.id === item.kind)?.label || item.kind}
                </span>
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost"
                  disabled={busy}
                  onClick={() => void remove(item.id)}
                >
                  מחיקה
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
