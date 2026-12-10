import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Download,
  History,
  Lock,
  LockOpen,
  Printer,
  X,
} from 'lucide-react'
import {
  deleteRosterPeriodRemote,
  downloadRosterPeriodCsvRemote,
  fetchRosterPeriodRemote,
  fetchRosterPoolWorkersRemote,
  fetchRosterVersionsRemote,
  generateRosterPeriodRemote,
  publishRosterPeriodRemote,
  restoreRosterVersionRemote,
  saveRosterAssignmentsRemote,
  type RosterAssignment,
  type RosterPeriod,
  type RosterPoolWorker,
  type RosterReport,
  type RosterVersionMeta,
} from '../api'
import { useApp } from '../context/AppContext'
import {
  AssignmentChip,
  EmptyAddSlot,
} from '../components/AssignmentChip'
import { EmptyState, FieldLabel, Ltr, SectionCard } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  normalizeRosterDepartment,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { resolveWorkerName } from '../lib/rosterWorkerDisplay'
import { notify } from '../lib/notify'

function dateList(fromDate: string, toDate: string): string[] {
  const out: string[] = []
  const cur = new Date(`${fromDate}T12:00:00`)
  const end = new Date(`${toDate}T12:00:00`)
  while (cur <= end) {
    const y = cur.getFullYear()
    const m = String(cur.getMonth() + 1).padStart(2, '0')
    const d = String(cur.getDate()).padStart(2, '0')
    out.push(`${y}-${m}-${d}`)
    cur.setDate(cur.getDate() + 1)
  }
  return out
}

type DraftEdit = {
  id: string
  workerId: string
  date: string
  shiftModelId: string
  overrideStartTime?: string
  overrideEndTime?: string
}

export function RosterBoardPage() {
  const { periodId = '' } = useParams()
  const { data, module } = useApp()

  const [period, setPeriod] = useState<RosterPeriod | null>(null)
  const [assignments, setAssignments] = useState<RosterAssignment[]>([])
  const [report, setReport] = useState<RosterReport | null>(null)
  const [poolWorkers, setPoolWorkers] = useState<RosterPoolWorker[]>([])
  const [poolModels, setPoolModels] = useState<
    Array<{
      id: string
      name: string
      startMinutes: number
      endMinutes: number
      order: number
    }>
  >([])
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<DraftEdit | null>(null)
  const [adding, setAdding] = useState<{
    date: string
    shiftModelId: string
  } | null>(null)
  const [addWorkerId, setAddWorkerId] = useState('')
  const [borrowMode, setBorrowMode] = useState(false)
  const [borrowedWorkers, setBorrowedWorkers] = useState<RosterPoolWorker[]>([])
  const [versions, setVersions] = useState<RosterVersionMeta[]>([])
  const [showVersions, setShowVersions] = useState(false)
  const [dragPayload, setDragPayload] = useState<{
    kind: 'assignment' | 'pool'
    assignmentId?: string
    workerId: string
  } | null>(null)

  const department = normalizeRosterDepartment(period?.department)
  const readOnly = period?.status === 'archived'
  const models = useMemo(() => {
    if (poolModels.length > 0) return resolveShiftModels(poolModels, department)
    if (department === module) {
      return resolveShiftModels(data.shiftModels, module)
    }
    return defaultShiftModels(department)
  }, [poolModels, data.shiftModels, department, module])

  const activeWorkers = useMemo(
    () =>
      [...poolWorkers].sort((a, b) =>
        a.fullName.localeCompare(b.fullName, 'he'),
      ),
    [poolWorkers],
  )

  const workersById = useMemo(() => {
    const map = new Map<
      string,
      { fullName: string; certifications?: string[] }
    >()
    for (const w of poolWorkers) {
      map.set(w.id, {
        fullName: w.fullName,
        certifications: w.certifications || [],
      })
    }
    for (const w of data.workers) {
      if (!map.has(w.id)) {
        map.set(w.id, {
          fullName: w.fullName,
          certifications: w.certifications || [],
        })
      }
    }
    return map
  }, [data.workers, poolWorkers])

  const resolveWorker = (row: RosterAssignment) => {
    const live = workersById.get(row.workerId)
    const named = resolveWorkerName(row.workerId, {
      fullName: live?.fullName,
      workerName: row.workerName,
    })
    return {
      fullName: named.displayName,
      unresolved: named.unresolved,
      rawId: named.rawId,
      certifications:
        live?.certifications && live.certifications.length > 0
          ? live.certifications
          : row.certifications || [],
    }
  }

  const reloadVersions = async () => {
    if (!periodId) return
    try {
      const data = await fetchRosterVersionsRemote(periodId)
      setVersions(data.items)
    } catch {
      setVersions([])
    }
  }

  const reload = async () => {
    if (!periodId) return
    try {
      const bundle = await fetchRosterPeriodRemote(periodId)
      setPeriod(bundle.period)
      setAssignments(bundle.assignments)
      setReport(bundle.period.lastReport || null)
      const dept = normalizeRosterDepartment(bundle.period.department)
      const pool = await fetchRosterPoolWorkersRemote(dept).catch(() => null)
      if (pool) {
        setPoolWorkers(pool.items)
        setPoolModels(pool.shiftModels || [])
      }
      void reloadVersions()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת הלוח נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [periodId])

  const dates = useMemo(
    () => (period ? dateList(period.fromDate, period.toDate) : []),
    [period],
  )

  const bySlot = useMemo(() => {
    const map = new Map<string, RosterAssignment[]>()
    for (const row of assignments) {
      const key = `${row.date}::${row.shiftModelId}`
      const list = map.get(key) || []
      list.push(row)
      map.set(key, list)
    }
    return map
  }, [assignments])

  const persist = async (next: RosterAssignment[], okMessage?: string) => {
    if (!periodId) return
    setBusy(true)
    const prev = assignments
    setAssignments(next)
    try {
      const saved = await saveRosterAssignmentsRemote(periodId, next)
      setAssignments(saved.assignments)
      setPeriod(saved.period)
      if (okMessage) notify.success(okMessage)
    } catch (e) {
      setAssignments(prev)
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const generate = async () => {
    if (!periodId) return
    setBusy(true)
    try {
      const result = await generateRosterPeriodRemote(periodId, {
        keepLocked: true,
      })
      setPeriod(result.period)
      setAssignments(result.assignments)
      setReport(result.report)
      notify.success(`סידור נוצר · כיסוי ${result.report.coveragePct}%`)
      void reloadVersions()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'הרצת האלגוריתם נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const publish = async () => {
    if (!periodId) return
    if (!confirm('לפרסם את הסידור לעובדים?')) return
    setBusy(true)
    try {
      const result = await publishRosterPeriodRemote(periodId)
      setPeriod(result.period)
      notify.success(
        result.notified
          ? `הסידור פורסם · נשלחו ${result.notified} התראות`
          : 'הסידור פורסם',
      )
      void reloadVersions()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'פרסום נכשל')
    } finally {
      setBusy(false)
    }
  }

  const exportCsv = async () => {
    if (!periodId || !period) return
    setBusy(true)
    try {
      await downloadRosterPeriodCsvRemote(periodId, period.name)
      notify.success('הקובץ הורד')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'ייצוא נכשל')
    } finally {
      setBusy(false)
    }
  }

  const restoreVersion = async (versionId: string) => {
    if (!periodId || readOnly) return
    if (!confirm('לשחזר את הגרסה הזו? השיבוצים הנוכחיים יוחלפו.')) return
    setBusy(true)
    try {
      const result = await restoreRosterVersionRemote(periodId, versionId)
      setPeriod(result.period)
      setAssignments(result.assignments)
      notify.success('הגרסה שוחזרה')
      void reloadVersions()
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שחזור נכשל')
    } finally {
      setBusy(false)
    }
  }

  const placeWorkerOnSlot = async (
    workerId: string,
    date: string,
    shiftModelId: string,
    movingAssignmentId?: string,
  ) => {
    if (readOnly || !periodId) return
    const slotLocked = assignments.some(
      (item) =>
        item.date === date &&
        item.shiftModelId === shiftModelId &&
        item.locked,
    )
    if (slotLocked) {
      notify.error('המשמרת נעולה — שחררו נעילה לפני שינוי')
      return
    }
    const withoutMoved = movingAssignmentId
      ? assignments.filter((item) => item.id !== movingAssignmentId)
      : assignments
    if (
      withoutMoved.some(
        (item) =>
          item.date === date &&
          item.shiftModelId === shiftModelId &&
          item.workerId === workerId,
      )
    ) {
      notify.error('העובד כבר משובץ במשבצת הזו')
      return
    }
    if (
      withoutMoved.some(
        (item) => item.date === date && item.workerId === workerId,
      )
    ) {
      notify.error('העובד כבר משובץ במשמרת אחרת באותו יום')
      return
    }
    const picked = workersById.get(workerId)
    const row: RosterAssignment = {
      id: `${date}:${shiftModelId}:${workerId}`,
      periodId,
      date,
      shiftModelId,
      workerId,
      workerName: picked?.fullName || workerId,
      certifications: picked?.certifications || [],
      source: 'manual',
      locked: false,
    }
    await persist([...withoutMoved, row], 'שיבוץ עודכן בגרירה')
  }

  const deleteUnlockedPeriod = async () => {
    if (!periodId || !period) return
    if (period.status === 'published' || period.status === 'archived') {
      notify.error('סידור נעול (פורסם) — לא ניתן למחוק')
      return
    }
    if (!confirm(`למחוק את הסידור «${period.name}»? השיבוצים יימחקו.`)) {
      return
    }
    setBusy(true)
    try {
      await deleteRosterPeriodRemote(periodId)
      notify.success('הסידור נמחק')
      window.location.assign('/roster/periods')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'מחיקה נכשלה')
      setBusy(false)
    }
  }

  const toggleSlotLock = async (date: string, shiftModelId: string) => {
    if (readOnly) return
    const rows = assignments.filter(
      (item) => item.date === date && item.shiftModelId === shiftModelId,
    )
    if (rows.length === 0) {
      notify.error('אין שיבוצים במשמרת לנעילה')
      return
    }
    const locked = !rows.every((item) => item.locked)
    const next = assignments.map((item) =>
      item.date === date && item.shiftModelId === shiftModelId
        ? {
            ...item,
            locked,
            source: locked
              ? ('locked' as const)
              : item.source === 'locked'
                ? 'manual'
                : item.source,
          }
        : item,
    )
    await persist(
      next,
      locked ? 'המשמרת ננעלה' : 'נעילת המשמרת בוטלה',
    )
  }

  const removeAssignment = async (row: RosterAssignment) => {
    if (readOnly) return
    if (row.locked) {
      notify.error('המשמרת נעולה — שחררו נעילה לפני מחיקה')
      return
    }
    const name = resolveWorker(row).fullName
    if (!confirm(`למחוק את השיבוץ של ${name}?`)) {
      return
    }
    await persist(
      assignments.filter((item) => item.id !== row.id),
      'השיבוץ נמחק',
    )
  }

  const toggleAssignmentLock = async (row: RosterAssignment) => {
    if (readOnly) return
    const nextLocked = !row.locked
    const next = assignments.map((item) =>
      item.id === row.id
        ? {
            ...item,
            locked: nextLocked,
            source: nextLocked
              ? ('locked' as const)
              : item.source === 'locked'
                ? 'manual'
                : item.source,
          }
        : item,
    )
    await persist(
      next,
      nextLocked ? 'השיבוץ ננעל' : 'נעילת השיבוץ בוטלה',
    )
  }

  const startEdit = (row: RosterAssignment) => {
    if (readOnly) return
    if (row.locked) {
      notify.error('המשמרת נעולה — שחררו נעילה לפני עריכה')
      return
    }
    setAdding(null)
    setEditing({
      id: row.id,
      workerId: row.workerId,
      date: row.date,
      shiftModelId: row.shiftModelId,
      overrideStartTime: row.overrideStartTime ?? '',
      overrideEndTime: row.overrideEndTime ?? '',
    })
  }

  const saveEdit = async () => {
    if (!editing) return
    if (!editing.workerId) {
      notify.error('נא לבחור עובד')
      return
    }
    const duplicate = assignments.some(
      (item) =>
        item.id !== editing.id &&
        item.date === editing.date &&
        item.shiftModelId === editing.shiftModelId &&
        item.workerId === editing.workerId,
    )
    if (duplicate) {
      notify.error('העובד כבר משובץ במשבצת הזו')
      return
    }
    const sameDayOtherShift = assignments.some(
      (item) =>
        item.id !== editing.id &&
        item.date === editing.date &&
        item.workerId === editing.workerId,
    )
    if (sameDayOtherShift) {
      notify.error('העובד כבר משובץ במשמרת אחרת באותו יום')
      return
    }
    const picked = workersById.get(editing.workerId)
    const next = assignments.map((item) =>
      item.id === editing.id
        ? {
            ...item,
            workerId: editing.workerId,
            workerName: picked?.fullName || editing.workerId,
            certifications: picked?.certifications || [],
            date: editing.date,
            shiftModelId: editing.shiftModelId,
            overrideStartTime: editing.overrideStartTime?.trim() || undefined,
            overrideEndTime: editing.overrideEndTime?.trim() || undefined,
            source: 'manual' as const,
            id: `${editing.date}:${editing.shiftModelId}:${editing.workerId}`,
          }
        : item,
    )
    setEditing(null)
    await persist(next, 'השיבוץ עודכן')
  }

  const startAdd = (date: string, shiftModelId: string) => {
    if (readOnly) return
    const slotLocked = assignments.some(
      (item) =>
        item.date === date &&
        item.shiftModelId === shiftModelId &&
        item.locked,
    )
    if (slotLocked) {
      notify.error('המשמרת נעולה — שחררו נעילה לפני הוספה')
      return
    }
    setEditing(null)
    setAdding({ date, shiftModelId })
    const assignedToday = new Set(
      assignments.filter((a) => a.date === date).map((a) => a.workerId),
    )
    const firstFree = activeWorkers.find((w) => !assignedToday.has(w.id))
    setAddWorkerId(firstFree?.id || activeWorkers[0]?.id || '')
  }

  const saveAdd = async () => {
    if (!adding || !addWorkerId) {
      notify.error('נא לבחור עובד')
      return
    }
    const duplicate = assignments.some(
      (item) =>
        item.date === adding.date &&
        item.shiftModelId === adding.shiftModelId &&
        item.workerId === addWorkerId,
    )
    if (duplicate) {
      notify.error('העובד כבר משובץ במשבצת הזו')
      return
    }
    const sameDayOtherShift = assignments.some(
      (item) => item.date === adding.date && item.workerId === addWorkerId,
    )
    if (sameDayOtherShift) {
      notify.error('העובד כבר משובץ במשמרת אחרת באותו יום')
      return
    }
    const picked =
      workersById.get(addWorkerId) ||
      borrowedWorkers.find((w) => w.id === addWorkerId)
    const slotLocked = assignments.some(
      (item) =>
        item.date === adding.date &&
        item.shiftModelId === adding.shiftModelId &&
        item.locked,
    )
    const row: RosterAssignment = {
      id: `${adding.date}:${adding.shiftModelId}:${addWorkerId}`,
      periodId,
      date: adding.date,
      shiftModelId: adding.shiftModelId,
      workerId: addWorkerId,
      workerName: picked?.fullName || addWorkerId,
      certifications: picked?.certifications || [],
      source: 'manual',
      locked: slotLocked,
    }
    setAdding(null)
    await persist([...assignments, row], 'שיבוץ נוסף')
  }

  if (!period) {
    return (
      <SectionCard title="לוח סידור">
        <EmptyState title="טוען תקופה…" text="או שהתקופה לא נמצאה." />
      </SectionCard>
    )
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title={period.name}
        subtitle={`${rosterDepartmentLabel(period.department)} · ${period.fromDate} – ${period.toDate} · ${period.status}`}
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy || readOnly || period.status === 'published'}
            onClick={() => void generate()}
          >
            הרץ אלגוריתם
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-ghost"
            disabled={busy || readOnly || period.status === 'published'}
            onClick={() => void publish()}
          >
            פרסום
          </button>
          {period.status !== 'published' &&
          period.status !== 'archived' ? (
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={busy}
              onClick={() => void deleteUnlockedPeriod()}
            >
              מחיקת סידור
            </button>
          ) : null}
          <button
            type="button"
            className="ui-btn ui-btn-ghost gap-1"
            disabled={busy}
            onClick={() => void exportCsv()}
          >
            <Download className="size-4" aria-hidden />
            ייצוא CSV
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-ghost gap-1 print:hidden"
            disabled={busy}
            onClick={() => window.print()}
          >
            <Printer className="size-4" aria-hidden />
            הדפסה / PDF לתלייה
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-ghost gap-1"
            disabled={busy}
            onClick={() => {
              setShowVersions((v) => !v)
              void reloadVersions()
            }}
          >
            <History className="size-4" aria-hidden />
            גרסאות
          </button>
          <Link to="/roster/periods" className="ui-btn ui-btn-ghost">
            כל התקופות
          </Link>
          <Link to="/roster/history" className="ui-btn ui-btn-ghost">
            היסטוריה
          </Link>
          <Link to="/roster/settings" className="ui-btn ui-btn-ghost">
            הגדרות
          </Link>
        </div>
        {report ? (
          <p className="mt-3 text-sm text-ink-soft">
            כיסוי {report.coveragePct}% (
            {report.filled}/
            {report.target != null ? report.target : report.required}
            {report.target != null && report.target !== report.required
              ? ` · מינ׳ ${report.required}`
              : ''}
            )
            {report.warnings.length
              ? ` · ${report.warnings.length} אזהרות`
              : ''}
          </p>
        ) : null}
        <p className="mt-2 text-[12px] text-ink-soft print:hidden">
          האלגוריתם שואף ליעד המקסימלי (יעד מועדף). אפשר לגרור עובדים מהרשימה
          או בין משבצות. נעילה חלה על כל המשמרת ביום.
        </p>
      </SectionCard>

      {showVersions ? (
        <SectionCard title="גרסאות טיוטה" subtitle="שחזור שיבוצים מנקודת זמן קודמת">
          {versions.length === 0 ? (
            <p className="text-sm text-ink-soft">אין גרסאות שמורות עדיין.</p>
          ) : (
            <ul className="space-y-2">
              {versions.map((v) => (
                <li
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/60 px-3 py-2 text-sm"
                >
                  <div>
                    <div className="font-medium text-ink">
                      {v.reason === 'generate'
                        ? 'אלגוריתם'
                        : v.reason === 'publish'
                          ? 'פרסום'
                          : v.reason === 'restore'
                            ? 'שחזור'
                            : 'עריכה ידנית'}
                      {' · '}
                      {v.assignmentCount} שיבוצים
                    </div>
                    <div className="text-[12px] text-ink-soft">
                      {v.createdAt.replace('T', ' ').slice(0, 19)}
                      {v.createdBy ? ` · ${v.createdBy}` : ''}
                      {v.note ? ` · ${v.note}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ui-btn ui-btn-ghost"
                    disabled={busy || readOnly}
                    onClick={() => void restoreVersion(v.id)}
                  >
                    שחזור
                  </button>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      ) : null}

      {!readOnly ? (
        <SectionCard
          title="מאגר עובדים לגרירה"
          subtitle="גררו עובד למשבצת בלוח"
        >
          <div className="flex flex-wrap gap-2">
            {activeWorkers.map((w) => (
              <button
                key={w.id}
                type="button"
                draggable
                className="cursor-grab rounded-lg border border-line/70 bg-surface px-2.5 py-1.5 text-[12px] font-medium text-ink active:cursor-grabbing"
                onDragStart={() =>
                  setDragPayload({ kind: 'pool', workerId: w.id })
                }
                onDragEnd={() => setDragPayload(null)}
              >
                {w.fullName}
              </button>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {editing ? (
        <SectionCard title="עריכת שיבוץ">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto] lg:items-end">
            <div>
              <FieldLabel htmlFor="edit-worker">עובד</FieldLabel>
              <select
                id="edit-worker"
                className="ui-field"
                value={editing.workerId}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, workerId: e.target.value } : prev,
                  )
                }
              >
                {activeWorkers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="edit-date">תאריך</FieldLabel>
              <select
                id="edit-date"
                className="ui-field"
                value={editing.date}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, date: e.target.value } : prev,
                  )
                }
              >
                {dates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="edit-shift">משמרת</FieldLabel>
              <select
                id="edit-shift"
                className="ui-field"
                value={editing.shiftModelId}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, shiftModelId: e.target.value } : prev,
                  )
                }
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FieldLabel htmlFor="edit-override-start">התחלה מותאמת</FieldLabel>
              <input
                id="edit-override-start"
                type="time"
                className="ui-field w-28"
                value={editing.overrideStartTime ?? ''}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, overrideStartTime: e.target.value } : prev,
                  )
                }
              />
            </div>
            <div>
              <FieldLabel htmlFor="edit-override-end">סיום / הארכה</FieldLabel>
              <input
                id="edit-override-end"
                type="time"
                className="ui-field w-28"
                value={editing.overrideEndTime ?? ''}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, overrideEndTime: e.target.value } : prev,
                  )
                }
              />
            </div>
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={busy}
              onClick={() => void saveEdit()}
            >
              שמירה
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-ghost gap-1"
              disabled={busy}
              onClick={() => setEditing(null)}
            >
              <X className="size-4" aria-hidden />
              ביטול
            </button>
          </div>
        </SectionCard>
      ) : null}

      {adding ? (
        <SectionCard
          title={`הוספת שיבוץ · ${adding.date} · ${
            models.find((m) => m.id === adding.shiftModelId)?.name ||
            adding.shiftModelId
          }`}
        >
          <div className="mb-3">
            <label className="inline-flex items-center gap-2 text-xs text-ink-soft">
              <input
                type="checkbox"
                checked={borrowMode}
                onChange={(e) => {
                  const next = e.target.checked
                  setBorrowMode(next)
                  if (next && borrowedWorkers.length === 0) {
                    void fetchRosterPoolWorkersRemote(undefined)
                      .then((res) => setBorrowedWorkers(res.items || []))
                      .catch(() => undefined)
                  }
                }}
              />
              <span>השאלה זמנית ממחלקה אחרת (הצג עובדים מכל המחלקות)</span>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <div>
              <FieldLabel htmlFor="add-worker">עובד</FieldLabel>
              <select
                id="add-worker"
                className="ui-field"
                value={addWorkerId}
                onChange={(e) => setAddWorkerId(e.target.value)}
              >
                {(borrowMode && borrowedWorkers.length > 0
                  ? borrowedWorkers
                  : activeWorkers
                ).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName}
                    {borrowMode && w.department && w.department !== period?.department
                      ? ` (השאלה מ־${rosterDepartmentLabel(w.department)})`
                      : ''}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={busy || !addWorkerId}
              onClick={() => void saveAdd()}
            >
              הוספה
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={busy}
              onClick={() => setAdding(null)}
            >
              ביטול
            </button>
          </div>
        </SectionCard>
      ) : null}

      <div className="hidden print:block mb-4 border-b border-line pb-2 text-right">
        <h1 className="text-xl font-bold">
          סידור עבודה — {period?.department ? rosterDepartmentLabel(period.department) : ''}
        </h1>
        <p className="text-sm text-ink-soft">
          תקופה: {period?.fromDate} עד {period?.toDate}
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line/70 bg-card print:border-0">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-line/80 bg-surface/60 text-right">
              <th className="px-3 py-2.5 font-semibold">תאריך ועומס</th>
              {models.map((model) => (
                <th key={model.id} className="px-3 py-2.5 font-semibold">
                  {model.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dates.map((date) => {
              let dayAssigned = 0
              for (const m of models) {
                dayAssigned += (bySlot.get(`${date}::${m.id}`) || []).length
              }
              const dayMissing = (report?.warnings || [])
                .filter((u) => u.date === date && (u.missing || 0) > 0)
                .reduce((sum, u) => sum + (u.missing || 0), 0)
              const heatClass =
                dayMissing > 0
                  ? 'bg-hard/10 text-hard'
                  : dayAssigned === 0
                    ? 'bg-warn/15 text-ink'
                    : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
              const heatLabel =
                dayMissing > 0
                  ? `חסר (${dayMissing} חסרים)`
                  : dayAssigned === 0
                    ? 'ללא שיבוצים'
                    : `מלא (${dayAssigned})`
              return (
              <tr
                key={date}
                className="border-b border-line/70 align-top [&+&]:border-t-[color-mix(in_srgb,var(--color-line)_85%,var(--color-ink-soft))]"
              >
                <td className={`whitespace-nowrap px-3 py-3 ${heatClass || 'text-ink-soft'}`}>
                  <div>
                    <Ltr>{date}</Ltr>
                  </div>
                  {heatLabel ? (
                    <div className="mt-1 text-[11px] font-medium print:hidden">
                      {heatLabel}
                    </div>
                  ) : null}
                </td>
                {models.map((model) => {
                  const rows = bySlot.get(`${date}::${model.id}`) || []
                  const slotLocked =
                    rows.length > 0 && rows.every((row) => row.locked)
                  return (
                    <td
                      key={model.id}
                      className={`min-w-[12rem] p-2.5 ${
                        slotLocked
                          ? 'rounded-lg bg-[color-mix(in_srgb,var(--color-brand)_5%,transparent)]'
                          : ''
                      } ${dragPayload && !slotLocked && !readOnly ? 'outline outline-1 outline-dashed outline-brand/30' : ''}`}
                      onDragOver={(e) => {
                        if (readOnly || slotLocked) return
                        e.preventDefault()
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (!dragPayload || readOnly || slotLocked) return
                        const payload = dragPayload
                        setDragPayload(null)
                        void placeWorkerOnSlot(
                          payload.workerId,
                          date,
                          model.id,
                          payload.kind === 'assignment'
                            ? payload.assignmentId
                            : undefined,
                        )
                      }}
                    >
                      {!readOnly && rows.length > 0 ? (
                        <div className="mb-1.5 flex items-center justify-between gap-1 print:hidden">
                          <span className="text-[10px] font-semibold text-ink-soft">
                            {slotLocked ? 'משמרת נעולה' : 'משמרת'}
                          </span>
                          <button
                            type="button"
                            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] text-ink-soft hover:bg-card hover:text-ink"
                            title={
                              slotLocked
                                ? 'שחרור נעילת משמרת'
                                : 'נעילת כל המשמרת'
                            }
                            aria-label={
                              slotLocked
                                ? 'שחרור נעילת משמרת'
                                : 'נעילת כל המשמרת'
                            }
                            disabled={busy}
                            onClick={() =>
                              void toggleSlotLock(date, model.id)
                            }
                          >
                            {slotLocked ? (
                              <LockOpen className="size-3" aria-hidden />
                            ) : (
                              <Lock className="size-3" aria-hidden />
                            )}
                          </button>
                        </div>
                      ) : null}
                      <ul className="flex flex-col gap-1.5">
                        {rows.map((row) => {
                          const worker = resolveWorker(row)
                          const chipLocked = Boolean(slotLocked || row.locked)
                          return (
                            <li key={row.id} className="min-w-0 list-none">
                              <AssignmentChip
                                displayName={worker.fullName}
                                unresolved={worker.unresolved}
                                debugId={worker.rawId}
                                hoursBadge={
                                  row.overrideStartTime && row.overrideEndTime
                                    ? `מיוחדת · ${row.overrideStartTime}–${row.overrideEndTime}`
                                    : row.overrideEndTime
                                      ? `מיוחדת · עד ${row.overrideEndTime}`
                                      : row.overrideStartTime
                                        ? `מיוחדת · מ-${row.overrideStartTime}`
                                        : model.id === 'morning' ||
                                            model.id === 'afternoon' ||
                                            model.id === 'night'
                                          ? `רגילה · ${model.name}`
                                          : `מיוחדת · ${model.name}`
                                }
                                locked={chipLocked}
                                disabled={readOnly || busy}
                                draggable={
                                  !readOnly && !slotLocked && !row.locked
                                }
                                onDragStart={() => {
                                  if (readOnly || slotLocked || row.locked)
                                    return
                                  setDragPayload({
                                    kind: 'assignment',
                                    assignmentId: row.id,
                                    workerId: row.workerId,
                                  })
                                }}
                                onDragEnd={() => setDragPayload(null)}
                                onEdit={() => startEdit(row)}
                                onToggleLock={() =>
                                  void toggleAssignmentLock(row)
                                }
                                onDelete={() => void removeAssignment(row)}
                              />
                            </li>
                          )
                        })}
                      </ul>
                      {!readOnly && !slotLocked ? (
                        <div className="print:hidden">
                          <EmptyAddSlot
                            disabled={busy}
                            onClick={() => startAdd(date, model.id)}
                          />
                        </div>
                      ) : rows.length === 0 ? (
                        <span className="text-[12px] text-ink-soft">—</span>
                      ) : null}
                    </td>
                  )
                })}
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
