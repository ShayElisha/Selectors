import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'
import { MoreHorizontal, Trash2 } from 'lucide-react'
import {
  archiveRosterPeriodRemote,
  fetchRosterHistoryRemote,
  purgeRosterPeriodRemote,
  resetRosterShiftsRemote,
  type RosterDepartment,
  type RosterPeriod,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const STATUS_LABEL: Record<string, string> = {
  ready: 'מוכן',
  published: 'פורסם',
  archived: 'בארכיון',
}

function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  confirmDisabled,
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  confirmDisabled?: boolean
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    previouslyFocused.current = document.activeElement as HTMLElement | null
    const t = window.setTimeout(() => cancelRef.current?.focus(), 0)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('keydown', onKey)
      previouslyFocused.current?.focus?.()
    }
  }, [open, onCancel])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/40 p-3 sm:items-center sm:p-4"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="roster-archive-confirm-title"
        className="w-full max-w-md rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow-panel-hover)] animate-fade-up sm:p-5"
      >
        <h3
          id="roster-archive-confirm-title"
          className="font-display text-base font-bold text-ink sm:text-lg"
        >
          {title}
        </h3>
        <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-ink-soft">
          {children}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="ui-btn ui-btn-secondary min-h-10 px-4"
          >
            ביטול
          </button>
          <button
            ref={confirmRef}
            type="button"
            disabled={confirmDisabled}
            onClick={onConfirm}
            className={`ui-btn min-h-10 px-4 disabled:opacity-40 ${
              danger ? 'ui-btn-danger' : 'ui-btn-primary'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export function RosterHistoryPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [filter, setFilter] = useState<'all' | RosterDepartment>('all')
  const [items, setItems] = useState<RosterPeriod[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [purgeTarget, setPurgeTarget] = useState<RosterPeriod | null>(null)
  const [purgeTyped, setPurgeTyped] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  const [resetTyped, setResetTyped] = useState('')
  const [dangerMenuOpen, setDangerMenuOpen] = useState(false)
  const dangerRef = useRef<HTMLDivElement>(null)

  const reload = async () => {
    setLoading(true)
    try {
      const data = await fetchRosterHistoryRemote(
        filter === 'all' ? undefined : filter,
      )
      setItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת הארכיון נכשלה')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [filter])

  useEffect(() => {
    if (!dangerMenuOpen) return
    const onDoc = (e: MouseEvent) => {
      if (!dangerRef.current?.contains(e.target as Node)) {
        setDangerMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [dangerMenuOpen])

  const archive = async (id: string) => {
    setBusy(true)
    try {
      await archiveRosterPeriodRemote(id)
      notify.success('הועבר לארכיון')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'העברה לארכיון נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const confirmPurge = async () => {
    if (!purgeTarget) return
    if (purgeTyped.trim() !== 'מחיקה') return
    const id = purgeTarget.id
    setPurgeTarget(null)
    setPurgeTyped('')
    setBusy(true)
    try {
      await purgeRosterPeriodRemote(id)
      notify.success('הסידור נמחק לצמיתות')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const confirmReset = async () => {
    if (resetTyped.trim() !== 'איפוס') return
    setResetOpen(false)
    setResetTyped('')
    setBusy(true)
    try {
      const result = await resetRosterShiftsRemote('איפוס')
      notify.success(
        `הנתונים אופסו · נמחקו ${result.deleted.periods} תקופות ו־${result.deleted.assignments} שיבוצים`,
      )
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'איפוס נכשל')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="ארכיון סידורים"
        subtitle="סידורים מוכנים, שפורסמו או בארכיון — אפשר למחוק לצמיתות או לאפס הכל"
      >
        <div className="mb-3 max-w-xs">
          <FieldLabel htmlFor="hist-dept">מחלקה</FieldLabel>
          <select
            id="hist-dept"
            className="ui-field"
            value={filter}
            onChange={(e) => {
              const v = e.target.value
              setFilter(v === 'all' ? 'all' : normalizeRosterDepartment(v))
            }}
          >
            <option value="all">הכל</option>
            {departments.map((id) => (
              <option key={id} value={id}>
                {rosterDepartmentLabel(id)}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <p className="text-sm text-ink-soft">טוען…</p>
        ) : items.length === 0 ? (
          <EmptyState
            title="הארכיון ריק"
            text="אחרי הרצה ופרסום של סידור, התקופות יופיעו כאן."
          />
        ) : (
          <ul className="space-y-2">
            {items.map((period) => (
              <li
                key={period.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-3"
              >
                <div>
                  <Link
                    to={`/roster/periods/${period.id}`}
                    className="font-medium text-ink hover:text-brand"
                  >
                    {period.name}
                  </Link>
                  <div className="text-[12px] text-ink-soft">
                    {rosterDepartmentLabel(period.department)}
                    {' · '}
                    {period.fromDate} – {period.toDate}
                    {period.lastReport
                      ? ` · כיסוי ${period.lastReport.coveragePct}%`
                      : ''}
                    {period.publishedAt
                      ? ` · פורסם ${period.publishedAt.slice(0, 10)}`
                      : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-soft">
                    {STATUS_LABEL[period.status] || period.status}
                  </span>
                  <Link
                    to={`/roster/periods/${period.id}`}
                    className="ui-btn ui-btn-ghost"
                  >
                    צפייה
                  </Link>
                  {period.status !== 'archived' ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost"
                      disabled={busy}
                      onClick={() => void archive(period.id)}
                    >
                      לארכיון
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="ui-btn ui-btn-ghost gap-1 text-hard hover:bg-hard-soft"
                    disabled={busy}
                    onClick={() => {
                      setPurgeTyped('')
                      setPurgeTarget(period)
                    }}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    מחיקה
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <section className="rounded-xl border border-hard/25 bg-hard-soft/40 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-hard">אזור מסוכן</h3>
            <p className="mt-1 text-[13px] text-ink-soft">
              איפוס מוחק את כל תקופות הסידור, השיבוצים והגרסאות. דרישות כיסוי,
              הסמכות והגדרות אלגוריתם נשמרות.
            </p>
          </div>
          <div className="relative" ref={dangerRef}>
            <button
              type="button"
              aria-expanded={dangerMenuOpen}
              aria-haspopup="menu"
              onClick={() => setDangerMenuOpen((o) => !o)}
              className="inline-flex size-10 items-center justify-center rounded-lg border border-hard/30 bg-card text-hard transition hover:bg-hard-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hard"
              aria-label="תפריט פעולות מסוכנות"
            >
              <MoreHorizontal className="size-5" aria-hidden />
            </button>
            {dangerMenuOpen ? (
              <div
                role="menu"
                className="absolute end-0 top-full z-40 mt-1 min-w-[11rem] overflow-hidden rounded-xl border border-line bg-card py-1 shadow-[var(--shadow-panel-hover)]"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="ui-btn-danger-ghost block w-full px-3 py-2 text-start text-[13px] font-semibold"
                  onClick={() => {
                    setDangerMenuOpen(false)
                    setResetTyped('')
                    setResetOpen(true)
                  }}
                >
                  איפוס נתוני משמרות…
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(purgeTarget)}
        title="מחיקת סידור לצמיתות"
        confirmLabel="מחיקה"
        danger
        confirmDisabled={purgeTyped.trim() !== 'מחיקה'}
        onCancel={() => {
          setPurgeTarget(null)
          setPurgeTyped('')
        }}
        onConfirm={() => void confirmPurge()}
      >
        {purgeTarget ? (
          <>
            <p>
              למחוק את «{purgeTarget.name}» ({purgeTarget.fromDate}–
              {purgeTarget.toDate}) לצמיתות?
            </p>
            <p>השיבוצים והגרסאות יימחקו ולא ניתן לשחזר.</p>
            <label className="mt-2 block text-[13px] font-medium text-ink">
              הקלידו <span className="font-bold">מחיקה</span> לאישור
              <input
                className="ui-field mt-1.5"
                value={purgeTyped}
                onChange={(e) => setPurgeTyped(e.target.value)}
                autoComplete="off"
              />
            </label>
          </>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={resetOpen}
        title="איפוס כל נתוני המשמרות"
        confirmLabel="איפוס"
        danger
        confirmDisabled={resetTyped.trim() !== 'איפוס'}
        onCancel={() => {
          setResetOpen(false)
          setResetTyped('')
        }}
        onConfirm={() => void confirmReset()}
      >
        <p>
          יימחקו כל תקופות הסידור, השיבוצים, גרסאות הטיוטה ובקשות ההחלפה של
          הארגון במודול זה.
        </p>
        <p>לא ניתן לשחזר אחרי האיפוס.</p>
        <label className="mt-2 block text-[13px] font-medium text-ink">
          הקלידו <span className="font-bold">איפוס</span> לאישור
          <input
            className="ui-field mt-1.5"
            value={resetTyped}
            onChange={(e) => setResetTyped(e.target.value)}
            autoComplete="off"
          />
        </label>
      </ConfirmDialog>
    </div>
  )
}
