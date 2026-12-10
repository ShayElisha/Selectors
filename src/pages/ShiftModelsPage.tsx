import { useMemo, useState } from 'react'
import { Check, Clock, Lock, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { notify } from '../lib/notify'
import {
  Badge,
  CompactEmpty,
  ConfirmActionButton,
  PageHeader,
  Switch,
} from '../components/DesignSystem'
import { FieldError, FieldLabel, Ltr, SectionCard } from '../components/ui'
import {
  formatMinutes,
  formatShiftModelWindow,
  parseClock,
  resolveShiftModels,
  type ShiftModel,
} from '../lib/shiftModels'

function clockValue(minutes: number): string {
  return formatMinutes(minutes)
}

/** 24-hour visual mini timeline bar for a shift (handles overnight wrap). */
function ShiftTimelineBar({
  startMinutes,
  endMinutes,
  isSpecial,
}: {
  startMinutes: number
  endMinutes: number
  isSpecial?: boolean
}) {
  const s = ((startMinutes % 1440) + 1440) % 1440
  const e = ((endMinutes % 1440) + 1440) % 1440
  const overnight = e <= s
  const segments = overnight
    ? [
        { left: (s / 1440) * 100, width: ((1440 - s) / 1440) * 100 },
        { left: 0, width: (e / 1440) * 100 },
      ]
    : [{ left: (s / 1440) * 100, width: Math.max(2, ((e - s) / 1440) * 100) }]

  return (
    <div
      dir="ltr"
      className="relative h-2 w-28 shrink-0 overflow-hidden rounded-full bg-surface ring-1 ring-line sm:w-36"
      title={`${formatMinutes(s)}–${formatMinutes(e)}`}
      aria-hidden
    >
      {segments.map((seg, i) => (
        <span
          key={i}
          style={{ left: `${seg.left}%`, width: `${seg.width}%` }}
          className={`absolute inset-y-0 rounded-full ${
            isSpecial ? 'bg-info' : 'bg-brand'
          }`}
        />
      ))}
    </div>
  )
}

export function ShiftModelsPage() {
  const { data, module, saveShiftModels } = useApp()
  const models = useMemo(
    () => resolveShiftModels(data.shiftModels, module),
    [data.shiftModels, module],
  )
  const [name, setName] = useState('')
  const [start, setStart] = useState('06:00')
  const [end, setEnd] = useState('14:00')
  const [isSpecial, setIsSpecial] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editStart, setEditStart] = useState('06:00')
  const [editEnd, setEditEnd] = useState('14:00')
  const [editIsSpecial, setEditIsSpecial] = useState(false)

  const persist = (next: ShiftModel[]) => {
    saveShiftModels(next.map((model, order) => ({ ...model, order })))
  }

  const startEditing = (model: ShiftModel) => {
    setEditingId(model.id)
    setEditName(model.name)
    setEditStart(clockValue(model.startMinutes))
    setEditEnd(clockValue(model.endMinutes))
    setEditIsSpecial(Boolean(model.isSpecial))
  }

  const cancelEditing = () => {
    setEditingId(null)
  }

  const saveEdit = (id: string) => {
    const trimmed = editName.trim()
    const startMinutes = parseClock(editStart)
    const endMinutes = parseClock(editEnd)
    if (trimmed.length < 1) {
      notify.error('נא להזין שם משמרת')
      return
    }
    if (models.some((m) => m.id !== id && m.name === trimmed)) {
      notify.error('כבר יש משמרת בשם הזה')
      return
    }
    if (startMinutes == null || endMinutes == null) {
      notify.error('שעות לא תקינות')
      return
    }
    if (startMinutes === endMinutes) {
      notify.error('שעת ההתחלה והסיום לא יכולות להיות זהות')
      return
    }
    persist(
      models.map((m) =>
        m.id === id
          ? {
              ...m,
              name: trimmed,
              startMinutes,
              endMinutes,
              isSpecial: editIsSpecial || undefined,
            }
          : m,
      ),
    )
    setEditingId(null)
    notify.success('המשמרת עודכנה')
  }

  const add = () => {
    const trimmed = name.trim()
    const startMinutes = parseClock(start)
    const endMinutes = parseClock(end)
    if (trimmed.length < 1) {
      const msg = 'נא להזין שם משמרת'
      setError(msg)
      notify.error(msg)
      return
    }
    if (models.some((model) => model.name === trimmed)) {
      const msg = 'כבר יש משמרת בשם הזה'
      setError(msg)
      notify.error(msg)
      return
    }
    if (startMinutes == null || endMinutes == null) {
      const msg = 'שעות לא תקינות'
      setError(msg)
      notify.error(msg)
      return
    }
    if (startMinutes === endMinutes) {
      const msg = 'שעת ההתחלה והסיום לא יכולות להיות זהות'
      setError(msg)
      notify.error(msg)
      return
    }
    persist([
      ...models,
      {
        id: crypto.randomUUID(),
        name: trimmed,
        startMinutes,
        endMinutes,
        order: models.length,
        ...(isSpecial ? { isSpecial: true } : {}),
      },
    ])
    setName('')
    setIsSpecial(false)
    setError(null)
    notify.success('המשמרת נוספה')
  }

  const remove = (model: ShiftModel) => {
    if (models.length === 1) {
      notify.error('חייבת להישאר לפחות משמרת אחת')
      return
    }
    if (data.history.some((shift) => shift.shiftType === model.id)) {
      notify.error('אי אפשר למחוק משמרת שכבר יש לה שיבוצים שמורים')
      return
    }
    if (editingId === model.id) setEditingId(null)
    persist(models.filter((item) => item.id !== model.id))
    notify.success('המשמרת נמחקה')
  }

  const pageTitle =
    module === 'rostering'
      ? 'משמרות לכלל המחלקות'
      : module === 'inspectors'
        ? 'משמרות הבודקים'
        : module === 'security'
          ? 'משמרות המאבטחים'
          : 'משמרות הסלקטורים'
  const pageSubtitle =
    module === 'rostering'
      ? 'הגדרת משמרות רגילות, ארוכות ומיוחדות (חופפות) עבור סידור העבודה בכל המחלקות'
      : 'השעות כאן קובעות את השיבוץ, הדף הראשי וההיסטוריה של המודול הזה בלבד'

  return (
    <div className="space-y-6">
      <PageHeader
        title={pageTitle}
        description={pageSubtitle}
        badge={
          <Badge tone="brand" icon={Clock}>
            {models.length} משמרות
          </Badge>
        }
      />

      <SectionCard
        title="רשימת משמרות פעילות"
        subtitle="משמרות קיימות נעולות מפני עריכה מקרית — לחצו על עריכה לפתיחת שינויים"
      >
        {models.length === 0 ? (
          <CompactEmpty
            icon={Clock}
            title="אין משמרות מוגדרות"
            hint="הוסיפו משמרת ראשונה בטופס למטה כדי להתחיל לשבץ."
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {models.map((model) => {
              const isEditing = editingId === model.id
              if (isEditing) {
                return (
                  <li
                    key={model.id}
                    className="grid gap-3 rounded-xl bg-brand-soft/45 p-3.5 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
                  >
                    <div>
                      <FieldLabel htmlFor={`shift-name-${model.id}`}>שם</FieldLabel>
                      <input
                        id={`shift-name-${model.id}`}
                        className="ui-field"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor={`shift-start-${model.id}`}>התחלה</FieldLabel>
                      <input
                        id={`shift-start-${model.id}`}
                        className="ui-field"
                        type="time"
                        value={editStart}
                        onChange={(e) => setEditStart(e.target.value)}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor={`shift-end-${model.id}`}>סיום</FieldLabel>
                      <input
                        id={`shift-end-${model.id}`}
                        className="ui-field"
                        type="time"
                        value={editEnd}
                        onChange={(e) => setEditEnd(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="inline-flex items-center gap-2">
                        <Switch
                          checked={editIsSpecial}
                          onChange={setEditIsSpecial}
                          ariaLabel="משמרת מיוחדת"
                        />
                        <span className="text-xs font-semibold text-ink">
                          משמרת מיוחדת
                        </span>
                      </div>
                      <button
                        type="button"
                        className="ui-btn ui-btn-sm ui-btn-primary gap-1"
                        onClick={() => saveEdit(model.id)}
                      >
                        <Check className="size-3.5" aria-hidden />
                        שמירה
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn-sm ui-btn-ghost"
                        onClick={cancelEditing}
                        aria-label="ביטול עריכה"
                      >
                        <X className="size-4" aria-hidden />
                      </button>
                    </div>
                  </li>
                )
              }

              return (
                <li
                  key={model.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <span
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-ink-soft ring-1 ring-line"
                      title="משמרת נעולה — לחצו על עריכה לשינוי"
                    >
                      <Lock className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{model.name}</span>
                        {model.isSpecial ? (
                          <Badge tone="info" icon={Sparkles}>
                            משמרת מיוחדת
                          </Badge>
                        ) : (
                          <Badge tone="neutral">רגילה</Badge>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-ink-soft">
                        <Ltr>{formatShiftModelWindow(model)}</Ltr>
                        <ShiftTimelineBar
                          startMinutes={model.startMinutes}
                          endMinutes={model.endMinutes}
                          isSpecial={model.isSpecial}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="ui-btn ui-btn-sm ui-btn-secondary gap-1.5"
                      onClick={() => startEditing(model)}
                    >
                      <Pencil className="size-3.5" aria-hidden />
                      עריכה
                    </button>
                    <ConfirmActionButton
                      label={`מחיקת ${model.name}`}
                      confirmLabel="אישור מחיקה"
                      icon={Trash2}
                      iconOnly
                      onConfirm={() => remove(model)}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title="משמרת חדשה"
        subtitle="ניתן ליצור משמרות חופפות (למשל משמרת ב׳ קצר 14:30–18:30) או משמרות לילה שעוברות חצות"
      >
        <form
          className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <div>
            <FieldLabel htmlFor="new-shift-name">שם משמרת</FieldLabel>
            <input
              id="new-shift-name"
              className="ui-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="למשל משמרת ב׳ קצר / א׳ ארוכה"
            />
          </div>
          <div>
            <FieldLabel htmlFor="new-shift-start">התחלה</FieldLabel>
            <input
              id="new-shift-start"
              className="ui-field"
              type="time"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="new-shift-end">סיום</FieldLabel>
            <input
              id="new-shift-end"
              className="ui-field"
              type="time"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-2">
              <Switch
                checked={isSpecial}
                onChange={setIsSpecial}
                ariaLabel="סימון כמשמרת מיוחדת"
              />
              <span className="text-xs font-semibold text-ink">משמרת מיוחדת</span>
            </div>
            <button type="submit" className="ui-btn ui-btn-primary gap-1.5">
              <Plus className="size-4" aria-hidden />
              הוספה
            </button>
          </div>
        </form>
        <FieldError message={error} />
      </SectionCard>
    </div>
  )
}
