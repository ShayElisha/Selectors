import { useEffect, useMemo, useState } from 'react'
import {
  createRosterSwapRemote,
  fetchRosterSwapsRemote,
  updateRosterSwapRemote,
  type RosterSwapRequest,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { notify } from '../lib/notify'

const STATUS_LABEL: Record<RosterSwapRequest['status'], string> = {
  pending: 'ממתין',
  approved: 'אושר',
  rejected: 'נדחה',
  cancelled: 'בוטל',
}

export function RosterSwapsPage() {
  const { data } = useApp()
  const workers = useMemo(
    () =>
      data.workers.filter(
        (w) => w.status !== 'inactive' && w.status !== 'archived',
      ),
    [data.workers],
  )
  const [items, setItems] = useState<RosterSwapRequest[]>([])
  const [fromWorkerId, setFromWorkerId] = useState('')
  const [toWorkerId, setToWorkerId] = useState('')
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!fromWorkerId && workers[0]) setFromWorkerId(workers[0].id)
  }, [workers, fromWorkerId])

  const reload = async () => {
    try {
      const data = await fetchRosterSwapsRemote()
      setItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת החלפות נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const create = async () => {
    if (!fromWorkerId || !toWorkerId || !date) {
      notify.error('נא למלא עובדים ותאריך')
      return
    }
    if (fromWorkerId === toWorkerId) {
      notify.error('בחרו שני עובדים שונים')
      return
    }
    setBusy(true)
    try {
      await createRosterSwapRemote({
        fromWorkerId,
        toWorkerId,
        date,
        note: note.trim() || undefined,
      })
      notify.success('בקשת ההחלפה נשמרה')
      setNote('')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const setStatus = async (
    id: string,
    status: 'approved' | 'rejected' | 'cancelled',
  ) => {
    setBusy(true)
    try {
      await updateRosterSwapRemote(id, { status })
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'עדכון נכשל')
    } finally {
      setBusy(false)
    }
  }

  const nameOf = (id: string) =>
    workers.find((w) => w.id === id)?.fullName || id

  return (
    <div className="space-y-4">
      <SectionCard
        title="בקשות החלפת משמרת"
        subtitle="החלפות בין עובדים בסידור — בלי קשר לשיבוץ עמדות"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_1fr_auto] lg:items-end">
          <div>
            <FieldLabel htmlFor="swap-from">מבקש להחליף</FieldLabel>
            <select
              id="swap-from"
              className="ui-field"
              value={fromWorkerId}
              onChange={(e) => setFromWorkerId(e.target.value)}
            >
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.fullName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="swap-to">עם</FieldLabel>
            <select
              id="swap-to"
              className="ui-field"
              value={toWorkerId}
              onChange={(e) => setToWorkerId(e.target.value)}
            >
              <option value="">— בחירה —</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.fullName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="swap-date">תאריך</FieldLabel>
            <input
              id="swap-date"
              type="date"
              className="ui-field"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="swap-note">הערה</FieldLabel>
            <input
              id="swap-note"
              className="ui-field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="אופציונלי"
            />
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy}
            onClick={() => void create()}
          >
            שליחה
          </button>
        </div>
      </SectionCard>

      <SectionCard title="בקשות">
        {items.length === 0 ? (
          <EmptyState title="אין בקשות" text="בקשות החלפה יופיעו כאן." />
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-3 text-sm"
              >
                <div>
                  <div className="font-medium text-ink">
                    {nameOf(item.fromWorkerId)} ↔ {nameOf(item.toWorkerId)}
                  </div>
                  <div className="text-[12px] text-ink-soft">
                    {item.date}
                    {item.note ? ` · ${item.note}` : ''}
                    {' · '}
                    {STATUS_LABEL[item.status]}
                  </div>
                </div>
                {item.status === 'pending' ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="ui-btn ui-btn-primary"
                      disabled={busy}
                      onClick={() => void setStatus(item.id, 'approved')}
                    >
                      אישור
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost"
                      disabled={busy}
                      onClick={() => void setStatus(item.id, 'rejected')}
                    >
                      דחייה
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost"
                      disabled={busy}
                      onClick={() => void setStatus(item.id, 'cancelled')}
                    >
                      ביטול
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
