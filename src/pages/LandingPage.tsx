import { useState } from 'react'
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Bus,
  CalendarCheck2,
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileSpreadsheet,
  Layers,
  Lock,
  MessageSquare,
  Printer,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark'
import { ThemeToggle } from '../components/ThemeToggle'
import { Badge } from '../components/DesignSystem'
import { LandingModulesShowcase } from '../components/LandingModulesShowcase'
import { LandingComparison } from '../components/LandingComparison'

type FeatureCategory = 'all' | 'algorithm' | 'operations' | 'team'

const FEATURES = [
  {
    icon: Sparkles,
    category: 'algorithm' as const,
    title: 'אלגוריתם שיבוץ אוטומטי חכם',
    text: 'בונה סידור מאוזן תוך שמירה על שעות מנוחה דו-כיווניות, מכסת לילות רצופים, יום מנוחה שבועי (עד 6 ימים ברצף) ודרישות הסמכה.',
  },
  {
    icon: Clock,
    category: 'algorithm' as const,
    title: 'משמרות מיוחדות, חופפות והארכות',
    text: 'תמיכה מובנית במשמרות חלקיות וארוכות — ממלא חוסרים אוטומטית באמצעות הארכות רצופות ומציג מצבת כוח אדם לפי שעה.',
  },
  {
    icon: Layers,
    category: 'operations' as const,
    title: '4 מודולים במערכת אחת',
    text: 'סלקטורים, בודקים, מאבטחים וסידור עבודה ארגוני — עם השאלת תקנים נקודתית בין מחלקות ומניעת חפיפות.',
  },
  {
    icon: CalendarCheck2,
    category: 'team' as const,
    title: 'זמינות ואילוצים בלחיצה',
    text: 'טבלה שבועית ירוק/אדום מהנייד לכל חבר צוות, כולל דדליין שבועי אוטומטי ומכסת חסימות מוגדרת מראש.',
  },
  {
    icon: MessageSquare,
    category: 'team' as const,
    title: 'החלפת משמרות דו-שלבית + צ׳אט',
    text: 'בחירה ישירה מתוך לוח המשמרות, אישור מחליף, אישור סידור העבודה, בקשות הצטרפות ביום חופש וצ׳אט מובנה.',
  },
  {
    icon: Bus,
    category: 'team' as const,
    title: 'רשימת הסעות אוטומטית לפי ערים',
    text: 'מקבץ משובצים לטבלאות לפי עיר וכתובת — מוכן להעתקה ל-WhatsApp, ייצוא CSV/PDF ושליחה במייל לחברת ההסעות.',
  },
  {
    icon: BarChart3,
    category: 'operations' as const,
    title: 'נוכחות, דוחות ובקרה חיה',
    text: 'אישור נוכחות יומי לכלל המחלקות, דוח היעדרויות וביטולים לפי משמרת ויום בשבוע, והיסטוריית חסימות חודשית.',
  },
  {
    icon: ShieldCheck,
    category: 'operations' as const,
    title: 'ניהול מנהלים והרשאות מודולים',
    text: 'פתיחת חשבונות מנהל ללא כרטיס עובד, הגדרת גישה מדויקת לכל מודול, ויומן פעולות מלא לכל שינוי בסידור.',
  },
  {
    icon: SlidersHorizontal,
    category: 'algorithm' as const,
    title: 'עריכת שעות פרטנית לכל שיבוץ',
    text: 'צריך להתחיל שעה מוקדם יותר או להאריך משמרת נקודתית? משנים שעות ישירות על השיבוץ בלי לשבור את מודל המשמרות.',
  },
  {
    icon: CalendarRange,
    category: 'team' as const,
    title: 'ניהול חופשות וטווחי היעדרות',
    text: 'הגשת בקשות חופשה לפי טווח תאריכים מהנייד, אישור מנהלים וסימון אוטומטי שמונע שיבוץ בימי חופש.',
  },
  {
    icon: Printer,
    category: 'operations' as const,
    title: 'הדפסה לתלייה + תזכורות אוטומטיות',
    text: 'תצוגת הדפסה נקייה לתלייה בחמ״ל או במשרד, יחד עם התראה אוטומטית שנשלחת שעתיים לפני תחילת כל משמרת.',
  },
  {
    icon: FileSpreadsheet,
    category: 'algorithm' as const,
    title: 'סנכרון ענן ללא התנגשויות שמירה',
    text: 'מספר מנהלים יכולים לעבוד במקביל על הסידור — המערכת שומרת על עקביות מלאה ומונעת דריסת נתונים.',
  },
] as const

const CATEGORY_TABS: { id: FeatureCategory; label: string }[] = [
  { id: 'all', label: 'כל היכולות (12)' },
  { id: 'algorithm', label: 'שיבוץ ואלגוריתם' },
  { id: 'operations', label: 'תפעול ובקרה' },
  { id: 'team', label: 'צוות והסעות' },
]

const STEPS = [
  {
    num: '01',
    title: 'מגדירים מחלקות, משמרות ותקנים',
    text: 'בוחרים את המודולים הפעילים בארגון, מגדירים משמרות רגילות ומיוחדות וקובעים כמה תקנים והסמכות נדרשים לכל משבצת.',
    highlight: 'תמיכה במשמרות רגילות, מיוחדות, חופפות והארכות שעות פרטניות.',
  },
  {
    num: '02',
    title: 'הצוות מסמן זמינות מהנייד',
    text: 'כל חבר צוות נכנס לפורטל האישי, מסמן זמינות שבועית בלחיצה, מגיש חופשות ובקשות החלפה עד הדדליין שהגדרתם.',
    highlight: 'דדליין שבועי אוטומטי, מכסת חסימות מבוקרת ותזכורות חכמות.',
  },
  {
    num: '03',
    title: 'מריצים אלגוריתם ומפרסמים בלחיצה',
    text: 'המערכת בונה סידור אופטימלי, מטפלת בחוסרים עם משמרות חופפות, מדפיסה לתלייה ושולחת תזכורת אוטומטית שעתיים לפני משמרת.',
    highlight: 'פרסום מיידי ללוח, רשימת הסעות אוטומטית ודוח כיסוי בזמן אמת.',
  },
] as const

const DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳'] as const
const SHIFTS = ['בוקר', 'צהריים', 'לילה'] as const

const SHUTTLE_ROUTES = [
  { city: 'תל אביב', time: '06:15', count: 6, stations: 'סלקטור #01–#04 · בקר #02 · מאבטח #03' },
  { city: 'חיפה', time: '06:00', count: 4, stations: 'סלקטור #07–#08 · בקר #05 · מאבטח #06' },
  { city: 'ירושלים', time: '05:50', count: 3, stations: 'סלקטור #11 · בקר #09 · מאבטח #10' },
] as const

type DemoTab = 'roster' | 'availability' | 'shuttles'

export function LandingPage() {
  const [demoTab, setDemoTab] = useState<DemoTab>('roster')
  const [autoFilled, setAutoFilled] = useState(false)
  const [blockedSlots, setBlockedSlots] = useState<Record<string, boolean>>({
    '0-2': true,
    '3-1': true,
  })
  const [selectedCity, setSelectedCity] = useState<string>('הכל')
  const [copiedShuttle, setCopiedShuttle] = useState(false)
  const [featureCat, setFeatureCat] = useState<FeatureCategory>('all')
  const [showAllFeatures, setShowAllFeatures] = useState(false)
  const [activeStep, setActiveStep] = useState<number>(0)

  const blockedCount = Object.values(blockedSlots).filter(Boolean).length

  function toggleSlot(dayIdx: number, shiftIdx: number) {
    const key = `${dayIdx}-${shiftIdx}`
    setBlockedSlots((prev) => {
      const nextVal = !prev[key]
      if (nextVal && Object.values(prev).filter(Boolean).length >= 3) {
        return prev
      }
      return { ...prev, [key]: nextVal }
    })
  }

  function handleCopyShuttle() {
    setCopiedShuttle(true)
    window.setTimeout(() => setCopiedShuttle(false), 2000)
  }

  const filteredFeatures =
    featureCat === 'all'
      ? FEATURES
      : FEATURES.filter((f) => f.category === featureCat)
  const visibleFeatures =
    showAllFeatures || filteredFeatures.length <= 6
      ? filteredFeatures
      : filteredFeatures.slice(0, 6)

  const filteredShuttles =
    selectedCity === 'הכל'
      ? SHUTTLE_ROUTES
      : SHUTTLE_ROUTES.filter((r) => r.city === selectedCity)

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      {/* Full-bleed sticky header */}
      <header className="sticky top-0 z-40 w-full border-b border-line/70 bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1200px] items-center justify-between gap-3 px-4 py-3.5 sm:gap-4 sm:px-6 sm:py-4">
          <Link to="/" className="flex items-center gap-2.5">
            <BrandMark className="size-9" />
            <div>
              <span className="block font-display text-lg font-bold leading-tight text-ink">
                שיבוצון
              </span>
              <span className="block text-[11px] text-ink-soft">
                סידור עבודה ושיבוץ עמדות
              </span>
            </div>
          </Link>

          <nav
            className="hidden items-center gap-6 text-sm font-medium text-ink-soft md:flex"
            aria-label="ניווט דף הבית"
          >
            <a href="#preview" className="transition hover:text-ink">
              התנסות חיה
            </a>
            <a href="#modules" className="transition hover:text-ink">
              מודולים
            </a>
            <a href="#compare" className="transition hover:text-ink">
              למה שיבוצון
            </a>
            <a href="#features" className="transition hover:text-ink">
              יכולות
            </a>
            <a href="#how" className="transition hover:text-ink">
              איך זה עובד
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link to="/login" className="ui-btn ui-btn-secondary min-h-11 px-3 sm:px-4">
              התחברות
            </Link>
            <Link to="/register" className="ui-btn ui-btn-primary min-h-11 px-3 sm:px-4">
              <span className="sm:hidden">הרשמה</span>
              <span className="hidden sm:inline">הרשמה לארגון</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-line/60">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[720px] -translate-x-1/2 rounded-full bg-accent/[0.08] blur-3xl"
          />
          <div className="relative mx-auto grid w-full max-w-[1200px] items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-16 lg:py-24">
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-3.5 py-1.5 text-sm font-semibold text-accent">
                <Sparkles className="size-4" aria-hidden />
                מערכת סידור העבודה החכמה לצוותי שטח ואבטחה
              </div>

              <h1 className="mt-6 font-display text-[2.15rem] font-extrabold leading-[1.18] tracking-[-0.025em] text-ink sm:text-5xl lg:text-[3.35rem]">
                סידור עבודה שלם, מאוזן וללא חפיפות —{' '}
                <span className="text-accent">בלחיצת כפתור אחת.</span>
              </h1>

              <p className="mt-5 max-w-[46ch] text-base leading-8 text-ink-soft sm:text-lg">
                שיבוץ אוטומטי, זמינות מהנייד, החלפות משמרת ונוכחות חיה — בלוח אחד שמתאים לצוותים גדולים ולכמה מחלקות.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link to="/register" className="ui-btn ui-btn-primary landing-cta">
                  פתיחת חשבון ארגוני
                  <ArrowLeft className="size-4" aria-hidden />
                </Link>
                <Link to="/login" className="ui-btn ui-btn-secondary landing-cta">
                  כבר יש חשבון? התחברות
                </Link>
              </div>
              <p className="mt-3 text-sm text-ink-soft">
                ההרשמה לוקחת דקה, ואפשר להתנסות בלוח כאן לפני שנכנסים.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-soft">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-ok" aria-hidden />
                  אפשר להתנסות בלוח שבעמוד הזה
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-ok" aria-hidden />
                  מותאם מלא לנייד ולדסקטופ
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-ok" aria-hidden />
                  עברית מלאה RTL
                </span>
              </div>
            </div>

            {/* Interactive Live Product Simulator */}
            <div id="preview" className="scroll-mt-24 lg:col-span-6">
              <div className="ui-card overflow-hidden p-0 shadow-lg">
                {/* Simulator mode switcher */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-surface px-4 py-3.5">
                  <div className="flex items-center gap-1 rounded-xl bg-card p-1 ring-1 ring-line">
                    {(
                      [
                        { id: 'roster', label: 'לוח סידור חי' },
                        { id: 'availability', label: 'זמינות מהנייד' },
                        { id: 'shuttles', label: 'הסעות' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDemoTab(t.id)}
                        className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                          demoTab === t.id
                            ? 'bg-accent text-white shadow-sm'
                            : 'text-ink-soft hover:text-ink'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <Badge tone="ok">
                    הדגמה פעילה
                  </Badge>
                </div>

                {/* Tab 1: Interactive Auto-Schedule Roster */}
                {demoTab === 'roster' ? (
                  <div className="space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-ink">
                          משמרת א׳–ג׳ · מחלקת סלקטורים ובקרה
                        </p>
                        <p className="mt-0.5 text-sm text-ink-soft">
                          {autoFilled
                            ? 'האלגוריתם מילא את החוסרים ושמר על שעות מנוחה'
                            : 'לחץ על הכפתור כדי להריץ שיבוץ אוטומטי על 2 חוסרים'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAutoFilled((v) => !v)}
                        className={`ui-btn ui-btn-sm ${
                          autoFilled ? 'ui-btn-ghost' : 'ui-btn-primary'
                        }`}
                      >
                        {autoFilled ? (
                          <>
                            <RotateCcw className="size-3.5" aria-hidden />
                            אפס הדגמה
                          </>
                        ) : (
                          <>
                            <Sparkles className="size-3.5" aria-hidden />
                            הרץ שיבוץ אוטומטי
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-sm">
                      <div className="rounded-xl border border-line bg-surface p-3">
                        <div className="mb-2 flex flex-col gap-0.5">
                          <span className="font-bold text-ink">בוקר</span>
                          <span className="tabular-nums text-[11px] text-ink-soft">07:00–15:00</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between rounded-lg bg-card px-2 py-1.5 ring-1 ring-line">
                            <span className="font-medium text-ink">סלקטור #01</span>
                            <span className="size-1.5 rounded-full bg-ok" />
                          </div>
                          <div className="flex items-center justify-between rounded-lg bg-card px-2 py-1.5 ring-1 ring-line">
                            <span className="font-medium text-ink">בקר #02</span>
                            <span className="size-1.5 rounded-full bg-ok" />
                          </div>
                          {autoFilled ? (
                            <div className="flex items-center justify-between rounded-lg bg-ok/10 px-2 py-1.5 ring-1 ring-ok/35 transition">
                              <span className="font-semibold text-ok">סלקטור #05</span>
                              <Check className="size-3 text-ok" aria-hidden />
                            </div>
                          ) : (
                            <div className="flex items-center justify-between rounded-lg border border-dashed border-danger/50 bg-danger/5 px-2 py-1.5 text-danger">
                              <span className="font-semibold">חוסר (1)</span>
                              <span className="text-[11px]">פנוי</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="rounded-xl border border-line bg-surface p-3">
                        <div className="mb-2 flex flex-col gap-0.5">
                          <span className="font-bold text-ink">צהריים</span>
                          <span className="tabular-nums text-[11px] text-ink-soft">15:00–23:00</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between rounded-lg bg-card px-2 py-1.5 ring-1 ring-line">
                            <span className="font-medium text-ink">סלקטור #03</span>
                            <span className="size-1.5 rounded-full bg-ok" />
                          </div>
                          <div className="flex items-center justify-between rounded-lg bg-card px-2 py-1.5 ring-1 ring-line">
                            <span className="font-medium text-ink">מאבטח #04</span>
                            <span className="size-1.5 rounded-full bg-ok" />
                          </div>
                          <div className="flex items-center justify-between rounded-lg bg-card px-2 py-1.5 ring-1 ring-line">
                            <span className="font-medium text-ink">ראש משמרת</span>
                            <span className="size-1.5 rounded-full bg-ok" />
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-accent/35 bg-accent/5 p-3">
                        <div className="mb-2 flex flex-col gap-0.5">
                          <span className="font-bold text-accent">מיוחדת ★</span>
                          <span className="tabular-nums text-[11px] text-accent">11:00–19:00</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between rounded-lg bg-card px-2 py-1.5 ring-1 ring-accent/25">
                            <span className="font-medium text-ink">בקר #06</span>
                            <span className="text-[11px] font-semibold text-accent">חופפת</span>
                          </div>
                          {autoFilled ? (
                            <div className="flex items-center justify-between rounded-lg bg-accent/15 px-2 py-1.5 ring-1 ring-accent/40 transition">
                              <span className="font-semibold text-accent">הארכה #01</span>
                              <span className="text-[11px] font-bold text-accent">+4ש׳</span>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between rounded-lg border border-dashed border-accent/50 bg-card px-2 py-1.5 text-accent">
                              <span className="font-semibold">חוסר שיא</span>
                              <span className="text-[11px]">ממתין</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Live Coverage meter */}
                    <div className="rounded-xl border border-line bg-surface p-3.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-ink">כיסוי שבועי אוטומטי</span>
                        <span
                          className={`tabular-nums font-bold ${
                            autoFilled ? 'text-ok' : 'text-accent'
                          }`}
                        >
                          {autoFilled ? '100% (8/8 משבצות)' : '75% (6/8 משבצות)'}
                        </span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            autoFilled ? 'w-full bg-ok' : 'w-[75%] bg-accent'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Tab 2: Interactive Availability Grid */}
                {demoTab === 'availability' ? (
                  <div className="space-y-4 p-5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-ink">
                          טבלת זמינות שבועית — לחץ על משבצת לשינוי
                        </p>
                        <p className="mt-0.5 text-sm text-ink-soft">
                          ירוק = זמין לשיבוץ · אדום = חסימה (מכסה: עד 3 בשבוע)
                        </p>
                      </div>
                      <Badge tone={blockedCount >= 3 ? 'warn' : 'ok'}>
                        {blockedCount}/3 חסימות
                      </Badge>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-separate border-spacing-1.5 text-center text-xs">
                        <thead>
                          <tr>
                            <th className="py-1 text-right text-[11px] font-semibold text-ink-soft">
                              משמרת
                            </th>
                            {DAYS.map((d) => (
                              <th key={d} className="py-1 font-bold text-ink">
                                יום {d}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {SHIFTS.map((shift, sIdx) => (
                            <tr key={shift}>
                              <td className="py-1 text-right font-semibold text-ink-soft">
                                {shift}
                              </td>
                              {DAYS.map((d, dIdx) => {
                                const isBlocked = !!blockedSlots[`${dIdx}-${sIdx}`]
                                return (
                                  <td key={d}>
                                    <button
                                      type="button"
                                      onClick={() => toggleSlot(dIdx, sIdx)}
                                      className={`flex w-full items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-bold transition ${
                                        isBlocked
                                          ? 'bg-danger/15 text-danger ring-1 ring-danger/35'
                                          : 'bg-ok/15 text-ok ring-1 ring-ok/30 hover:bg-ok/25'
                                      }`}
                                    >
                                      {isBlocked ? (
                                        <>
                                          <X className="size-3" aria-hidden />
                                          חסום
                                        </>
                                      ) : (
                                        <>
                                          <Check className="size-3" aria-hidden />
                                          זמין
                                        </>
                                      )}
                                    </button>
                                  </td>
                                )
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}

                {/* Tab 3: Interactive Shuttles by City */}
                {demoTab === 'shuttles' ? (
                  <div className="space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {['הכל', 'תל אביב', 'חיפה', 'ירושלים'].map((city) => (
                          <button
                            key={city}
                            type="button"
                            onClick={() => setSelectedCity(city)}
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                              selectedCity === city
                                ? 'bg-accent text-white'
                                : 'bg-surface-2 text-ink-soft hover:text-ink'
                            }`}
                          >
                            {city}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyShuttle}
                        className="ui-btn ui-btn-sm ui-btn-ghost"
                      >
                        {copiedShuttle ? (
                          <>
                            <Check className="size-3.5 text-ok" aria-hidden />
                            הועתק ל-WhatsApp
                          </>
                        ) : (
                          <>
                            <Copy className="size-3.5" aria-hidden />
                            העתק רשימה
                          </>
                        )}
                      </button>
                    </div>

                    <div className="space-y-2">
                      {filteredShuttles.map((route) => (
                        <div
                          key={route.city}
                          className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface-2/40 px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Bus className="size-3.5 text-accent" aria-hidden />
                              <span className="text-xs font-bold text-ink">{route.city}</span>
                              <span className="tabular-nums text-[11px] text-ink-soft">
                                איסוף {route.time}
                              </span>
                            </div>
                            <p className="mt-1 truncate text-[11px] text-ink-soft">
                              {route.stations}
                            </p>
                          </div>
                          <Badge tone="neutral">{route.count} נוסעים</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Bottom live bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 bg-surface px-5 py-3 text-xs text-ink-soft">
                  <span className="inline-flex items-center gap-1.5">
                    <Bell className="size-3 text-accent" aria-hidden />
                    תזכורת אוטומטית שעתיים לפני כל משמרת
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-ink">
                    <Users className="size-3 text-accent" aria-hidden />
                    סנכרון חי בין כל המודולים
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Key numbers / trust strip */}
        <section className="border-b border-line/60 bg-card">
          <div className="mx-auto grid w-full max-w-[1200px] grid-cols-2 gap-6 px-4 py-10 sm:px-6 md:grid-cols-4 md:gap-8 md:py-12">
            <div className="text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums text-ink">4</p>
              <p className="mt-1.5 text-sm text-ink-soft">מודולים תפעוליים במערכת אחת</p>
            </div>
            <div className="text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums text-ink">8 ש׳</p>
              <p className="mt-1.5 text-sm text-ink-soft">אכיפת מנוחה דו-כיוונית אוטומטית</p>
            </div>
            <div className="text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums text-ink">0</p>
              <p className="mt-1.5 text-sm text-ink-soft">חפיפות בין משמרות ומחלקות</p>
            </div>
            <div className="text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums text-ink">100%</p>
              <p className="mt-1.5 text-sm text-ink-soft">שליטה מהנייד ומהדסקטופ</p>
            </div>
          </div>
        </section>

        {/* Interactive Modules Playground */}
        <LandingModulesShowcase />

        {/* Before vs After Comparison */}
        <LandingComparison />

        {/* Interactive Features Grid */}
        <section id="features" className="mx-auto w-full max-w-[1200px] scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-[58ch]">
              <Badge tone="info">יכולות המערכת</Badge>
              <h2 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
                כל מה שצריך כדי לנהל משמרות בראש שקט
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-soft">
                סנן לפי תחום כדי לראות איך שיבוצון פותרת את האתגרים היומיומיים של ניהול צוותים.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFeatureCat(tab.id)
                    setShowAllFeatures(false)
                  }}
                  className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                    featureCat === tab.id
                      ? 'bg-accent text-white shadow-sm'
                      : 'bg-card text-ink-soft ring-1 ring-line hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {visibleFeatures.map((f) => {
              const Icon = f.icon
              return (
                <article
                  key={f.title}
                  className="ui-card flex flex-col gap-4 p-6 transition duration-150 hover:-translate-y-0.5 hover:border-accent/40"
                >
                  <div className="flex size-12 items-center justify-center rounded-xl bg-accent/10 text-accent">
                    <Icon className="size-6" aria-hidden />
                  </div>
                  <h3 className="font-display text-lg font-bold leading-snug text-ink">
                    {f.title}
                  </h3>
                  <p className="text-sm leading-7 text-ink-soft">{f.text}</p>
                </article>
              )
            })}
          </div>
          {filteredFeatures.length > 6 ? (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                className="ui-btn ui-btn-secondary landing-cta"
                onClick={() => setShowAllFeatures((open) => !open)}
              >
                {showAllFeatures ? 'הצגת פחות יכולות' : 'הצגת כל היכולות'}
              </button>
            </div>
          ) : null}
        </section>

        {/* Interactive How it works */}
        <section id="how" className="scroll-mt-24 border-y border-line/60 bg-bg">
          <div className="mx-auto w-full max-w-[1200px] px-4 py-20 sm:px-6 lg:py-28">
            <div className="max-w-[54ch]">
              <Badge tone="neutral">איך זה עובד</Badge>
              <h2 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
                שלושה שלבים מהגדרה ועד סידור מפורסם
              </h2>
            </div>

            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {STEPS.map((s, idx) => {
                const isActive = activeStep === idx
                return (
                  <button
                    key={s.num}
                    type="button"
                    onClick={() => setActiveStep(idx)}
                    className={`ui-card relative p-6 text-right transition ${
                      isActive
                        ? 'border-accent/60 bg-accent/[0.04] ring-1 ring-accent/25'
                        : 'hover:border-line'
                    }`}
                  >
                    <span
                      className={`font-display text-4xl font-extrabold tabular-nums ${
                        isActive ? 'text-accent' : 'text-accent/30'
                      }`}
                    >
                      {s.num}
                    </span>
                    <h3 className="mt-3 font-display text-lg font-bold text-ink">{s.title}</h3>
                    <p className="mt-3 text-sm leading-7 text-ink-soft">{s.text}</p>
                    <div
                      className={`mt-4 rounded-lg px-3 py-2 text-sm font-medium ${
                        isActive
                          ? 'bg-accent/10 text-accent'
                          : 'bg-surface text-ink-soft'
                      }`}
                    >
                      {s.highlight}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="mx-auto w-full max-w-[1200px] px-4 py-20 sm:px-6 lg:py-28">
          <div className="ui-card flex flex-col items-start justify-between gap-8 border-accent/30 bg-accent/[0.06] p-8 sm:flex-row sm:items-center sm:p-12">
            <div className="max-w-[52ch]">
              <h2 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
                מוכנים לעבור לסידור עבודה שעובד בשבילכם?
              </h2>
              <p className="mt-3 text-base leading-7 text-ink-soft">
                פתחו חשבון לארגון תוך דקה, או התחברו לחשבון הקיים שלכם כדי להמשיך לעבוד.
              </p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center">
              <Link to="/register" className="ui-btn ui-btn-primary landing-cta">
                הרשמה לארגון
                <ArrowLeft className="size-4" aria-hidden />
              </Link>
              <Link to="/login" className="ui-btn ui-btn-secondary landing-cta">
                התחברות
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Compact footer */}
      <footer className="border-t border-line/70 bg-bg">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm text-ink-soft sm:px-6">
          <div className="flex items-center gap-2">
            <BrandMark className="size-6" />
            <span className="font-semibold text-ink">שיבוצון</span>
            <span>· מערכת סידור עבודה ושיבוץ עמדות</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/privacy" className="inline-flex items-center gap-1 transition hover:text-ink">
              <Lock className="size-3" aria-hidden />
              פרטיות ואבטחת מידע
            </Link>
            <Link to="/login" className="transition hover:text-ink">
              התחברות
            </Link>
            <Link to="/register" className="transition hover:text-ink">
              הרשמה
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
