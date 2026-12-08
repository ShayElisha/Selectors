import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  archiveRosterPeriodRemote,
  fetchRosterHistoryRemote,
  type RosterDepartment,
  type RosterPeriod,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  ROSTER_DEPARTMENTS,
  normalizeRosterDepartment,
  rosterDepartmentLabel,
  type RosterDepartment as Dept,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const STATUS_LABEL: Record<string, string> = {
  ready: 'מוכן',
  published: 'פורסם',
  archived: 'בארכיון',
}

function enabledDepartments(modules: Record<string, boolean> | undefined): Dept[] {
  return ROSTER_DEPARTMENTS.filter((id) => {
    if (id === 'rostering') return true
    return Boolean(modules?.[id])
  })
}

export function RosterHistoryPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledDepartments(user?.modules),
    [user?.modules],
  )
  const [filter, setFilter] = useState<'all' | RosterDepartment>('all')
  const [items, setItems] = useState<RosterPeriod[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const reload = async () => {
    setLoading(true)
    try {
      const data = await fetchRosterHistoryRemote(
        filter === 'all' ? undefined : filter,
      )
      setItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת היסטוריה נכשלה')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [filter])

  const archive = async (id: string) => {
    setBusy(true)
    try {
      await archiveRosterPeriodRemote(id)
      notify.success('הועבר לארכיון')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'העברה לארכיון נכשלה')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="היסטוריית סידורים"
        subtitle="סידורים מוכנים, שפורסמו או בארכיון — לפי מחלקה"
      >
        <div className="mb-3 max-w-xs">
          <FieldLabel htmlFor="hist-dept">מחלקה</FieldLabel>
          <select
            id="hist-dept"
            className="ui-field"
            value={filter}
            onChange={(e) => {
              const v = e.target.value
              setFilter(v === 'all' ? 'all' : normalizeRosterDepartment(v))
            }}
          >
            <option value="all">הכל</option>
            {departments.map((id) => (
              <option key={id} value={id}>
                {rosterDepartmentLabel(id)}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <p className="text-sm text-ink-soft">טוען…</p>
        ) : items.length === 0 ? (
          <EmptyState
            title="אין היסטוריה עדיין"
            text="אחרי הרצה ופרסום של סידור, התקופות יופיעו כאן."
          />
        ) : (
          <ul className="space-y-2">
            {items.map((period) => (
              <li
                key={period.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-3"
              >
                <div>
                  <Link
                    to={`/roster/periods/${period.id}`}
                    className="font-medium text-ink hover:text-brand"
                  >
                    {period.name}
                  </Link>
                  <div className="text-[12px] text-ink-soft">
                    {rosterDepartmentLabel(period.department)}
                    {' · '}
                    {period.fromDate} – {period.toDate}
                    {period.lastReport
                      ? ` · כיסוי ${period.lastReport.coveragePct}%`
                      : ''}
                    {period.publishedAt
                      ? ` · פורסם ${period.publishedAt.slice(0, 10)}`
                      : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-soft">
                    {STATUS_LABEL[period.status] || period.status}
                  </span>
                  <Link
                    to={`/roster/periods/${period.id}`}
                    className="ui-btn ui-btn-ghost"
                  >
                    צפייה
                  </Link>
                  {period.status !== 'archived' ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost"
                      disabled={busy}
                      onClick={() => void archive(period.id)}
                    >
                      לארכיון
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
