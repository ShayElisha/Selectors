import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchRosterPeriodsRemote,
  upsertRosterPeriodRemote,
  type RosterPeriod,
} from '../api'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { notify } from '../lib/notify'

const STATUS_LABEL: Record<RosterPeriod['status'], string> = {
  draft: 'טיוטה',
  computing: 'מחשב…',
  ready: 'מוכן',
  published: 'פורסם',
  archived: 'בארכיון',
}

export function RosterPeriodsPage() {
  const [items, setItems] = useState<RosterPeriod[]>([])
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = async () => {
    try {
      const data = await fetchRosterPeriodsRemote()
      setItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינה נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const create = async () => {
    if (!fromDate || !toDate) {
      notify.error('נא לבחור טווח תאריכים')
      return
    }
    setBusy(true)
    try {
      const { period } = await upsertRosterPeriodRemote({
        name: name.trim() || undefined,
        fromDate,
        toDate,
        status: 'draft',
      })
      notify.success('התקופה נוצרה')
      setName('')
      await reload()
      window.location.assign(`/roster/periods/${period.id}`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'יצירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard title="תקופת סידור חדשה" subtitle="בחרו טווח ימים ללוח הסידור">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
          <div>
            <FieldLabel htmlFor="roster-name">שם</FieldLabel>
            <input
              id="roster-name"
              className="ui-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="למשל דצמבר שבוע 2"
            />
          </div>
          <div>
            <FieldLabel htmlFor="roster-from">מתאריך</FieldLabel>
            <input
              id="roster-from"
              type="date"
              className="ui-field"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="roster-to">עד תאריך</FieldLabel>
            <input
              id="roster-to"
              type="date"
              className="ui-field"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy}
            onClick={() => void create()}
          >
            יצירה
          </button>
        </div>
      </SectionCard>

      <SectionCard title="כל התקופות">
        {items.length === 0 ? (
          <EmptyState title="אין תקופות" text="צרו תקופה ראשונה למעלה." />
        ) : (
          <ul className="divide-y divide-line/60">
            {items.map((period) => (
              <li key={period.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <Link
                    to={`/roster/periods/${period.id}`}
                    className="font-medium text-ink hover:text-brand"
                  >
                    {period.name}
                  </Link>
                  <div className="text-[12px] text-ink-soft">
                    {period.fromDate} – {period.toDate}
                  </div>
                </div>
                <span className="text-[12px] text-ink-soft">
                  {STATUS_LABEL[period.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
