import { useEffect, useMemo, useState } from 'react'
import {
  fetchRosterCoverageRemote,
  fetchRosterPoolWorkersRemote,
  fetchRosterRolesRemote,
  saveRosterCoverageRemote,
  type RosterCoverageRule,
  type RosterDepartment,
  type RosterRole,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  ROSTER_DEPARTMENTS,
  normalizeRosterDepartment,
  rosterDepartmentLabel,
  type RosterDepartment as Dept,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const WEEKDAYS = [
  { id: 0, label: 'ראשון' },
  { id: 1, label: 'שני' },
  { id: 2, label: 'שלישי' },
  { id: 3, label: 'רביעי' },
  { id: 4, label: 'חמישי' },
  { id: 5, label: 'שישי' },
  { id: 6, label: 'שבת' },
]

type ScopeMode = 'weekdays' | 'range'

function enabledDepartments(modules: Record<string, boolean> | undefined): Dept[] {
  return ROSTER_DEPARTMENTS.filter((id) => {
    if (id === 'rostering') return true
    return Boolean(modules?.[id])
  })
}

function formatRuleScope(item: RosterCoverageRule): string {
  if (item.date) return item.date
  if (item.dateFrom || item.dateTo) {
    const range = `${item.dateFrom || '…'} – ${item.dateTo || '…'}`
    const days = item.weekdays?.length
      ? item.weekdays
          .map((d) => WEEKDAYS.find((w) => w.id === d)?.label || d)
          .join(', ')
      : ''
    return days ? `${range} · ${days}` : range
  }
  const days =
    item.weekdays && item.weekdays.length > 0
      ? item.weekdays
      : item.weekday != null
        ? [item.weekday]
        : []
  if (days.length === 0) return '—'
  if (days.length === 7) return 'כל ימות השבוע'
  return days
    .map((d) => WEEKDAYS.find((w) => w.id === d)?.label || `יום ${d}`)
    .join(', ')
}

export function RosterCoveragePage() {
  const { data, module, user } = useApp()
  const departments = useMemo(
    () => enabledDepartments(user?.modules),
    [user?.modules],
  )
  const [department, setDepartment] = useState<RosterDepartment>('rostering')
  const [poolModels, setPoolModels] = useState<
    Array<{
      id: string
      name: string
      startMinutes: number
      endMinutes: number
      order: number
    }>
  >([])

  const models = useMemo(() => {
    if (poolModels.length > 0) {
      return resolveShiftModels(poolModels, department)
    }
    if (department === 'rostering' || department === module) {
      return resolveShiftModels(data.shiftModels, module)
    }
    return defaultShiftModels(department)
  }, [poolModels, data.shiftModels, department, module])

  const [items, setItems] = useState<RosterCoverageRule[]>([])
  const [scopeMode, setScopeMode] = useState<ScopeMode>('weekdays')
  const [weekdays, setWeekdays] = useState<number[]>([0, 1, 2, 3, 4])
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selectedShifts, setSelectedShifts] = useState<string[]>([])
  const [selectedRoles, setSelectedRoles] = useState<string[]>([])
  const [roles, setRoles] = useState<RosterRole[]>([])
  const [requiredCount, setRequiredCount] = useState(2)
  const [preferredCount, setPreferredCount] = useState('')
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
        const [pool, roleData] = await Promise.all([
          fetchRosterPoolWorkersRemote(department),
          fetchRosterRolesRemote(department),
        ])
        if (cancelled) return
        setPoolModels(pool.shiftModels || [])
        setRoles(roleData.items)
        setSelectedRoles((prev) =>
          prev.filter((name) =>
            roleData.items.some((r) => r.name === name),
          ),
        )
      } catch {
        if (!cancelled) {
          setPoolModels([])
          setRoles([])
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [department])

  useEffect(() => {
    setSelectedShifts((prev) => {
      const valid = prev.filter((id) => models.some((m) => m.id === id))
      if (valid.length > 0) return valid
      return models[0] ? [models[0].id] : []
    })
  }, [models])

  useEffect(() => {
    void (async () => {
      try {
        const data = await fetchRosterCoverageRemote()
        setItems(data.items)
      } catch (e) {
        notify.error(e instanceof Error ? e.message : 'טעינת כיסוי נכשלה')
      }
    })()
  }, [])

  const visible = useMemo(
    () =>
      items.filter(
        (item) =>
          normalizeRosterDepartment(item.department) === department,
      ),
    [items, department],
  )

  const persist = async (nextForDept: RosterCoverageRule[]) => {
    setBusy(true)
    try {
      const saved = await saveRosterCoverageRemote(nextForDept, department)
      setItems(saved.items)
      notify.success(`דרישות ${rosterDepartmentLabel(department)} נשמרו`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const toggleWeekday = (id: number) => {
    setWeekdays((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id].sort(),
    )
  }

  const toggleShift = (id: string) => {
    setSelectedShifts((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
    )
  }

  const toggleRole = (roleName: string) => {
    setSelectedRoles((prev) =>
      prev.includes(roleName)
        ? prev.filter((r) => r !== roleName)
        : [...prev, roleName],
    )
  }

  const add = () => {
    if (selectedShifts.length === 0) {
      notify.error('בחרו לפחות משמרת אחת')
      return
    }
    if (scopeMode === 'weekdays' && weekdays.length === 0) {
      notify.error('בחרו לפחות יום אחד בשבוע')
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

    const preferred =
      preferredCount.trim() === ''
        ? null
        : Math.max(requiredCount, Number(preferredCount) || requiredCount)

    const created: RosterCoverageRule[] = selectedShifts.map((shiftModelId) => ({
      id: crypto.randomUUID(),
      department,
      shiftModelId,
      requiredCount: Math.max(0, requiredCount),
      preferredCount: preferred,
      date: null,
      dateFrom: scopeMode === 'range' ? dateFrom : null,
      dateTo: scopeMode === 'range' ? dateTo : null,
      weekdays:
        scopeMode === 'weekdays'
          ? [...weekdays]
          : weekdays.length > 0 && weekdays.length < 7
            ? [...weekdays]
            : [],
      weekday: null,
      note: note.trim() || undefined,
      // Store role names so algorithm can match worker.certifications.
      requiredRoleIds: [...selectedRoles],
    }))

    void persist([...visible, ...created])
  }

  const remove = (id: string) => {
    void persist(visible.filter((item) => item.id !== id))
  }

  const applyQuickWeekdays = (preset: 'sunThu' | 'all' | 'friSat') => {
    if (preset === 'sunThu') setWeekdays([0, 1, 2, 3, 4])
    else if (preset === 'all') setWeekdays([0, 1, 2, 3, 4, 5, 6])
    else setWeekdays([5, 6])
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="דרישות כיסוי לפי מחלקה"
        subtitle="הגדירו כמה עובדים לכל משמרת — לימים מרובים, טווח תאריכים, או חזרה שבועית"
      >
        <div className="mb-4 max-w-xs">
          <FieldLabel htmlFor="cov-dept">מחלקה</FieldLabel>
          <select
            id="cov-dept"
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

        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={`ui-btn ${scopeMode === 'weekdays' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
            onClick={() => {
              setScopeMode('weekdays')
              if (weekdays.length === 0 || weekdays.length === 7) {
                setWeekdays([0, 1, 2, 3, 4])
              }
            }}
          >
            ימים בשבוע (חוזר)
          </button>
          <button
            type="button"
            className={`ui-btn ${scopeMode === 'range' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
            onClick={() => {
              setScopeMode('range')
              setWeekdays([0, 1, 2, 3, 4, 5, 6])
            }}
          >
            טווח תאריכים
          </button>
        </div>

        {scopeMode === 'weekdays' ? (
          <div className="mb-4 space-y-2">
            <FieldLabel>ימים בשבוע</FieldLabel>
            <div className="mb-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="ui-btn ui-btn-ghost"
                onClick={() => applyQuickWeekdays('sunThu')}
              >
                א׳–ה׳
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-ghost"
                onClick={() => applyQuickWeekdays('friSat')}
              >
                ו׳–ש׳
              </button>
              <button
                type="button"
                className="ui-btn ui-btn-ghost"
                onClick={() => applyQuickWeekdays('all')}
              >
                כל השבוע
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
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
        ) : (
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel htmlFor="cov-from">מתאריך</FieldLabel>
              <input
                id="cov-from"
                type="date"
                className="ui-field"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="cov-to">עד תאריך</FieldLabel>
              <input
                id="cov-to"
                type="date"
                className="ui-field"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <FieldLabel>סינון ימים בתוך הטווח (אופציונלי)</FieldLabel>
              <p className="mb-2 text-[12px] text-ink-soft">
                ריק / כל הימים = כל התאריכים בטווח. אחרת רק הימים המסומנים.
              </p>
              <div className="flex flex-wrap gap-2">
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

        <div className="mb-4 space-y-2">
          <FieldLabel>משמרות</FieldLabel>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              onClick={() => setSelectedShifts(models.map((m) => m.id))}
            >
              כל המשמרות
            </button>
            {models.map((model) => {
              const on = selectedShifts.includes(model.id)
              return (
                <button
                  key={model.id}
                  type="button"
                  className={`rounded-xl border px-3 py-2 text-sm ${
                    on
                      ? 'border-brand bg-brand/10 font-semibold text-brand'
                      : 'border-line/70 text-ink-soft'
                  }`}
                  onClick={() => toggleShift(model.id)}
                >
                  {model.name}
                </button>
              )
            })}
          </div>
        </div>

        <div className="mb-4 space-y-2">
          <FieldLabel>תפקידים נדרשים (אופציונלי)</FieldLabel>
          {roles.length === 0 ? (
            <p className="text-[12px] text-ink-soft">
              אין תפקידים למחלקה — הגדירו ב«תפקידים».
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {roles.map((role) => {
                const on = selectedRoles.includes(role.name)
                return (
                  <button
                    key={role.id}
                    type="button"
                    className={`rounded-xl border px-3 py-2 text-sm ${
                      on
                        ? 'border-brand bg-brand/10 font-semibold text-brand'
                        : 'border-line/70 text-ink-soft'
                    }`}
                    onClick={() => toggleRole(role.name)}
                  >
                    {role.name}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-[auto_auto_1fr_auto] sm:items-end">
          <div>
            <FieldLabel htmlFor="cov-count">מינימום עובדים</FieldLabel>
            <input
              id="cov-count"
              type="number"
              min={0}
              className="ui-field"
              value={requiredCount}
              onChange={(e) => setRequiredCount(Number(e.target.value))}
            />
          </div>
          <div>
            <FieldLabel htmlFor="cov-pref">יעד מועדף (אופציונלי)</FieldLabel>
            <input
              id="cov-pref"
              type="number"
              min={0}
              className="ui-field"
              value={preferredCount}
              onChange={(e) => setPreferredCount(e.target.value)}
              placeholder="למשל 4"
            />
          </div>
          <div>
            <FieldLabel htmlFor="cov-note">הערה</FieldLabel>
            <input
              id="cov-note"
              className="ui-field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="למשל עומס גבוה / סופ״ש"
            />
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy || selectedShifts.length === 0}
            onClick={add}
          >
            הוספת דרישה
          </button>
        </div>
      </SectionCard>

      <SectionCard title={`כללים · ${rosterDepartmentLabel(department)}`}>
        {visible.length === 0 ? (
          <EmptyState
            title="אין דרישות למחלקה זו"
            text="בחרו כמה ימים או טווח תאריכים, משמרות וכמות עובדים — ואז הוסיפו."
          />
        ) : (
          <ul className="space-y-2">
            {visible.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-3"
              >
                <div className="text-sm">
                  <div className="font-medium text-ink">
                    {models.find((m) => m.id === item.shiftModelId)?.name ||
                      item.shiftModelId}
                    {' · '}
                    {item.requiredCount} חובה
                    {item.preferredCount != null
                      ? ` · יעד ${item.preferredCount}`
                      : ''}
                  </div>
                  <div className="text-[12px] text-ink-soft">
                    {formatRuleScope(item)}
                    {item.requiredRoleIds?.length
                      ? ` · תפקידים: ${item.requiredRoleIds.join(', ')}`
                      : ''}
                    {item.note ? ` · ${item.note}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost"
                  disabled={busy}
                  onClick={() => remove(item.id)}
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
