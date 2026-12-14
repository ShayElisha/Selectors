import {
  ArrowRight,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  Minus,
  MoreHorizontal,
  Plus,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { avatarColor } from '../lib/avatarColor'

export function initialsOf(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2)
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`
}

/** Avatar with deterministic initials fallback using existing avatar tokens. */
export function AvatarInitials({
  name,
  size = 'md',
  className = '',
}: {
  name: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
  className?: string
}) {
  const dims =
    size === 'xs'
      ? 'size-6 text-[10px]'
      : size === 'sm'
        ? 'size-8 text-[11px]'
        : size === 'lg'
          ? 'size-12 text-base'
          : 'size-9 text-xs'
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold select-none ${dims} ${avatarColor(name)} ${className}`.trim()}
      aria-hidden
    >
      {initialsOf(name)}
    </span>
  )
}

/** Consistent top-of-page header: optional breadcrumb back link, H1 + muted description, end-aligned actions. */
export function PageHeader({
  title,
  description,
  backLabel,
  onBack,
  actions,
  badge,
}: {
  title: ReactNode
  description?: ReactNode
  backLabel?: string
  onBack?: () => void
  actions?: ReactNode
  badge?: ReactNode
}) {
  return (
    <header className="flex flex-col gap-3 pb-1 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        {backLabel && onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft transition hover:text-brand"
          >
            <ArrowRight className="size-3.5" aria-hidden />
            {backLabel}
          </button>
        ) : null}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="ui-page-title">{title}</h1>
          {badge}
        </div>
        {description ? (
          <p className="text-[13px] leading-relaxed text-ink-soft">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 no-print">
          {actions}
        </div>
      ) : null}
    </header>
  )
}

export type Tone = 'neutral' | 'brand' | 'ok' | 'warn' | 'hard' | 'info'

const BADGE_TONES: Record<Tone, string> = {
  neutral: 'bg-surface text-ink-soft ring-line',
  brand: 'bg-brand-soft text-brand ring-brand/25',
  ok: 'bg-ok-soft text-ok ring-ok/25',
  warn: 'bg-warn-soft text-warn ring-warn/25',
  hard: 'bg-hard-soft text-hard ring-hard/25',
  info: 'bg-info-soft text-info ring-info/25',
}

/** Unified status/category pill derived strictly from existing palette tokens. */
export function Badge({
  children,
  tone = 'neutral',
  icon: Icon,
  className = '',
  title,
}: {
  children: ReactNode
  tone?: Tone
  icon?: LucideIcon
  className?: string
  title?: string
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 tabular-nums ${BADGE_TONES[tone]} ${className}`.trim()}
    >
      {Icon ? <Icon className="size-3 shrink-0" aria-hidden /> : null}
      {children}
    </span>
  )
}

const STAT_ICON_TONES: Record<Tone, string> = {
  neutral: 'bg-surface text-ink',
  brand: 'bg-brand-soft text-brand',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  hard: 'bg-hard-soft text-hard',
  info: 'bg-info-soft text-info',
}

/** High-contrast KPI stat tile (uses dark ink / status token on soft card, never washed out). */
export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'neutral',
}: {
  label: string
  value: ReactNode
  hint?: string
  icon?: LucideIcon
  tone?: Tone
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-card p-4 shadow-[var(--shadow-sm)]">
      {Icon ? (
        <span
          className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${STAT_ICON_TONES[tone]}`}
          aria-hidden
        >
          <Icon className="size-[18px]" strokeWidth={2} />
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12px] font-medium text-ink-soft">{label}</p>
        <p className="mt-0.5 font-display text-[22px] font-bold leading-tight text-ink tabular-nums">
          {value}
        </p>
        {hint ? (
          <p className="mt-0.5 truncate text-[11px] text-ink-soft">{hint}</p>
        ) : null}
      </div>
    </div>
  )
}

/** Segmented control / pill tabs. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  className = '',
}: {
  options: Array<{ value: T; label: ReactNode; count?: number; icon?: LucideIcon }>
  value: T
  onChange: (next: T) => void
  ariaLabel: string
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-full border border-line bg-surface/85 p-1 ${className}`.trim()}
    >
      {options.map((opt) => {
        const active = opt.value === value
        const Icon = opt.icon
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center gap-1.5 rounded-full font-semibold transition duration-150 ${
              size === 'sm' ? 'min-h-[30px] px-3 text-xs' : 'min-h-[34px] px-3.5 text-[13px]'
            } ${
              active
                ? 'bg-brand text-white shadow-[var(--shadow-sm)]'
                : 'text-ink-soft hover:bg-card/80 hover:text-ink'
            }`}
          >
            {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden /> : null}
            <span>{opt.label}</span>
            {typeof opt.count === 'number' ? (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-card text-ink-soft'
                }`}
              >
                {opt.count}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

/** Accessible iOS-style switch. */
export function Switch({
  checked,
  onChange,
  disabled = false,
  id,
  ariaLabel,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  id?: string
  ariaLabel?: string
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? 'border-brand bg-brand'
          : 'border-line bg-surface'
      }`}
    >
      <span
        className={`pointer-events-none inline-block size-4 rounded-full bg-card shadow-sm transition-transform duration-150 ${
          checked ? '-translate-x-5' : '-translate-x-1'
        }`}
      />
    </button>
  )
}

/** Labeled switch row with title + helper description. */
export function SwitchRow({
  title,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  title: string
  description?: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-line/80 bg-surface/40 px-4 py-3">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        {description ? (
          <span className="mt-0.5 block text-[12.5px] leading-relaxed text-ink-soft">
            {description}
          </span>
        ) : null}
      </label>
      <div className="pt-0.5">
        <Switch id={id} checked={checked} onChange={onChange} disabled={disabled} />
      </div>
    </div>
  )
}

/** Selectable toggle chip (replaces raw checkboxes for module/filter selection). */
export function ToggleChip({
  checked,
  onChange,
  label,
  disabled = false,
  size = 'md',
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
  size?: 'sm' | 'md'
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold transition duration-150 disabled:cursor-not-allowed disabled:opacity-55 ${
        size === 'sm' ? 'min-h-[30px] px-2.5 text-xs' : 'min-h-[34px] px-3 text-[12.5px]'
      } ${
        checked
          ? 'border-brand/40 bg-brand-soft text-brand'
          : 'border-line bg-card text-ink-soft hover:border-brand/30 hover:text-ink'
      }`}
    >
      <span
        className={`flex size-3.5 items-center justify-center rounded-full border transition ${
          checked ? 'border-brand bg-brand text-white' : 'border-line bg-surface'
        }`}
        aria-hidden
      >
        {checked ? <Check className="size-2.5" strokeWidth={3} /> : null}
      </span>
      <span>{label}</span>
    </button>
  )
}

/** Numeric input with +/- stepper buttons and optional unit suffix. */
export function StepperInput({
  id,
  label,
  helper,
  unit,
  value,
  min,
  max,
  step = 1,
  allowEmpty = false,
  placeholder,
  onChange,
}: {
  id: string
  label: string
  helper?: string
  unit?: string
  value: number | null
  min: number
  max: number
  step?: number
  allowEmpty?: boolean
  placeholder?: string
  onChange: (next: number | null) => void
}) {
  const numeric = value ?? min
  const dec = () => {
    if (allowEmpty && value === min) {
      onChange(null)
      return
    }
    onChange(Math.max(min, (value ?? min) - step))
  }
  const inc = () => {
    if (value == null) {
      onChange(min)
      return
    }
    onChange(Math.min(max, value + step))
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-medium text-ink">
        {label}
      </label>
      <div className="flex items-stretch overflow-hidden rounded-lg border border-line bg-card transition focus-within:border-brand focus-within:shadow-[0_0_0_2px_color-mix(in_srgb,var(--color-brand)_35%,transparent)]">
        <button
          type="button"
          onClick={dec}
          aria-label={`הפחת ${label}`}
          disabled={!allowEmpty && value != null && value <= min}
          className="flex w-9 shrink-0 items-center justify-center border-e border-line bg-surface/60 text-ink-soft transition hover:bg-surface hover:text-ink disabled:opacity-40"
        >
          <Minus className="size-3.5" aria-hidden />
        </button>
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step={step}
          value={value ?? ''}
          placeholder={placeholder}
          onChange={(e) => {
            if (e.target.value === '') {
              onChange(allowEmpty ? null : min)
              return
            }
            const parsed = Number(e.target.value)
            if (Number.isFinite(parsed)) {
              onChange(Math.max(min, Math.min(max, parsed)))
            }
          }}
          className="min-h-[38px] w-full min-w-0 bg-transparent px-2.5 text-center text-sm font-semibold text-ink tabular-nums focus:outline-none"
        />
        {unit ? (
          <span className="flex shrink-0 items-center pe-2 text-xs font-medium text-ink-soft">
            {unit}
          </span>
        ) : null}
        <button
          type="button"
          onClick={inc}
          aria-label={`הוסף ${label}`}
          disabled={value != null && numeric >= max}
          className="flex w-9 shrink-0 items-center justify-center border-s border-line bg-surface/60 text-ink-soft transition hover:bg-surface hover:text-ink disabled:opacity-40"
        >
          <Plus className="size-3.5" aria-hidden />
        </button>
      </div>
      {helper ? <p className="text-[11.5px] leading-snug text-ink-soft">{helper}</p> : null}
    </div>
  )
}

/** 0–10 weight slider with live tabular value readout. */
export function SliderField({
  id,
  label,
  helper,
  value,
  min = 0,
  max = 10,
  onChange,
}: {
  id: string
  label: string
  helper?: string
  value: number
  min?: number
  max?: number
  onChange: (next: number) => void
}) {
  return (
    <div className="space-y-2 rounded-xl border border-line/80 bg-surface/35 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-ink">
          {label}
        </label>
        <span className="inline-flex min-w-[2.25rem] items-center justify-center rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand tabular-nums">
          {value}/{max}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer accent-brand"
      />
      {helper ? <p className="text-[11.5px] text-ink-soft">{helper}</p> : null}
    </div>
  )
}

/** Compact empty state with subtle line icon, one-line title, hint and optional CTA. */
export function CompactEmpty({
  icon: Icon = Inbox,
  title,
  hint,
  action,
}: {
  icon?: LucideIcon
  title: string
  hint?: string
  action?: ReactNode
}) {
  return (
    <div className="ui-empty" role="status">
      <span className="flex size-9 items-center justify-center rounded-full bg-surface text-ink-soft ring-1 ring-line">
        <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
      </span>
      <p className="ui-empty-title">{title}</p>
      {hint ? <p className="ui-empty-text">{hint}</p> : null}
      {action ? <div className="mt-1.5">{action}</div> : null}
    </div>
  )
}

/** Accessible Modal / Drawer with backdrop blur, ESC to close, and smooth entrance. */
export function ModalDialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidthClass = 'max-w-lg',
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  maxWidthClass?: string
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    panelRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidthClass} max-h-[90dvh] overflow-y-auto rounded-t-2xl border border-line bg-card shadow-[var(--shadow-panel-hover)] sm:rounded-2xl ui-page-enter`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="ui-title">
              {title}
            </h2>
            {description ? (
              <p className="mt-0.5 text-[12.5px] text-ink-soft">{description}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="סגירה"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-soft transition hover:bg-surface hover:text-ink"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface/40 px-5 py-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}

/** Inline two-step confirmation button (replaces window.confirm for destructive actions). */
export function ConfirmActionButton({
  label,
  confirmLabel = 'אישור מחיקה',
  onConfirm,
  disabled = false,
  icon: Icon,
  iconOnly = false,
  className = '',
}: {
  label: string
  confirmLabel?: string
  onConfirm: () => void | Promise<void>
  disabled?: boolean
  icon?: LucideIcon
  iconOnly?: boolean
  className?: string
}) {
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!armed) return
    const timer = window.setTimeout(() => setArmed(false), 4500)
    return () => window.clearTimeout(timer)
  }, [armed])

  if (armed) {
    return (
      <div className="inline-flex items-center gap-1 rounded-lg border border-hard/30 bg-hard-soft/70 p-0.5">
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onConfirm()
            } finally {
              setBusy(false)
              setArmed(false)
            }
          }}
          className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-hard px-2.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}
          {confirmLabel}
        </button>
        <button
          type="button"
          onClick={() => setArmed(false)}
          aria-label="ביטול"
          className="flex size-7 items-center justify-center rounded-md text-ink-soft hover:bg-card hover:text-ink"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => setArmed(true)}
      aria-label={label}
      title={label}
      className={`ui-btn ui-btn-sm ui-btn-danger-ghost ${className}`.trim()}
    >
      {Icon ? <Icon className="size-3.5" aria-hidden /> : null}
      {!iconOnly ? <span>{label}</span> : null}
    </button>
  )
}

/** Sticky bottom unsaved-changes bar. */
export function StickySaveBar({
  dirty,
  saving,
  onSave,
  onReset,
  saveLabel = 'שמירת שינויים',
  message = 'יש שינויים שלא נשמרו',
}: {
  dirty: boolean
  saving: boolean
  onSave: () => void
  onReset?: () => void
  saveLabel?: string
  message?: string
}) {
  if (!dirty) return null
  return (
    <div className="sticky bottom-3 z-30 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/30 bg-card/95 px-4 py-3 shadow-[var(--shadow-panel-hover)] backdrop-blur-md ui-page-enter">
      <div className="flex items-center gap-2 text-sm font-semibold text-ink">
        <span className="size-2 rounded-full bg-brand" aria-hidden />
        <span>{message}</span>
      </div>
      <div className="flex items-center gap-2">
        {onReset ? (
          <button
            type="button"
            disabled={saving}
            onClick={onReset}
            className="ui-btn ui-btn-sm ui-btn-ghost"
          >
            ביטול שינויים
          </button>
        ) : null}
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="ui-btn ui-btn-sm ui-btn-primary gap-1.5"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
          {saving ? 'שומר…' : saveLabel}
        </button>
      </div>
    </div>
  )
}

/** Skeleton rows loader for tables/lists. */
export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-label="טוען נתונים">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center justify-between gap-4 rounded-xl border border-line/70 bg-card px-4 py-3.5"
        >
          <div className="flex items-center gap-3">
            <div className="ui-skeleton size-9 rounded-full" />
            <div className="space-y-1.5">
              <div className="ui-skeleton h-3.5 w-32" />
              <div className="ui-skeleton h-2.5 w-24" />
            </div>
          </div>
          <div className="ui-skeleton h-7 w-24 rounded-full" />
        </div>
      ))}
    </div>
  )
}

const HEB_MONTHS = [
  'בינואר',
  'בפברואר',
  'במרץ',
  'באפריל',
  'במאי',
  'ביוני',
  'ביולי',
  'באוגוסט',
  'בספטמבר',
  'באוקטובר',
  'בנובמבר',
  'בדצמבר',
]

const HEB_MONTH_TITLE = [
  'ינואר',
  'פברואר',
  'מרץ',
  'אפריל',
  'מאי',
  'יוני',
  'יולי',
  'אוגוסט',
  'ספטמבר',
  'אוקטובר',
  'נובמבר',
  'דצמבר',
]

/** Format YYYY-MM-DD..YYYY-MM-DD cleanly in Hebrew, e.g. "13–19 בדצמבר 2026". */
export function formatHebrewDateRange(fromIso: string, toIso: string): string {
  if (!fromIso) return 'בחרו טווח תאריכים'
  const a = new Date(`${fromIso}T12:00:00`)
  const b = new Date(`${(toIso || fromIso)}T12:00:00`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) {
    return `${fromIso} – ${toIso}`
  }
  const d1 = a.getDate()
  const m1 = a.getMonth()
  const y1 = a.getFullYear()
  const d2 = b.getDate()
  const m2 = b.getMonth()
  const y2 = b.getFullYear()
  if (fromIso === toIso) return `${d1} ${HEB_MONTHS[m1]} ${y1}`
  if (y1 === y2 && m1 === m2) return `${d1}–${d2} ${HEB_MONTHS[m1]} ${y1}`
  if (y1 === y2) return `${d1} ${HEB_MONTHS[m1]} – ${d2} ${HEB_MONTHS[m2]} ${y1}`
  return `${d1} ${HEB_MONTHS[m1]} ${y1} – ${d2} ${HEB_MONTHS[m2]} ${y2}`
}

export function daysBetweenInclusive(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0
  const a = new Date(`${fromIso}T12:00:00`).getTime()
  const b = new Date(`${toIso}T12:00:00`).getTime()
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0
  return Math.round((b - a) / 86_400_000) + 1
}

function isoFromYMD(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Unified DateRangePicker with calendar popover, duration badge, and validation. */
export function DateRangePicker({
  fromDate,
  toDate,
  onChange,
  disabled = false,
  id,
}: {
  fromDate: string
  toDate: string
  onChange: (from: string, to: string) => void
  disabled?: boolean
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const [pickingEnd, setPickingEnd] = useState(false)
  const [viewMonth, setViewMonth] = useState(() => {
    const base = fromDate ? new Date(`${fromDate}T12:00:00`) : new Date()
    return { year: base.getFullYear(), month: base.getMonth() }
  })
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('touchstart', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const invalid = Boolean(fromDate && toDate && toDate < fromDate)
  const daysCount = daysBetweenInclusive(fromDate, toDate)

  const monthCells = (() => {
    const first = new Date(viewMonth.year, viewMonth.month, 1)
    const startPad = first.getDay()
    const daysInMonth = new Date(viewMonth.year, viewMonth.month + 1, 0).getDate()
    const cells: Array<{ iso: string; day: number } | null> = []
    for (let i = 0; i < startPad; i += 1) cells.push(null)
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ iso: isoFromYMD(viewMonth.year, viewMonth.month, d), day: d })
    }
    return cells
  })()

  const handleDayClick = (iso: string) => {
    if (!pickingEnd || !fromDate || iso < fromDate) {
      onChange(iso, iso)
      setPickingEnd(true)
    } else {
      onChange(fromDate, iso)
      setPickingEnd(false)
    }
  }

  const shiftMonth = (delta: number) => {
    setViewMonth((cur) => {
      const next = new Date(cur.year, cur.month + delta, 1)
      return { year: next.getFullYear(), month: next.getMonth() }
    })
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border px-3 text-start text-sm transition disabled:cursor-not-allowed disabled:opacity-55 ${
          invalid
            ? 'border-hard bg-hard-soft/40 text-hard'
            : open
              ? 'border-brand bg-card text-ink shadow-[0_0_0_2px_color-mix(in_srgb,var(--color-brand)_35%,transparent)]'
              : 'border-line bg-card text-ink hover:border-brand/40'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Calendar className="size-4 shrink-0 text-ink-soft" aria-hidden />
          <span className="truncate font-semibold tabular-nums">
            {formatHebrewDateRange(fromDate, toDate)}
          </span>
        </span>
        {daysCount > 0 ? (
          <Badge tone="brand" className="shrink-0">
            {daysCount} {daysCount === 1 ? 'יום' : 'ימים'}
          </Badge>
        ) : invalid ? (
          <Badge tone="hard" className="shrink-0">
            טווח לא תקין
          </Badge>
        ) : null}
      </button>

      {open ? (
        <div className="absolute start-0 top-full z-50 mt-2 w-[310px] max-w-[92vw] rounded-2xl border border-line bg-card p-3.5 shadow-[var(--shadow-panel-hover)] ui-page-enter">
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="חודש קודם"
              className="flex size-8 items-center justify-center rounded-lg text-ink-soft hover:bg-surface hover:text-ink"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
            <span className="font-display text-sm font-bold text-ink tabular-nums">
              {HEB_MONTH_TITLE[viewMonth.month]} {viewMonth.year}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="חודש הבא"
              className="flex size-8 items-center justify-center rounded-lg text-ink-soft hover:bg-surface hover:text-ink"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-semibold text-ink-soft">
            {['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map((d) => (
              <span key={d} className="py-1">
                {d}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center text-xs tabular-nums">
            {monthCells.map((cell, idx) => {
              if (!cell) return <span key={`e-${idx}`} />
              const isStart = cell.iso === fromDate
              const isEnd = cell.iso === toDate
              const inRange =
                Boolean(fromDate && toDate) &&
                cell.iso > fromDate &&
                cell.iso < toDate
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => handleDayClick(cell.iso)}
                  className={`flex h-8 w-full items-center justify-center rounded-lg font-medium transition ${
                    isStart || isEnd
                      ? 'bg-brand font-bold text-white'
                      : inRange
                        ? 'bg-brand-soft text-brand'
                        : 'text-ink hover:bg-surface'
                  }`}
                >
                  {cell.day}
                </button>
              )
            })}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-soft">
                מתאריך
              </label>
              <input
                type="date"
                className="ui-field !min-h-[34px] !px-2 text-xs"
                value={fromDate}
                onChange={(e) => {
                  const next = e.target.value
                  onChange(next, toDate && toDate < next ? next : toDate)
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-ink-soft">
                עד תאריך
              </label>
              <input
                type="date"
                className="ui-field !min-h-[34px] !px-2 text-xs"
                value={toDate}
                min={fromDate || undefined}
                onChange={(e) => onChange(fromDate, e.target.value)}
              />
            </div>
          </div>

          {invalid ? (
            <p className="mt-2 text-xs font-semibold text-hard">
              תאריך הסיום חייב להיות זהה או מאוחר מתאריך ההתחלה
            </p>
          ) : null}

          <div className="mt-3 flex items-center justify-between">
            <span className="text-[11px] text-ink-soft">
              {pickingEnd ? 'בחרו תאריך סיום' : 'לחצו על תאריך התחלה וסיום'}
            </span>
            <button
              type="button"
              className="ui-btn ui-btn-sm ui-btn-primary"
              onClick={() => setOpen(false)}
            >
              סיום
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export interface OverflowMenuItem {
  id: string
  label: string
  icon?: LucideIcon
  danger?: boolean
  confirmLabel?: string
  disabled?: boolean
  onClick: () => void | Promise<void>
}

/** Accessible "⋯" overflow menu with optional inline confirmation for destructive items. */
export function OverflowMenu({
  items,
  ariaLabel = 'פעולות נוספות',
}: {
  items: OverflowMenuItem[]
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [armedId, setArmedId] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      setArmedId(null)
      return
    }
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('touchstart', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div
      className="relative"
      ref={rootRef}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="flex size-9 items-center justify-center rounded-lg border border-transparent text-ink-soft transition hover:border-line hover:bg-surface hover:text-ink"
      >
        <MoreHorizontal className="size-4" aria-hidden />
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute end-0 top-full z-50 mt-1.5 min-w-[170px] rounded-xl border border-line bg-card p-1.5 shadow-[var(--shadow-panel-hover)] ui-page-enter"
        >
          {items.map((item) => {
            const Icon = item.icon
            const isArmed = armedId === item.id
            if (isArmed) {
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg bg-hard-soft px-2 py-1.5"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      await item.onClick()
                      setOpen(false)
                    }}
                    className="flex-1 rounded-md bg-hard px-2 py-1 text-xs font-semibold text-white hover:opacity-90"
                  >
                    {item.confirmLabel || 'אישור'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setArmedId(null)}
                    aria-label="ביטול"
                    className="flex size-6 items-center justify-center rounded text-ink-soft hover:bg-card"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </div>
              )
            }
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  if (item.danger && item.confirmLabel) {
                    setArmedId(item.id)
                    return
                  }
                  void item.onClick()
                  setOpen(false)
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-[13px] font-medium transition disabled:opacity-45 ${
                  item.danger
                    ? 'text-hard hover:bg-hard-soft'
                    : 'text-ink hover:bg-surface'
                }`}
              >
                {Icon ? <Icon className="size-3.5 shrink-0" aria-hidden /> : null}
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
