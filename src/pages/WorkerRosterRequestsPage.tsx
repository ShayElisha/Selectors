import { useEffect, useMemo, useState } from 'react'
import {
  addMyRosterSwapMessageRemote,
  cancelMyRosterSwapRemote,
  createMyRosterSwapRemote,
  fetchMyRosterPoolWorkersRemote,
  fetchMyRosterShiftsRemote,
  fetchMyRosterSwapsRemote,
  respondMyRosterSwapRemote,
  type RosterMyShift,
  type RosterPoolWorker,
  type RosterSwapRequest,
} from '../api'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { defaultShiftModels } from '../lib/shiftModels'
import { notify } from '../lib/notify'
import { useApp } from '../context/AppContext'

const STATUS_LABEL: Record<RosterSwapRequest['status'], string> = {
  awaiting_peer: 'ממתין לאישור העובד המחליף',
  pending: 'ממתין לאישור סידור עבודה',
  approved: 'אושר',
  rejected: 'נדחה',
  cancelled: 'בוטל',
}

type RequestKind = 'swap' | 'join'

export function WorkerRosterRequestsPage() {
  const { user } = useApp()
  const [requestKind, setRequestKind] = useState<RequestKind>('swap')
  const [items, setItems] = useState<RosterSwapRequest[]>([])
  const [workers, setWorkers] = useState<RosterPoolWorker[]>([])
  const [myShifts, setMyShifts] = useState<RosterMyShift[]>([])
  const [shiftModels, setShiftModels] = useState<
    Array<{ id: string; name: string }>
  >(() => defaultShiftModels('rostering'))
  const [selectedShiftKey, setSelectedShiftKey] = useState('')
  const [toWorkerId, setToWorkerId] = useState('')
  const [joinDate, setJoinDate] = useState('')
  const [joinShiftModelId, setJoinShiftModelId] = useState('')
  const [note, setNote] = useState('')
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const upcomingShifts = useMemo(
    () =>
      myShifts
        .filter((s) => s.date >= todayIso)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [myShifts, todayIso],
  )

  const shiftModelName = (id: string | null | undefined) => {
    if (!id) return ''
    return shiftModels.find((m) => m.id === id)?.name || id
  }

  const workerName = (id: string | null | undefined) => {
    if (!id) return ''
    if (id === user?.id) return 'אני'
    return workers.find((w) => w.id === id)?.fullName || id
  }

  const reload = async () => {
    const [swaps, pool, shiftsRes] = await Promise.all([
      fetchMyRosterSwapsRemote(),
      fetchMyRosterPoolWorkersRemote().catch(() => ({
        items: [] as RosterPoolWorker[],
        shiftModels: undefined,
      })),
      fetchMyRosterShiftsRemote().catch(() => ({
        items: [] as RosterMyShift[],
      })),
    ])
    setItems(swaps.items)
    const others = (pool.items || []).filter((w) => w.id !== user?.id)
    setWorkers(others)
    setToWorkerId((prev) =>
      others.some((w) => w.id === prev) ? prev : others[0]?.id || '',
    )
    const models =
      pool.shiftModels && pool.shiftModels.length > 0
        ? pool.shiftModels
        : defaultShiftModels('rostering')
    setShiftModels(models)
    setJoinShiftModelId((prev) =>
      models.some((m) => m.id === prev) ? prev : models[0]?.id || '',
    )
    const loadedShifts = shiftsRes.items || []
    setMyShifts(loadedShifts)
    const nextUpcoming = loadedShifts
      .filter((s) => s.date >= todayIso)
      .sort((a, b) => a.date.localeCompare(b.date))
    setSelectedShiftKey((prev) => {
      if (
        prev &&
        nextUpcoming.some((s) => `${s.date}::${s.shiftModelId}` === prev)
      ) {
        return prev
      }
      return nextUpcoming[0]
        ? `${nextUpcoming[0].date}::${nextUpcoming[0].shiftModelId}`
        : ''
    })
  }

  useEffect(() => {
    void reload().catch((e) =>
      notify.error(e instanceof Error ? e.message : 'טעינת בקשות נכשלה'),
    )
  }, [user?.id])

  const submit = async () => {
    if (requestKind === 'swap') {
      if (!selectedShiftKey || !toWorkerId) {
        notify.error('נא לבחור משמרת ועובד להחלפה')
        return
      }
      const [date, shiftModelId] = selectedShiftKey.split('::')
      setBusy(true)
      try {
        await createMyRosterSwapRemote({
          kind: 'swap',
          toWorkerId,
          date,
          shiftModelId: shiftModelId || undefined,
          note: note.trim() || undefined,
        })
        notify.success('בקשת ההחלפה נשלחה לאישור העובד המחליף')
        setNote('')
        await reload()
      } catch (e) {
        notify.error(e instanceof Error ? e.message : 'שליחה נכשלה')
      } finally {
        setBusy(false)
      }
      return
    }

    if (!joinDate || !joinShiftModelId) {
      notify.error('נא לבחור תאריך ומשמרת להצטרפות')
      return
    }
    setBusy(true)
    try {
      await createMyRosterSwapRemote({
        kind: 'join',
        date: joinDate,
        shiftModelId: joinShiftModelId,
        note: note.trim() || undefined,
      })
      notify.success('בקשת ההצטרפות נשלחה לאישור סידור עבודה')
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

  const respond = async (id: string, decision: 'accept' | 'reject') => {
    setBusy(true)
    try {
      await respondMyRosterSwapRemote(id, decision)
      notify.success(
        decision === 'accept'
          ? 'החלפה אושרה — הועברה לאישור סידור עבודה'
          : 'בקשת ההחלפה נדחתה',
      )
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'עדכון נכשל')
    } finally {
      setBusy(false)
    }
  }

  const sendMessage = async (id: string) => {
    const text = (chatDrafts[id] || '').trim()
    if (!text) return
    setBusy(true)
    try {
      const res = await addMyRosterSwapMessageRemote(id, text)
      setItems((prev) => prev.map((it) => (it.id === id ? res.item : it)))
      setChatDrafts((prev) => ({ ...prev, [id]: '' }))
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שליחת הודעה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`ui-btn ${requestKind === 'swap' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
          onClick={() => setRequestKind('swap')}
        >
          החלפת משמרת
        </button>
        <button
          type="button"
          className={`ui-btn ${requestKind === 'join' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
          onClick={() => setRequestKind('join')}
        >
          הצטרפות למשמרת (יום חופש)
        </button>
      </div>

      {requestKind === 'swap' ? (
        <SectionCard
          title="בקשת החלפת משמרת"
          subtitle="בחרו משמרת מהרשימה שלכם ועובד מהמחלקה — הבקשה עוברת קודם לאישור העובד המחליף ואז לאישור סידור עבודה"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel htmlFor="r-shift">איזו משמרת להחליף</FieldLabel>
              <select
                id="r-shift"
                className="ui-field"
                value={selectedShiftKey}
                onChange={(e) => setSelectedShiftKey(e.target.value)}
              >
                {upcomingShifts.length === 0 ? (
                  <option value="">אין משמרות עתידיות מפורסמות</option>
                ) : (
                  upcomingShifts.map((s) => {
                    const key = `${s.date}::${s.shiftModelId}`
                    return (
                      <option key={s.id} value={key}>
                        {s.date} · {shiftModelName(s.shiftModelId)}
                      </option>
                    )
                  })
                )}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="r-to">עם מי להחליף (מהמחלקה)</FieldLabel>
              <select
                id="r-to"
                className="ui-field"
                value={toWorkerId}
                onChange={(e) => setToWorkerId(e.target.value)}
              >
                {workers.length === 0 ? (
                  <option value="">אין עובדים במחלקה</option>
                ) : (
                  workers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.fullName}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="sm:col-span-2">
              <FieldLabel htmlFor="r-note">הערה</FieldLabel>
              <input
                id="r-note"
                className="ui-field"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="אופציונלי"
              />
            </div>
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary mt-3"
            disabled={busy || !toWorkerId || !selectedShiftKey}
            onClick={() => void submit()}
          >
            שליחת בקשת החלפה
          </button>
        </SectionCard>
      ) : (
        <SectionCard
          title="בקשת הצטרפות למשמרת (יום חופש)"
          subtitle="פנויים ביום חופש? שלחו בקשה להצטרף למשמרת — הבקשה עוברת ישירות לאישור סידור עבודה"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel htmlFor="j-date">תאריך</FieldLabel>
              <input
                id="j-date"
                type="date"
                className="ui-field"
                value={joinDate}
                min={todayIso}
                onChange={(e) => setJoinDate(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="j-shift">משמרת</FieldLabel>
              <select
                id="j-shift"
                className="ui-field"
                value={joinShiftModelId}
                onChange={(e) => setJoinShiftModelId(e.target.value)}
              >
                {shiftModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <FieldLabel htmlFor="j-note">הערה</FieldLabel>
              <input
                id="j-note"
                className="ui-field"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="אופציונלי"
              />
            </div>
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary mt-3"
            disabled={busy || !joinDate || !joinShiftModelId}
            onClick={() => void submit()}
          >
            שליחת בקשת הצטרפות
          </button>
        </SectionCard>
      )}

      <SectionCard title="רשימת בקשות">
        {items.length === 0 ? (
          <EmptyState title="אין בקשות" text="בקשות החלפה והצטרפות יופיעו כאן." />
        ) : (
          <ul className="divide-y divide-line/60">
            {items.map((row) => (
              <li
                key={row.id}
                className="space-y-2 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <span className="font-medium text-ink">
                    {row.kind === 'join' ? 'הצטרפות למשמרת' : 'החלפה'} · {row.date}
                    {row.shiftModelId ? ` (${shiftModelName(row.shiftModelId)})` : ''}
                  </span>
                  {row.kind !== 'join' && row.toWorkerId ? (
                    <span className="ms-2 text-ink-soft">
                      {workerName(row.fromWorkerId)} ↔ {workerName(row.toWorkerId)}
                    </span>
                  ) : null}
                  <span className="ms-2 text-ink-soft">
                    · {STATUS_LABEL[row.status]}
                  </span>
                  {row.note ? (
                    <span className="ms-2 text-[12px] text-ink-soft">
                      · {row.note}
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {row.status === 'awaiting_peer' &&
                  row.toWorkerId === user?.id ? (
                    <>
                      <button
                        type="button"
                        className="ui-btn ui-btn-primary"
                        disabled={busy}
                        onClick={() => void respond(row.id, 'accept')}
                      >
                        אישור החלפה
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn-ghost"
                        disabled={busy}
                        onClick={() => void respond(row.id, 'reject')}
                      >
                        דחייה
                      </button>
                    </>
                  ) : null}
                  {(row.status === 'pending' ||
                    row.status === 'awaiting_peer') &&
                  row.fromWorkerId === user?.id ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost"
                      disabled={busy}
                      onClick={() => void cancel(row.id)}
                    >
                      ביטול
                    </button>
                  ) : null}
                </div>
                </div>
                {(row.messages && row.messages.length > 0) ||
                row.status === 'awaiting_peer' ||
                row.status === 'pending' ? (
                  <div className="rounded-lg border border-line/60 bg-surface/40 p-2.5 text-xs">
                    {row.messages && row.messages.length > 0 ? (
                      <div className="mb-2 space-y-1">
                        {row.messages.map((m) => (
                          <div key={m.id} className="text-ink">
                            <span className="font-semibold">{m.senderName}:</span>{' '}
                            <span>{m.text}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {row.status === 'awaiting_peer' ||
                    row.status === 'pending' ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          className="ui-field py-1 text-xs"
                          placeholder="כתבו הודעה קצרה לעובד השני / למנהל…"
                          value={chatDrafts[row.id] || ''}
                          onChange={(e) =>
                            setChatDrafts((prev) => ({
                              ...prev,
                              [row.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              void sendMessage(row.id)
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="ui-btn ui-btn-ghost px-3 py-1 text-xs"
                          disabled={busy || !(chatDrafts[row.id] || '').trim()}
                          onClick={() => void sendMessage(row.id)}
                        >
                          שליחה
                        </button>
                      </div>
                    ) : null}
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
