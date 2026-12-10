import { useMemo, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { RosterAvailability } from '../api'
import { Ltr, SectionCard } from './ui'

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
  const todayIso = useMemo(() => toIsoDate(new Date()), [])

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = addDays(weekStart, i)
        const iso = toIsoDate(d)
        return {
          iso,
          dayLabel: HEB_DAYS[d.getDay()],
          short: shortDate(d),
          isToday: iso === todayIso,
        }
      }),
    [weekStart, todayIso],
  )

  const blockLookup = useMemo(() => {
    const map = new Map<string, RosterAvailability>()
    for (const item of items) {
      if (item.kind !== 'off' && item.kind !== 'vacation') continue
      const key = `${item.date}::${item.shiftModelId || '*'}`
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
        <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-surface/60 p-1">
          <button
            type="button"
            className="ui-btn ui-btn-sm ui-btn-ghost !px-2"
            aria-label="שבוע קודם"
            onClick={() => setWeekStart((w) => addDays(w, -7))}
          >
            <ChevronRight className="size-4" aria-hidden />
          </button>
          <span className="px-2 text-xs font-semibold text-ink tabular-nums">
            <Ltr>{weekLabel}</Ltr>
          </span>
          <button
            type="button"
            className="ui-btn ui-btn-sm ui-btn-ghost !px-2"
            aria-label="שבוע הבא"
            onClick={() => setWeekStart((w) => addDays(w, 7))}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-sm ui-btn-secondary !px-2.5 text-xs"
            onClick={() => setWeekStart(startOfWeekSunday(new Date()))}
          >
            היום
          </button>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-ink-soft">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex size-4 items-center justify-center rounded bg-ok-soft text-ok ring-1 ring-ok/30">
            <Check className="size-2.5" strokeWidth={3} aria-hidden />
          </span>
          יכול לעבוד
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex size-4 items-center justify-center rounded bg-hard-soft text-hard ring-1 ring-hard/30">
            <X className="size-2.5" strokeWidth={3} aria-hidden />
          </span>
          לא יכול (חסום)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block size-4 rounded bg-warn-soft ring-1 ring-warn/30" />
          חופשה מאושרת
        </span>
      </div>

      <div className="overflow-x-auto pb-1">
        <table className="w-full min-w-[640px] border-separate border-spacing-1.5 text-center text-sm">
          <thead>
            <tr>
              <th className="sticky start-0 z-10 w-36 rounded-lg border border-line bg-card px-3 py-2.5 text-start text-xs font-semibold text-ink-soft shadow-[var(--shadow-sm)]">
                משמרת
              </th>
              {days.map((d) => (
                <th
                  key={d.iso}
                  className={`rounded-lg border px-2 py-2 text-xs font-semibold ${
                    d.isToday
                      ? 'border-brand/40 bg-brand-soft text-brand'
                      : 'border-line/70 bg-surface/65 text-ink'
                  }`}
                >
                  <div>יום {d.dayLabel}</div>
                  <div className="mt-0.5 text-[11px] font-medium opacity-80 tabular-nums">
                    <Ltr>{d.short}</Ltr>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shiftModels.map((model) => (
              <tr key={model.id}>
                <th className="sticky start-0 z-10 rounded-lg border border-line bg-card px-3 py-2 text-start font-semibold text-ink shadow-[var(--shadow-sm)]">
                  <div className="text-[13px]">{model.name}</div>
                  <div className="text-[11px] font-normal text-ink-soft tabular-nums">
                    <Ltr>
                      {formatClock(model.startMinutes)}–{formatClock(model.endMinutes)}
                    </Ltr>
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
                          isVacation ? 'חופשה' : isBlocked ? 'לא יכול' : 'יכול'
                        }`}
                        onClick={() => void handleClick(d.iso, model.id)}
                        className={`flex h-12 w-full flex-col items-center justify-center rounded-lg border text-xs font-semibold transition duration-150 ${
                          isVacation
                            ? 'cursor-not-allowed border-warn/35 bg-warn-soft text-warn'
                            : isBlocked
                              ? 'border-hard/35 bg-hard-soft text-hard hover:border-hard/60'
                              : 'border-ok/30 bg-ok-soft text-ok hover:border-ok/60'
                        } ${isPending ? 'opacity-55' : ''}`}
                      >
                        {isVacation ? (
                          <span>חופשה</span>
                        ) : isBlocked ? (
                          <>
                            <X className="size-3.5" strokeWidth={2.5} aria-hidden />
                            <span>לא יכול</span>
                          </>
                        ) : (
                          <>
                            <Check className="size-3.5" strokeWidth={2.5} aria-hidden />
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
