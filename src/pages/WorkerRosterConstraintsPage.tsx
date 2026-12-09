import { useEffect, useMemo, useState } from 'react'
import {
  bulkUpsertMyRosterAvailabilityRemote,
  deleteMyRosterAvailabilityRemote,
  fetchMyRosterAvailabilityRemote,
  fetchMyRosterPoolWorkersRemote,
  type RosterAvailability,
} from '../api'
import {
  AvailabilityGrid,
  type AvailabilityShiftModel,
} from '../components/AvailabilityGrid'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { defaultShiftModels } from '../lib/shiftModels'
import { notify } from '../lib/notify'

const KINDS: {
  id: Exclude<RosterAvailability['kind'], 'vacation'>
  label: string
}[] = [
  { id: 'off', label: 'לא זמין' },
  { id: 'prefer_off', label: 'מעדיף לא' },
  { id: 'prefer_on', label: 'מעדיף כן' },
  { id: 'must_work', label: 'חייב לעבוד' },
]

const KIND_LABEL: Record<string, string> = Object.fromEntries(
  KINDS.map((k) => [k.id, k.label]),
)

export function WorkerRosterConstraintsPage() {
  const [items, setItems] = useState<RosterAvailability[]>([])
  const [constraintsLock, setConstraintsLock] = useState<{
    locked: boolean
    deadlineLabel: string | null
  }>({ locked: false, deadlineLabel: null })
  const [maxBlocksPerWeek, setMaxBlocksPerWeek] = useState<number | null>(null)
  const [shiftModels, setShiftModels] = useState<AvailabilityShiftModel[]>(() =>
    defaultShiftModels('rostering'),
  )
  const [kind, setKind] = useState<(typeof KINDS)[number]['id']>('prefer_off')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const constraints = useMemo(
    () => items.filter((row) => row.kind !== 'vacation'),
    [items],
  )

  const reload = async () => {
    const [data, pool] = await Promise.all([
      fetchMyRosterAvailabilityRemote(),
      fetchMyRosterPoolWorkersRemote().catch(() => null),
    ])
    setItems(data.items)
    if (data.constraintsLock) {
      setConstraintsLock(data.constraintsLock)
    }
    setMaxBlocksPerWeek(data.maxBlocksPerWeek ?? null)
    if (pool?.shiftModels && pool.shiftModels.length > 0) {
      setShiftModels(pool.shiftModels)
    }
  }

  const toggleCell = async (
    date: string,
    shiftModelId: string,
    currentlyBlocked: boolean,
    existingId?: string,
  ) => {
    try {
      if (currentlyBlocked && existingId) {
        await deleteMyRosterAvailabilityRemote(existingId)
      } else {
        await bulkUpsertMyRosterAvailabilityRemote({
          kind: 'off',
          dateFrom: date,
          dateTo: date,
          shiftModelId,
        })
      }
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'עדכון זמינות נכשל')
    }
  }

  useEffect(() => {
    void reload().catch((e) =>
      notify.error(e instanceof Error ? e.message : 'טעינת אילוצים נכשלה'),
    )
  }, [])

  const save = async () => {
    if (!dateFrom) {
      notify.error('נא לבחור תאריך התחלה')
      return
    }
    setBusy(true)
    try {
      await bulkUpsertMyRosterAvailabilityRemote({
        kind,
        dateFrom,
        dateTo: dateTo || dateFrom,
        note: note.trim() || undefined,
      })
      notify.success('האילוץ נשמר')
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
      await deleteMyRosterAvailabilityRemote(id)
      notify.success('נמחק')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {constraintsLock.locked ? (
        <div
          role="alert"
          className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-ink"
        >
          <strong>מועד הגשת האילוצים הסתיים</strong>
          {constraintsLock.deadlineLabel ? ` (${constraintsLock.deadlineLabel})` : ''}.
          הטבלה נעולה לעריכה — לשינויים פנו למנהל.
        </div>
      ) : constraintsLock.deadlineLabel || maxBlocksPerWeek != null ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl border border-line/70 bg-surface/60 px-4 py-2.5 text-xs text-ink-soft">
          {constraintsLock.deadlineLabel ? (
            <span>
              דדליין להגשת אילוצים:{' '}
              <strong className="text-ink">{constraintsLock.deadlineLabel}</strong>
            </span>
          ) : null}
          {maxBlocksPerWeek != null ? (
            <span>
              מגבלת חסימות:{' '}
              <strong className="text-ink">עד {maxBlocksPerWeek} בשבוע</strong>
            </span>
          ) : null}
        </div>
      ) : null}

      <AvailabilityGrid
        shiftModels={shiftModels}
        items={items}
        onToggle={toggleCell}
        busy={busy || constraintsLock.locked}
        title="האילוצים האישיים שלי"
        subtitle="הכל מסומן בירוק (יכול) · לחיצה על משבצת מסמנת באדום (לא יכול) או מחזירה לירוק"
      />

      <SectionCard
        title="אילוצים לפי טווח תאריכים"
        subtitle="סמנו העדפות וימי אי־זמינות — חופשה נרשמת בדף «חופשה»"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="c-kind">סוג</FieldLabel>
            <select
              id="c-kind"
              className="ui-field"
              value={kind}
              onChange={(e) =>
                setKind(e.target.value as (typeof KINDS)[number]['id'])
              }
            >
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="c-note">הערה</FieldLabel>
            <input
              id="c-note"
              className="ui-field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="אופציונלי"
            />
          </div>
          <div>
            <FieldLabel htmlFor="c-from">מתאריך</FieldLabel>
            <input
              id="c-from"
              type="date"
              className="ui-field"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="c-to">עד תאריך</FieldLabel>
            <input
              id="c-to"
              type="date"
              className="ui-field"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
        </div>
        <button
          type="button"
          className="ui-btn ui-btn-primary mt-3"
          disabled={busy}
          onClick={() => void save()}
        >
          שמירת אילוץ
        </button>
      </SectionCard>

      <SectionCard title="האילוצים שלי">
        {constraints.length === 0 ? (
          <EmptyState title="אין אילוצים" text="הוסיפו אילוץ למעלה." />
        ) : (
          <ul className="divide-y divide-line/60">
            {constraints.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="text-sm">
                  <span className="font-medium text-ink">{row.date}</span>
                  <span className="ms-2 text-ink-soft">
                    {KIND_LABEL[row.kind] || row.kind}
                  </span>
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
