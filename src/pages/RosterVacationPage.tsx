import { useEffect, useMemo, useState } from 'react'
import {
  bulkUpsertRosterAvailabilityRemote,
  deleteRosterAvailabilityRemote,
  fetchRosterAvailabilityRemote,
  fetchRosterPoolWorkersRemote,
  type RosterAvailability,
  type RosterDepartment,
  type RosterPoolWorker,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

/** Manager vacation board — availability rows with kind=vacation. */
export function RosterVacationPage() {
  const { user, module } = useApp()
  const isSelfScoped = module !== 'rostering'
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [department, setDepartment] = useState<RosterDepartment>(() =>
    isSelfScoped ? normalizeRosterDepartment(module) : 'selectors',
  )
  const [workers, setWorkers] = useState<RosterPoolWorker[]>([])
  const [workerId, setWorkerId] = useState(() => (isSelfScoped ? user?.id || '' : ''))
  const [items, setItems] = useState<RosterAvailability[]>([])
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [note, setNote] = useState('')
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
        const pool = await fetchRosterPoolWorkersRemote(department)
        if (cancelled) return
        setWorkers(pool.items)
        if (isSelfScoped) {
          setWorkerId(user?.id || '')
        } else {
          setWorkerId((prev) =>
            pool.items.some((w) => w.id === prev)
              ? prev
              : pool.items[0]?.id || '',
          )
        }
      } catch (e) {
        if (!cancelled) {
          notify.error(
            e instanceof Error ? e.message : 'טעינת עובדים נכשלה',
          )
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [department])

  const reload = async () => {
    const data = await fetchRosterAvailabilityRemote({ kind: 'vacation' })
    setItems(data.items)
  }

  useEffect(() => {
    void reload().catch((e) =>
      notify.error(e instanceof Error ? e.message : 'טעינת חופשות נכשלה'),
    )
  }, [])

  const visible = useMemo(() => {
    if (!workerId) return items
    return items.filter((row) => row.workerId === workerId)
  }, [items, workerId])

  const workerName = (id: string) =>
    workers.find((w) => w.id === id)?.fullName || id

  const save = async () => {
    if (!workerId || !dateFrom) {
      notify.error('נא לבחור עובד ותאריך')
      return
    }
    setBusy(true)
    try {
      await bulkUpsertRosterAvailabilityRemote({
        workerId,
        kind: 'vacation',
        dateFrom,
        dateTo: dateTo || dateFrom,
        note: note.trim() || 'חופשה',
      })
      notify.success('חופשה נרשמה')
      setNote('')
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
      notify.success('חופשה נמחקה')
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
        title="חופשות"
        subtitle="רישום ימי חופשה לעובדים — לא ישובצו בימים אלה"
      >
        <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {!isSelfScoped ? (
            <>
              <div>
                <FieldLabel htmlFor="vac-dept">מחלקה</FieldLabel>
                <select
                  id="vac-dept"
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
              <div>
                <FieldLabel htmlFor="vac-worker">עובד</FieldLabel>
                <select
                  id="vac-worker"
                  className="ui-field"
                  value={workerId}
                  onChange={(e) => setWorkerId(e.target.value)}
                >
                  {workers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}
          <div>
            <FieldLabel htmlFor="vac-from">מתאריך</FieldLabel>
            <input
              id="vac-from"
              type="date"
              className="ui-field"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="vac-to">עד תאריך</FieldLabel>
            <input
              id="vac-to"
              type="date"
              className="ui-field"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
        </div>
        <div className="mb-3 max-w-xl">
          <FieldLabel htmlFor="vac-note">הערה</FieldLabel>
          <input
            id="vac-note"
            className="ui-field"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="חופשה שנתית / מחלה וכו׳"
          />
        </div>
        <button
          type="button"
          className="ui-btn ui-btn-primary"
          disabled={busy || !workerId}
          onClick={() => void save()}
        >
          רישום חופשה
        </button>
      </SectionCard>

      <SectionCard title="רשימת חופשות">
        {visible.length === 0 ? (
          <EmptyState title="אין חופשות" text="רשמו חופשה למעלה." />
        ) : (
          <ul className="divide-y divide-line/60">
            {visible.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="text-sm">
                  <span className="font-medium text-ink">
                    {workerName(row.workerId)}
                  </span>
                  <span className="ms-2 text-ink-soft">{row.date}</span>
                  {row.note ? (
                    <span className="ms-2 text-[12px] text-ink-soft">
                      · {row.note}
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost"
                  disabled={busy}
                  onClick={() => void remove(row.id)}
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
