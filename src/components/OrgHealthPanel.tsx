import { useMemo } from 'react'
import type { AuditLogEntry } from '../api'
import { formatLoadOneDecimal } from '../lib/analytics'
import {
  assignmentHealth,
  busiestHardWeekday,
  hardLoadByWeekday,
  laneUtilization,
  monthlyLoadTrend,
} from '../lib/orgHealth'
import { boardStabilitySummary } from '../lib/boardStability'
import { managerMetrics } from '../lib/managerMetrics'
import type { Lane, ShiftSchedule } from '../types'
import { Ltr, SectionCard } from './ui'

const SLICES = [
  { key: 'kept', label: 'נשאר כמו שהמחשב סידר', bar: 'bg-ok', dot: 'bg-ok' },
  { key: 'hard', label: 'תיקון עמדה קשה', bar: 'bg-hard', dot: 'bg-hard' },
  { key: 'return', label: 'חזרה לעמדה', bar: 'bg-accent', dot: 'bg-accent' },
  { key: 'handoff', label: 'החלפת צהריים', bar: 'bg-mid', dot: 'bg-mid' },
  { key: 'other', label: 'תיקון אחר', bar: 'bg-ink-soft', dot: 'bg-ink-soft' },
] as const

const MONTH_NAMES = [
  'ינואר',
  'פברואר',
  'מרץ',
  'אפריל',
  'מאי',
  'יוני',
  'יולי',
  'אוגוסט',
  'ספטמבר',
  'אוקטובר',
  'נובמבר',
  'דצמבר',
]

function monthLabel(month: string): string {
  const [year, m] = month.split('-')
  const name = MONTH_NAMES[Number(m) - 1]
  return name ? `${name} ${year?.slice(2) ?? ''}`.trim() : month
}

function AssignmentHealthBar({
  logs,
  fromDate,
  toDate,
}: {
  logs: AuditLogEntry[]
  fromDate?: string
  toDate?: string
}) {
  const health = assignmentHealth(logs, fromDate, toDate)
  const values = SLICES.map((slice) => health[slice.key])
  const share = (value: number) =>
    health.total > 0 ? Math.round((value / health.total) * 100) : 0
  const keptShare = health.total > 0 ? share(health.kept) : null
  const summary =
    keptShare == null
      ? 'אין עדיין שיבוצים ביומן בטווח הזה.'
      : keptShare >= 70
        ? `${keptShare}% מהפעולות נשארו כמו שהמחשב סידר.`
        : `${keptShare}% נשארו כמו שהמחשב סידר. השאר תוקנו ביד.`

  return (
    <div>
      <h3 className="text-[15px] font-extrabold text-ink">בריאות שיבוץ</h3>
      <p className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">{summary}</p>
      <div
        dir="ltr"
        className="mt-3 flex h-4 overflow-hidden rounded-full bg-surface ring-1 ring-line/70"
        role="img"
        aria-label={SLICES.map(
          (slice, index) => `${slice.label} ${values[index]} (${share(values[index] ?? 0)}%)`,
        ).join(', ')}
      >
        {SLICES.map((slice, index) => {
          const width = health.total > 0 ? ((values[index] ?? 0) / health.total) * 100 : 0
          if (width <= 0) return null
          return (
            <div
              key={slice.key}
              className={slice.bar}
              style={{ width: `${width}%` }}
              title={`${slice.label}: ${values[index]}`}
            />
          )
        })}
      </div>
      <ul className="mt-2">
        {SLICES.map((slice, index) => (
          <li
            key={slice.key}
            className="flex items-center justify-between gap-3 py-1 text-[13px]"
          >
            <span className="flex items-center gap-2 text-ink">
              <span className={`size-2.5 shrink-0 rounded-full ${slice.dot}`} />
              {slice.label}
            </span>
            <Ltr className="font-semibold tabular-nums text-ink">
              {`${values[index]} · ${share(values[index] ?? 0)}%`}
            </Ltr>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function OrgHealthPanel({
  history,
  lanes,
  logs,
  fromDate,
  toDate,
}: {
  history: ShiftSchedule[]
  lanes: Lane[]
  logs: AuditLogEntry[]
  fromDate?: string
  toDate?: string
}) {
  const weekdays = useMemo(
    () => hardLoadByWeekday(history, lanes, fromDate, toDate),
    [history, lanes, fromDate, toDate],
  )
  const busiest = busiestHardWeekday(weekdays)
  const lanesUsed = useMemo(
    () => laneUtilization(history, lanes, fromDate, toDate).slice(0, 8),
    [history, lanes, fromDate, toDate],
  )
  const months = useMemo(() => monthlyLoadTrend(history, lanes).slice(-8), [history, lanes])
  const managers = useMemo(
    () => managerMetrics(logs, fromDate, toDate),
    [logs, fromDate, toDate],
  )
  const stability = useMemo(
    () => boardStabilitySummary(history, fromDate, toDate),
    [history, fromDate, toDate],
  )
  const maxHard = Math.max(...weekdays.map((row) => row.hard), 1)
  // Utilization bars scale to at least 200% so the 100% standard line
  // always sits at a readable position.
  const utilScale = Math.max(2, ...lanesUsed.map((row) => row.rate))
  const maxMonth = Math.max(...months.map((row) => Math.abs(row.load)), 1)
  const currentMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`

  return (
    <>
      <SectionCard
        title="בריאות הארגון"
        subtitle="ניצולת הנתיבים, העומס לפי יום, ומגמת החודשים. לפי הטווח שבחרתם."
        className="!rounded-[22px] shadow-[0_8px_24px_rgb(15_42_107/0.08)]"
      >
        <AssignmentHealthBar logs={logs} fromDate={fromDate} toDate={toDate} />
        {managers.length > 0 ? (
          <div className="mt-5 border-t border-line/70 pt-4">
            <h3 className="text-[15px] font-extrabold text-ink">השוואת מנהלים</h3>
            <p className="mt-0.5 text-[13px] text-ink-soft">
              שיבוצים אוטומטיים מול שינויים ידניים ביומן, לפי מנהל שביצע. אחוז
              גבוה אומר שהמנהל דורס הרבה את הצעת המערכת.
            </p>
            <ul className="mt-3 space-y-2">
              {managers.map((row) => (
                <li
                  key={row.managerId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-surface/70 px-4 py-3 ring-1 ring-line/70"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">{row.managerName}</p>
                    <p className="text-[12px] text-ink-soft">
                      <Ltr>{String(row.autoCount)}</Ltr> אוטומטיים ·{' '}
                      <Ltr>{String(row.manualCount)}</Ltr> ידניים
                      {row.avgAutoDurationMs != null ? (
                        <>
                          {' · זמן ממוצע לשיבוץ '}
                          <Ltr>{`${(row.avgAutoDurationMs / 1000).toFixed(1)}ש׳`}</Ltr>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="text-end">
                    <p className="font-display text-2xl font-extrabold tabular-nums text-warn">
                      <Ltr>
                        {row.overrideRate == null
                          ? '—'
                          : `${Math.round(row.overrideRate * 100)}%`}
                      </Ltr>
                    </p>
                    <p className="text-[11px] text-ink-soft">דריסות</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {stability.shifts > 0 ? (
          <div className="mt-5 border-t border-line/70 pt-4">
            <h3 className="text-[15px] font-extrabold text-ink">יציבות לוח</h3>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">
              כמה עורכים את הלוח אחרי שמירה. ממוצע עריכות למשמרת:{' '}
              <Ltr className="font-semibold text-ink">{String(stability.avgEditCount)}</Ltr>
              .{' '}
              <Ltr className="font-semibold text-ink">{stability.highStabilityShare}%</Ltr>{' '}
              מהמשמרות עם יציבות גבוהה (עד עריכה אחת).
            </p>
            {stability.distribution.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-2 text-[12px] text-ink-soft">
                {stability.distribution.map((row) => (
                  <li
                    key={row.label}
                    className="rounded-full bg-surface px-2.5 py-1 ring-1 ring-line/70"
                  >
                    {row.label}: <Ltr className="font-semibold text-ink">{String(row.count)}</Ltr>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="ימי־משמרת משוקללים בנתיבים קשים לפי יום בשבוע"
          subtitle="סך שיבוצי הנתיב הקשה באותו יום בטווח. גבוה = יום קשה יותר לצוות."
          className="!rounded-[22px] shadow-[0_8px_24px_rgb(15_42_107/0.08)]"
        >
          <ul>
            {weekdays.map((row) => {
              const isBusiest = row.weekday === busiest?.weekday && row.hard > 0
              return (
                <li
                  key={row.weekday}
                  className="grid grid-cols-[4rem_1fr_2.5rem] items-center gap-2.5 py-1.5 text-[13px]"
                >
                  <span className={isBusiest ? 'font-extrabold text-ink' : 'text-ink-soft'}>
                    {row.label}
                  </span>
                  <div
                    dir="ltr"
                    className="h-2.5 overflow-hidden rounded-full bg-surface ring-1 ring-line/70"
                    role="img"
                    aria-label={`${row.label}: ${formatLoadOneDecimal(row.hard)} שיבוצי נתיב קשה`}
                  >
                    <div
                      className={`h-full rounded-full ${isBusiest ? 'bg-hard' : 'bg-hard/50'}`}
                      style={{ width: `${Math.min(100, (row.hard / maxHard) * 100)}%` }}
                    />
                  </div>
                  <Ltr
                    className={`text-end tabular-nums ${isBusiest ? 'font-extrabold text-hard' : 'font-semibold text-ink'}`}
                  >
                    {formatLoadOneDecimal(row.hard)}
                  </Ltr>
                </li>
              )
            })}
          </ul>
        </SectionCard>

        <SectionCard
          title="ניצולת נתיבים"
          subtitle="בודקים בפועל מול תקן הנתיב. הקו השחור הוא 100%: מעליו עומס יתר, מתחתיו חוסר."
          className="!rounded-[22px] shadow-[0_8px_24px_rgb(15_42_107/0.08)]"
        >
          {lanesUsed.length === 0 ? (
            <p className="text-[13px] text-ink-soft">אין שיבוצים בטווח.</p>
          ) : (
            <ul>
              {lanesUsed.map((row) => {
                const pct = Math.round(row.rate * 100)
                const tone =
                  row.rate >= 1.5
                    ? 'bg-hard'
                    : row.rate > 1
                      ? 'bg-warn'
                      : 'bg-brand'
                return (
                  <li
                    key={row.laneId}
                    className="grid grid-cols-[7rem_1fr_3rem] items-center gap-2.5 py-1.5 text-[13px]"
                  >
                    <span className="truncate text-ink">{row.name}</span>
                    <div
                      dir="ltr"
                      className="relative h-2.5 rounded-full bg-surface ring-1 ring-line/70"
                      role="img"
                      aria-label={`${row.name}: ניצולת ${pct}% מהתקן`}
                    >
                      <div
                        className={`h-full rounded-full ${tone}`}
                        style={{ width: `${Math.min(100, (row.rate / utilScale) * 100)}%` }}
                      />
                      <span
                        aria-hidden
                        className="absolute -top-0.5 h-3.5 w-0.5 rounded bg-ink"
                        style={{ left: `${(1 / utilScale) * 100}%` }}
                        title="תקן 100%"
                      />
                    </div>
                    <Ltr
                      className={`text-end font-semibold tabular-nums ${row.rate >= 1.5 ? 'text-hard' : 'text-ink'}`}
                    >
                      {pct}%
                    </Ltr>
                  </li>
                )
              })}
            </ul>
          )}

          <div className="mt-5 border-t border-line/70 pt-4">
            <h3 className="text-[15px] font-extrabold text-ink">מגמת נקודות עומס גולמיות בחודש</h3>
            <p className="mt-0.5 text-[13px] text-ink-soft">
              נקודות גולמיות בכל חודש, בלי ירידת מנוחה ובלי רצפה, ולכן לא אותו מספר כמו מאזן 14 הימים. החודש הנוכחי חלקי, עד היום.
            </p>
            {months.length === 0 ? (
              <p className="mt-2 text-[13px] text-ink-soft">אין משמרות לבניית מגמה.</p>
            ) : (
              <ul dir="ltr" className="mt-3 flex items-end gap-2 overflow-x-auto pb-1">
                {months.map((row) => {
                  const up = row.load >= 0
                  const height = Math.max(8, (Math.abs(row.load) / maxMonth) * 72)
                  const partial = row.month === currentMonth
                  return (
                    <li
                      key={row.month}
                      className="flex w-14 shrink-0 flex-col items-center gap-1"
                      title={`${monthLabel(row.month)}${partial ? ' (חלקי)' : ''}: ${formatLoadOneDecimal(row.load)}`}
                    >
                      <Ltr className="text-[11px] font-semibold tabular-nums text-ink">
                        {formatLoadOneDecimal(row.load)}
                      </Ltr>
                      <div
                        className={`w-7 rounded-t-[10px] ${up ? 'bg-hard/70' : 'bg-easy/70'} ${partial ? 'opacity-60' : ''}`}
                        style={{ height }}
                      />
                      <span dir="rtl" className="text-center text-[11px] leading-tight text-ink-soft">
                        {monthLabel(row.month)}
                        {partial ? ' · חלקי' : ''}
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </SectionCard>
      </div>
    </>
  )
}
