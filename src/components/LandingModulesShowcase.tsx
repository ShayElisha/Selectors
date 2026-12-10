import { useState } from 'react'
import {
  Activity,
  Check,
  CheckCircle2,
  Clock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react'
import { Badge } from './DesignSystem'

type AttendanceStatus = 'present' | 'late' | 'replaced'

const ATTENDANCE_LABELS: Record<AttendanceStatus, { label: string; cls: string }> = {
  present: { label: 'נוכח', cls: 'bg-ok/15 text-ok ring-ok/30' },
  late: { label: 'באיחור', cls: 'bg-warn/15 text-warn ring-warn/30' },
  replaced: { label: 'הוחלף', cls: 'bg-accent/15 text-accent ring-accent/30' },
}

const ATTENDANCE_CYCLE: Record<AttendanceStatus, AttendanceStatus> = {
  present: 'late',
  late: 'replaced',
  replaced: 'present',
}

const SECURITY_SHIFTS = {
  morning: {
    label: 'בוקר 07:00',
    posts: [
      { code: 'מאבטח #01', role: 'אחמ״ש', cert: 'מוסמך א׳', rest: '12 ש׳ מנוחה' },
      { code: 'מאבטח #04', role: 'סיור רכוב', cert: 'נהיגה מבצעית', rest: '10 ש׳ מנוחה' },
      { code: 'מאבטח #07', role: 'שער ראשי', cert: 'מוסמך א׳', rest: '9 ש׳ מנוחה' },
    ],
  },
  evening: {
    label: 'צהריים 15:00',
    posts: [
      { code: 'מאבטח #02', role: 'אחמ״ש', cert: 'מוסמך א׳', rest: '14 ש׳ מנוחה' },
      { code: 'מאבטח #05', role: 'עמדת בקרה', cert: 'מוקדן', rest: '11 ש׳ מנוחה' },
      { code: 'מאבטח #08', role: 'שער ראשי', cert: 'מוסמך א׳', rest: '8.5 ש׳ מנוחה' },
    ],
  },
  night: {
    label: 'לילה 23:00',
    posts: [
      { code: 'מאבטח #03', role: 'אחמ״ש לילה', cert: 'מוסמך א׳', rest: '16 ש׳ מנוחה' },
      { code: 'מאבטח #06', role: 'סיור היקפי', cert: 'נהיגה מבצעית', rest: '12 ש׳ מנוחה' },
      { code: 'מאבטח #09', role: 'מוקד 24/7', cert: 'מוקדן', rest: '10 ש׳ מנוחה' },
    ],
  },
} as const

type SecurityShiftKey = keyof typeof SECURITY_SHIFTS

const MANAGER_MODULES = [
  { id: 'selectors', label: 'סלקטורים' },
  { id: 'inspectors', label: 'בודקים' },
  { id: 'security', label: 'אבטחה' },
  { id: 'rostering', label: 'סידור עבודה' },
] as const

export function LandingModulesShowcase() {
  // 1. Selectors module state
  const [rotationStep, setRotationStep] = useState(0)
  const [borrowedActive, setBorrowedActive] = useState(false)

  const selectorUnits = ['סלקטור #01', 'סלקטור #02', 'סלקטור #03', 'סלקטור #04']
  const selectorStations = ['שער צפוני', 'שער דרומי', 'עמדת VIP', 'רזרבה פעילה']

  // 2. Inspectors module state
  const [showOverlaps, setShowOverlaps] = useState(true)
  const [attendance, setAttendance] = useState<Record<string, AttendanceStatus>>({
    'בקר #01': 'present',
    'בקר #02': 'present',
    'בקר #03': 'late',
    'בקר #04': 'present',
  })

  const presentCount = Object.values(attendance).filter((s) => s === 'present').length

  function cycleAttendance(code: string) {
    setAttendance((prev) => ({
      ...prev,
      [code]: ATTENDANCE_CYCLE[prev[code]],
    }))
  }

  // 3. Security module state
  const [secShift, setSecShift] = useState<SecurityShiftKey>('morning')
  const [restVerified, setRestVerified] = useState(true)

  // 4. Managers module state
  const [perms, setPerms] = useState<Record<string, Record<string, boolean>>>({
    'מנהל משמרת': { selectors: true, inspectors: true, security: false, rostering: false },
    'מנהל סידור': { selectors: true, inspectors: true, security: true, rostering: true },
    'מנהל אבטחה': { selectors: false, inspectors: false, security: true, rostering: true },
  })
  const [lastAudit, setLastAudit] = useState('הרשאות מודולים מסונכרנות בזמן אמת')

  function togglePerm(role: string, modId: string, modLabel: string) {
    setPerms((prev) => {
      const nextVal = !prev[role][modId]
      setLastAudit(`עודכנה גישת "${role}" למודול ${modLabel}: ${nextVal ? 'פעיל' : 'חסום'}`)
      return {
        ...prev,
        [role]: { ...prev[role], [modId]: nextVal },
      }
    })
  }

  return (
    <section
      id="modules"
      className="border-b border-line/60 bg-surface/40"
    >
      <div className="mx-auto w-full max-w-[1200px] px-4 py-14 sm:px-6 lg:py-20">
        <div className="max-w-[60ch]">
          <Badge tone="info">הדגמה חיה לכל המודולים</Badge>
          <h2 className="mt-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink sm:text-3xl">
            כל מחלקה מקבלת כלים ייעודיים — כולם מחוברים ללוח אחד
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            לחצו על הכפתורים בכל כרטיס כדי להתנסות בזמן אמת ביכולות של סלקטורים, בודקים, אבטחה
            ופורטל המנהלים.
          </p>
        </div>

        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          {/* Card 1: Selectors Module */}
          <div className="ui-card flex flex-col justify-between gap-4 p-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 bg-surface-2/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
                  <Users className="size-4" aria-hidden />
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold text-ink">מודול סלקטורים</h3>
                  <p className="text-[11px] text-ink-soft">רוטציית עמדות והשאלת תקנים בין מחלקות</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRotationStep((s) => (s + 1) % selectorUnits.length)}
                  className="ui-btn ui-btn-sm ui-btn-primary"
                >
                  <RefreshCw className="size-3.5" aria-hidden />
                  בצע רוטציה
                </button>
              </div>
            </div>

            <div className="space-y-3 px-4">
              <div className="grid grid-cols-2 gap-2">
                {selectorStations.map((station, idx) => {
                  const unit = selectorUnits[(idx + rotationStep) % selectorUnits.length]
                  return (
                    <div
                      key={station}
                      className="flex items-center justify-between rounded-xl border border-line/70 bg-surface-2/40 px-3 py-2.5 transition"
                    >
                      <div>
                        <p className="text-[11px] text-ink-soft">{station}</p>
                        <p className="text-xs font-bold text-ink">{unit}</p>
                      </div>
                      <span className="size-2 rounded-full bg-ok" />
                    </div>
                  )
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-accent/40 bg-accent/5 px-3 py-2.5 text-xs">
                <span className="font-medium text-ink">
                  {borrowedActive
                    ? 'תקן מושאל ממחלקת בודקים פעיל (ללא חפיפה)'
                    : 'צריך תגבור נקודתי לשעת עומס?'}
                </span>
                <button
                  type="button"
                  onClick={() => setBorrowedActive((v) => !v)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    borrowedActive
                      ? 'bg-ok/15 text-ok ring-1 ring-ok/30'
                      : 'bg-surface text-accent ring-1 ring-accent/30 hover:bg-accent hover:text-white'
                  }`}
                >
                  {borrowedActive ? '✓ בקר #08 מושאל' : '+ השאל תקן'}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-line/70 bg-surface-2/30 px-4 py-2 text-[11px] text-ink-soft">
              <span>רוטציה #{rotationStep + 1} · איזון עמדות אוטומטי</span>
              <span className="font-semibold text-ink">
                {borrowedActive ? '5 עמדות מאוישות' : '4 עמדות מאוישות'}
              </span>
            </div>
          </div>

          {/* Card 2: Inspectors Module */}
          <div className="ui-card flex flex-col justify-between gap-4 p-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 bg-surface-2/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-ok/15 text-ok">
                  <Activity className="size-4" aria-hidden />
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold text-ink">מודול בודקים</h3>
                  <p className="text-[11px] text-ink-soft">מצבת שעות חופפות ואישור נוכחות חי</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowOverlaps((v) => !v)}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  showOverlaps
                    ? 'bg-accent text-white'
                    : 'bg-surface text-ink-soft ring-1 ring-line/70'
                }`}
              >
                {showOverlaps ? 'חופפות: מוצג' : 'הצג חופפות'}
              </button>
            </div>

            <div className="space-y-3 px-4">
              {/* Hourly headcount strip */}
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                {[
                  { hour: '07:00', base: 4, extra: 0 },
                  { hour: '11:00', base: 4, extra: 2 },
                  { hour: '15:00', base: 5, extra: 2 },
                  { hour: '19:00', base: 4, extra: 0 },
                ].map((slot) => {
                  const total = slot.base + (showOverlaps ? slot.extra : 0)
                  return (
                    <div
                      key={slot.hour}
                      className={`rounded-xl border px-2 py-2 transition ${
                        showOverlaps && slot.extra > 0
                          ? 'border-accent/40 bg-accent/10'
                          : 'border-line/70 bg-surface-2/40'
                      }`}
                    >
                      <p className="tabular-nums text-[10px] text-ink-soft">{slot.hour}</p>
                      <p className="mt-0.5 font-display text-base font-extrabold tabular-nums text-ink">
                        {total}
                      </p>
                      <p className="text-[10px] text-accent">
                        {showOverlaps && slot.extra > 0 ? `+${slot.extra} חופף` : 'תקן רגיל'}
                      </p>
                    </div>
                  )
                })}
              </div>

              {/* Clickable attendance pills */}
              <div className="space-y-1.5">
                <p className="text-[11px] text-ink-soft">
                  לחץ על סטטוס כדי לעדכן נוכחות משמרת:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(attendance).map(([code, status]) => {
                    const meta = ATTENDANCE_LABELS[status]
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => cycleAttendance(code)}
                        className="flex items-center justify-between rounded-xl border border-line/70 bg-surface px-2.5 py-2 text-xs transition hover:border-accent/40"
                      >
                        <span className="font-semibold text-ink">{code}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${meta.cls}`}
                        >
                          {meta.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-line/70 bg-surface-2/30 px-4 py-2 text-[11px] text-ink-soft">
              <span>דיווח נוכחות בזמן אמת</span>
              <span className="font-semibold text-ok">
                {presentCount}/4 נוכחים בעמדה
              </span>
            </div>
          </div>

          {/* Card 3: Security Module */}
          <div className="ui-card flex flex-col justify-between gap-4 p-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 bg-surface-2/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
                  <Shield className="size-4" aria-hidden />
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold text-ink">מודול אבטחה</h3>
                  <p className="text-[11px] text-ink-soft">כיסוי 24/7, הסמכות ובקרת מנוחה</p>
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-surface p-0.5 ring-1 ring-line/60">
                {(Object.keys(SECURITY_SHIFTS) as SecurityShiftKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSecShift(key)}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                      secShift === key
                        ? 'bg-accent text-white'
                        : 'text-ink-soft hover:text-ink'
                    }`}
                  >
                    {SECURITY_SHIFTS[key].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 px-4">
              {SECURITY_SHIFTS[secShift].posts.map((post) => (
                <div
                  key={post.code}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-surface-2/40 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-ink">{post.code}</span>
                    <span className="text-ink-soft">· {post.role}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone="info">{post.cert}</Badge>
                    {restVerified ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-ok/15 px-2 py-0.5 text-[10px] font-semibold text-ok">
                        <Clock className="size-2.5" aria-hidden />
                        {post.rest}
                      </span>
                    ) : null}
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={() => setRestVerified((v) => !v)}
                className="flex w-full items-center justify-between rounded-xl border border-line/70 bg-surface px-3 py-2 text-xs transition hover:border-accent/40"
              >
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                  <Sparkles className="size-3.5 text-accent" aria-hidden />
                  בדיקת מנוחה דו-כיוונית (מינימום 8 שעות)
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-ok">
                  <CheckCircle2 className="size-3.5" aria-hidden />
                  {restVerified ? 'מופעל' : 'לחץ להפעלה'}
                </span>
              </button>
            </div>

            <div className="flex items-center justify-between border-t border-line/70 bg-surface-2/30 px-4 py-2 text-[11px] text-ink-soft">
              <span>אכיפת הסמכות ולילות רצופים</span>
              <span className="font-semibold text-ok">0 חריגות כשירות</span>
            </div>
          </div>

          {/* Card 4: Managers Module */}
          <div className="ui-card flex flex-col justify-between gap-4 p-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 bg-surface-2/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
                  <ShieldCheck className="size-4" aria-hidden />
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold text-ink">פורטל מנהלים והרשאות</h3>
                  <p className="text-[11px] text-ink-soft">שליטה מדויקת בגישה לכל מודול</p>
                </div>
              </div>
              <Badge tone="neutral">ללא כרטיס עובד</Badge>
            </div>

            <div className="space-y-2.5 px-4">
              {Object.entries(perms).map(([role, rolePerms]) => (
                <div
                  key={role}
                  className="rounded-xl border border-line/70 bg-surface-2/40 p-2.5"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
                      <UserCheck className="size-3.5 text-accent" aria-hidden />
                      {role}
                    </span>
                    <span className="text-[10px] text-ink-soft">
                      {Object.values(rolePerms).filter(Boolean).length}/4 מודולים
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {MANAGER_MODULES.map((m) => {
                      const active = rolePerms[m.id]
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => togglePerm(role, m.id, m.label)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                            active
                              ? 'bg-accent text-white'
                              : 'bg-surface text-ink-soft ring-1 ring-line/70 hover:text-ink'
                          }`}
                        >
                          {active ? <Check className="size-3" aria-hidden /> : null}
                          {m.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-line/70 bg-surface-2/30 px-4 py-2 text-[11px] text-ink-soft">
              <span className="truncate">{lastAudit}</span>
              <span className="shrink-0 font-semibold text-accent">יומן חי</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
