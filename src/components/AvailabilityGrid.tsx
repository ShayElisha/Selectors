import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Check, X } from 'lucide-react'
import type { RosterAvailability } from '../api'
import { SectionCard } from './ui'

export interface AvailabilityShiftModel {
  id: string
  name: string
  startMinutes: number
  endMinutes: number
}

interface Props {
  shiftModels: AvailabilityShiftModel[]
  items: RosterAvailability[]
  onToggle: (
    date: string,
    shiftModelId: string,
    currentlyBlocked: boolean,
    existingId?: string,
  ) => Promise<void>
  busy?: boolean
  title?: string
  subtitle?: string
}

const HEB_DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳']

function formatClock(mins: number): string {
  const m = ((mins % 1440) + 1440) % 1440
  const hh = String(Math.floor(m / 60)).padStart(2, '0')
  const mm = String(m % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function startOfWeekSunday(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  copy.setDate(copy.getDate() - copy.getDay())
  return copy
}

function addDays(d: Date, n: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  copy.setDate(copy.getDate() + n)
  return copy
}

function shortDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function AvailabilityGrid({
  shiftModels,
  items,
  onToggle,
  busy = false,
  title = 'טבלת זמינות שבועית',
  subtitle = 'ירוק = יכול לעבוד · לחיצה על משבצת מסמנת באדום (לא יכול) או מחזירה לירוק',
}: Props) {
  const [weekStart, setWeekStart] = useState<Date>(() =>
    startOfWeekSunday(new Date()),
  )
  const [pendingKey, setPendingKey] = useState<string | null>(null)

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = addDays(weekStart, i)
        return {
          iso: toIsoDate(d),
          dayLabel: HEB_DAYS[d.getDay()],
          short: shortDate(d),
        }
      }),
    [weekStart],
  )

  const blockLookup = useMemo(() => {
    // Map `${date}::${shiftModelId}` or `${date}::*` -> RosterAvailability
    const map = new Map<string, RosterAvailability>()
    for (const item of items) {
      if (item.kind !== 'off' && item.kind !== 'vacation') continue
      const key = `${item.date}::${item.shiftModelId || '*'}`
      // Prefer exact shift match over wildcard; keep vacation visible
      if (!map.has(key) || item.kind === 'vacation') {
        map.set(key, item)
      }
    }
    return map
  }, [items])

  const handleClick = async (date: string, shiftModelId: string) => {
    const exact = blockLookup.get(`${date}::${shiftModelId}`)
    const allDay = blockLookup.get(`${date}::*`)
    const existing = exact || allDay
    if (existing?.kind === 'vacation') return
    const key = `${date}::${shiftModelId}`
    setPendingKey(key)
    try {
      await onToggle(date, shiftModelId, Boolean(existing), existing?.id)
    } finally {
      setPendingKey(null)
    }
  }

  const weekLabel = `${days[0].short} – ${days[6].short}`

  return (
    <SectionCard
      title={title}
      subtitle={subtitle}
      actions={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="ui-btn ui-btn-ghost px-2 py-1.5"
            aria-label="שבוע קודם"
            onClick={() => setWeekStart((w) => addDays(w, -7))}
          >
            <ChevronRight className="size-4" />
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-ghost px-2.5 py-1.5 text-xs font-medium"
            onClick={() => setWeekStart(startOfWeekSunday(new Date()))}
          >
            {weekLabel}
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-ghost px-2 py-1.5"
            aria-label="שבוע הבא"
            onClick={() => setWeekStart((w) => addDays(w, 7))}
          >
            <ChevronLeft className="size-4" />
          </button>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] border-separate border-spacing-1.5 text-center text-sm">
          <thead>
            <tr>
              <th className="w-36 rounded-lg bg-surface/60 px-3 py-2 text-start text-xs font-semibold text-ink-soft">
                משמרת
              </th>
              {days.map((d) => (
                <th
                  key={d.iso}
                  className="rounded-lg bg-surface/60 px-2 py-2 text-xs font-semibold text-ink"
                >
                  <div>יום {d.dayLabel}</div>
                  <div className="text-[11px] font-normal text-ink-muted">
                    {d.short}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shiftModels.map((model) => (
              <tr key={model.id}>
                <th className="rounded-lg border border-line/70 bg-card px-3 py-2 text-start font-medium text-ink">
                  <div className="text-sm">{model.name}</div>
                  <div className="text-[11px] font-normal text-ink-muted">
                    {formatClock(model.startMinutes)}–{formatClock(model.endMinutes)}
                  </div>
                </th>
                {days.map((d) => {
                  const exact = blockLookup.get(`${d.iso}::${model.id}`)
                  const allDay = blockLookup.get(`${d.iso}::*`)
                  const block = exact || allDay
                  const isVacation = block?.kind === 'vacation'
                  const isBlocked = Boolean(block)
                  const cellKey = `${d.iso}::${model.id}`
                  const isPending = pendingKey === cellKey
                  return (
                    <td key={d.iso} className="p-0">
                      <button
                        type="button"
                        disabled={busy || isPending || isVacation}
                        aria-pressed={isBlocked}
                        aria-label={`${model.name} יום ${d.dayLabel} ${d.short} — ${
                          isVacation
                            ? 'חופשה'
                            : isBlocked
                              ? 'לא יכול'
                              : 'יכול'
                        }`}
                        onClick={() => void handleClick(d.iso, model.id)}
                        className={`flex h-12 w-full flex-col items-center justify-center rounded-lg border text-xs font-medium transition-colors ${
                          isVacation
                            ? 'cursor-not-allowed border-warn/40 bg-warn/15 text-ink-soft'
                            : isBlocked
                              ? 'border-hard/45 bg-hard/15 text-hard hover:bg-hard/25'
                              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-200'
                        } ${isPending ? 'opacity-60' : ''}`}
                      >
                        {isVacation ? (
                          <span>חופשה</span>
                        ) : isBlocked ? (
                          <>
                            <X className="size-3.5" aria-hidden />
                            <span>לא יכול</span>
                          </>
                        ) : (
                          <>
                            <Check className="size-3.5" aria-hidden />
                            <span>יכול</span>
                          </>
                        )}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}
