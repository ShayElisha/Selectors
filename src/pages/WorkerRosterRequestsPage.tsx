import { useEffect, useState } from 'react'
import {
  cancelMyRosterSwapRemote,
  createMyRosterSwapRemote,
  fetchMyRosterPoolWorkersRemote,
  fetchMyRosterSwapsRemote,
  type RosterPoolWorker,
  type RosterSwapRequest,
} from '../api'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { notify } from '../lib/notify'
import { useApp } from '../context/AppContext'

const STATUS_LABEL: Record<RosterSwapRequest['status'], string> = {
  pending: 'ממתין',
  approved: 'אושר',
  rejected: 'נדחה',
  cancelled: 'בוטל',
}

export function WorkerRosterRequestsPage() {
  const { user } = useApp()
  const [items, setItems] = useState<RosterSwapRequest[]>([])
  const [workers, setWorkers] = useState<RosterPoolWorker[]>([])
  const [toWorkerId, setToWorkerId] = useState('')
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = async () => {
    const [swaps, pool] = await Promise.all([
      fetchMyRosterSwapsRemote(),
      fetchMyRosterPoolWorkersRemote().catch(() => ({
        items: [] as RosterPoolWorker[],
      })),
    ])
    setItems(swaps.items)
    const others = (pool.items || []).filter((w) => w.id !== user?.id)
    setWorkers(others)
    setToWorkerId((prev) =>
      others.some((w) => w.id === prev) ? prev : others[0]?.id || '',
    )
  }

  useEffect(() => {
    void reload().catch((e) =>
      notify.error(e instanceof Error ? e.message : 'טעינת בקשות נכשלה'),
    )
  }, [user?.id])

  const submit = async () => {
    if (!toWorkerId || !date) {
      notify.error('נא לבחור עובד ותאריך')
      return
    }
    setBusy(true)
    try {
      await createMyRosterSwapRemote({
        toWorkerId,
        date,
        note: note.trim() || undefined,
      })
      notify.success('הבקשה נשלחה')
      setNote('')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שליחה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const cancel = async (id: string) => {
    setBusy(true)
    try {
      await cancelMyRosterSwapRemote(id)
      notify.success('הבקשה בוטלה')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'ביטול נכשל')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="בקשת החלפה"
        subtitle="ניתן להחליף משמרת רק עם חברי המחלקה שלך"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="r-to">עם מי להחליף</FieldLabel>
            <select
              id="r-to"
              className="ui-field"
              value={toWorkerId}
              onChange={(e) => setToWorkerId(e.target.value)}
            >
              {workers.length === 0 ? (
                <option value="">אין עובדים</option>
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
            <FieldLabel htmlFor="r-date">תאריך</FieldLabel>
            <input
              id="r-date"
              type="date"
              className="ui-field"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="r-note">הערה</FieldLabel>
            <input
              id="r-note"
              className="ui-field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
        <button
          type="button"
          className="ui-btn ui-btn-primary mt-3"
          disabled={busy || !toWorkerId}
          onClick={() => void submit()}
        >
          שליחת בקשה
        </button>
      </SectionCard>

      <SectionCard title="רשימת בקשות">
        {items.length === 0 ? (
          <EmptyState title="אין בקשות" text="בקשות החלפה יופיעו כאן." />
        ) : (
          <ul className="divide-y divide-line/60">
            {items.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="text-sm">
                  <span className="font-medium text-ink">{row.date}</span>
                  <span className="ms-2 text-ink-soft">
                    {STATUS_LABEL[row.status]}
                  </span>
                  {row.note ? (
                    <span className="ms-2 text-[12px] text-ink-soft">
                      · {row.note}
                    </span>
                  ) : null}
                </div>
                {row.status === 'pending' && row.fromWorkerId === user?.id ? (
                  <button
                    type="button"
                    className="ui-btn ui-btn-ghost"
                    disabled={busy}
                    onClick={() => void cancel(row.id)}
                  >
                    ביטול
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
