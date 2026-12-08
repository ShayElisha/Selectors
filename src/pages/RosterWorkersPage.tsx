import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, MapPin } from 'lucide-react'
import {
  fetchRosterPoolWorkersRemote,
  type RosterPoolWorker,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
  type RosterDepartment,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

/**
 * Workers pulled live from each department Mongo DB — including their certifications.
 */
export function RosterWorkersPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [filter, setFilter] = useState<'all' | RosterDepartment>('all')
  const [items, setItems] = useState<RosterPoolWorker[]>([])
  const [catalogByModule, setCatalogByModule] = useState<
    Record<string, string[]>
  >({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const data = await fetchRosterPoolWorkersRemote(
          filter === 'all' ? undefined : filter,
        )
        if (cancelled) return
        setItems(data.items)
        setCatalogByModule(data.certificationsByModule || {})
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
        subtitle="לחיצה על עובד פותחת את התיק — אפשר לעדכן כתובת, עיר והערות"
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
          <Link to="/roster/roles" className="ui-btn ui-btn-ghost">
            הסמכות / תפקידים
          </Link>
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
                {(catalogByModule[mod] || []).length > 0 ? (
                  <p className="mb-2 text-[11px] text-ink-soft">
                    הסמכות מודול:{' '}
                    {(catalogByModule[mod] || []).join(' · ')}
                  </p>
                ) : null}
                <ul className="space-y-2 text-sm">
                  {list.map((w) => {
                    const location = [w.city, w.address]
                      .filter(Boolean)
                      .join(' · ')
                    return (
                      <li key={`${mod}:${w.id}`}>
                        <Link
                          to={`/roster/workers/${encodeURIComponent(w.id)}?department=${encodeURIComponent(mod)}`}
                          className="block rounded-lg border border-line/50 px-2.5 py-1.5 transition hover:border-brand/40 hover:bg-brand/5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-medium text-ink">
                                {w.fullName}
                                {w.phone ? (
                                  <span className="ms-1 text-[11px] font-normal text-ink-soft">
                                    · {w.phone}
                                  </span>
                                ) : null}
                              </div>
                              {location ? (
                                <div className="mt-0.5 flex items-center gap-1 text-[11px] text-ink-soft">
                                  <MapPin
                                    className="size-3 shrink-0"
                                    aria-hidden
                                  />
                                  <span className="truncate">{location}</span>
                                </div>
                              ) : (
                                <div className="mt-0.5 text-[11px] text-ink-soft">
                                  אין כתובת — פתחו תיק להוספה
                                </div>
                              )}
                              {(w.certifications || []).length > 0 ? (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {(w.certifications || []).map((cert) => (
                                    <span
                                      key={cert}
                                      className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] text-ink-soft"
                                    >
                                      {cert}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <div className="mt-0.5 text-[11px] text-ink-soft">
                                  אין הסמכות
                                </div>
                              )}
                            </div>
                            <ChevronLeft
                              className="mt-0.5 size-4 shrink-0 text-ink-soft"
                              aria-hidden
                            />
                          </div>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
