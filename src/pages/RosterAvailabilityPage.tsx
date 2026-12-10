import { useEffect, useMemo, useState } from 'react'
import { CalendarOff, Plus, Search, Trash2 } from 'lucide-react'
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
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  ConfirmActionButton,
  PageHeader,
  SegmentedControl,
  ToggleChip,
  type Tone,
} from '../components/DesignSystem'
import { FieldLabel, Ltr, SectionCard } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  enabledRosterDepartments,
  normalizeRosterDepartment,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const KINDS: {
  id: RosterAvailability['kind']
  label: string
  hint: string
  tone: Tone
}[] = [
  { id: 'off', label: 'לא זמין', hint: 'חסימה קשיחה — לא ישובץ', tone: 'hard' },
  { id: 'prefer_off', label: 'מעדיף לא', hint: 'העדפה רכה', tone: 'warn' },
  { id: 'prefer_on', label: 'מעדיף כן', hint: 'העדפה רכה', tone: 'ok' },
  { id: 'must_work', label: 'חייב לעבוד', hint: 'עדיפות גבוהה לשיבוץ', tone: 'brand' },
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
          pool.items.some((w) => w.id === prev) ? prev : pool.items[0]?.id || '',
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
        w.fullName.toLowerCase().includes(q) || (w.phone || '').includes(q),
    )
  }, [workers, workerQuery])

  const selectedWorker = useMemo(
    () => workers.find((w) => w.id === workerId) || null,
    [workers, workerId],
  )

  const reload = async () => {
    try {
      const targetId =
        module !== 'rostering' || viewMode === 'personal'
          ? user?.id || ''
          : workerId
      const res = await fetchRosterAvailabilityRemote(
        targetId ? { workerId: targetId } : undefined,
      )
      setItems(res.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת אילוצים נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [workerId, viewMode, module])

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
              weekdays: weekdays.length === 7 ? undefined : [...weekdays],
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
  const activeGridWorkerId =
    module !== 'rostering' || viewMode === 'personal' ? myWorkerId : workerId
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
    <div className="space-y-6">
      <PageHeader
        title={
          module !== 'rostering' || viewMode === 'personal'
            ? 'האילוצים האישיים שלי'
            : 'ניהול אילוצי עובדים'
        }
        description="סימון זמינות שבועית בלחיצה והזנת חסימות או העדפות לתאריכים וטווחים"
        actions={
          module === 'rostering' ? (
            <SegmentedControl
              ariaLabel="תצוגת אילוצים"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: 'personal', label: 'האילוצים שלי' },
                { value: 'team', label: 'אילוצי עובדים' },
              ]}
            />
          ) : null
        }
      />

      {module !== 'rostering' || viewMode === 'personal' ? (
        <AvailabilityGrid
          shiftModels={models}
          items={gridItems}
          onToggle={toggleGridCell}
          busy={busy}
          title="טבלת זמינות שבועית"
          subtitle="לחיצה על משבצת הופכת זמינות (יכול / לא יכול)"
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
              subtitle="לחיצה על משבצת חוסמת או פותחת שיבוץ לעובד"
            />
          ) : null}

          <SectionCard
            title="הזנת אילוצים ידנית לעובד"
            subtitle="בחרו מחלקה ועובד, הגדירו תאריך או טווח וסוג אילוץ"
          >
            <div className="space-y-5">
              {/* Step 1: Department + Worker */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <FieldLabel htmlFor="av-dept">1. מחלקה</FieldLabel>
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
                  <FieldLabel htmlFor="av-search">סינון עובד</FieldLabel>
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-soft"
                      aria-hidden
                    />
                    <input
                      id="av-search"
                      className="ui-field ps-8"
                      value={workerQuery}
                      onChange={(e) => setWorkerQuery(e.target.value)}
                      placeholder="שם או טלפון"
                    />
                  </div>
                </div>
                <div>
                  <FieldLabel htmlFor="av-worker">2. עובד</FieldLabel>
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
                </div>
              </div>

              {/* Step 2: Single day vs range */}
              <div className="space-y-3 border-t border-line/70 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-ink">
                    3. תאריך או טווח
                  </span>
                  <SegmentedControl
                    size="sm"
                    ariaLabel="מצב בחירת תאריך"
                    value={scopeMode}
                    onChange={setScopeMode}
                    options={[
                      { value: 'day', label: 'יום בודד' },
                      { value: 'range', label: 'טווח ימים' },
                    ]}
                  />
                </div>

                {scopeMode === 'day' ? (
                  <div className="max-w-xs">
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
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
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
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="me-1 text-xs font-medium text-ink-soft">
                        ימים בשבוע:
                      </span>
                      {WEEKDAYS.map((wd) => (
                        <ToggleChip
                          key={wd.id}
                          size="sm"
                          label={wd.label}
                          checked={weekdays.includes(wd.id)}
                          onChange={() => toggleWeekday(wd.id)}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Step 3: Shift + Kind + Note */}
              <div className="grid gap-3 border-t border-line/70 pt-4 sm:grid-cols-3">
                <div>
                  <FieldLabel htmlFor="av-shift">4. משמרת</FieldLabel>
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
                        {k.label} — {k.hint}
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
                    placeholder="סיבה או דגש (אופציונלי)"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                {selectedWorker ? (
                  <span className="text-xs text-ink-soft">
                    עובד נבחר:{' '}
                    <strong className="text-ink">{selectedWorker.fullName}</strong>
                  </span>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  className="ui-btn ui-btn-primary gap-1.5"
                  disabled={busy || !workerId}
                  onClick={() => void add()}
                >
                  <Plus className="size-4" aria-hidden />
                  שמירת אילוץ
                </button>
              </div>
            </div>
          </SectionCard>

          <SectionCard title={`אילוצים רשומים (${items.length})`}>
            {items.length === 0 ? (
              <CompactEmpty
                icon={CalendarOff}
                title="אין אילוצים רשומים לעובד"
                hint="סמנו בטבלת הזמינות למעלה או הוסיפו אילוץ ידני."
              />
            ) : (
              <ul className="divide-y divide-line/70">
                {items.map((row) => {
                  const kMeta = KINDS.find((k) => k.id === row.kind)
                  return (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <AvatarInitials name={nameOf(row.workerId)} size="sm" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-ink">
                              <Ltr>{row.date}</Ltr>
                            </span>
                            <Badge tone={kMeta?.tone || 'neutral'}>
                              {kMeta?.label || row.kind}
                            </Badge>
                            <Badge tone="neutral">
                              {shiftLabel(row.shiftModelId)}
                            </Badge>
                          </div>
                          {row.note ? (
                            <p className="mt-0.5 text-xs text-ink-soft">
                              {row.note}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <ConfirmActionButton
                        label="מחיקה"
                        confirmLabel="אישור"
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
        </>
      )}
    </div>
  )
}
