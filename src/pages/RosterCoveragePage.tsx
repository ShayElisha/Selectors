import { useEffect, useMemo, useState } from 'react'
import {
  fetchRosterCoverageRemote,
  saveRosterCoverageRemote,
  type RosterCoverageRule,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { resolveShiftModels } from '../lib/shiftModels'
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

export function RosterCoveragePage() {
  const { data, module } = useApp()
  const models = useMemo(
    () => resolveShiftModels(data.shiftModels, module),
    [data.shiftModels, module],
  )
  const [items, setItems] = useState<RosterCoverageRule[]>([])
  const [weekday, setWeekday] = useState(0)
  const [shiftModelId, setShiftModelId] = useState('')
  const [requiredCount, setRequiredCount] = useState(2)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!shiftModelId && models[0]) setShiftModelId(models[0].id)
  }, [models, shiftModelId])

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

  const persist = async (next: RosterCoverageRule[]) => {
    setBusy(true)
    try {
      const saved = await saveRosterCoverageRemote(next)
      setItems(saved.items)
      notify.success('כללי הכיסוי נשמרו')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const add = () => {
    if (!shiftModelId) return
    const next: RosterCoverageRule = {
      id: crypto.randomUUID(),
      weekday,
      shiftModelId,
      requiredCount: Math.max(0, requiredCount),
      date: null,
      requiredRoleIds: [],
    }
    void persist([...items, next])
  }

  const remove = (id: string) => {
    void persist(items.filter((item) => item.id !== id))
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="כללי כיסוי"
        subtitle="כמה עובדים נדרשים לכל יום בשבוע × משמרת"
      >
        <div className="grid gap-3 sm:grid-cols-[auto_auto_auto_auto] sm:items-end">
          <div>
            <FieldLabel htmlFor="cov-day">יום</FieldLabel>
            <select
              id="cov-day"
              className="ui-field"
              value={weekday}
              onChange={(e) => setWeekday(Number(e.target.value))}
            >
              {WEEKDAYS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="cov-shift">משמרת</FieldLabel>
            <select
              id="cov-shift"
              className="ui-field"
              value={shiftModelId}
              onChange={(e) => setShiftModelId(e.target.value)}
            >
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="cov-count">כמות</FieldLabel>
            <input
              id="cov-count"
              type="number"
              min={0}
              className="ui-field"
              value={requiredCount}
              onChange={(e) => setRequiredCount(Number(e.target.value))}
            />
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy || !shiftModelId}
            onClick={add}
          >
            הוספה
          </button>
        </div>
      </SectionCard>

      <SectionCard title="כללים שמורים">
        {items.length === 0 ? (
          <EmptyState
            title="אין כללי כיסוי"
            text="הוסיפו כלל כדי שהאלגוריתם יידע כמה אנשים למלא בכל משבצת."
          />
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-2"
              >
                <span className="text-sm">
                  {item.date
                    ? item.date
                    : WEEKDAYS.find((d) => d.id === item.weekday)?.label ||
                      `יום ${item.weekday}`}
                  {' · '}
                  {models.find((m) => m.id === item.shiftModelId)?.name ||
                    item.shiftModelId}
                  {' · '}
                  {item.requiredCount} עובדים
                </span>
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
