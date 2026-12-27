import { useEffect, useMemo, useState } from 'react'
import { Check, CheckSquare, Lock, Search, Square } from 'lucide-react'
import { ShiftSignOffDialog } from '../components/ShiftSignOffDialog'
import { EmptyState, Ltr } from '../components/ui'
import { SHIFT_TYPE_LABELS } from '../constants'
import { useApp } from '../context/AppContext'
import { formatShiftDate } from '../lib/hebrew'
import { notify } from '../lib/notify'
import {
  formatSignOffStamp,
  isShiftSignedOff,
} from '../lib/shiftSignOff'
import {
  formatMinutes,
  resolveShiftModels,
  shiftModelLabel,
} from '../lib/shiftModels'
import type { ShiftSchedule, ShiftType } from '../types'

type StatusFilter = 'open' | 'closed' | 'all'

function shiftTitle(
  shift: ShiftSchedule,
  models: ReturnType<typeof resolveShiftModels>,
): string {
  return (
    shiftModelLabel(models, shift.shiftType) ||
    SHIFT_TYPE_LABELS[shift.shiftType] ||
    shift.shiftType
  )
}

const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']

function shiftDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return ''
  const date = new Date(y, m - 1, d)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const diffDays = Math.round((date.getTime() - today.getTime()) / 86_400_000)
  if (diffDays === 0) return 'היום'
  if (diffDays === 1) return 'מחר'
  if (diffDays === -1) return 'אתמול'
  return `יום ${WEEKDAYS[date.getDay()]}`
}

function windowRangeLabel(
  model: ReturnType<typeof resolveShiftModels>[number] | undefined,
): string {
  if (!model) return ''
  const overnight = model.endMinutes <= model.startMinutes
  const range = `${formatMinutes(model.startMinutes)}–${formatMinutes(model.endMinutes)}`
  return overnight ? `${range} (למחרת)` : range
}

export function OpenShiftsPage() {
  const { data, module, user, syncing, signOffShifts, loadShiftFromHistory } =
    useApp()
  const [status, setStatus] = useState<StatusFilter>('open')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [confirmOpen, setConfirmOpen] = useState(false)

  const models = useMemo(
    () => resolveShiftModels(data.shiftModels, module),
    [data.shiftModels, module],
  )

  const sorted = useMemo(
    () =>
      [...data.history].sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')),
      ),
    [data.history],
  )

  const openCount = useMemo(
    () => sorted.filter((shift) => !isShiftSignedOff(shift)).length,
    [sorted],
  )
  const closedCount = sorted.length - openCount

  const rows = useMemo(() => {
    const text = query.trim().toLocaleLowerCase('he')
    return sorted.filter((shift) => {
      const closed = isShiftSignedOff(shift)
      if (status === 'open' && closed) return false
      if (status === 'closed' && !closed) return false
      if (!text) return true
      const label = shiftTitle(shift, models).toLocaleLowerCase('he')
      const signer = (shift.signOff?.signerName || '').toLocaleLowerCase('he')
      return (
        shift.date.includes(text) ||
        label.includes(text) ||
        signer.includes(text) ||
        formatShiftDate(shift.date).includes(text)
      )
    })
  }, [sorted, status, query, models])

  const selectableIds = useMemo(
    () => rows.filter((shift) => !isShiftSignedOff(shift)).map((shift) => shift.id),
    [rows],
  )

  useEffect(() => {
    setSelected((prev) => {
      const next = new Set<string>()
      for (const id of prev) {
        if (selectableIds.includes(id)) next.add(id)
      }
      return next.size === prev.size ? prev : next
    })
  }, [selectableIds])

  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selected.has(id))
  const selectedCount = selected.size

  const toggleOne = (id: string, locked: boolean) => {
    if (locked) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set())
      return
    }
    setSelected(new Set(selectableIds))
  }

  const lockSelected = async (signature: string) => {
    const ids = [...selected]
    if (ids.length === 0) return
    try {
      const locked = await signOffShifts(ids, signature)
      setConfirmOpen(false)
      setSelected(new Set())
      if (locked === 0) {
        notify.info('אין משמרות פתוחות לנעילה')
        return
      }
      notify.success(
        locked === 1 ? 'משמרת אחת ננעלה' : `${locked} משמרות ננעלו`,
        'לא ניתן יותר לערוך או למחוק אותן.',
      )
    } catch {
      /* signOffShifts setError → Shell toast with classified title */
    }
  }

  const totalCount = sorted.length
  const lockedProgress =
    totalCount > 0 ? Math.round((closedCount / totalCount) * 100) : 0
  const filterOptions: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: 'open', label: 'פתוחות בלבד', count: openCount },
    { id: 'closed', label: 'סגורות בלבד', count: closedCount },
    { id: 'all', label: 'הכול', count: totalCount },
  ]

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-l from-[#050d24] via-[#0b2a6b] to-[#0f766e] p-4 text-white shadow-[0_20px_40px_rgb(11_42_107/0.35)] sm:p-5">
        <div aria-hidden className="pointer-events-none absolute -left-14 -top-20 size-52 rounded-full bg-sky-400/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 right-14 size-52 rounded-full bg-teal-300/25 blur-3xl" />
        <div className="relative">
          <p className="text-[12px] font-semibold text-white/85">
            סמנו משמרות פתוחות ונעלו אותן יחד — אחרי הנעילה הלוח לא ניתן לעריכה
          </p>
          <h2 className="mt-0.5 font-display text-[27px] font-extrabold leading-tight tracking-tight">
            משמרות פתוחות וסגורות
          </h2>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-amber-300/40 bg-amber-400/15 px-3 py-2.5 text-center">
              <p className="font-display text-[24px] font-extrabold leading-none text-amber-300 tabular-nums">{openCount}</p>
              <p className="mt-1 text-[11.5px] text-white/90">פתוחות</p>
            </div>
            <div className="rounded-2xl border border-emerald-300/40 bg-emerald-400/15 px-3 py-2.5 text-center">
              <p className="font-display text-[24px] font-extrabold leading-none text-emerald-300 tabular-nums">{closedCount}</p>
              <p className="mt-1 text-[11.5px] text-white/90">סגורות</p>
            </div>
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5 text-center">
              <p className="font-display text-[24px] font-extrabold leading-none tabular-nums">{selectedCount}</p>
              <p className="mt-1 text-[11.5px] text-white/90">נבחרו</p>
            </div>
          </div>
          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-white/20"
            role="progressbar"
            aria-valuenow={lockedProgress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="אחוז המשמרות הנעולות"
          >
            <div
              className="h-full rounded-full bg-gradient-to-l from-amber-300 to-emerald-400 transition-all"
              style={{ width: `${lockedProgress}%` }}
            />
          </div>
          <p className="mt-1.5 text-[12px] text-white/85 tabular-nums">
            {closedCount} מתוך {totalCount} משמרות נעולות
          </p>
        </div>
      </div>

      <div className="flex gap-2" role="tablist" aria-label="סינון משמרות">
        {filterOptions.map((option) => (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={status === option.id}
            onClick={() => setStatus(option.id)}
            className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-bold tabular-nums transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              status === option.id
                ? 'bg-gradient-to-l from-brand-button to-[#0f766e] text-white shadow-[0_10px_24px_rgb(11_42_107/0.3)]'
                : 'bg-card text-ink-soft shadow-sm ring-1 ring-line hover:text-ink'
            }`}
          >
            {option.label} · {option.count}
          </button>
        ))}
      </div>

      <label className="relative block">
        <Search
          className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-ink-soft"
          aria-hidden
        />
        <input
          className="ui-field w-full !rounded-full !pr-11 shadow-sm"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="חיפוש לפי תאריך או משמרת…"
          aria-label="חיפוש משמרות"
        />
      </label>

      <div className="flex gap-2">
        <button
          type="button"
          className="ui-btn ui-btn-ghost flex-1 !rounded-2xl border border-brand/40 !text-brand-deep"
          onClick={toggleAll}
          disabled={selectableIds.length === 0}
        >
          {allSelected ? (
            <CheckSquare className="size-4" aria-hidden />
          ) : (
            <Square className="size-4" aria-hidden />
          )}
          {allSelected
            ? 'ביטול בחירה'
            : `בחר את כל הפתוחות (${selectableIds.length})`}
        </button>
        <button
          type="button"
          className="ui-btn ui-btn-primary flex-1 !rounded-2xl"
          disabled={selectedCount === 0 || syncing}
          onClick={() => setConfirmOpen(true)}
        >
          <Lock className="size-4" aria-hidden />
          נעילת נבחרות ({selectedCount})
        </button>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title={status === 'open' ? 'אין משמרות פתוחות' : 'אין משמרות להצגה'}
          text={
            query
              ? 'נסו לשנות את החיפוש או את הסינון.'
              : status === 'open'
                ? 'כל המשמרות ששמורות כבר נסגרו וננעלו.'
                : 'עדיין לא נשמרו שיבוצים במערכת.'
          }
        />
      ) : (
        <ul className="space-y-2.5">
          {rows.map((shift) => {
            const locked = isShiftSignedOff(shift)
            const checked = selected.has(shift.id)
            const model = models.find((item) => item.id === shift.shiftType)
            const windowLabel = windowRangeLabel(model)
            const dayLabel = shiftDayLabel(shift.date)
            return (
              <li
                key={shift.id}
                className={`flex items-center gap-3 rounded-[22px] border-r-[5px] bg-card px-4 py-3.5 shadow-[0_8px_24px_rgb(15_42_107/0.08)] transition ${
                  locked ? 'border-r-ok opacity-80' : 'border-r-warn'
                } ${checked ? 'ring-2 ring-brand' : 'ring-1 ring-line'}`}
              >
                <label className="shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={checked}
                    disabled={locked || syncing}
                    onChange={() => toggleOne(shift.id, locked)}
                    aria-label={
                      locked
                        ? `משמרת ${shiftTitle(shift, models)} סגורה`
                        : `בחירת משמרת ${shiftTitle(shift, models)}`
                    }
                  />
                  <span
                    aria-hidden
                    className={`flex size-7 items-center justify-center rounded-lg border-2 transition peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand ${
                      checked
                        ? 'border-brand bg-brand text-white'
                        : locked
                          ? 'border-line bg-surface text-ink-soft'
                          : 'border-line bg-card text-transparent'
                    }`}
                  >
                    {locked ? (
                      <Lock className="size-3.5" aria-hidden />
                    ) : (
                      <Check className="size-4" strokeWidth={3} aria-hidden />
                    )}
                  </span>
                </label>
                <button
                  type="button"
                  className="min-w-0 flex-1 text-right"
                  onClick={() => loadShiftFromHistory(shift.id)}
                >
                  <p className="font-display text-[16px] font-bold text-ink">
                    {shiftTitle(shift, models)}
                    <span className="mx-1.5 text-ink-soft">·</span>
                    {dayLabel ? <>{dayLabel}, </> : null}
                    <Ltr className="inline">{formatShiftDate(shift.date)}</Ltr>
                  </p>
                  <p className="mt-0.5 text-[13px] text-ink-soft">
                    {windowLabel ? (
                      <Ltr className="inline">{windowLabel}</Ltr>
                    ) : (
                      SHIFT_TYPE_LABELS[shift.shiftType as ShiftType]
                    )}
                    {locked && shift.signOff ? (
                      <>
                        {' '}
                        · ננעלה ע״י {shift.signOff.signerName}
                        {shift.signOff.signedAt ? (
                          <>
                            {' '}
                            ב־
                            <Ltr className="inline">
                              {formatSignOffStamp(shift.signOff.signedAt)}
                            </Ltr>
                          </>
                        ) : null}
                      </>
                    ) : (
                      ' · פתוחה לעריכה'
                    )}
                  </p>
                </button>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold ${
                    checked
                      ? 'bg-brand-soft text-brand-deep'
                      : locked
                        ? 'bg-ok-soft text-ok'
                        : 'bg-warn-soft text-warn'
                  }`}
                >
                  {checked ? (
                    'נבחרה'
                  ) : locked ? (
                    <>
                      <Lock className="size-3.5" aria-hidden />
                      סגורה
                    </>
                  ) : (
                    'פתוחה'
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}

      {selectedCount > 0 ? (
        <div className="sticky bottom-3 z-10 flex items-center justify-between gap-3 rounded-[20px] bg-brand-deep px-4 py-3 text-white shadow-[0_12px_28px_rgb(11_42_107/0.35)]">
          <span className="text-sm font-semibold tabular-nums">
            {selectedCount === 1
              ? 'נבחרה משמרת אחת'
              : `נבחרו ${selectedCount} משמרות`}
          </span>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-2xl bg-white px-4 py-2.5 text-sm font-extrabold text-brand-deep transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-50"
            disabled={syncing}
            onClick={() => setConfirmOpen(true)}
          >
            <Lock className="size-4" aria-hidden />
            נעל עכשיו
          </button>
        </div>
      ) : null}

      {confirmOpen ? (
        <ShiftSignOffDialog
          accountName={user?.fullName || ''}
          busy={syncing}
          onClose={() => {
            if (!syncing) setConfirmOpen(false)
          }}
          onConfirm={(signature) => {
            void lockSelected(signature)
          }}
        />
      ) : null}
    </div>
  )
}
