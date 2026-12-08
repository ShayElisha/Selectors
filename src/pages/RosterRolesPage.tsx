import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchRosterPoolWorkersRemote } from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
  type RosterDepartment,
} from '../lib/rosterDepartments'
import {
  ROSTER_MANAGER_ROLES,
  isRosterManagerRole,
} from '../lib/rosterRoles'
import { notify } from '../lib/notify'

/**
 * Roles = certifications catalogs from the department modules
 * (same source used when pulling the worker pool).
 */
export function RosterRolesPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [filter, setFilter] = useState<'all' | RosterDepartment>('all')
  const [byModule, setByModule] = useState<Record<string, string[]>>({})
  const [managerRoles, setManagerRoles] = useState<string[]>([
    ...ROSTER_MANAGER_ROLES,
  ])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const pool = await fetchRosterPoolWorkersRemote(
          filter === 'all' ? undefined : filter,
        )
        if (cancelled) return
        setByModule(pool.certificationsByModule || {})
        setManagerRoles(
          Array.isArray(pool.managerRoles) && pool.managerRoles.length > 0
            ? pool.managerRoles
            : [...ROSTER_MANAGER_ROLES],
        )
      } catch (e) {
        if (!cancelled) {
          setByModule({})
          setManagerRoles([...ROSTER_MANAGER_ROLES])
          notify.error(
            e instanceof Error ? e.message : 'טעינת הסמכות מהמודולים נכשלה',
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

  const groups = useMemo(() => {
    const entries = Object.entries(byModule)
      .map(([mod, names]) => [
        mod,
        names.filter((name) => !isRosterManagerRole(name)),
      ] as const)
      .filter(([, names]) => names.length)
    if (filter !== 'all') {
      return entries.filter(([mod]) => mod === filter)
    }
    return entries.sort((a, b) =>
      rosterDepartmentLabel(a[0]).localeCompare(
        rosterDepartmentLabel(b[0]),
        'he',
      ),
    )
  }, [byModule, filter])

  const total = useMemo(
    () => groups.reduce((sum, [, names]) => sum + names.length, 0),
    [groups],
  )

  return (
    <div className="space-y-4">
      <SectionCard
        title="תפקידים = הסמכות מהמודולים"
        subtitle="רשימת התפקידים לכיסוי נמשכת מקטלוג ההסמכות של כל מחלקה (סלקטורים / בודקים / מאבטחים / סידור)"
      >
        <div className="mb-4 max-w-xs">
          <FieldLabel htmlFor="role-dept">מחלקה</FieldLabel>
          <select
            id="role-dept"
            className="ui-field"
            value={filter}
            onChange={(e) => {
              const v = e.target.value
              setFilter(v === 'all' ? 'all' : normalizeRosterDepartment(v))
            }}
          >
            <option value="all">כל המודולים</option>
            {departments.map((id) => (
              <option key={id} value={id}>
                {rosterDepartmentLabel(id)}
              </option>
            ))}
          </select>
        </div>

        <p className="text-[12px] text-ink-soft">
          אותן הסמכות מופיעות אצל העובדים ברשימת העובדים, ובחירתן לדרישות משמרת
          נעשית לפי מחלקה.{' '}
          <Link to="/roster/workers" className="text-brand underline">
            לרשימת עובדים
          </Link>
          {' · '}
          <Link to="/roster/coverage" className="text-brand underline">
            לדרישות משמרת
          </Link>
        </p>
      </SectionCard>

      <SectionCard title="תפקידי מנהלים">
        <ul className="flex flex-wrap gap-2">
          {managerRoles.map((name) => (
            <li
              key={name}
              className="rounded-xl border border-line/70 px-3 py-2 text-sm font-medium text-ink"
            >
              {name}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12px] text-ink-soft">
          ניתן לדרוש אותם בדרישות כיסוי — האלגוריתם ישבץ מנהל למשבצת.
        </p>
      </SectionCard>

      <SectionCard
        title={
          loading
            ? 'טוען הסמכות…'
            : `הסמכות עובדים מהמודולים${total ? ` · ${total}` : ''}`
        }
      >
        {groups.length === 0 ? (
          <EmptyState
            title="אין הסמכות במודולים"
            text="הוסיפו הסמכות בקטלוג של כל מחלקה — הן יופיעו כאן כתפקידים לכיסוי."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {groups.map(([mod, names]) => (
              <div key={mod} className="rounded-xl border border-line/70 p-3">
                <h3 className="mb-2 font-bold text-ink">
                  {rosterDepartmentLabel(mod)}
                  <span className="ms-1 font-normal text-ink-soft">
                    ({names.length})
                  </span>
                </h3>
                <ul className="space-y-1.5">
                  {names.map((name) => (
                    <li
                      key={`${mod}:${name}`}
                      className="rounded-lg border border-line/50 px-2.5 py-1.5 text-sm font-medium text-ink"
                    >
                      {name}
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
