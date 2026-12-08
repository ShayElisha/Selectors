import { useEffect, useState } from 'react'
import { CalendarRange, Plus, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  fetchRosterPeriodsRemote,
  upsertRosterPeriodRemote,
  type RosterPeriod,
} from '../api'
import { SectionCard, EmptyState } from '../components/ui'
import { notify } from '../lib/notify'

function todayISO() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function addDaysISO(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const STATUS_LABEL: Record<RosterPeriod['status'], string> = {
  draft: 'טיוטה',
  computing: 'מחשב…',
  ready: 'מוכן',
  published: 'פורסם',
  archived: 'בארכיון',
}

export function RosterHomePage() {
  const [items, setItems] = useState<RosterPeriod[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)

  const reload = async () => {
    setLoading(true)
    try {
      const data = await fetchRosterPeriodsRemote()
      setItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת תקופות נכשלה')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const createWeek = async () => {
    setCreating(true)
    try {
      const fromDate = todayISO()
      const toDate = addDaysISO(fromDate, 6)
      const { period } = await upsertRosterPeriodRemote({
        name: `שבוע ${fromDate}`,
        fromDate,
        toDate,
        status: 'draft',
      })
      notify.success('תקופת סידור נוצרה')
      window.location.assign(`/roster/periods/${period.id}`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'יצירה נכשלה')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="סידור משמרות"
        subtitle="לוח משמרות לכל המחלקות — בלי שיבוץ עמדות"
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn ui-btn-primary gap-2"
            disabled={creating}
            onClick={() => void createWeek()}
          >
            <Plus className="size-4" aria-hidden />
            שבוע חדש מהיום
          </button>
          <Link to="/roster/week" className="ui-btn ui-btn-ghost gap-2">
            <CalendarRange className="size-4" aria-hidden />
            לוח שבועי
          </Link>
          <Link to="/roster/swaps" className="ui-btn ui-btn-ghost">
            בקשות החלפה
          </Link>
          <Link to="/workers" className="ui-btn ui-btn-ghost">
            עובדים
          </Link>
          <Link to="/shift-models" className="ui-btn ui-btn-ghost">
            משמרות
          </Link>
          <Link to="/worker-windows" className="ui-btn ui-btn-ghost">
            משמרות אישיות
          </Link>
          <Link to="/roster/periods" className="ui-btn ui-btn-ghost">
            תקופות
          </Link>
        </div>
      </SectionCard>

      <SectionCard title="תקופות אחרונות">
        {loading ? (
          <p className="text-sm text-ink-soft">טוען…</p>
        ) : items.length === 0 ? (
          <EmptyState
            title="עדיין אין תקופות סידור"
            text="צרו שבוע חדש והריצו את האלגוריתם כדי למלא משבצות."
          />
        ) : (
          <ul className="space-y-2">
            {items.slice(0, 8).map((period) => (
              <li key={period.id}>
                <Link
                  to={`/roster/periods/${period.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-card px-3 py-3 transition hover:border-brand/40"
                >
                  <div>
                    <div className="font-medium text-ink">{period.name}</div>
                    <div className="text-[12px] text-ink-soft">
                      {period.fromDate} – {period.toDate}
                      {period.lastReport
                        ? ` · כיסוי ${period.lastReport.coveragePct}%`
                        : ''}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-soft">
                    {period.status === 'ready' ? (
                      <Sparkles className="size-3" aria-hidden />
                    ) : null}
                    {STATUS_LABEL[period.status]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
