import { useEffect, useMemo, useState } from 'react'
import {
  fetchRosterCoverageRemote,
  fetchRosterPoolWorkersRemote,
  saveRosterCoverageRemote,
  type RosterCoverageRule,
  type RosterDepartment,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import {
  ROSTER_MANAGER_ROLES,
  isRosterManagerRole,
} from '../lib/rosterRoles'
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
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [department, setDepartment] = useState<RosterDepartment>('selectors')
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
    if (department === module) {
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
  /** Selected roles with per-role minimum counts. */
  const [selectedRoles, setSelectedRoles] = useState<
    Array<{ name: string; minCount: number }>
  >([])
  /** Certification names from the selected department's catalog. */
  const [roleNames, setRoleNames] = useState<string[]>([])
  const [managerRoles, setManagerRoles] = useState<string[]>([
    ...ROSTER_MANAGER_ROLES,
  ])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [requiredCount, setRequiredCount] = useState(2)
  const [preferredCount, setPreferredCount] = useState('')
  const [minRestHours, setMinRestHours] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const certRoleNames = useMemo(
    () => roleNames.filter((name) => !isRosterManagerRole(name)),
    [roleNames],
  )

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
        setPoolModels(pool.shiftModels || [])
        const catalog = Array.isArray(pool.certificationsCatalog)
          ? pool.certificationsCatalog
          : []
        const managers =
          Array.isArray(pool.managerRoles) && pool.managerRoles.length > 0
            ? pool.managerRoles
            : [...ROSTER_MANAGER_ROLES]
        setRoleNames(catalog)
        setManagerRoles(managers)
        const allowed = new Set([...catalog, ...managers])
        setSelectedRoles((prev) =>
          prev.filter((row) => allowed.has(row.name)),
        )
      } catch {
        if (!cancelled) {
          setPoolModels([])
          setRoleNames([])
          setManagerRoles([...ROSTER_MANAGER_ROLES])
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
      return true
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
      return false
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
    setSelectedRoles((prev) => {
      if (prev.some((r) => r.name === roleName)) {
        return prev.filter((r) => r.name !== roleName)
      }
      return [...prev, { name: roleName, minCount: 1 }]
    })
  }

  const setRoleMinCount = (roleName: string, minCount: number) => {
    setSelectedRoles((prev) =>
      prev.map((row) =>
        row.name === roleName
          ? { ...row, minCount: Math.max(1, Math.round(minCount) || 1) }
          : row,
      ),
    )
  }

  const resetForm = () => {
    setEditingId(null)
    setSelectedRoles([])
    setRequiredCount(2)
    setPreferredCount('')
    setMinRestHours('')
    setNote('')
    setScopeMode('weekdays')
    setWeekdays([0, 1, 2, 3, 4])
    setDateFrom('')
    setDateTo('')
    setSelectedShifts(models[0] ? [models[0].id] : [])
  }

  const startEdit = (item: RosterCoverageRule) => {
    setEditingId(item.id)
    setDepartment(normalizeRosterDepartment(item.department || department))
    if (item.dateFrom || item.dateTo) {
      setScopeMode('range')
      setDateFrom(item.dateFrom || '')
      setDateTo(item.dateTo || '')
      setWeekdays(
        item.weekdays?.length
          ? [...item.weekdays]
          : [0, 1, 2, 3, 4, 5, 6],
      )
    } else {
      setScopeMode('weekdays')
      setDateFrom('')
      setDateTo('')
      setWeekdays(
        item.weekdays?.length
          ? [...item.weekdays]
          : item.weekday != null
            ? [item.weekday]
            : [0, 1, 2, 3, 4],
      )
    }
    setSelectedShifts([item.shiftModelId])
    if (item.requiredRoles?.length) {
      setSelectedRoles(
        item.requiredRoles.map((r) => ({
          name: r.name,
          minCount: Math.max(1, Number(r.minCount) || 1),
        })),
      )
    } else {
      setSelectedRoles(
        (item.requiredRoleIds || []).map((name) => ({
          name,
          minCount: 1,
        })),
      )
    }
    setRequiredCount(Math.max(0, Number(item.requiredCount) || 0))
    setPreferredCount(
      item.preferredCount == null ? '' : String(item.preferredCount),
    )
    setMinRestHours(
      item.minRestHours == null ? '' : String(item.minRestHours),
    )
    setNote(item.note || '')
  }

  const saveRule = () => {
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

    const roleFloor = selectedRoles.reduce(
      (sum, row) => sum + Math.max(1, row.minCount || 1),
      0,
    )
    const minWorkers = Math.max(0, requiredCount, roleFloor)
    const preferred =
      preferredCount.trim() === ''
        ? null
        : Math.max(minWorkers, Number(preferredCount) || minWorkers)
    const rest =
      minRestHours.trim() === ''
        ? null
        : Math.max(0, Math.min(48, Number(minRestHours) || 0))

    const base = {
      department,
      requiredCount: minWorkers,
      preferredCount: preferred,
      minRestHours: rest,
      date: null as string | null,
      dateFrom: scopeMode === 'range' ? dateFrom : null,
      dateTo: scopeMode === 'range' ? dateTo : null,
      weekdays:
        scopeMode === 'weekdays'
          ? [...weekdays]
          : weekdays.length > 0 && weekdays.length < 7
            ? [...weekdays]
            : [],
      weekday: null as number | null,
      note: note.trim() || undefined,
      requiredRoles: selectedRoles.map((row) => ({
        name: row.name,
        minCount: Math.max(1, row.minCount || 1),
      })),
      requiredRoleIds: selectedRoles.map((row) => row.name),
    }

    if (editingId) {
      const shiftModelId = selectedShifts[0]
      const next = visible.map((item) =>
        item.id === editingId
          ? { ...item, ...base, shiftModelId, id: editingId }
          : item,
      )
      void persist(next).then((ok) => {
        if (ok) resetForm()
      })
      return
    }

    const created: RosterCoverageRule[] = selectedShifts.map((shiftModelId) => ({
      id: crypto.randomUUID(),
      shiftModelId,
      ...base,
    }))
    void persist([...visible, ...created]).then((ok) => {
      if (ok) resetForm()
    })
  }

  const remove = (id: string) => {
    if (editingId === id) resetForm()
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
        title={editingId ? 'עריכת דרישת כיסוי' : 'דרישות כיסוי לפי מחלקה'}
        subtitle="הגדירו/ערכו כמה עובדים לכל משמרת — כולל תפקידי מנהלים והסמכות עובדים"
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

        <div className="mb-4 space-y-3">
          <div className="space-y-2">
            <FieldLabel>תפקידי מנהלים</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {managerRoles.map((name) => {
                const on = selectedRoles.some((r) => r.name === name)
                return (
                  <button
                    key={`mgr:${name}`}
                    type="button"
                    className={`rounded-xl border px-3 py-2 text-sm ${
                      on
                        ? 'border-brand bg-brand/10 font-semibold text-brand'
                        : 'border-line/70 text-ink-soft'
                    }`}
                    onClick={() => toggleRole(name)}
                  >
                    {name}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="space-y-2">
            <FieldLabel>
              הסמכות עובדים ({rosterDepartmentLabel(department)})
            </FieldLabel>
            {certRoleNames.length === 0 ? (
              <p className="text-[12px] text-ink-soft">
                אין הסמכות במחלקה — הגדירו בקטלוג ההסמכות של המחלקה.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {certRoleNames.map((name) => {
                  const on = selectedRoles.some((r) => r.name === name)
                  return (
                    <button
                      key={name}
                      type="button"
                      className={`rounded-xl border px-3 py-2 text-sm ${
                        on
                          ? 'border-brand bg-brand/10 font-semibold text-brand'
                          : 'border-line/70 text-ink-soft'
                      }`}
                      onClick={() => toggleRole(name)}
                    >
                      {name}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          {selectedRoles.length > 0 ? (
            <div className="space-y-2 rounded-xl border border-line/60 bg-surface/50 p-3">
              <FieldLabel>מינימום נדרש לכל תפקיד</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-2">
                {selectedRoles.map((row) => (
                  <div
                    key={row.name}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line/50 bg-card px-2.5 py-2"
                  >
                    <span className="text-sm font-medium text-ink">
                      {row.name}
                    </span>
                    <input
                      type="number"
                      min={1}
                      className="ui-field w-20"
                      value={row.minCount}
                      aria-label={`מינימום ל${row.name}`}
                      onChange={(e) =>
                        setRoleMinCount(row.name, Number(e.target.value))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-[auto_auto_auto_1fr_auto] sm:items-end">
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
            <FieldLabel htmlFor="cov-rest">מנוחה מינ׳ (שעות)</FieldLabel>
            <input
              id="cov-rest"
              type="number"
              min={0}
              max={48}
              className="ui-field"
              value={minRestHours}
              onChange={(e) => setMinRestHours(e.target.value)}
              placeholder="ברירת מחדל"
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
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={busy || selectedShifts.length === 0}
              onClick={saveRule}
            >
              {editingId ? 'שמירת עריכה' : 'הוספת דרישה'}
            </button>
            {editingId ? (
              <button
                type="button"
                className="ui-btn ui-btn-ghost"
                disabled={busy}
                onClick={resetForm}
              >
                ביטול עריכה
              </button>
            ) : null}
          </div>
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
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-3 ${
                  editingId === item.id
                    ? 'border-brand bg-brand/5'
                    : 'border-line/70'
                }`}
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
                    {item.minRestHours != null
                      ? ` · מנוחה ${item.minRestHours}ש׳`
                      : ''}
                  </div>
                  <div className="text-[12px] text-ink-soft">
                    {formatRuleScope(item)}
                    {item.requiredRoles?.length
                      ? ` · תפקידים: ${item.requiredRoles
                          .map((r) => `${r.name}×${r.minCount}`)
                          .join(', ')}`
                      : item.requiredRoleIds?.length
                        ? ` · תפקידים: ${item.requiredRoleIds.join(', ')}`
                        : ''}
                    {item.note ? ` · ${item.note}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="ui-btn ui-btn-ghost"
                    disabled={busy}
                    onClick={() => startEdit(item)}
                  >
                    עריכה
                  </button>
                  <button
                    type="button"
                    className="ui-btn ui-btn-ghost"
                    disabled={busy}
                    onClick={() => remove(item.id)}
                  >
                    מחיקה
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
