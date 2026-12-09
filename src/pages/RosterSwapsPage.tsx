import { useEffect, useMemo, useState } from 'react'
import {
  createRosterSwapRemote,
  fetchRosterPoolWorkersRemote,
  fetchRosterSwapsRemote,
  updateRosterSwapRemote,
  type RosterDepartment,
  type RosterPoolWorker,
  type RosterSwapRequest,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const STATUS_LABEL: Record<RosterSwapRequest['status'], string> = {
  awaiting_peer: 'ממתין לעובד המחליף',
  pending: 'ממתין לאישור סידור עבודה',
  approved: 'אושר',
  rejected: 'נדחה',
  cancelled: 'בוטל',
}


export function RosterSwapsPage() {
  const { user, module } = useApp()
  const isSelfScoped = module !== 'rostering'
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [department, setDepartment] = useState<RosterDepartment>(() =>
    isSelfScoped ? normalizeRosterDepartment(module) : 'selectors',
  )
  const [workers, setWorkers] = useState<RosterPoolWorker[]>([])
  const [items, setItems] = useState<RosterSwapRequest[]>([])
  const [fromWorkerId, setFromWorkerId] = useState(() =>
    isSelfScoped ? user?.id || '' : '',
  )
  const [toWorkerId, setToWorkerId] = useState('')
  const [date, setDate] = useState('')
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
        const data = await fetchRosterPoolWorkersRemote(department)
        if (cancelled) return
        setWorkers(data.items)
        if (isSelfScoped) {
          setFromWorkerId(user?.id || '')
        } else {
          setFromWorkerId((prev) =>
            data.items.some((w) => w.id === prev)
              ? prev
              : data.items[0]?.id || '',
          )
        }
        setToWorkerId((prev) =>
          data.items.some((w) => w.id === prev) ? prev : '',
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

  const visibleItems = useMemo(() => {
    if (!isSelfScoped || !user?.id) return items
    return items.filter(
      (it) => it.fromWorkerId === user.id || it.toWorkerId === user.id,
    )
  }, [items, isSelfScoped, user?.id])

  return (
    <div className="space-y-4">
      <SectionCard
        title="בקשות החלפת משמרת"
        subtitle={
          isSelfScoped
            ? `החלפה עם חברי מחלקת ${rosterDepartmentLabel(department)} בלבד`
            : 'עובדים נמשכים ממסד הנתונים של המחלקה'
        }
      >
        {!isSelfScoped ? (
          <div className="mb-3 max-w-xs">
            <FieldLabel htmlFor="swap-dept">מחלקה</FieldLabel>
            <select
              id="swap-dept"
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
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_1fr_auto] lg:items-end">
          {!isSelfScoped ? (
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
          ) : null}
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
            disabled={busy || workers.length === 0}
            onClick={() => void create()}
          >
            שליחה
          </button>
        </div>
      </SectionCard>

      <SectionCard title="בקשות">
        {visibleItems.length === 0 ? (
          <EmptyState title="אין בקשות" text="בקשות החלפה יופיעו כאן." />
        ) : (
          <ul className="space-y-2">
            {visibleItems.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-3 text-sm"
              >
                <div>
                  <div className="font-medium text-ink">
                    {item.kind === 'join'
                      ? `בקשת הצטרפות למשמרת — ${nameOf(item.fromWorkerId)}`
                      : `${nameOf(item.fromWorkerId)} ↔ ${nameOf(item.toWorkerId || '')}`}
                  </div>
                  <div className="text-[12px] text-ink-soft">
                    {item.date}
                    {item.shiftModelId ? ` · ${item.shiftModelId}` : ''}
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
