import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  Lock,
  LockOpen,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react'
import { AnchoredMenu } from './AnchoredMenu'
import { personInitials } from '../lib/workersHelpers'

type AssignmentChipProps = {
  displayName: string
  unresolved?: boolean
  locked?: boolean
  disabled?: boolean
  draggable?: boolean
  compact?: boolean
  /** Optional subtle tag ONLY when different/special (e.g. override hours, special shift, manual). */
  specialBadge?: string
  /** Optional tooltip reason for special badge. */
  specialTitle?: string
  /** Optional link/callback to open the worker's profile. */
  onOpenProfile?: () => void
  onDragStart?: (e: DragEvent) => void
  onDragEnd?: (e: DragEvent) => void
  onEdit: () => void
  onToggleLock: () => void
  onDelete: () => void
  /** Raw id for tooltip when unresolved. */
  debugId?: string
  /** Backwards-compatible alias for specialBadge. */
  hoursBadge?: string
}

function ChipActionButton({
  label,
  danger,
  disabled,
  onClick,
  children,
}: {
  label: string
  danger?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={`inline-flex size-6 shrink-0 items-center justify-center rounded-md text-ink-soft transition-[opacity,background-color,color] duration-[150ms] ease-[var(--ease-design)] hover:bg-card hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-40 motion-reduce:transition-none ${
        danger ? 'hover:text-hard' : ''
      }`}
    >
      {children}
    </button>
  )
}

/**
 * Compact roster assignment card — full name visible, hover/focus quick actions,
 * right-click context menu and ⋯ touch menu.
 */
export function AssignmentChip({
  displayName,
  unresolved = false,
  locked = false,
  disabled = false,
  draggable = false,
  compact = false,
  specialBadge,
  specialTitle,
  onOpenProfile,
  onDragStart,
  onDragEnd,
  onEdit,
  onToggleLock,
  onDelete,
  debugId,
  hoursBadge,
}: AssignmentChipProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  const labelId = useId()
  const badgeText = specialBadge ?? hoursBadge
  const lockLabel = locked ? 'ביטול נעילה' : 'נעילת שיבוץ'
  const title = unresolved
    ? `${displayName}${debugId ? ` · ${debugId}` : ''}`
    : badgeText
      ? `${displayName} · ${badgeText}`
      : displayName
  const initials = unresolved ? '?' : personInitials(displayName)

  useEffect(() => {
    if (!menuOpen) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        moreBtnRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const onChipKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (locked) {
        onToggleLock()
        return
      }
      onEdit()
    }
    if (e.key === 'Escape' && menuOpen) {
      e.preventDefault()
      setMenuOpen(false)
    }
  }

  const onContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (disabled) return
    e.preventDefault()
    setMenuOpen(true)
  }

  return (
    <div
      ref={rootRef}
      role="group"
      tabIndex={0}
      aria-labelledby={labelId}
      title={title}
      draggable={draggable && !disabled && !locked}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onKeyDown={onChipKeyDown}
      onContextMenu={onContextMenu}
      className={`group relative flex max-w-full items-center gap-1.5 rounded-[10px] border px-2 transition-[background-color,border-color,box-shadow,opacity] duration-[150ms] ease-[var(--ease-design)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none ${
        compact ? 'min-h-[30px] py-0.5' : 'min-h-[36px] py-1'
      } ${
        unresolved
          ? 'border-dashed border-warn/50 bg-[color-mix(in_srgb,var(--color-warn)_14%,var(--color-card))]'
          : locked
            ? 'border-brand/45 bg-[color-mix(in_srgb,var(--color-brand)_10%,var(--color-surface))]'
            : 'border-line/70 bg-surface hover:border-line hover:bg-card'
      } ${draggable && !disabled && !locked ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
          compact ? 'size-5' : 'size-[22px]'
        } ${
          unresolved
            ? 'bg-[color-mix(in_srgb,var(--color-warn)_18%,var(--color-card))] text-warn'
            : 'bg-[color-mix(in_srgb,var(--color-brand)_12%,var(--color-card))] text-brand'
        }`}
        aria-hidden
      >
        {unresolved ? (
          <AlertTriangle className="size-3" aria-hidden />
        ) : (
          initials
        )}
      </span>

      <div className="min-w-0 flex-1">
        <span
          id={labelId}
          className={`block text-[12px] font-medium text-ink ${
            compact ? 'truncate' : 'leading-tight line-clamp-2'
          }`}
        >
          {displayName}
        </span>
        {badgeText && !compact ? (
          <span
            title={specialTitle || badgeText}
            className="mt-0.5 inline-flex items-center gap-1 rounded bg-brand/10 px-1 py-px text-[10px] font-semibold text-brand"
          >
            <Sparkles className="size-2.5 shrink-0" aria-hidden />
            {badgeText}
          </span>
        ) : null}
      </div>

      {badgeText && compact ? (
        <span
          title={specialTitle || badgeText}
          className="size-1.5 shrink-0 rounded-full bg-brand"
          aria-label={badgeText}
        />
      ) : null}

      {locked ? (
        <Lock
          className="size-3 shrink-0 text-brand group-hover:hidden group-focus-within:hidden"
          aria-label="נעול"
        />
      ) : null}

      {/* Hover/focus action cluster (desktop) */}
      {!disabled ? (
        <div className="hidden shrink-0 items-center gap-0.5 sm:flex sm:opacity-0 sm:transition-opacity sm:duration-150 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <ChipActionButton
            label="עריכת שיבוץ / שעות"
            disabled={locked}
            onClick={onEdit}
          >
            <Pencil className="size-3" aria-hidden />
          </ChipActionButton>
          <ChipActionButton label={lockLabel} onClick={onToggleLock}>
            {locked ? (
              <LockOpen className="size-3 text-brand" aria-hidden />
            ) : (
              <Lock className="size-3" aria-hidden />
            )}
          </ChipActionButton>
          {onOpenProfile ? (
            <ChipActionButton label="כרטיס עובד" onClick={onOpenProfile}>
              <User className="size-3" aria-hidden />
            </ChipActionButton>
          ) : null}
          <ChipActionButton
            label="הסרת שיבוץ"
            danger
            disabled={locked}
            onClick={onDelete}
          >
            <Trash2 className="size-3" aria-hidden />
          </ChipActionButton>
        </div>
      ) : null}

      {/* Touch / context overflow button */}
      {!disabled ? (
        <button
          ref={moreBtnRef}
          type="button"
          aria-label="פעולות שיבוץ"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation()
            setMenuOpen((v) => !v)
          }}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-card hover:text-ink sm:hidden"
        >
          <MoreHorizontal className="size-3.5" aria-hidden />
        </button>
      ) : null}

      <AnchoredMenu
        open={menuOpen}
        anchorRef={rootRef}
        width={176}
      >
        <div role="menu" className="flex flex-col p-1 text-xs">
          <button
            type="button"
            role="menuitem"
            disabled={locked}
            onClick={() => {
              setMenuOpen(false)
              onEdit()
            }}
            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-right font-medium text-ink hover:bg-surface disabled:opacity-40"
          >
            <Pencil className="size-3.5 text-ink-soft" aria-hidden />
            עריכת שיבוץ / שעות
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              onToggleLock()
            }}
            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-right font-medium text-ink hover:bg-surface"
          >
            {locked ? (
              <LockOpen className="size-3.5 text-brand" aria-hidden />
            ) : (
              <Lock className="size-3.5 text-ink-soft" aria-hidden />
            )}
            {lockLabel}
          </button>
          {onOpenProfile ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false)
                onOpenProfile()
              }}
              className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-right font-medium text-ink hover:bg-surface"
            >
              <User className="size-3.5 text-ink-soft" aria-hidden />
              כרטיס עובד
            </button>
          ) : null}
          <div className="my-1 h-px bg-line/60" />
          <button
            type="button"
            role="menuitem"
            disabled={locked}
            onClick={() => {
              setMenuOpen(false)
              onDelete()
            }}
            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-right font-medium text-hard hover:bg-hard/10 disabled:opacity-40"
          >
            <Trash2 className="size-3.5" aria-hidden />
            הסרת שיבוץ
          </button>
        </div>
      </AnchoredMenu>
    </div>
  )
}

export function EmptyAddSlot({
  disabled = false,
  missingCount = 0,
  compact = false,
  onClick,
}: {
  disabled?: boolean
  missingCount?: number
  compact?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`mt-1.5 flex w-full items-center justify-center gap-1 rounded-[10px] border border-dashed text-[11px] font-medium transition-[background-color,border-color,color] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-40 ${
        compact ? 'h-7' : 'h-8'
      } ${
        missingCount > 0
          ? 'border-hard/40 bg-hard/[0.04] text-hard hover:border-hard/70 hover:bg-hard/[0.08]'
          : 'border-line/80 text-ink-soft hover:border-brand/50 hover:bg-surface hover:text-ink'
      }`}
    >
      <Plus className="size-3.5" aria-hidden />
      {missingCount > 0 ? `${missingCount} חסרים · הוספה` : 'הוספת עובד'}
    </button>
  )
}
