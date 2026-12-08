import { useEffect, useMemo, useState } from 'react'
import { CalendarRange, Plus, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  fetchRosterPeriodsRemote,
  upsertRosterPeriodRemote,
  type RosterDepartment,
  type RosterPeriod,
} from '../api'
import { useApp } from '../context/AppContext'
import { FieldLabel, SectionCard, EmptyState } from '../components/ui'
import {
  ROSTER_DEPARTMENTS,
  normalizeRosterDepartment,
  rosterDepartmentLabel,
  type RosterDepartment as Dept,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

function enabledDepartments(modules: Record<string, boolean> | undefined): Dept[] {
  return ROSTER_DEPARTMENTS.filter((id) => {
    if (id === 'rostering') return true
    return Boolean(modules?.[id])
  })
}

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
  const { user } = useApp()
  const departments = useMemo(
    () => enabledDepartments(user?.modules),
    [user?.modules],
  )
  const [items, setItems] = useState<RosterPeriod[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [department, setDepartment] = useState<RosterDepartment>('rostering')

  useEffect(() => {
    if (!departments.includes(department) && departments[0]) {
      setDepartment(departments[0])
    }
  }, [departments, department])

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
      const label = rosterDepartmentLabel(department)
      const { period } = await upsertRosterPeriodRemote({
        name: `${label} · שבוע ${fromDate}`,
        fromDate,
        toDate,
        department,
        status: 'draft',
      })
      notify.success(`תקופת סידור ל${label} נוצרה`)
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
        subtitle="סידור נפרד לכל מחלקה — דרישות משמרת, אלגוריתם ופרסום"
      >
        <div className="mb-3 max-w-xs">
          <FieldLabel htmlFor="home-dept">מחלקה לשבוע חדש</FieldLabel>
          <select
            id="home-dept"
            className="ui-field"
            value={department}
            onChange={(e) =>
              setDepartment(normalizeRosterDepartment(e.target.value))
            }
          >
            {departments.map((id) => (
              <option key={id} value={id}>
                {rosterDepartmentLabel(id)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn ui-btn-primary gap-2"
            disabled={creating}
            onClick={() => void createWeek()}
          >
            <Plus className="size-4" aria-hidden />
            שבוע חדש · {rosterDepartmentLabel(department)}
          </button>
          <Link to="/roster/week" className="ui-btn ui-btn-ghost gap-2">
            <CalendarRange className="size-4" aria-hidden />
            לוח שבועי
          </Link>
          <Link to="/roster/coverage" className="ui-btn ui-btn-ghost">
            דרישות משמרת
          </Link>
          <Link to="/roster/roles" className="ui-btn ui-btn-ghost">
            תפקידים
          </Link>
          <Link to="/roster/history" className="ui-btn ui-btn-ghost">
            היסטוריה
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
            text="בחרו מחלקה, צרו שבוע חדש והגדירו דרישות משמרת לפני הרצת האלגוריתם."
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
                      {rosterDepartmentLabel(period.department)}
                      {' · '}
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
