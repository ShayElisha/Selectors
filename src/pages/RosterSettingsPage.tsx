import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchRosterAuditRemote,
  fetchRosterSettingsRemote,
  saveRosterSettingsRemote,
  type RosterAlgorithmSettings,
  type RosterAuditEntry,
} from '../api'
import { FieldLabel, SectionCard } from '../components/ui'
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
  maxDailyHours: 12,
  constraintsDeadlineWeekday: null,
  constraintsDeadlineHour: 18,
  maxBlocksPerWeek: null,
  maxConsecutiveDays: 6,
}

const ACTION_LABELS: Record<string, string> = {
  generate: 'הרצת אלגוריתם',
  publish: 'פרסום',
  manual_edit: 'עריכה ידנית',
  restore: 'שחזור גרסה',
  settings: 'עדכון הגדרות',
}

export function RosterSettingsPage() {
  const [settings, setSettings] = useState<RosterAlgorithmSettings>(DEFAULTS)
  const [audit, setAudit] = useState<RosterAuditEntry[]>([])
  const [busy, setBusy] = useState(false)

  const reload = async () => {
    try {
      const [s, a] = await Promise.all([
        fetchRosterSettingsRemote(),
        fetchRosterAuditRemote({ limit: 40 }),
      ])
      setSettings(s.settings)
      setAudit(a.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת ההגדרות נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const save = async () => {
    setBusy(true)
    try {
      const saved = await saveRosterSettingsRemote(settings)
      setSettings(saved.settings)
      notify.success('הגדרות האלגוריתם נשמרו')
      const a = await fetchRosterAuditRemote({ limit: 40 })
      setAudit(a.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const setNum = (key: keyof RosterAlgorithmSettings, value: string) => {
    const n = Number(value)
    if (!Number.isFinite(n)) return
    setSettings((prev) => ({ ...prev, [key]: n }))
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="הגדרות אלגוריתם"
        subtitle="ברירות מחדל לארגון — משמשות בהרצת סידור (אפשר לדרוס לריצה בודדת)"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <FieldLabel htmlFor="rs-max-week">מקס׳ משמרות לשבוע</FieldLabel>
            <input
              id="rs-max-week"
              type="number"
              min={1}
              max={14}
              className="ui-field"
              value={settings.maxShiftsPerWeek}
              onChange={(e) => setNum('maxShiftsPerWeek', e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="rs-rest">מינ׳ מנוחה בין משמרות (שעות)</FieldLabel>
            <input
              id="rs-rest"
              type="number"
              min={0}
              max={48}
              className="ui-field"
              value={settings.minRestHours}
              onChange={(e) => setNum('minRestHours', e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="rs-nights">מקס׳ לילות רצופים</FieldLabel>
            <input
              id="rs-nights"
              type="number"
              min={1}
              max={7}
              className="ui-field"
              value={settings.maxConsecutiveNights}
              onChange={(e) => setNum('maxConsecutiveNights', e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="rs-balance">משקל איזון עומס (0–10)</FieldLabel>
            <input
              id="rs-balance"
              type="number"
              min={0}
              max={10}
              step={0.5}
              className="ui-field"
              value={settings.balanceWeight}
              onChange={(e) => setNum('balanceWeight', e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="rs-pref">משקל העדפות (0–10)</FieldLabel>
            <input
              id="rs-pref"
              type="number"
              min={0}
              max={10}
              step={0.5}
              className="ui-field"
              value={settings.preferenceWeight}
              onChange={(e) => setNum('preferenceWeight', e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="rs-max-daily">תקרת שעות יומית להארכות (שעות)</FieldLabel>
            <input
              id="rs-max-daily"
              type="number"
              min={4}
              max={24}
              className="ui-field"
              value={settings.maxDailyHours}
              onChange={(e) => setNum('maxDailyHours', e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="rs-dl-day">דדליין להגשת אילוצים (יום בשבוע)</FieldLabel>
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
            <div>
              <FieldLabel htmlFor="rs-dl-hour">שעת סגירת אילוצים (0–23)</FieldLabel>
              <input
                id="rs-dl-hour"
                type="number"
                min={0}
                max={23}
                className="ui-field"
                value={settings.constraintsDeadlineHour}
                onChange={(e) => setNum('constraintsDeadlineHour', e.target.value)}
              />
            </div>
          ) : null}
          <div>
            <FieldLabel htmlFor="rs-max-blocks">מקס׳ חסימות לעובד בשבוע</FieldLabel>
            <input
              id="rs-max-blocks"
              type="number"
              min={0}
              max={21}
              placeholder="ללא הגבלה"
              className="ui-field"
              value={settings.maxBlocksPerWeek ?? ''}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  maxBlocksPerWeek:
                    e.target.value === '' ? null : Number(e.target.value),
                }))
              }
            />
          </div>
          <div>
            <FieldLabel htmlFor="rs-max-days">מקס׳ ימי עבודה רצופים (מנוחה שבועית)</FieldLabel>
            <input
              id="rs-max-days"
              type="number"
              min={1}
              max={14}
              className="ui-field"
              value={settings.maxConsecutiveDays}
              onChange={(e) => setNum('maxConsecutiveDays', e.target.value)}
            />
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-1"
              checked={settings.allowContiguousOvertime}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  allowContiguousOvertime: e.target.checked,
                }))
              }
            />
            <span>
              אפשר הארכות / משמרות מיוחדות רצופות באותו יום (עד תקרת השעות היומית)
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-1"
              checked={settings.keepLockedDefault}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  keepLockedDefault: e.target.checked,
                }))
              }
            />
            <span>
              בהרצה מחדש — שמור שיבוצים נעולים (ברירת מחדל)
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="mt-1"
              checked={settings.checkCrossModuleConflicts}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  checkCrossModuleConflicts: e.target.checked,
                }))
              }
            />
            <span>
              אסור לשבץ עובד שכבר משובץ במחלקה אחרת באותו יום
              (סלקטורים / בודקים / מאבטחים)
            </span>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn ui-btn-primary"
            disabled={busy}
            onClick={() => void save()}
          >
            שמירת הגדרות
          </button>
          <Link to="/roster/periods" className="ui-btn ui-btn-ghost">
            תקופות סידור
          </Link>
        </div>
      </SectionCard>

      <SectionCard
        title="יומן פעולות"
        subtitle="generate / publish / עריכה ידנית / שחזור / הגדרות"
      >
        {audit.length === 0 ? (
          <p className="text-sm text-ink-soft">עדיין אין רשומות ביקורת.</p>
        ) : (
          <ul className="divide-y divide-line/50 text-sm">
            {audit.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2"
              >
                <div>
                  <span className="font-medium text-ink">
                    {ACTION_LABELS[row.action] || row.action}
                  </span>
                  <span className="text-ink-soft">
                    {' '}
                    · {row.actorName || 'מערכת'}
                  </span>
                  {row.periodId ? (
                    <span className="text-ink-soft">
                      {' '}
                      · תקופה {row.periodId.slice(0, 8)}…
                    </span>
                  ) : null}
                </div>
                <time className="text-[12px] text-ink-soft" dateTime={row.at}>
                  {row.at.replace('T', ' ').slice(0, 19)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
