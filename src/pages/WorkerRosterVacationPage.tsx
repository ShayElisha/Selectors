import { useEffect, useMemo, useState } from 'react'
import {
  bulkUpsertMyRosterAvailabilityRemote,
  deleteMyRosterAvailabilityRemote,
  fetchMyRosterAvailabilityRemote,
  type RosterAvailability,
} from '../api'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { notify } from '../lib/notify'

export function WorkerRosterVacationPage() {
  const [items, setItems] = useState<RosterAvailability[]>([])
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const vacations = useMemo(
    () => items.filter((row) => row.kind === 'vacation'),
    [items],
  )

  const reload = async () => {
    const data = await fetchMyRosterAvailabilityRemote()
    setItems(data.items)
  }

  useEffect(() => {
    void reload().catch((e) =>
      notify.error(e instanceof Error ? e.message : 'טעינת חופשות נכשלה'),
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
        kind: 'vacation',
        dateFrom,
        dateTo: dateTo || dateFrom,
        note: note.trim() || 'חופשה',
      })
      notify.success('בקשת החופשה נשמרה')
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
      notify.success('החופשה בוטלה')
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
        title="חופשה"
        subtitle="בקשת ימי חופשה — לא תשובצו בימים אלה"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="v-from">מתאריך</FieldLabel>
            <input
              id="v-from"
              type="date"
              className="ui-field"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="v-to">עד תאריך</FieldLabel>
            <input
              id="v-to"
              type="date"
              className="ui-field"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="v-note">הערה</FieldLabel>
            <input
              id="v-note"
              className="ui-field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="למשל חופשה שנתית"
            />
          </div>
        </div>
        <button
          type="button"
          className="ui-btn ui-btn-primary mt-3"
          disabled={busy}
          onClick={() => void save()}
        >
          שליחת בקשת חופשה
        </button>
      </SectionCard>

      <SectionCard title="החופשות שלי">
        {vacations.length === 0 ? (
          <EmptyState title="אין חופשות" text="הוסיפו טווח חופשה למעלה." />
        ) : (
          <ul className="divide-y divide-line/60">
            {vacations.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="text-sm">
                  <span className="font-medium text-ink">{row.date}</span>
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
                  ביטול
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
