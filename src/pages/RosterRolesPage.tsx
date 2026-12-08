import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchRosterRolesRemote,
  saveRosterRolesRemote,
  type RosterDepartment,
  type RosterRole,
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

export function RosterRolesPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledDepartments(user?.modules),
    [user?.modules],
  )
  const [department, setDepartment] = useState<RosterDepartment>('rostering')
  const [allItems, setAllItems] = useState<RosterRole[]>([])
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!departments.includes(department) && departments[0]) {
      setDepartment(departments[0])
    }
  }, [departments, department])

  const visible = useMemo(
    () =>
      allItems.filter(
        (r) => normalizeRosterDepartment(r.department) === department,
      ),
    [allItems, department],
  )

  const reload = async () => {
    try {
      const data = await fetchRosterRolesRemote()
      setAllItems(data.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת תפקידים נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const persist = async (nextForDept: RosterRole[]) => {
    setBusy(true)
    try {
      const saved = await saveRosterRolesRemote(nextForDept, department)
      setAllItems(saved.items)
      notify.success(`תפקידי ${rosterDepartmentLabel(department)} נשמרו`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const add = () => {
    const trimmed = name.trim()
    if (!trimmed) {
      notify.error('נא להזין שם תפקיד')
      return
    }
    if (
      visible.some(
        (r) => r.name.trim().toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      notify.error('התפקיד כבר קיים במחלקה')
      return
    }
    const next: RosterRole = {
      id: crypto.randomUUID(),
      department,
      name: trimmed,
      note: note.trim() || undefined,
    }
    setName('')
    setNote('')
    void persist([...visible, next])
  }

  const remove = (id: string) => {
    void persist(visible.filter((r) => r.id !== id))
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="תפקידים לסידור"
        subtitle="הגדירו תפקידים לכל מחלקה — לשימוש בדרישות כיסוי (שם התפקיד צריך להתאים להסמכה אצל העובד)"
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

        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <FieldLabel htmlFor="role-name">שם תפקיד</FieldLabel>
            <input
              id="role-name"
              className="ui-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="למשל אחראי משמרת"
            />
          </div>
          <div>
            <FieldLabel htmlFor="role-note">הערה</FieldLabel>
            <input
              id="role-note"
              className="ui-field"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="אופציונלי"
            />
          </div>
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy}
            onClick={add}
          >
            הוספה
          </button>
        </div>

        <p className="mt-3 text-[12px] text-ink-soft">
          אחרי הגדרה — בחרו את התפקידים ב«דרישות משמרת».{' '}
          <Link to="/roster/coverage" className="text-brand underline">
            לדרישות משמרת
          </Link>
        </p>
      </SectionCard>

      <SectionCard title={`תפקידים · ${rosterDepartmentLabel(department)}`}>
        {visible.length === 0 ? (
          <EmptyState
            title="אין תפקידים למחלקה"
            text="הוסיפו תפקידים כדי לדרוש אותם בכיסוי משמרת."
          />
        ) : (
          <ul className="space-y-2">
            {visible.map((role) => (
              <li
                key={role.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line/70 px-3 py-2 text-sm"
              >
                <div>
                  <div className="font-medium text-ink">{role.name}</div>
                  {role.note ? (
                    <div className="text-[12px] text-ink-soft">{role.note}</div>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost"
                  disabled={busy}
                  onClick={() => remove(role.id)}
                >
                  מחיקה
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
