import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarRange,
  Check,
  Copy,
  History,
  SlidersHorizontal,
} from 'lucide-react'
import {
  fetchRosterAuditRemote,
  fetchRosterSettingsRemote,
  saveRosterSettingsRemote,
  type RosterAlgorithmSettings,
  type RosterAuditEntry,
} from '../api'
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  PageHeader,
  SegmentedControl,
  SkeletonList,
  SliderField,
  StepperInput,
  StickySaveBar,
  SwitchRow,
  type Tone,
} from '../components/DesignSystem'
import { FieldLabel, Ltr, SectionCard } from '../components/ui'
import { notify } from '../lib/notify'

const DEFAULTS: RosterAlgorithmSettings = {
  maxShiftsPerWeek: 5,
  minRestHours: 8,
  maxConsecutiveNights: 3,
  balanceWeight: 3,
  preferenceWeight: 2,
  keepLockedDefault: true,
  checkCrossModuleConflicts: false,
  allowContiguousOvertime: true,
  maxDailyHours: 13,
  constraintsDeadlineWeekday: null,
  constraintsDeadlineHour: 18,
  maxBlocksPerWeek: null,
  maxConsecutiveDays: 6,
}

const ACTION_META: Record<string, { label: string; tone: Tone }> = {
  generate: { label: 'הרצת אלגוריתם', tone: 'brand' },
  publish: { label: 'פרסום סידור', tone: 'ok' },
  manual_edit: { label: 'עריכה ידנית', tone: 'info' },
  restore: { label: 'שחזור גרסה', tone: 'warn' },
  settings: { label: 'עדכון הגדרות', tone: 'neutral' },
}

function relativeTimeHe(iso: string): string {
  const diffSec = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (!Number.isFinite(diffSec)) return iso
  if (diffSec < 60) return 'לפני רגע'
  const min = Math.floor(diffSec / 60)
  if (min < 60) return `לפני ${min} דק׳`
  const hrs = Math.floor(min / 60)
  if (hrs < 24) return `לפני ${hrs} שע׳`
  const days = Math.floor(hrs / 24)
  if (days < 30) return `לפני ${days} ימים`
  return new Date(iso).toLocaleDateString('he-IL')
}

export function RosterSettingsPage() {
  const [savedSettings, setSavedSettings] =
    useState<RosterAlgorithmSettings>(DEFAULTS)
  const [settings, setSettings] = useState<RosterAlgorithmSettings>(DEFAULTS)
  const [audit, setAudit] = useState<RosterAuditEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [actionFilter, setActionFilter] = useState<string>('all')
  const [visibleAuditCount, setVisibleAuditCount] = useState(12)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const reload = async () => {
    setLoading(true)
    try {
      const [s, a] = await Promise.all([
        fetchRosterSettingsRemote(),
        fetchRosterAuditRemote({ limit: 80 }),
      ])
      setSettings(s.settings)
      setSavedSettings(s.settings)
      setAudit(a.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת ההגדרות נכשלה')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const dirty = useMemo(
    () => JSON.stringify(settings) !== JSON.stringify(savedSettings),
    [settings, savedSettings],
  )

  const save = async () => {
    setBusy(true)
    try {
      const saved = await saveRosterSettingsRemote(settings)
      setSettings(saved.settings)
      setSavedSettings(saved.settings)
      notify.success('הגדרות האלגוריתם נשמרו')
      const a = await fetchRosterAuditRemote({ limit: 80 })
      setAudit(a.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const filteredAudit = useMemo(() => {
    if (actionFilter === 'all') return audit
    return audit.filter((entry) => entry.action === actionFilter)
  }, [audit, actionFilter])

  const copyPeriodId = (id: string) => {
    void navigator.clipboard?.writeText(id)
    setCopiedId(id)
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="הגדרות אלגוריתם"
        description="ברירות מחדל ארגוניות לחישוב הסידור האוטומטי, הארכות משמרת, חסימות ודדליינים"
        actions={
          <Link to="/roster/periods" className="ui-btn ui-btn-secondary gap-1.5">
            <CalendarRange className="size-4" aria-hidden />
            תקופות סידור
          </Link>
        }
      />

      {loading ? (
        <SkeletonList rows={5} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="מגבלות שבועיות"
              subtitle="כמות משמרות שבועית והארכות יומיות לעובד"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <StepperInput
                  id="rs-max-week"
                  label="מקס׳ משמרות לשבוע"
                  unit="משמרות"
                  helper="מספר משמרות מרבי לעובד בשבוע אחד"
                  min={1}
                  max={14}
                  value={settings.maxShiftsPerWeek}
                  onChange={(v) =>
                    setSettings((p) => ({ ...p, maxShiftsPerWeek: v ?? 5 }))
                  }
                />
                <StepperInput
                  id="rs-max-daily"
                  label="תקרת שעות יומית להארכות"
                  unit="שעות"
                  helper="מקסימום שעות מצטברות בהארכה רצופה"
                  min={4}
                  max={24}
                  value={settings.maxDailyHours}
                  onChange={(v) =>
                    setSettings((p) => ({ ...p, maxDailyHours: v ?? 13 }))
                  }
                />
              </div>
            </SectionCard>

            <SectionCard
              title="מנוחה ורצף"
              subtitle="שמירה על שעות מנוחה וימי חופש חוקיים"
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <StepperInput
                  id="rs-rest"
                  label="מינ׳ מנוחה"
                  unit="שעות"
                  helper="בין סוף משמרת להתחלת הבאה"
                  min={0}
                  max={48}
                  value={settings.minRestHours}
                  onChange={(v) =>
                    setSettings((p) => ({ ...p, minRestHours: v ?? 8 }))
                  }
                />
                <StepperInput
                  id="rs-nights"
                  label="מקס׳ לילות ברצף"
                  unit="לילות"
                  helper="רצף משמרות לילה מרבי"
                  min={1}
                  max={7}
                  value={settings.maxConsecutiveNights}
                  onChange={(v) =>
                    setSettings((p) => ({ ...p, maxConsecutiveNights: v ?? 3 }))
                  }
                />
                <StepperInput
                  id="rs-max-days"
                  label="מקס׳ ימים ברצף"
                  unit="ימים"
                  helper="אכיפת יום מנוחה שבועי"
                  min={1}
                  max={14}
                  value={settings.maxConsecutiveDays}
                  onChange={(v) =>
                    setSettings((p) => ({ ...p, maxConsecutiveDays: v ?? 6 }))
                  }
                />
              </div>
            </SectionCard>

            <SectionCard
              title="עדיפויות ואיזון"
              subtitle="קביעת משקלים לאלגוריתם (0 = ללא השפעה, 10 = עדיפות עליונה)"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <SliderField
                  id="rs-balance"
                  label="משקל איזון עומס"
                  helper="חלוקה הוגנת של משמרות בין כל העובדים"
                  value={settings.balanceWeight}
                  onChange={(v) =>
                    setSettings((p) => ({ ...p, balanceWeight: v }))
                  }
                />
                <SliderField
                  id="rs-pref"
                  label="משקל העדפות עובדים"
                  helper="התחשבות בהעדפות חיוביות ושליליות"
                  value={settings.preferenceWeight}
                  onChange={(v) =>
                    setSettings((p) => ({ ...p, preferenceWeight: v }))
                  }
                />
              </div>
            </SectionCard>

            <SectionCard
              title="אילוצים ודדליינים"
              subtitle="שליטה בזמן הגשת אילוצים ומכסת חסימות שבועית"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel htmlFor="rs-dl-day">
                    דדליין להגשת אילוצים (יום בשבוע)
                  </FieldLabel>
                  <select
                    id="rs-dl-day"
                    className="ui-field"
                    value={
                      settings.constraintsDeadlineWeekday == null
                        ? ''
                        : String(settings.constraintsDeadlineWeekday)
                    }
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        constraintsDeadlineWeekday:
                          e.target.value === '' ? null : Number(e.target.value),
                      }))
                    }
                  >
                    <option value="">ללא דדליין (פתוח תמיד)</option>
                    <option value="0">יום א׳</option>
                    <option value="1">יום ב׳</option>
                    <option value="2">יום ג׳</option>
                    <option value="3">יום ד׳</option>
                    <option value="4">יום ה׳</option>
                    <option value="5">יום ו׳</option>
                    <option value="6">שבת</option>
                  </select>
                </div>

                {settings.constraintsDeadlineWeekday != null ? (
                  <StepperInput
                    id="rs-dl-hour"
                    label="שעת סגירה"
                    unit=":00"
                    helper="שעת נעילת הטופס לעובדים (0–23)"
                    min={0}
                    max={23}
                    value={settings.constraintsDeadlineHour}
                    onChange={(v) =>
                      setSettings((p) => ({
                        ...p,
                        constraintsDeadlineHour: v ?? 18,
                      }))
                    }
                  />
                ) : null}

                <StepperInput
                  id="rs-max-blocks"
                  label="מקס׳ חסימות לעובד בשבוע"
                  unit="חסימות"
                  helper="השאירו ריק עבור ללא הגבלה"
                  min={0}
                  max={21}
                  allowEmpty
                  placeholder="ללא הגבלה"
                  value={settings.maxBlocksPerWeek ?? null}
                  onChange={(v) =>
                    setSettings((p) => ({ ...p, maxBlocksPerWeek: v }))
                  }
                />
              </div>
            </SectionCard>
          </div>

          <SectionCard
            title="כללי שיבוץ מתקדמים"
            subtitle="מתגים התנהגותיים להרצת האלגוריתם"
          >
            <div className="space-y-3">
              <SwitchRow
                title="אפשר הארכות ומשמרות מיוחדות רצופות"
                description="מאפשר לעובד להמשיך למשמרת חופפת/מיוחדת באותו יום (עד תקרת השעות היומית) כדי לכסות חוסרים."
                checked={settings.allowContiguousOvertime}
                onChange={(v) =>
                  setSettings((p) => ({ ...p, allowContiguousOvertime: v }))
                }
              />
              <SwitchRow
                title="שמירת שיבוצים נעולים בהרצה מחדש"
                description="שיבוצים שנעלתם ידנית בלוח יישמרו במקומם כברירת מחדל בעת חישוב מחדש."
                checked={settings.keepLockedDefault}
                onChange={(v) =>
                  setSettings((p) => ({ ...p, keepLockedDefault: v }))
                }
              />
              <SwitchRow
                title="מניעת חפיפה בין מחלקות באותו יום"
                description="מונע שיבוץ של אותו עובד גם בסלקטורים, בודקים או מאבטחים באותו תאריך."
                checked={settings.checkCrossModuleConflicts}
                onChange={(v) =>
                  setSettings((p) => ({ ...p, checkCrossModuleConflicts: v }))
                }
              />
            </div>
          </SectionCard>

          <StickySaveBar
            dirty={dirty}
            saving={busy}
            onSave={() => void save()}
            onReset={() => setSettings(savedSettings)}
            saveLabel="שמירת הגדרות"
            message="יש שינויים בהגדרות האלגוריתם שלא נשמרו"
          />
        </div>
      )}

      <SectionCard
        title="יומן פעולות"
        subtitle="מעקב שינויים, הרצות אלגוריתם ופרסומים אחרונים"
        actions={
          <SegmentedControl
            size="sm"
            ariaLabel="סינון יומן פעולות"
            value={actionFilter}
            onChange={(next) => {
              setActionFilter(next)
              setVisibleAuditCount(12)
            }}
            options={[
              { value: 'all', label: 'הכל', count: audit.length },
              { value: 'generate', label: 'אלגוריתם' },
              { value: 'manual_edit', label: 'עריכה' },
              { value: 'publish', label: 'פרסום' },
              { value: 'settings', label: 'הגדרות' },
            ]}
          />
        }
      >
        {filteredAudit.length === 0 ? (
          <CompactEmpty
            icon={History}
            title="אין פעולות מתועדות"
            hint="כל הרצת אלגוריתם, עריכה ידנית או שינוי הגדרות יופיעו כאן."
          />
        ) : (
          <div className="space-y-3">
            <div className="-mx-4 overflow-x-auto sm:-mx-6">
              <table className="ui-table w-full min-w-[600px] border-collapse text-sm">
                <thead>
                  <tr>
                    <th className="ps-4 sm:ps-6">מבצע</th>
                    <th>פעולה</th>
                    <th>תקופה</th>
                    <th className="pe-4 text-end sm:pe-6">זמן</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAudit.slice(0, visibleAuditCount).map((entry) => {
                    const meta = ACTION_META[entry.action] ?? {
                      label: entry.action,
                      tone: 'neutral' as Tone,
                    }
                    const exactTime = new Date(entry.at).toLocaleString('he-IL')
                    return (
                      <tr key={entry.id}>
                        <td className="ps-4 sm:ps-6">
                          <div className="flex items-center gap-2.5">
                            <AvatarInitials
                              name={entry.actorName || 'מנהל'}
                              size="sm"
                            />
                            <span className="font-medium text-ink">
                              {entry.actorName || 'מנהל'}
                            </span>
                          </div>
                        </td>
                        <td>
                          <Badge tone={meta.tone} icon={SlidersHorizontal}>
                            {meta.label}
                          </Badge>
                        </td>
                        <td>
                          {entry.periodId ? (
                            <button
                              type="button"
                              onClick={() => copyPeriodId(entry.periodId!)}
                              title={`העתק מזהה תקופה: ${entry.periodId}`}
                              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[11.5px] text-ink-soft transition hover:border-brand/40 hover:text-ink"
                            >
                              <Ltr>{entry.periodId.slice(0, 8)}</Ltr>
                              {copiedId === entry.periodId ? (
                                <Check className="size-3 text-ok" aria-hidden />
                              ) : (
                                <Copy className="size-3" aria-hidden />
                              )}
                            </button>
                          ) : (
                            <span className="text-xs text-ink-soft">—</span>
                          )}
                        </td>
                        <td
                          className="pe-4 text-end text-xs text-ink-soft sm:pe-6"
                          title={exactTime}
                        >
                          {relativeTimeHe(entry.at)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {filteredAudit.length > visibleAuditCount ? (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  className="ui-btn ui-btn-sm ui-btn-secondary"
                  onClick={() => setVisibleAuditCount((c) => c + 15)}
                >
                  טען עוד ({filteredAudit.length - visibleAuditCount} נוספות)
                </button>
              </div>
            ) : null}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
