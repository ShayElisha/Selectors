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
import { AvailabilityGrid } from '../components/AvailabilityGrid'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const KINDS: { id: RosterAvailability['kind']; label: string; hint: string }[] =
  [
    { id: 'off', label: 'לא זמין', hint: 'חסימה קשיחה — לא ישובץ' },
    { id: 'prefer_off', label: 'מעדיף לא', hint: 'העדפה רכה' },
    { id: 'prefer_on', label: 'מעדיף כן', hint: 'העדפה רכה' },
    { id: 'must_work', label: 'חייב לעבוד', hint: 'עדיפות גבוהה לשיבוץ' },
  ]

const WEEKDAYS = [
  { id: 0, label: 'א׳' },
  { id: 1, label: 'ב׳' },
  { id: 2, label: 'ג׳' },
  { id: 3, label: 'ד׳' },
  { id: 4, label: 'ה׳' },
  { id: 5, label: 'ו׳' },
  { id: 6, label: 'ש׳' },
]

type ScopeMode = 'day' | 'range'


export function RosterAvailabilityPage() {
  const { data, module, user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [viewMode, setViewMode] = useState<'personal' | 'team'>(() =>
    module !== 'rostering' ? 'personal' : 'team',
  )
  const [department, setDepartment] = useState<RosterDepartment>(() =>
    module !== 'rostering' ? normalizeRosterDepartment(module) : 'selectors',
  )
  const [workers, setWorkers] = useState<RosterPoolWorker[]>([])
  const [poolModels, setPoolModels] = useState<
    Array<{
      id: string
      name: string
      startMinutes: number
      endMinutes: number
      order: number
    }>
  >([])
  const [items, setItems] = useState<RosterAvailability[]>([])
  const [workerQuery, setWorkerQuery] = useState('')
  const [workerId, setWorkerId] = useState('')
  const [scopeMode, setScopeMode] = useState<ScopeMode>('day')
  const [date, setDate] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [weekdays, setWeekdays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6])
  const [shiftModelId, setShiftModelId] = useState('')
  const [kind, setKind] = useState<RosterAvailability['kind']>('off')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const models = useMemo(() => {
    if (poolModels.length > 0) {
      return resolveShiftModels(poolModels, department)
    }
    if (department === module) {
      return resolveShiftModels(data.shiftModels, module)
    }
    return defaultShiftModels(department)
  }, [poolModels, data.shiftModels, department, module])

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
        setPoolModels(pool.shiftModels || [])
        setWorkerId((prev) =>
          pool.items.some((w) => w.id === prev)
            ? prev
            : pool.items[0]?.id || '',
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

  const filteredWorkers = useMemo(() => {
    const q = workerQuery.trim().toLowerCase()
    if (!q) return workers
    return workers.filter(
      (w) =>
        w.fullName.toLowerCase().includes(q) ||
        (w.phone || '').includes(q),
    )
  }, [workers, workerQuery])

  const selectedWorker = useMemo(
    () => workers.find((w) => w.id === workerId) || null,
    [workers, workerId],
  )

  const reload = async () => {
    try {
      const data = await fetchRosterAvailabilityRemote(
        workerId ? { workerId } : undefined,
      )
      setItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת אילוצים נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [workerId])

  const toggleWeekday = (id: number) => {
    setWeekdays((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id].sort(),
    )
  }

  const add = async () => {
    if (!workerId) {
      notify.error('נא לבחור עובד')
      return
    }
    if (scopeMode === 'day' && !date) {
      notify.error('נא לבחור תאריך')
      return
    }
    if (scopeMode === 'range' && (!dateFrom || !dateTo)) {
      notify.error('נא למלא טווח תאריכים')
      return
    }
    if (scopeMode === 'range' && dateFrom > dateTo) {
      notify.error('תאריך ההתחלה אחרי תאריך הסיום')
      return
    }
    if (scopeMode === 'range' && weekdays.length === 0) {
      notify.error('בחרו לפחות יום אחד בטווח')
      return
    }

    setBusy(true)
    try {
      const result = await bulkUpsertRosterAvailabilityRemote({
        workerId,
        kind,
        note: note.trim() || undefined,
        shiftModelId: shiftModelId || null,
        ...(scopeMode === 'day'
          ? { date }
          : {
              dateFrom,
              dateTo,
              weekdays:
                weekdays.length === 7 ? undefined : [...weekdays],
            }),
      })
      notify.success(
        result.count === 1
          ? 'האילוץ נשמר'
          : `נשמרו ${result.count} אילוצים לעובד`,
      )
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
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const nameOf = (id: string) =>
    workers.find((w) => w.id === id)?.fullName || id

  const shiftLabel = (id: string | null | undefined) => {
    if (!id) return 'כל המשמרות'
    return models.find((m) => m.id === id)?.name || id
  }

  const myWorkerId = user?.id || ''
  const activeGridWorkerId = viewMode === 'personal' ? myWorkerId : workerId
  const gridItems = useMemo(
    () => items.filter((it) => it.workerId === activeGridWorkerId),
    [items, activeGridWorkerId],
  )

  const toggleGridCell = async (
    cellDate: string,
    cellShiftModelId: string,
    currentlyBlocked: boolean,
    existingId?: string,
  ) => {
    if (!activeGridWorkerId) {
      notify.error('לא זוהה עובד לשמירה')
      return
    }
    try {
      if (currentlyBlocked && existingId) {
        await deleteRosterAvailabilityRemote(existingId)
      } else {
        await bulkUpsertRosterAvailabilityRemote({
          workerId: activeGridWorkerId,
          kind: 'off',
          dateFrom: cellDate,
          dateTo: cellDate,
          shiftModelId: cellShiftModelId,
        })
      }
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'עדכון זמינות נכשל')
    }
  }

  return (
    <div className="space-y-4">
      {module === 'rostering' ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`ui-btn ${viewMode === 'personal' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
            onClick={() => setViewMode('personal')}
          >
            האילוצים האישיים שלי
          </button>
          <button
            type="button"
            className={`ui-btn ${viewMode === 'team' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
            onClick={() => setViewMode('team')}
          >
            ניהול אילוצי עובדים
          </button>
        </div>
      ) : null}

      {module !== 'rostering' || viewMode === 'personal' ? (
        <AvailabilityGrid
          shiftModels={models}
          items={gridItems}
          onToggle={toggleGridCell}
          busy={busy}
          title="האילוצים האישיים שלי"
          subtitle="הכל מסומן בירוק (יכול) · לחיצה על משבצת מסמנת באדום (לא יכול) או מחזירה לירוק"
        />
      ) : (
        <>
          {workerId ? (
            <AvailabilityGrid
              shiftModels={models}
              items={gridItems}
              onToggle={toggleGridCell}
              busy={busy}
              title={`טבלת זמינות — ${nameOf(workerId)}`}
              subtitle="ירוק = יכול · לחיצה על משבצת מסמנת באדום (לא יכול) או מחזירה לירוק"
            />
          ) : null}

          <SectionCard
            title="הזנת אילוצים ידנית לעובד"
            subtitle="בחרו עובד מהמחלקה והגדירו חסימות / העדפות ליום או לטווח תאריכים"
          >
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div>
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
          <div>
            <FieldLabel htmlFor="av-search">חיפוש עובד</FieldLabel>
            <input
              id="av-search"
              className="ui-field"
              value={workerQuery}
              onChange={(e) => setWorkerQuery(e.target.value)}
              placeholder="שם או טלפון"
            />
          </div>
        </div>

        <div className="mb-4">
          <FieldLabel htmlFor="av-worker">עובד</FieldLabel>
          <select
            id="av-worker"
            className="ui-field"
            value={workerId}
            onChange={(e) => setWorkerId(e.target.value)}
          >
            {filteredWorkers.length === 0 ? (
              <option value="">אין עובדים</option>
            ) : (
              filteredWorkers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.fullName}
                  {w.phone ? ` · ${w.phone}` : ''}
                </option>
              ))
            )}
          </select>
          {selectedWorker ? (
            <p className="mt-1 text-[12px] text-ink-soft">
              מזינים אילוצים עבור{' '}
              <span className="font-semibold text-ink">
                {selectedWorker.fullName}
              </span>
            </p>
          ) : null}
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={`ui-btn ${scopeMode === 'day' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
            onClick={() => setScopeMode('day')}
          >
            יום בודד
          </button>
          <button
            type="button"
            className={`ui-btn ${scopeMode === 'range' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
            onClick={() => setScopeMode('range')}
          >
            טווח ימים
          </button>
        </div>

        {scopeMode === 'day' ? (
          <div className="mb-4 max-w-xs">
            <FieldLabel htmlFor="av-date">תאריך</FieldLabel>
            <input
              id="av-date"
              type="date"
              className="ui-field"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        ) : (
          <div className="mb-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="av-from">מתאריך</FieldLabel>
                <input
                  id="av-from"
                  type="date"
                  className="ui-field"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="av-to">עד תאריך</FieldLabel>
                <input
                  id="av-to"
                  type="date"
                  className="ui-field"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
            </div>
            <div>
              <FieldLabel>ימים בתוך הטווח</FieldLabel>
              <div className="mt-2 flex flex-wrap gap-2">
                {WEEKDAYS.map((d) => {
                  const on = weekdays.includes(d.id)
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={`rounded-xl border px-3 py-2 text-sm ${
                        on
                          ? 'border-brand bg-brand/10 font-semibold text-brand'
                          : 'border-line/70 text-ink-soft'
                      }`}
                      onClick={() => toggleWeekday(d.id)}
                    >
                      {d.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end">
          <div>
            <FieldLabel htmlFor="av-kind">סוג אילוץ</FieldLabel>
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
            <p className="mt-1 text-[11px] text-ink-soft">
              {KINDS.find((k) => k.id === kind)?.hint}
            </p>
          </div>
          <div>
            <FieldLabel htmlFor="av-shift">משמרת (אופציונלי)</FieldLabel>
            <select
              id="av-shift"
              className="ui-field"
              value={shiftModelId}
              onChange={(e) => setShiftModelId(e.target.value)}
            >
              <option value="">כל המשמרות ביום</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="av-note">הערה</FieldLabel>
            <input
              id="av-note"
              className="ui-field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="למשל חופשה / לימודים"
            />
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy || !workerId}
            onClick={() => void add()}
          >
            שמירת אילוץ
          </button>
        </div>
      </SectionCard>

      <SectionCard
        title={
          selectedWorker
            ? `אילוצים של ${selectedWorker.fullName}`
            : 'אילוצים'
        }
      >
        {items.length === 0 ? (
          <EmptyState
            title="אין אילוצים לעובד"
            text="בחרו עובד והוסיפו יום או טווח ימים למעלה."
          />
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-2 text-sm"
              >
                <div>
                  <div className="font-medium text-ink">
                    {item.date}
                    {' · '}
                    {KINDS.find((k) => k.id === item.kind)?.label || item.kind}
                    {' · '}
                    {shiftLabel(item.shiftModelId)}
                  </div>
                  <div className="text-[12px] text-ink-soft">
                    {nameOf(item.workerId)}
                    {item.note ? ` · ${item.note}` : ''}
                  </div>
                </div>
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
        </>
      )}
    </div>
  )
}
