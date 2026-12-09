import { useEffect, useState } from 'react'
import {
  fetchRosterAvailabilityHistoryRemote,
  fetchRosterCancellationsReportRemote,
  type AvailabilityHistoryRow,
  type CancellationsReportResponse,
} from '../api'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { rosterDepartmentLabel } from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

export function RosterReportsPage() {
  const [tab, setTab] = useState<'cancellations' | 'availability'>('cancellations')
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return d.toISOString().slice(0, 10)
  })
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [report, setReport] = useState<CancellationsReportResponse | null>(null)
  const [availRows, setAvailRows] = useState<AvailabilityHistoryRow[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        if (tab === 'cancellations') {
          const res = await fetchRosterCancellationsReportRemote({ fromDate, toDate })
          if (!cancelled) setReport(res)
        } else {
          const res = await fetchRosterAvailabilityHistoryRemote(month)
          if (!cancelled) setAvailRows(res.items)
        }
      } catch (e) {
        if (!cancelled) {
          notify.error(e instanceof Error ? e.message : 'טעינת הדוח נכשלה')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [tab, month, fromDate, toDate])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`ui-btn ${tab === 'cancellations' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
          onClick={() => setTab('cancellations')}
        >
          דוח היעדרויות וביטולים
        </button>
        <button
          type="button"
          className={`ui-btn ${tab === 'availability' ? 'ui-btn-primary' : 'ui-btn-ghost'}`}
          onClick={() => setTab('availability')}
        >
          היסטוריית אילוצים לפי עובד
        </button>
      </div>

      {tab === 'cancellations' ? (
        <>
          <SectionCard
            title="דוח היעדרויות וביטולים"
            subtitle="ניתוח היעדרויות, ביטולים ואיחורים לפי משמרת ויום בשבוע (מתוך דיווחי הנוכחות)"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="rep-from">מתאריך</FieldLabel>
                <input
                  id="rep-from"
                  type="date"
                  className="ui-field"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="rep-to">עד תאריך</FieldLabel>
                <input
                  id="rep-to"
                  type="date"
                  className="ui-field"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>
            </div>

            {report ? (
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full border border-line bg-surface px-3 py-1 font-medium text-ink">
                  סה״כ חריגים: {report.total}
                </span>
                <span className="rounded-full border border-hard/40 bg-hard/15 px-3 py-1 font-medium text-hard">
                  היעדרויות: {report.totalAbsent}
                </span>
                <span className="rounded-full border border-hard/40 bg-hard/15 px-3 py-1 font-medium text-hard">
                  ביטולים: {report.totalCancelled}
                </span>
                <span className="rounded-full border border-warn/40 bg-warn/15 px-3 py-1 font-medium text-ink">
                  איחורים: {report.totalLate}
                </span>
              </div>
            ) : null}
          </SectionCard>

          {loading ? (
            <SectionCard title="טוען…">
              <p className="text-sm text-ink-soft">מחשב נתונים…</p>
            </SectionCard>
          ) : !report || report.total === 0 ? (
            <SectionCard title="אין נתונים בטווח">
              <EmptyState
                title="אין היעדרויות או ביטולים בטווח זה"
                text="ברגע שמנהלים יסמנו נעדרים/ביטולים בדף «נוכחות», הניתוח יופיע כאן."
              />
            </SectionCard>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <SectionCard title="לפי משמרת">
                <table className="w-full text-start text-sm">
                  <thead>
                    <tr className="border-b border-line/70 text-xs text-ink-soft">
                      <th className="px-2 py-2 text-start">משמרת</th>
                      <th className="px-2 py-2 text-start">נעדרים</th>
                      <th className="px-2 py-2 text-start">ביטולים</th>
                      <th className="px-2 py-2 text-start">איחורים</th>
                      <th className="px-2 py-2 text-start">סה״כ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/50">
                    {report.byShift.map((s) => (
                      <tr key={s.shiftModelId}>
                        <td className="px-2 py-2 font-medium text-ink">{s.shiftModelId}</td>
                        <td className="px-2 py-2">{s.absent}</td>
                        <td className="px-2 py-2">{s.cancelled}</td>
                        <td className="px-2 py-2">{s.late}</td>
                        <td className="px-2 py-2 font-semibold">{s.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </SectionCard>

              <SectionCard title="לפי יום בשבוע">
                <table className="w-full text-start text-sm">
                  <thead>
                    <tr className="border-b border-line/70 text-xs text-ink-soft">
                      <th className="px-2 py-2 text-start">יום</th>
                      <th className="px-2 py-2 text-start">נעדרים</th>
                      <th className="px-2 py-2 text-start">ביטולים</th>
                      <th className="px-2 py-2 text-start">איחורים</th>
                      <th className="px-2 py-2 text-start">סה״כ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/50">
                    {report.byWeekday.map((d) => (
                      <tr key={d.weekday}>
                        <td className="px-2 py-2 font-medium text-ink">יום {d.label}</td>
                        <td className="px-2 py-2">{d.absent}</td>
                        <td className="px-2 py-2">{d.cancelled}</td>
                        <td className="px-2 py-2">{d.late}</td>
                        <td className="px-2 py-2 font-semibold">{d.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </SectionCard>
            </div>
          )}
        </>
      ) : (
        <SectionCard
          title="היסטוריית אילוצים לפי עובד"
          subtitle="מעקב חודשי כמה פעמים כל עובד חסם משמרות, שבתות ולילות"
        >
          <div className="mb-4 max-w-xs">
            <FieldLabel htmlFor="av-month">חודש</FieldLabel>
            <input
              id="av-month"
              type="month"
              className="ui-field"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>

          {loading ? (
            <p className="text-sm text-ink-soft">טוען…</p>
          ) : availRows.length === 0 ? (
            <EmptyState
              title="אין חסימות בחודש זה"
              text="חסימות ואילוצים של עובדים יופיעו כאן בסיכום חודשי."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-xs text-ink-soft">
                    <th className="px-3 py-2 text-start">עובד</th>
                    <th className="px-3 py-2 text-start">מחלקה</th>
                    <th className="px-3 py-2 text-start">סה״כ חסימות</th>
                    <th className="px-3 py-2 text-start">חסימות שישי/שבת</th>
                    <th className="px-3 py-2 text-start">חסימות לילה</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/50">
                  {availRows.map((row) => (
                    <tr key={row.workerId}>
                      <td className="px-3 py-2 font-medium text-ink">{row.fullName}</td>
                      <td className="px-3 py-2 text-ink-soft">
                        {rosterDepartmentLabel(row.department)}
                      </td>
                      <td className="px-3 py-2 font-semibold text-ink">{row.totalBlocks}</td>
                      <td className="px-3 py-2">{row.weekendBlocks}</td>
                      <td className="px-3 py-2">{row.nightBlocks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </div>
  )
}
