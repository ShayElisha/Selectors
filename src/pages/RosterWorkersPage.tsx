import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchRosterPoolWorkersRemote,
  type RosterPoolWorker,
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

function enabledDepartments(modules: Record<string, boolean> | undefined): Dept[] {
  return ROSTER_DEPARTMENTS.filter((id) => {
    if (id === 'rostering') return true
    return Boolean(modules?.[id])
  })
}

/**
 * Workers pulled live from each department Mongo DB.
 */
export function RosterWorkersPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledDepartments(user?.modules),
    [user?.modules],
  )
  const [filter, setFilter] = useState<'all' | Dept>('all')
  const [items, setItems] = useState<RosterPoolWorker[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const data = await fetchRosterPoolWorkersRemote(
          filter === 'all' ? undefined : filter,
        )
        if (!cancelled) setItems(data.items)
      } catch (e) {
        if (!cancelled) {
          notify.error(
            e instanceof Error ? e.message : 'טעינת עובדים ממסדי המחלקות נכשלה',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [filter])

  const byModule = useMemo(() => {
    const map = new Map<string, RosterPoolWorker[]>()
    for (const w of items) {
      const key = w.sourceModule || 'other'
      const list = map.get(key) || []
      list.push(w)
      map.set(key, list)
    }
    return [...map.entries()]
  }, [items])

  return (
    <div className="space-y-4">
      <SectionCard
        title="עובדים מכל המחלקות"
        subtitle="נמשכים ישירות מבסיסי הנתונים של סלקטורים / בודקים / מאבטחים / סידור"
      >
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div className="max-w-xs">
            <FieldLabel htmlFor="pool-dept">מחלקה</FieldLabel>
            <select
              id="pool-dept"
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
          <Link to="/workers?manage=1" className="ui-btn ui-btn-ghost">
            ניהול עובדי הסידור
          </Link>
        </div>
        {loading ? (
          <p className="text-sm text-ink-soft">טוען ממסדי המחלקות…</p>
        ) : items.length === 0 ? (
          <EmptyState
            title="לא נמצאו עובדים"
            text="בדקו שמודולי המחלקות פתוחים בארגון ויש עובדים פעילים במסדים שלהם."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {byModule.map(([mod, list]) => (
              <div key={mod} className="rounded-xl border border-line/70 p-3">
                <h3 className="mb-2 font-bold text-ink">
                  {rosterDepartmentLabel(mod)}
                  <span className="ms-1 font-normal text-ink-soft">
                    ({list.length})
                  </span>
                </h3>
                <ul className="space-y-1 text-sm text-ink-soft">
                  {list.map((w) => (
                    <li key={`${mod}:${w.id}`}>
                      {w.fullName}
                      {w.phone ? (
                        <span className="ms-1 text-[11px] opacity-70">
                          · {w.phone}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
