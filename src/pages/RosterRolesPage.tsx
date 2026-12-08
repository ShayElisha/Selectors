import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchRosterPoolWorkersRemote,
  type RosterDepartment,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

/**
 * Read-only view of each department's certifications catalog
 * (managed in that department's certs module — used as coverage roles).
 */
export function RosterRolesPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [department, setDepartment] = useState<RosterDepartment>('rostering')
  const [roleNames, setRoleNames] = useState<string[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!departments.includes(department) && departments[0]) {
      setDepartment(departments[0])
    }
  }, [departments, department])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const pool = await fetchRosterPoolWorkersRemote(department)
        if (cancelled) return
        setRoleNames(
          Array.isArray(pool.certificationsCatalog)
            ? pool.certificationsCatalog
            : [],
        )
      } catch (e) {
        if (!cancelled) {
          setRoleNames([])
          notify.error(
            e instanceof Error ? e.message : 'טעינת תפקידים מהמחלקה נכשלה',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [department])

  return (
    <div className="space-y-4">
      <SectionCard
        title="תפקידים לכיסוי"
        subtitle="התפקידים נלקחים מקטלוג ההסמכות של כל מחלקה — לא מנוהלים כאן בנפרד"
      >
        <div className="mb-4 max-w-xs">
          <FieldLabel htmlFor="role-dept">מחלקה</FieldLabel>
          <select
            id="role-dept"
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

        <p className="text-[12px] text-ink-soft">
          בחירת תפקידים לדרישות משמרת נעשית ב«דרישות משמרת» לפי המחלקה שנבחרה.{' '}
          <Link to="/roster/coverage" className="text-brand underline">
            לדרישות משמרת
          </Link>
        </p>
      </SectionCard>

      <SectionCard
        title={`קטלוג · ${rosterDepartmentLabel(department)}`}
        subtitle={loading ? 'טוען…' : undefined}
      >
        {roleNames.length === 0 ? (
          <EmptyState
            title="אין תפקידים/הסמכות במחלקה"
            text="הוסיפו הסמכות במודול ההסמכות של המחלקה — הן יופיעו כאן ובכיסוי."
          />
        ) : (
          <ul className="space-y-2">
            {roleNames.map((name) => (
              <li
                key={name}
                className="rounded-xl border border-line/70 px-3 py-2 text-sm font-medium text-ink"
              >
                {name}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
