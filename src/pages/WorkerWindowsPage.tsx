import { useMemo, useState } from 'react'
import { Plus, Trash2, Edit2, X, Check } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { notify } from '../lib/notify'
import {
  EmptyState,
  FieldError,
  FieldLabel,
  Ltr,
} from '../components/ui'
import { parseClock } from '../lib/shiftModels'
import {
  resolveWorkerWindows,
  workerWindowIdFromTimes,
  workerWindowLabelFromTimes,
  type WorkerWindowPreset,
} from '../lib/shiftCatalog'

function clockValue(minutes: number): string {
  const day = 24 * 60
  const m = ((minutes % day) + day) % day
  const h = Math.floor(m / 60)
  const min = m % 60
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

function durationMinutes(start: number, end: number): number {
  const day = 24 * 60
  return (((end - start) % day) + day) % day
}

function durationLabel(start: number, end: number): string {
  const hours = durationMinutes(start, end) / 60
  const text = Number.isInteger(hours) ? String(hours) : hours.toFixed(1)
  return hours === 1 ? 'שעה אחת' : `${text} שעות`
}

function crossesMidnight(start: number, end: number): boolean {
  return ((end % (24 * 60)) + 24 * 60) % (24 * 60) <
    ((start % (24 * 60)) + 24 * 60) % (24 * 60)
}

function displayLabel(preset: WorkerWindowPreset): string {
  const named = String(preset.name || '').trim()
  return named || workerWindowLabelFromTimes(preset.start, preset.end)
}

export function WorkerWindowsPage() {
  const { data, module, saveWorkerWindowPresets } = useApp()
  const presets = useMemo(
    () => {
      const resolved = resolveWorkerWindows(data.workerWindowPresets)
      console.log('WorkerWindowsPage - loaded presets:', {
        dataPresets: data.workerWindowPresets?.length ?? 0,
        resolved: resolved.length,
      })
      return resolved
    },
    [data.workerWindowPresets],
  )
  const [start, setStart] = useState('06:00')
  const [end, setEnd] = useState('15:00')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editStart, setEditStart] = useState('')
  const [editEnd, setEditEnd] = useState('')

  const persist = async (next: WorkerWindowPreset[]): Promise<boolean> => {
    const normalized = next.map((preset, order) => {
      const named = String(preset.name || '').trim() || undefined
      return {
        ...preset,
        name: named,
        label: named || workerWindowLabelFromTimes(preset.start, preset.end),
        order,
      }
    })
    try {
      await saveWorkerWindowPresets(normalized)
      return true
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : 'שמירת חלונות השעות נכשלה',
      )
      return false
    }
  }

  const add = async () => {
    const startMinutes = parseClock(start)
    const endMinutes = parseClock(end)
    if (startMinutes == null || endMinutes == null) {
      setError('שעות לא תקינות')
      return
    }
    if (startMinutes === endMinutes) {
      setError('שעת ההתחלה והסיום לא יכולות להיות זהות')
      return
    }
    const id = workerWindowIdFromTimes(startMinutes, endMinutes)
    if (presets.some((preset) => preset.id === id)) {
      setError('כבר יש חלון שעות כזה')
      return
    }
    const trimmedName = name.trim()
    const saved = await persist([
      ...presets,
      {
        id,
        label: trimmedName || workerWindowLabelFromTimes(startMinutes, endMinutes),
        name: trimmedName || undefined,
        start: startMinutes,
        end: endMinutes,
        order: presets.length,
      },
    ])
    if (!saved) return
    setError(null)
    setName('')
    notify.success('חלון השעות נוסף')
  }

  const startEdit = (preset: WorkerWindowPreset) => {
    setEditingId(preset.id)
    setEditName(preset.name || '')
    setEditStart(clockValue(preset.start))
    setEditEnd(clockValue(preset.end))
  }

  const cancelEdit = () => {
    setEditingId(null)
    setEditName('')
    setEditStart('')
    setEditEnd('')
  }

  const saveEdit = async () => {
    if (!editingId) return
    const startMinutes = parseClock(editStart)
    const endMinutes = parseClock(editEnd)
    if (startMinutes == null || endMinutes == null) {
      notify.error('שעות לא תקינות')
      return
    }
    if (startMinutes === endMinutes) {
      notify.error('שעת ההתחלה והסיום לא יכולות להיות זהות')
      return
    }
    const customName = editName.trim() || undefined
    const saved = await persist(
      presets.map((preset) => {
        if (preset.id !== editingId) return preset
        return {
          ...preset,
          start: startMinutes,
          end: endMinutes,
          name: customName,
          label:
            customName ||
            workerWindowLabelFromTimes(startMinutes, endMinutes),
        }
      }),
    )
    if (!saved) return
    notify.success('השעות עודכנו')
    cancelEdit()
  }

  const remove = async (preset: WorkerWindowPreset) => {
    if (presets.length === 1) {
      notify.error('חייבת להישאר לפחות אפשרות שעות אחת')
      return
    }
    if (!confirm(`למחוק את ${displayLabel(preset)}?`)) return
    const saved = await persist(presets.filter((item) => item.id !== preset.id))
    if (!saved) return
    notify.success('חלון השעות נמחק')
  }

  const newStart = parseClock(start)
  const newEnd = parseClock(end)
  const newDuration =
    newStart != null && newEnd != null && newStart !== newEnd
      ? durationLabel(newStart, newEnd)
      : null
  const editStartMinutes = parseClock(editStart)
  const editEndMinutes = parseClock(editEnd)
  const editDuration =
    editStartMinutes != null &&
    editEndMinutes != null &&
    editStartMinutes !== editEndMinutes
      ? durationLabel(editStartMinutes, editEndMinutes)
      : null

  const scrollToNewForm = () => {
    document
      .getElementById('new-window-form')
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    document.getElementById('new-win-name')?.focus({ preventScroll: true })
  }

  const title =
    module === 'inspectors'
      ? 'שעות אישיות לבודקים'
      : module === 'security'
        ? 'שעות אישיות למאבטחים'
        : 'שעות אישיות לסלקטורים'

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-l from-[#050d24] via-[#0b2a6b] to-[#0f766e] p-4 text-white shadow-[0_20px_40px_rgb(11_42_107/0.35)] sm:p-5">
        <div aria-hidden className="pointer-events-none absolute -left-14 -top-20 size-52 rounded-full bg-sky-400/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 right-14 size-52 rounded-full bg-teal-300/25 blur-3xl" />
        <div className="relative">
          <h2 className="font-display text-[27px] font-extrabold leading-tight tracking-tight">
            {title}
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-white/90 tabular-nums">
            {presets.length} חלונות שעות · הרשימה מופיעה בנוכחות תחת «בחר
            משמרת», לכל מודול בנפרד
          </p>
          <button
            type="button"
            onClick={scrollToNewForm}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-white px-4 py-3 text-sm font-extrabold text-brand-deep shadow-[0_12px_24px_rgb(0_0_0/0.22)] transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:w-auto"
          >
            <Plus className="size-4" aria-hidden />
            חלון שעות חדש
          </button>
        </div>
      </div>

      {presets.length === 0 ? (
        <EmptyState
          title="אין שעות"
          text="הוסיפו חלון שעות כדי לבחור בנוכחות. אם הוספתם ואין כאן - יש בעיה בשמירה."
        />
      ) : (
        <ul className="space-y-2.5">
          {presets.map((preset) => (
            <li
              key={preset.id}
              className="rounded-[22px] bg-card p-4 shadow-[0_8px_24px_rgb(15_42_107/0.08)] ring-1 ring-line/60"
            >
              {editingId === preset.id ? (
                <div className="space-y-3">
                  <div>
                    <FieldLabel htmlFor={`edit-name-${preset.id}`}>
                      שם משמרת (אופציונלי)
                    </FieldLabel>
                    <input
                      id={`edit-name-${preset.id}`}
                      className="ui-field"
                      type="text"
                      placeholder="למשל: בוקר ארוך, צהריים קצר"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      autoFocus
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <FieldLabel htmlFor={`edit-start-${preset.id}`}>
                        התחלה
                      </FieldLabel>
                      <input
                        id={`edit-start-${preset.id}`}
                        className="ui-field"
                        type="time"
                        value={editStart}
                        onChange={(e) => setEditStart(e.target.value)}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor={`edit-end-${preset.id}`}>
                        סיום
                      </FieldLabel>
                      <input
                        id={`edit-end-${preset.id}`}
                        className="ui-field"
                        type="time"
                        value={editEnd}
                        onChange={(e) => setEditEnd(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost gap-2"
                      onClick={cancelEdit}
                    >
                      <X className="size-4" aria-hidden />
                      ביטול
                    </button>
                    <button
                      type="button"
                      className="ui-btn gap-2 bg-gradient-to-l from-brand-button to-[#0f766e] text-white shadow-[0_10px_20px_rgb(11_42_107/0.25)] transition hover:brightness-110"
                      onClick={saveEdit}
                    >
                      <Check className="size-4" aria-hidden />
                      שמירה{editDuration ? ` · ${editDuration}` : ''}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-[17px] font-bold text-ink">
                      {preset.name || 'ללא שם'}
                    </h3>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-soft tabular-nums">
                      <span>{durationLabel(preset.start, preset.end)}</span>
                      {crossesMidnight(preset.start, preset.end) && (
                        <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-800 dark:bg-violet-950 dark:text-violet-200">
                          חוצה חצות
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className="text-[22px] font-extrabold leading-none text-brand-deep tabular-nums">
                      <Ltr>
                        {clockValue(preset.start)}–{clockValue(preset.end)}
                      </Ltr>
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className="ui-btn ui-btn-ghost !px-2 !py-1.5"
                        onClick={() => startEdit(preset)}
                        aria-label={`עריכת ${displayLabel(preset)}`}
                      >
                        <Edit2 className="size-4" aria-hidden />
                        <span className="hidden sm:inline">עריכה</span>
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn-ghost !px-2 !py-1.5 text-error hover:bg-error/10"
                        onClick={() => remove(preset)}
                        aria-label={`מחיקת ${displayLabel(preset)}`}
                      >
                        <Trash2 className="size-4" aria-hidden />
                        <span className="hidden sm:inline">מחיקה</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <section
        id="new-window-form"
        className="scroll-mt-24 rounded-[22px] border-[1.5px] border-dashed border-sky-300 bg-card p-4 shadow-[0_8px_24px_rgb(15_42_107/0.08)]"
      >
        <h3 className="text-base font-extrabold text-ink">חלון שעות חדש</h3>
        <p className="mb-3 mt-0.5 text-[13px] text-ink-soft">
          אפשר שהסיום יהיה אחרי חצות. החלון יופיע מיד בבחירת משמרת בנוכחות.
        </p>
        <div className="space-y-3">
          <div>
            <FieldLabel htmlFor="new-win-name">
              שם משמרת (אופציונלי)
            </FieldLabel>
            <input
              id="new-win-name"
              className="ui-field"
              type="text"
              placeholder="למשל: בוקר ארוך, צהריים, לילה"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="new-win-start">התחלה</FieldLabel>
              <input
                id="new-win-start"
                className="ui-field"
                type="time"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="new-win-end">סיום</FieldLabel>
              <input
                id="new-win-end"
                className="ui-field"
                type="time"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          </div>
          <button
            type="button"
            className="ui-btn w-full gap-2 bg-gradient-to-l from-brand-button to-[#0f766e] py-3 text-white shadow-[0_10px_20px_rgb(11_42_107/0.25)] transition hover:brightness-110"
            onClick={add}
          >
            <Plus className="size-4" aria-hidden />
            הוספה{newDuration ? ` · ${newDuration}` : ''}
          </button>
        </div>
        <FieldError message={error} />
      </section>
    </div>
  )
}
