import { useEffect, useMemo, useState } from 'react'
import {
  deleteRosterAvailabilityRemote,
  fetchRosterAvailabilityRemote,
  upsertRosterAvailabilityRemote,
  type RosterAvailability,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { notify } from '../lib/notify'

const KINDS: { id: RosterAvailability['kind']; label: string }[] = [
  { id: 'off', label: 'לא זמין' },
  { id: 'prefer_off', label: 'מעדיף לא' },
  { id: 'prefer_on', label: 'מעדיף כן' },
  { id: 'must_work', label: 'חייב לעבוד' },
]

export function RosterAvailabilityPage() {
  const { data } = useApp()
  const workers = useMemo(
    () =>
      data.workers.filter(
        (w) => w.status !== 'inactive' && w.status !== 'archived',
      ),
    [data.workers],
  )
  const [items, setItems] = useState<RosterAvailability[]>([])
  const [workerId, setWorkerId] = useState('')
  const [date, setDate] = useState('')
  const [kind, setKind] = useState<RosterAvailability['kind']>('off')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!workerId && workers[0]) setWorkerId(workers[0].id)
  }, [workers, workerId])

  const reload = async () => {
    try {
      const data = await fetchRosterAvailabilityRemote()
      setItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת זמינות נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const add = async () => {
    if (!workerId || !date) {
      notify.error('נא לבחור עובד ותאריך')
      return
    }
    setBusy(true)
    try {
      await upsertRosterAvailabilityRemote({ workerId, date, kind })
      notify.success('הזמינות נשמרה')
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

  return (
    <div className="space-y-4">
      <SectionCard
        title="זמינות עובדים"
        subtitle="חסימות והעדפות שהאלגוריתם מתחשב בהן"
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
          <div>
            <FieldLabel htmlFor="av-worker">עובד</FieldLabel>
            <select
              id="av-worker"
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
          <div>
            <FieldLabel htmlFor="av-date">תאריך</FieldLabel>
            <input
              id="av-date"
              type="date"
              className="ui-field"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="av-kind">סוג</FieldLabel>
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
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy}
            onClick={() => void add()}
          >
            הוספה
          </button>
        </div>
      </SectionCard>

      <SectionCard title="רשומות">
        {items.length === 0 ? (
          <EmptyState title="אין רשומות זמינות" text="הוסיפו חסימה או העדפה." />
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-2 text-sm"
              >
                <span>
                  {workers.find((w) => w.id === item.workerId)?.fullName ||
                    item.workerId}
                  {' · '}
                  {item.date}
                  {' · '}
                  {KINDS.find((k) => k.id === item.kind)?.label || item.kind}
                </span>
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
    </div>
  )
}
