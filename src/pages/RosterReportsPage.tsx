import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CalendarOff,
  Clock,
  FileBarChart2,
  UserX,
} from 'lucide-react'
import {
  fetchRosterAvailabilityHistoryRemote,
  fetchRosterCancellationsReportRemote,
  type AvailabilityHistoryRow,
  type CancellationsReportResponse,
} from '../api'
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  PageHeader,
  SegmentedControl,
  SkeletonList,
  StatTile,
} from '../components/DesignSystem'
import { FieldLabel, Ltr, SectionCard } from '../components/ui'
import { rosterDepartmentLabel } from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

function isoDaysAgo(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return d.toISOString().slice(0, 10)
}

function isoMonthStart(): string {
  const d = new Date()
  d.setDate(1)
  return d.toISOString().slice(0, 10)
}

export function RosterReportsPage() {
  const [tab, setTab] = useState<'cancellations' | 'availability'>('cancellations')
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [fromDate, setFromDate] = useState(isoMonthStart)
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

  const applyPreset = (preset: '7d' | '30d' | 'month') => {
    const today = new Date().toISOString().slice(0, 10)
    setToDate(today)
    if (preset === '7d') setFromDate(isoDaysAgo(7))
    else if (preset === '30d') setFromDate(isoDaysAgo(30))
    else setFromDate(isoMonthStart())
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="דוחות וניתוח סידור"
        description="מעקב היעדרויות, ביטולים, איחורים והיסטוריית חסימות לפי עובד"
        actions={
          <SegmentedControl
            ariaLabel="בחירת דוח"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'cancellations', label: 'היעדרויות וביטולים' },
              { value: 'availability', label: 'היסטוריית אילוצים' },
            ]}
          />
        }
      />

      {tab === 'cancellations' ? (
        <>
          <SectionCard
            title="סינון טווח תאריכים"
            subtitle="מבוסס על דיווחי הנוכחות של כל המחלקות"
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  className="ui-btn ui-btn-sm ui-btn-secondary"
                  onClick={() => applyPreset('7d')}
                >
                  7 ימים
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn-sm ui-btn-secondary"
                  onClick={() => applyPreset('30d')}
                >
                  30 ימים
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn-sm ui-btn-secondary"
                  onClick={() => applyPreset('month')}
                >
                  החודש
                </button>
              </div>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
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
          </SectionCard>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label="סה״כ חריגים"
              value={report?.total ?? 0}
              icon={FileBarChart2}
              tone="brand"
            />
            <StatTile
              label="היעדרויות"
              value={report?.totalAbsent ?? 0}
              icon={UserX}
              tone="hard"
            />
            <StatTile
              label="ביטולים"
              value={report?.totalCancelled ?? 0}
              icon={CalendarOff}
              tone="hard"
            />
            <StatTile
              label="איחורים"
              value={report?.totalLate ?? 0}
              icon={Clock}
              tone="warn"
            />
          </div>

          {loading ? (
            <SectionCard title="טוען נתוני דוח…">
              <SkeletonList rows={3} />
            </SectionCard>
          ) : !report || report.total === 0 ? (
            <SectionCard title="פירוט חריגים">
              <CompactEmpty
                icon={AlertTriangle}
                title="אין היעדרויות או ביטולים בטווח זה"
                hint="ברגע שמנהלים יסמנו נעדרים, ביטולים או איחורים בדף הנוכחות, הפילוח יופיע כאן."
              />
            </SectionCard>
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              <SectionCard title="פילוח לפי משמרת">
                <div className="-mx-4 overflow-x-auto sm:-mx-6">
                  <table className="ui-table w-full border-collapse text-sm">
                    <thead>
                      <tr>
                        <th className="ps-4 sm:ps-6">משמרת</th>
                        <th>נעדרים</th>
                        <th>ביטולים</th>
                        <th>איחורים</th>
                        <th className="pe-4 text-end sm:pe-6">סה״כ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.byShift.map((s) => (
                        <tr key={s.shiftModelId}>
                          <td className="ps-4 font-semibold text-ink sm:ps-6">
                            {s.shiftModelId}
                          </td>
                          <td><Ltr>{s.absent}</Ltr></td>
                          <td><Ltr>{s.cancelled}</Ltr></td>
                          <td><Ltr>{s.late}</Ltr></td>
                          <td className="pe-4 text-end font-bold text-ink sm:pe-6">
                            <Ltr>{s.total}</Ltr>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>

              <SectionCard title="פילוח לפי יום בשבוע">
                <div className="-mx-4 overflow-x-auto sm:-mx-6">
                  <table className="ui-table w-full border-collapse text-sm">
                    <thead>
                      <tr>
                        <th className="ps-4 sm:ps-6">יום</th>
                        <th>נעדרים</th>
                        <th>ביטולים</th>
                        <th>איחורים</th>
                        <th className="pe-4 text-end sm:pe-6">סה״כ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.byWeekday.map((d) => (
                        <tr key={d.weekday}>
                          <td className="ps-4 font-semibold text-ink sm:ps-6">
                            יום {d.label}
                          </td>
                          <td><Ltr>{d.absent}</Ltr></td>
                          <td><Ltr>{d.cancelled}</Ltr></td>
                          <td><Ltr>{d.late}</Ltr></td>
                          <td className="pe-4 text-end font-bold text-ink sm:pe-6">
                            <Ltr>{d.total}</Ltr>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>
            </div>
          )}
        </>
      ) : (
        <SectionCard
          title="היסטוריית אילוצים לפי עובד"
          subtitle="סיכום חודשי של חסימות משמרת, שבתות ולילות"
          actions={
            <div className="w-44">
              <input
                id="av-month"
                type="month"
                aria-label="בחירת חודש"
                className="ui-field"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </div>
          }
        >
          {loading ? (
            <SkeletonList rows={4} />
          ) : availRows.length === 0 ? (
            <CompactEmpty
              icon={CalendarOff}
              title="אין חסימות בחודש זה"
              hint="חסימות ואילוצים של עובדים יופיעו כאן בסיכום חודשי."
            />
          ) : (
            <div className="-mx-4 overflow-x-auto sm:-mx-6">
              <table className="ui-table w-full min-w-[540px] border-collapse text-sm">
                <thead>
                  <tr>
                    <th className="ps-4 sm:ps-6">עובד</th>
                    <th>מחלקה</th>
                    <th>סה״כ חסימות</th>
                    <th>שישי / שבת</th>
                    <th className="pe-4 sm:pe-6">לילות</th>
                  </tr>
                </thead>
                <tbody>
                  {availRows.map((row) => (
                    <tr key={row.workerId}>
                      <td className="ps-4 sm:ps-6">
                        <div className="flex items-center gap-2.5">
                          <AvatarInitials name={row.fullName} size="sm" />
                          <span className="font-semibold text-ink">
                            {row.fullName}
                          </span>
                        </div>
                      </td>
                      <td>
                        <Badge tone="neutral">
                          {rosterDepartmentLabel(row.department)}
                        </Badge>
                      </td>
                      <td className="font-bold text-ink">
                        <Ltr>{row.totalBlocks}</Ltr>
                      </td>
                      <td>
                        <Ltr>{row.weekendBlocks}</Ltr>
                      </td>
                      <td className="pe-4 sm:pe-6">
                        <Ltr>{row.nightBlocks}</Ltr>
                      </td>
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
