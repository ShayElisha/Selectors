import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Palmtree, Plus, Search, Trash2 } from 'lucide-react'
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
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  ConfirmActionButton,
  PageHeader,
} from '../components/DesignSystem'
import { FieldLabel, Ltr, SectionCard } from '../components/ui'
import {
  enabledRosterDepartments,
  normalizeRosterDepartment,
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
  const [workerSearch, setWorkerSearch] = useState('')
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
          notify.error(e instanceof Error ? e.message : 'טעינת עובדים נכשלה')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [department])

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase()
    if (!q) return workers
    return workers.filter((w) => w.fullName.toLowerCase().includes(q))
  }, [workers, workerSearch])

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

  const rangeDays = useMemo(() => {
    if (!dateFrom) return 0
    const end = dateTo || dateFrom
    const diff =
      (new Date(`${end}T12:00:00`).getTime() -
        new Date(`${dateFrom}T12:00:00`).getTime()) /
      86_400_000
    return diff >= 0 ? Math.floor(diff) + 1 : 0
  }, [dateFrom, dateTo])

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
    <div className="space-y-6">
      <PageHeader
        title="חופשות"
        description="רישום ימי חופשה לעובדים — עובדים בחופשה נחסמים אוטומטית משיבוץ"
        badge={
          <Badge tone="brand" icon={Palmtree}>
            {visible.length} ימי חופשה
          </Badge>
        }
      />

      <SectionCard
        title="רישום חופשה חדשה"
        subtitle={
          rangeDays > 0
            ? `נבחרו ${rangeDays} ימים`
            : 'בחרו תאריך התחלה וסיום'
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
              <div className="space-y-1.5">
                <FieldLabel htmlFor="vac-worker">עובד</FieldLabel>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-soft"
                    aria-hidden
                  />
                  <input
                    type="search"
                    placeholder="חיפוש עובד…"
                    value={workerSearch}
                    onChange={(e) => setWorkerSearch(e.target.value)}
                    className="ui-field mb-1.5 !min-h-[34px] ps-8 text-xs"
                  />
                </div>
                <select
                  id="vac-worker"
                  className="ui-field"
                  value={workerId}
                  onChange={(e) => setWorkerId(e.target.value)}
                >
                  {filteredWorkers.map((w) => (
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

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <FieldLabel htmlFor="vac-note">הערה</FieldLabel>
            <input
              id="vac-note"
              className="ui-field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="חופשה שנתית / מחלה / מילואים"
            />
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary gap-1.5"
            disabled={busy || !workerId || !dateFrom}
            onClick={() => void save()}
          >
            <Plus className="size-4" aria-hidden />
            רישום חופשה{rangeDays > 0 ? ` (${rangeDays} ימים)` : ''}
          </button>
        </div>
      </SectionCard>

      <SectionCard title={`רשימת חופשות (${visible.length})`}>
        {visible.length === 0 ? (
          <CompactEmpty
            icon={Palmtree}
            title="אין חופשות רשומות"
            hint="הוסיפו ימי חופשה למעלה כדי לחסום שיבוץ אוטומטית."
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {visible.map((row) => {
              const name = workerName(row.workerId)
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <AvatarInitials name={name} size="sm" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{name}</span>
                        <Badge tone="brand" icon={CalendarDays}>
                          <Ltr>{row.date}</Ltr>
                        </Badge>
                        <Badge tone="neutral">יום 1</Badge>
                      </div>
                      {row.note ? (
                        <p className="mt-0.5 text-xs text-ink-soft">{row.note}</p>
                      ) : null}
                    </div>
                  </div>
                  <ConfirmActionButton
                    label="מחיקה"
                    confirmLabel="אישור מחיקה"
                    icon={Trash2}
                    disabled={busy}
                    onConfirm={() => remove(row.id)}
                  />
                </li>
              )
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
