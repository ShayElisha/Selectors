import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Award, ShieldCheck } from 'lucide-react'
import { fetchRosterPoolWorkersRemote } from '../api'
import { useApp } from '../context/AppContext'
import {
  Badge,
  CompactEmpty,
  PageHeader,
  SegmentedControl,
  SkeletonList,
} from '../components/DesignSystem'
import { SectionCard } from '../components/ui'
import {
  enabledRosterDepartments,
  rosterDepartmentLabel,
  type RosterDepartment,
} from '../lib/rosterDepartments'
import { ROSTER_MANAGER_ROLES, isRosterManagerRole } from '../lib/rosterRoles'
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
    <div className="space-y-6">
      <PageHeader
        title="הסמכות ותפקידים"
        description="רשימת ההסמכות והתפקידים לכיסוי נמשכת ישירות מקטלוג כל מחלקה"
        badge={
          <Badge tone="brand" icon={Award}>
            {total} הסמכות
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/roster/workers"
              className="ui-btn ui-btn-sm ui-btn-secondary gap-1.5"
            >
              לרשימת עובדים
              <ArrowLeft className="size-3.5" aria-hidden />
            </Link>
            <Link
              to="/roster/coverage"
              className="ui-btn ui-btn-sm ui-btn-secondary gap-1.5"
            >
              לדרישות משמרת
              <ArrowLeft className="size-3.5" aria-hidden />
            </Link>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="סינון לפי מחלקה"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'כל המחלקות' },
            ...departments.map((id) => ({
              value: id,
              label: rosterDepartmentLabel(id),
            })),
          ]}
        />
      </div>

      <SectionCard
        title="תפקידי מנהלים"
        subtitle="ניתן לדרוש תפקידי מנהל בדרישות הכיסוי — האלגוריתם ישבץ מנהל למשבצת"
      >
        <div className="flex flex-wrap gap-2">
          {managerRoles.map((name) => (
            <Badge key={name} tone="brand" icon={ShieldCheck} className="px-3 py-1 text-xs">
              {name}
            </Badge>
          ))}
        </div>
      </SectionCard>

      <SectionCard
        title="הסמכות עובדים לפי מחלקה"
        subtitle="אותן הסמכות מופיעות בתיקי העובדים ובדרישות המשמרת"
      >
        {loading ? (
          <SkeletonList rows={3} />
        ) : groups.length === 0 ? (
          <CompactEmpty
            icon={Award}
            title="אין הסמכות במודולים"
            hint="הוסיפו הסמכות בקטלוג של כל מחלקה — הן יופיעו כאן כתפקידים לכיסוי."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {groups.map(([mod, names]) => (
              <div
                key={mod}
                className="rounded-xl border border-line bg-surface/40 p-4"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="font-display text-[15px] font-bold text-ink">
                    {rosterDepartmentLabel(mod)}
                  </h3>
                  <Badge tone="neutral">{names.length}</Badge>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {names.map((name) => (
                    <span
                      key={`${mod}:${name}`}
                      className="inline-flex items-center rounded-full border border-line bg-card px-2.5 py-1 text-xs font-medium text-ink"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
