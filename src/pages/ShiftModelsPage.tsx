import { useMemo, useState } from 'react'
import { Check, Lock, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { notify } from '../lib/notify'
import {
  EmptyState,
  FieldError,
  FieldLabel,
  Ltr,
  SectionCard,
} from '../components/ui'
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
    if (!confirm(`למחוק את משמרת ${model.name}?`)) return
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
      ? 'השעות כאן קובעות את המשמרות לסידור העבודה בכל המחלקות. ניתן ליצור משמרות חופפות וארוכות — משמרות קיימות נעולות עד לחיצה על עריכה.'
      : 'השעות כאן קובעות את השיבוץ, הדף הראשי וההיסטוריה של המודול הזה בלבד. משמרות קיימות נעולות עד לחיצה על עריכה.'

  return (
    <div className="space-y-4">
      <SectionCard title={pageTitle} subtitle={pageSubtitle}>
        {models.length === 0 ? (
          <EmptyState title="אין משמרות" text="הוסיפו משמרת כדי להתחיל לשבץ." />
        ) : (
          <ul className="space-y-3">
            {models.map((model) => {
              const isEditing = editingId === model.id
              if (isEditing) {
                return (
                  <li
                    key={model.id}
                    className="grid gap-3 rounded-xl border border-brand/40 bg-brand/5 p-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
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
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink">
                        <input
                          type="checkbox"
                          className="size-4 rounded border-line accent-brand"
                          checked={editIsSpecial}
                          onChange={(e) => setEditIsSpecial(e.target.checked)}
                        />
                        משמרת מיוחדת
                      </label>
                      <button
                        type="button"
                        className="ui-btn ui-btn-primary gap-1"
                        onClick={() => saveEdit(model.id)}
                      >
                        <Check className="size-4" aria-hidden />
                        שמירה
                      </button>
                      <button
                        type="button"
                        className="ui-btn ui-btn-ghost"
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
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line/70 bg-card px-3.5 py-3"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Lock className="size-3.5 shrink-0 text-ink-soft" aria-hidden />
                    <span className="font-semibold text-ink">{model.name}</span>
                    <span className="rounded-md bg-surface px-2 py-0.5 text-xs font-medium text-ink-soft ring-1 ring-line">
                      <Ltr>{formatShiftModelWindow(model)}</Ltr>
                    </span>
                    {model.isSpecial ? (
                      <span className="rounded-md bg-brand/10 px-2 py-0.5 text-[11px] font-bold text-brand ring-1 ring-brand/25">
                        משמרת מיוחדת
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost gap-1.5 text-xs"
                      onClick={() => startEditing(model)}
                    >
                      <Pencil className="size-3.5" aria-hidden />
                      עריכה
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost text-ink-soft hover:text-hard"
                      onClick={() => remove(model)}
                      aria-label={`מחיקת משמרת ${model.name}`}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title="משמרת חדשה"
        subtitle="ניתן ליצור משמרות חופפות (למשל א׳ ארוכה 06:00–18:00) וגם משמרות שמסתיימות אחרי חצות"
      >
        <form
          className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            add()
          }}
        >
          <div>
            <FieldLabel htmlFor="new-shift-name">שם</FieldLabel>
            <input
              id="new-shift-name"
              className="ui-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="למשל א׳ ארוכה / ערב"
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
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink">
              <input
                type="checkbox"
                className="size-4 rounded border-line accent-brand"
                checked={isSpecial}
                onChange={(e) => setIsSpecial(e.target.checked)}
              />
              משמרת מיוחדת
            </label>
            <button type="submit" className="ui-btn ui-btn-primary gap-2">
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
