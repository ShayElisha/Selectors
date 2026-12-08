import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  deleteRosterPeriodRemote,
  fetchRosterPeriodsRemote,
  upsertRosterPeriodRemote,
  type RosterDepartment,
  type RosterPeriod,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

const STATUS_LABEL: Record<RosterPeriod['status'], string> = {
  draft: 'טיוטה',
  computing: 'מחשב…',
  ready: 'מוכן',
  published: 'פורסם',
  archived: 'בארכיון',
}

function rangesOverlap(aFrom: string, aTo: string, bFrom: string, bTo: string) {
  return aFrom <= bTo && bFrom <= aTo
}

export function RosterPeriodsPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [items, setItems] = useState<RosterPeriod[]>([])
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [name, setName] = useState('')
  const [department, setDepartment] = useState<RosterDepartment>('rostering')
  const [filterDept, setFilterDept] = useState<'all' | RosterDepartment>('all')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!departments.includes(department) && departments[0]) {
      setDepartment(departments[0])
    }
  }, [departments, department])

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

  const visible = useMemo(() => {
    if (filterDept === 'all') return items
    return items.filter(
      (p) => normalizeRosterDepartment(p.department) === filterDept,
    )
  }, [items, filterDept])

  const openDraft = useMemo(
    () =>
      items.find(
        (p) =>
          normalizeRosterDepartment(p.department) === department &&
          (p.status === 'draft' || p.status === 'computing'),
      ) || null,
    [items, department],
  )

  const create = async () => {
    if (!fromDate || !toDate) {
      notify.error('נא לבחור טווח תאריכים')
      return
    }
    if (fromDate > toDate) {
      notify.error('תאריך ההתחלה אחרי תאריך הסיום')
      return
    }
    if (openDraft) {
      notify.error('כבר יש טיוטה למחלקה — בטלו אותה או המשיכו ממנה')
      return
    }
    const overlap = items.find(
      (p) =>
        normalizeRosterDepartment(p.department) === department &&
        ['draft', 'computing', 'ready', 'published'].includes(p.status) &&
        rangesOverlap(fromDate, toDate, p.fromDate, p.toDate),
    )
    if (overlap) {
      notify.error(
        `כבר קיים סידור למחלקה בטווח חופף (${overlap.fromDate}–${overlap.toDate})`,
      )
      return
    }
    setBusy(true)
    try {
      const label = rosterDepartmentLabel(department)
      const { period } = await upsertRosterPeriodRemote({
        name: name.trim() || `${label} · ${fromDate}`,
        fromDate,
        toDate,
        department,
        status: 'draft',
      })
      notify.success(`תקופת סידור ל${label} נוצרה`)
      setName('')
      await reload()
      window.location.assign(`/roster/periods/${period.id}`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'יצירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const deleteUnlockedPeriod = async (period: RosterPeriod) => {
    if (period.status === 'published' || period.status === 'archived') {
      notify.error('סידור נעול (פורסם) — לא ניתן למחוק')
      return
    }
    if (
      !confirm(
        `למחוק את הסידור «${period.name}»? השיבוצים יימחקו.`,
      )
    ) {
      return
    }
    setBusy(true)
    try {
      await deleteRosterPeriodRemote(period.id)
      notify.success('הסידור נמחק')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="תקופת סידור חדשה"
        subtitle="בחרו מחלקה וטווח ימים — לא ניתן לפתוח כמה טיוטות או טווחים חופפים לאותה מחלקה"
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto_auto] sm:items-end">
          <div>
            <FieldLabel htmlFor="roster-name">שם</FieldLabel>
            <input
              id="roster-name"
              className="ui-field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="למשל בודקים · שבוע 2"
            />
          </div>
          <div>
            <FieldLabel htmlFor="roster-dept">מחלקה</FieldLabel>
            <select
              id="roster-dept"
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
          {openDraft ? (
            <Link
              to={`/roster/periods/${openDraft.id}`}
              className="ui-btn ui-btn-primary"
            >
              המשך טיוטה
            </Link>
          ) : (
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={busy}
              onClick={() => void create()}
            >
              יצירה
            </button>
          )}
        </div>
        {openDraft ? (
          <p className="mt-3 text-[12px] text-ink-soft">
            יש טיוטה פתוחה ל{rosterDepartmentLabel(department)} (
            {openDraft.fromDate}–{openDraft.toDate}). בטלו אותה לפני יצירת
            חדשה.
          </p>
        ) : null}
      </SectionCard>

      <SectionCard title="כל התקופות">
        <div className="mb-3 max-w-xs">
          <FieldLabel htmlFor="filter-dept">סינון מחלקה</FieldLabel>
          <select
            id="filter-dept"
            className="ui-field"
            value={filterDept}
            onChange={(e) => {
              const v = e.target.value
              setFilterDept(
                v === 'all' ? 'all' : normalizeRosterDepartment(v),
              )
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
        {visible.length === 0 ? (
          <EmptyState title="אין תקופות" text="צרו תקופה ראשונה למעלה." />
        ) : (
          <ul className="divide-y divide-line/60">
            {visible.map((period) => (
              <li
                key={period.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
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
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] text-ink-soft">
                    {STATUS_LABEL[period.status]}
                  </span>
                  {period.status !== 'published' &&
                  period.status !== 'archived' ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost"
                      disabled={busy}
                      onClick={() => void deleteUnlockedPeriod(period)}
                    >
                      מחיקה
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
