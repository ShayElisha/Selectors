import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  AlertTriangle,
  Lock,
  LockOpen,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { AnchoredMenu } from './AnchoredMenu'
import { personInitials } from '../lib/workersHelpers'

type AssignmentChipProps = {
  displayName: string
  unresolved?: boolean
  locked?: boolean
  disabled?: boolean
  draggable?: boolean
  onDragStart?: (e: DragEvent) => void
  onDragEnd?: (e: DragEvent) => void
  onEdit: () => void
  onToggleLock: () => void
  onDelete: () => void
  /** Raw id for tooltip when unresolved. */
  debugId?: string
  /** Optional override hours badge (e.g. "עד 18:00"). */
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
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-ink-soft transition-[opacity,background-color,color] duration-[150ms] ease-[var(--ease-design)] hover:bg-card hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-40 motion-reduce:transition-none ${
        danger ? 'hover:text-hard' : ''
      }`}
    >
      {children}
    </button>
  )
}

/**
 * Compact roster assignment pill — actions on hover/focus; ⋯ menu on touch.
 */
export function AssignmentChip({
  displayName,
  unresolved = false,
  locked = false,
  disabled = false,
  draggable = false,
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
  const lockLabel = locked ? 'ביטול נעילה' : 'נעילה'
  const title = unresolved
    ? `${displayName}${debugId ? ` · ${debugId}` : ''}`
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
      className={`group relative flex h-9 max-w-full items-center gap-1.5 rounded-[10px] border px-1.5 pe-1 transition-[background-color,border-color,opacity] duration-[150ms] ease-[var(--ease-design)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none ${
        unresolved
          ? 'border-dashed border-warn/50 bg-[color-mix(in_srgb,var(--color-warn)_15%,var(--color-card))]'
          : locked
            ? 'border-brand/50 bg-[color-mix(in_srgb,var(--color-brand)_12%,var(--color-surface))]'
            : 'border-line/70 bg-surface'
      } ${draggable && !disabled && !locked ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <span
        className={`inline-flex size-[22px] shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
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

      <span
        id={labelId}
        className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink"
      >
        {displayName}
      </span>

      {hoursBadge ? (
        <span className="shrink-0 rounded-md bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand ring-1 ring-brand/25">
          {hoursBadge}
        </span>
      ) : null}

      {locked ? (
        <Lock
          className="size-3.5 shrink-0 text-brand"
          aria-hidden
          strokeWidth={2}
        />
      ) : null}

      {/* Desktop / hover: icon actions */}
      {!disabled ? (
        <div
          className="ms-auto hidden shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-[150ms] ease-[var(--ease-design)] group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none [@media(hover:hover)]:flex"
          aria-hidden={false}
        >
          <ChipActionButton
            label="עריכה"
            disabled={locked}
            onClick={onEdit}
          >
            <Pencil className="size-3.5" aria-hidden />
          </ChipActionButton>
          <ChipActionButton label={lockLabel} onClick={onToggleLock}>
            {locked ? (
              <LockOpen className="size-3.5" aria-hidden />
            ) : (
              <Lock className="size-3.5" aria-hidden />
            )}
          </ChipActionButton>
          <ChipActionButton
            label="מחיקה"
            danger
            disabled={locked}
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </ChipActionButton>
        </div>
      ) : null}

      {/* Touch / no-hover: ⋯ menu */}
      {!disabled ? (
        <div className="ms-auto shrink-0 [@media(hover:hover)]:hidden">
          <button
            ref={moreBtnRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`פעולות עבור ${displayName}`}
            title="פעולות"
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation()
              setMenuOpen((v) => !v)
            }}
            className="inline-flex size-7 items-center justify-center rounded-full text-ink-soft hover:bg-card hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </button>
          <AnchoredMenu open={menuOpen} anchorRef={moreBtnRef} width={168}>
            <button
              type="button"
              role="menuitem"
              disabled={locked}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface disabled:opacity-40"
              onClick={() => {
                setMenuOpen(false)
                onEdit()
              }}
            >
              <Pencil className="size-3.5" aria-hidden />
              עריכה
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
              onClick={() => {
                setMenuOpen(false)
                onToggleLock()
              }}
            >
              {locked ? (
                <LockOpen className="size-3.5" aria-hidden />
              ) : (
                <Lock className="size-3.5" aria-hidden />
              )}
              {lockLabel}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={locked}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface hover:text-hard disabled:opacity-40"
              onClick={() => {
                setMenuOpen(false)
                onDelete()
              }}
            >
              <Trash2 className="size-3.5" aria-hidden />
              מחיקה
            </button>
          </AnchoredMenu>
        </div>
      ) : null}
    </div>
  )
}

type EmptyAddSlotProps = {
  disabled?: boolean
  onClick: () => void
}

/** Ghost dashed full-width add control for empty / addable cells. */
export function EmptyAddSlot({ disabled, onClick }: EmptyAddSlotProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label="הוספת שיבוץ"
      onClick={onClick}
      className="group mt-1.5 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line/50 bg-transparent px-2 py-1.5 text-ink-soft transition-[border-color,background-color,color,opacity] duration-[150ms] ease-[var(--ease-design)] hover:border-brand hover:bg-[color-mix(in_srgb,var(--color-brand)_6%,transparent)] hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-40 motion-reduce:transition-none"
    >
      <Plus
        className="size-4 opacity-40 transition-opacity duration-[150ms] group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
        aria-hidden
      />
      <span className="text-[11px] font-semibold opacity-0 transition-opacity duration-[150ms] group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
        הוספה
      </span>
    </button>
  )
}
