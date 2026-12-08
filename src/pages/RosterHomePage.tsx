import { useEffect, useMemo, useState } from 'react'
import { CalendarRange, Plus, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  deleteRosterPeriodRemote,
  fetchRosterPeriodsRemote,
  upsertRosterPeriodRemote,
  type RosterDepartment,
  type RosterPeriod,
} from '../api'
import { useApp } from '../context/AppContext'
import { FieldLabel, SectionCard, EmptyState } from '../components/ui'
import {
  normalizeRosterDepartment,
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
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

function rangesOverlap(aFrom: string, aTo: string, bFrom: string, bTo: string) {
  return aFrom <= bTo && bFrom <= aTo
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
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [items, setItems] = useState<RosterPeriod[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [department, setDepartment] = useState<RosterDepartment>('selectors')
  const [fromDate, setFromDate] = useState(() => todayISO())
  const [toDate, setToDate] = useState(() => addDaysISO(todayISO(), 6))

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

  const openDraft = useMemo(
    () =>
      items.find(
        (p) =>
          normalizeRosterDepartment(p.department) === department &&
          (p.status === 'draft' || p.status === 'computing'),
      ) || null,
    [items, department],
  )

  const applyPresetRange = (preset: 'thisWeek' | 'nextWeek' | 'twoWeeks') => {
    const start = todayISO()
    if (preset === 'thisWeek') {
      setFromDate(start)
      setToDate(addDaysISO(start, 6))
      return
    }
    if (preset === 'nextWeek') {
      const next = addDaysISO(start, 7)
      setFromDate(next)
      setToDate(addDaysISO(next, 6))
      return
    }
    setFromDate(start)
    setToDate(addDaysISO(start, 13))
  }

  const createWeek = async () => {
    if (openDraft) {
      window.location.assign(`/roster/periods/${openDraft.id}`)
      return
    }
    if (!fromDate || !toDate) {
      notify.error('נא לבחור טווח תאריכים')
      return
    }
    if (fromDate > toDate) {
      notify.error('תאריך ההתחלה אחרי תאריך הסיום')
      return
    }
    setCreating(true)
    try {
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
      const label = rosterDepartmentLabel(department)
      const { period } = await upsertRosterPeriodRemote({
        name: `${label} · ${fromDate} – ${toDate}`,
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

  const deleteUnlockedPeriod = async (period: RosterPeriod) => {
    if (period.status === 'published' || period.status === 'archived') {
      notify.error('סידור נעול (פורסם) — לא ניתן למחוק')
      return
    }
    if (!confirm(`למחוק את הסידור «${period.name}»? השיבוצים יימחקו.`)) return
    setCreating(true)
    try {
      await deleteRosterPeriodRemote(period.id)
      notify.success('הסידור נמחק')
      await reload()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="סידור משמרות"
        subtitle="בחרו מחלקה וטווח תאריכים ליצירת סידור — טיוטה אחת בלבד לכל מחלקה, בלי טווחים חופפים"
      >
        <div className="mb-3 grid gap-3 sm:grid-cols-[minmax(10rem,14rem)_auto_auto] sm:items-end">
          <div>
            <FieldLabel htmlFor="home-dept">מחלקה לסידור</FieldLabel>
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
          <div>
            <FieldLabel htmlFor="home-from">מתאריך</FieldLabel>
            <input
              id="home-from"
              type="date"
              className="ui-field"
              value={fromDate}
              disabled={Boolean(openDraft)}
              onChange={(e) => {
                const next = e.target.value
                setFromDate(next)
                if (next && (!toDate || toDate < next)) {
                  setToDate(addDaysISO(next, 6))
                }
              }}
            />
          </div>
          <div>
            <FieldLabel htmlFor="home-to">עד תאריך</FieldLabel>
            <input
              id="home-to"
              type="date"
              className="ui-field"
              value={toDate}
              disabled={Boolean(openDraft)}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
        </div>
        {!openDraft ? (
          <div className="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              onClick={() => applyPresetRange('thisWeek')}
            >
              שבוע מהיום
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              onClick={() => applyPresetRange('nextWeek')}
            >
              שבוע הבא
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              onClick={() => applyPresetRange('twoWeeks')}
            >
              שבועיים
            </button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn ui-btn-primary gap-2"
            disabled={creating}
            onClick={() => void createWeek()}
          >
            <Plus className="size-4" aria-hidden />
            {openDraft
              ? `המשך טיוטה · ${rosterDepartmentLabel(department)}`
              : `סידור חדש · ${rosterDepartmentLabel(department)}`}
          </button>
          {openDraft ? (
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={creating}
              onClick={() => void deleteUnlockedPeriod(openDraft)}
            >
              מחיקת טיוטה
            </button>
          ) : null}
          <Link to="/roster/week" className="ui-btn ui-btn-ghost gap-2">
            <CalendarRange className="size-4" aria-hidden />
            לוח שבועי
          </Link>
          <Link to="/roster/coverage" className="ui-btn ui-btn-ghost">
            דרישות משמרת
          </Link>
          <Link to="/roster/my-shifts" className="ui-btn ui-btn-ghost">
            המשמרות שלי
          </Link>
          <Link to="/roster/roles" className="ui-btn ui-btn-ghost">
            הסמכות
          </Link>
          <Link to="/roster/availability" className="ui-btn ui-btn-ghost">
            אילוצים
          </Link>
          <Link to="/roster/vacation" className="ui-btn ui-btn-ghost">
            חופשה
          </Link>
          <Link to="/roster/history" className="ui-btn ui-btn-ghost">
            היסטוריה
          </Link>
          <Link to="/roster/swaps" className="ui-btn ui-btn-ghost">
            בקשות
          </Link>
          <Link to="/roster/settings" className="ui-btn ui-btn-ghost">
            הגדרות אלגוריתם
          </Link>
          <Link to="/workers" className="ui-btn ui-btn-ghost">
            עובדים
          </Link>
          <Link to="/shift-models" className="ui-btn ui-btn-ghost">
            משמרות
          </Link>
          <Link to="/roster/periods" className="ui-btn ui-btn-ghost">
            תקופות
          </Link>
        </div>
        {openDraft ? (
          <p className="mt-3 text-[12px] text-ink-soft">
            טיוטה פתוחה: {openDraft.name} ({openDraft.fromDate}–
            {openDraft.toDate})
          </p>
        ) : null}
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
              <li
                key={period.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-card px-3 py-3"
              >
                <Link
                  to={`/roster/periods/${period.id}`}
                  className="min-w-0 flex-1 transition hover:text-brand"
                >
                  <div className="font-medium text-ink">{period.name}</div>
                  <div className="text-[12px] text-ink-soft">
                    {rosterDepartmentLabel(period.department)}
                    {' · '}
                    {period.fromDate} – {period.toDate}
                    {period.lastReport
                      ? ` · כיסוי ${period.lastReport.coveragePct}%`
                      : ''}
                  </div>
                </Link>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-soft">
                    {period.status === 'ready' ? (
                      <Sparkles className="size-3" aria-hidden />
                    ) : null}
                    {STATUS_LABEL[period.status]}
                  </span>
                  {period.status !== 'published' &&
                  period.status !== 'archived' ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost"
                      disabled={creating}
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
