import { useState } from 'react'
import {
  ArrowLeft,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Layers,
  Lock,
  Map,
  Printer,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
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
    title: 'שיבוץ אוטומטי לעמדות',
    text: 'ממלא כל נתיב לפי הסמכה, תקן וקושי, ומשאיר אפשרות לתקן ידנית על הלוח.',
  },
  {
    icon: RotateCcw,
    category: 'algorithm' as const,
    title: 'רוטציה הוגנת בין עמדות',
    text: 'מעדיף מי שלא ישב לאחרונה באותו נתיב, ומאזן עומס בין משמרות בוקר, צהריים ולילה.',
  },
  {
    icon: ShieldCheck,
    category: 'algorithm' as const,
    title: 'הסמכות ותקן לכל עמדה',
    text: 'לעמדה נכנס רק מי שעומד בדרישות שלה, ובלי לחרוג ממספר האנשים שהנתיב צריך.',
  },
  {
    icon: SlidersHorizontal,
    category: 'operations' as const,
    title: 'שיבוץ ידני על לוח המשמרת',
    text: 'אפשר להזיז אדם בין עמדות, לנעול נתיב ולפתוח אותו מחדש בלי לאבד את שאר השיבוץ.',
  },
  {
    icon: FileSpreadsheet,
    category: 'algorithm' as const,
    title: 'הסבר לכל שיבוץ',
    text: 'לכל אדם מופיע למה הוא שובץ לעמדה: מי ישב שם לאחרונה, כמה זמן עבר, ומה העומס מול המועמד הבא.',
  },
  {
    icon: Layers,
    category: 'operations' as const,
    title: 'סבבים והחלפת עמדות',
    text: 'במשמרת עם סבבים העמדות מתחלפות לאורך היום, בלי להשאיר את אותו אדם באותו נתיב שני סבבים ברצף.',
  },
  {
    icon: Clock,
    category: 'operations' as const,
    title: 'חלונות שעות על השיבוץ',
    text: 'אפשר להתחיל מוקדם, לסיים מוקדם או להאריך עמדה נקודתית, והלוח נשאר לפי השעות האמיתיות.',
  },
  {
    icon: Map,
    category: 'operations' as const,
    title: 'מפת עמדות חיה',
    text: 'רואים מי יושב בכל עמדה עכשיו, אילו נתיבים פתוחים, ומה השתנה באמצע המשמרת.',
  },
  {
    icon: Users,
    category: 'team' as const,
    title: 'נוכחות לפני השיבוץ',
    text: 'רק מי שסומן כנוכח נכנס לשיבוץ העמדות, כך שהלוח משקף את הצוות שנמצא במשמרת.',
  },
  {
    icon: BarChart3,
    category: 'operations' as const,
    title: 'היסטוריה ומעקב נתיבים',
    text: 'כל שיבוץ שמור נשאר זמין לפתיחה, להשוואה ולבדיקת העומס שכל אדם צבר בעמדות.',
  },
  {
    icon: Printer,
    category: 'team' as const,
    title: 'הדפסה של לוח העמדות',
    text: 'אפשר להדפיס את השיבוץ לתלייה, עם העמדות והאנשים ששובצו לכל אחת מהן.',
  },
  {
    icon: Layers,
    category: 'team' as const,
    title: 'סלקטורים, בודקים ומאבטחים',
    text: 'שיבוץ העמדות עובד לכל מחלקה לפי הכללים שלה. סידור העבודה נשאר מודול נפרד לצד השיבוץ.',
  },
] as const

const CATEGORY_TABS: { id: FeatureCategory; label: string }[] = [
  { id: 'all', label: 'כל היכולות (12)' },
  { id: 'algorithm', label: 'שיבוץ ואלגוריתם' },
  { id: 'operations', label: 'לוח ותפעול' },
  { id: 'team', label: 'צוות ועמדות' },
]

const STEPS = [
  {
    num: '01',
    title: 'מגדירים עמדות, תקנים והסמכות',
    text: 'קובעים אילו נתיבים פעילים, כמה אנשים צריך בכל עמדה, ואילו הסמכות נדרשות כדי לשבת בה.',
    highlight: 'עמדות קשות, בינוניות וקלות, כולל עמדת מנהל השער.',
  },
  {
    num: '02',
    title: 'מסמנים מי נוכח במשמרת',
    text: 'בוחרים את הצוות שנמצא היום, ואת מי שמתחיל או מסיים בשעה אחרת משאר המשמרת.',
    highlight: 'רק הנוכחים נכנסים לשיבוץ העמדות.',
  },
  {
    num: '03',
    title: 'משבצים לעמדות ומפרסמים את הלוח',
    text: 'המערכת משבצת אוטומטית לפי רוטציה והוגנות, ואפשר לתקן ידנית, להסביר כל בחירה ולשמור את המשמרת.',
    highlight: 'לוח עמדות מוכן להדפסה, להיסטוריה ולמעקב חי.',
  },
] as const

const BOARD_LANES = [
  { name: 'מנהל שער', intensity: 'בינוני', person: 'שי', filled: true },
  { name: 'נתיב 9-10', intensity: 'קשה', person: 'רונית', filled: true },
  { name: 'נתיב 11-12', intensity: 'קשה', person: 'עדי', filled: false },
  { name: 'נתיב 13-14', intensity: 'קל', person: 'עדן', filled: true },
  { name: 'מכס', intensity: 'קל', person: 'ליטבק', filled: true },
] as const

const ROTATION_ROWS = [
  { lane: 'נתיב 9-10', last: 'רונית', next: 'עדי', gap: 'לפני 6 ימים' },
  { lane: 'נתיב 11-12', last: 'שיר', next: 'רונית', gap: 'לפני 4 ימים' },
  { lane: 'נתיב 13-14', last: 'עדן', next: 'ליטבק', gap: 'לפני 8 ימים' },
] as const

type DemoTab = 'board' | 'rotation' | 'explain'

export function LandingPage() {
  const [demoTab, setDemoTab] = useState<DemoTab>('board')
  const [autoFilled, setAutoFilled] = useState(false)
  const [rotationStep, setRotationStep] = useState(0)
  const [featureCat, setFeatureCat] = useState<FeatureCategory>('all')
  const [showAllFeatures, setShowAllFeatures] = useState(false)
  const [activeStep, setActiveStep] = useState<number>(0)

  const filteredFeatures =
    featureCat === 'all'
      ? FEATURES
      : FEATURES.filter((f) => f.category === featureCat)
  const visibleFeatures =
    showAllFeatures || filteredFeatures.length <= 6
      ? filteredFeatures
      : filteredFeatures.slice(0, 6)

  const filledCount = BOARD_LANES.filter((lane) => lane.filled || autoFilled).length

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <header className="sticky top-0 z-40 w-full border-b border-line/70 bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1200px] items-center justify-between gap-3 px-4 py-3.5 sm:gap-4 sm:px-6 sm:py-4">
          <Link to="/" className="flex items-center gap-2.5">
            <BrandMark className="size-9" />
            <div>
              <span className="block font-display text-lg font-bold leading-tight text-ink">
                שיבוצון
              </span>
              <span className="block text-[11px] text-ink-soft">
                שיבוץ עמדות לצוותי שטח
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
        <section className="relative overflow-hidden border-b border-line/60">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[720px] -translate-x-1/2 rounded-full bg-accent/[0.08] blur-3xl"
          />
          <div className="relative mx-auto grid w-full max-w-[1200px] items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-16 lg:py-24">
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-3.5 py-1.5 text-sm font-semibold text-accent">
                <Sparkles className="size-4" aria-hidden />
                מערכת שיבוץ העמדות לסלקטורים, בודקים ומאבטחים
              </div>

              <h1 className="mt-6 font-display text-[2.15rem] font-extrabold leading-[1.18] tracking-[-0.025em] text-ink sm:text-5xl lg:text-[3.35rem]">
                שיבוץ עמדות הוגן, לפי הסמכה ורוטציה —{' '}
                <span className="text-accent">בלחיצת כפתור אחת.</span>
              </h1>

              <p className="mt-5 max-w-[46ch] text-base leading-8 text-ink-soft sm:text-lg">
                מי יושב בכל נתיב נקבע לפי תקן, הסמכה ומי שהיה רחוק מהעמדה. אפשר לשבץ אוטומטית, לתקן על הלוח, ולראות הסבר לכל בחירה.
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
                ההרשמה לוקחת דקה, ואפשר להתנסות בלוח העמדות כאן לפני שנכנסים.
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

            <div id="preview" className="scroll-mt-24 lg:col-span-6">
              <div className="ui-card overflow-hidden p-0 shadow-lg">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-surface px-4 py-3.5">
                  <div className="flex items-center gap-1 rounded-xl bg-card p-1 ring-1 ring-line">
                    {(
                      [
                        { id: 'board', label: 'לוח עמדות' },
                        { id: 'rotation', label: 'רוטציה' },
                        { id: 'explain', label: 'הסבר שיבוץ' },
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
                  <Badge tone="ok">הדגמה פעילה</Badge>
                </div>

                {demoTab === 'board' ? (
                  <div className="space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-ink">
                          משמרת צהריים · שיבוץ עמדות
                        </p>
                        <p className="mt-0.5 text-sm text-ink-soft">
                          {autoFilled
                            ? 'העמדה הריקה מולאה לפי רוטציה, בלי להחזיר את מי שישב שם לאחרונה'
                            : 'לחצו כדי לשבץ אוטומטית את העמדה שעדיין ריקה'}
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
                            שיבוץ אוטומטי
                          </>
                        )}
                      </button>
                    </div>

                    <div className="overflow-hidden rounded-xl border border-line">
                      <div className="grid grid-cols-[1.2fr_0.7fr_1fr] bg-surface px-3 py-2 text-xs font-semibold text-ink-soft">
                        <span>עמדה</span>
                        <span>עצימות</span>
                        <span>משובץ</span>
                      </div>
                      {BOARD_LANES.map((lane) => {
                        const filled = lane.filled || autoFilled
                        return (
                          <div
                            key={lane.name}
                            className="grid grid-cols-[1.2fr_0.7fr_1fr] items-center border-t border-line px-3 py-2.5 text-sm"
                          >
                            <span className="font-semibold text-ink">{lane.name}</span>
                            <span className="text-ink-soft">{lane.intensity}</span>
                            {filled ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                                {lane.person}
                                {!lane.filled ? (
                                  <Check className="size-3.5 text-ok" aria-hidden />
                                ) : null}
                              </span>
                            ) : (
                              <span className="font-semibold text-danger">עמדה ריקה</span>
                            )}
                          </div>
                        )
                      })}
                    </div>

                    <div className="rounded-xl border border-line bg-surface p-3.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-ink">עמדות מאוישות</span>
                        <span
                          className={`tabular-nums font-bold ${
                            autoFilled ? 'text-ok' : 'text-accent'
                          }`}
                        >
                          {filledCount}/{BOARD_LANES.length}
                        </span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            autoFilled ? 'w-full bg-ok' : 'w-4/5 bg-accent'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                ) : null}

                {demoTab === 'rotation' ? (
                  <div className="space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-ink">רוטציה בין עמדות</p>
                        <p className="mt-0.5 text-sm text-ink-soft">
                          המועמד הבא הוא מי שהיה רחוק יותר מהנתיב
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRotationStep((step) => step + 1)}
                        className="ui-btn ui-btn-sm ui-btn-primary"
                      >
                        <RotateCcw className="size-3.5" aria-hidden />
                        סבב הבא
                      </button>
                    </div>
                    <div className="space-y-2">
                      {ROTATION_ROWS.map((row, index) => {
                        const rotated = (index + rotationStep) % ROTATION_ROWS.length
                        const current = ROTATION_ROWS[rotated]
                        return (
                          <div
                            key={row.lane}
                            className="rounded-xl border border-line bg-surface px-3.5 py-3"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-sm font-bold text-ink">{row.lane}</span>
                              <span className="text-xs text-ink-soft">{current.gap}</span>
                            </div>
                            <p className="mt-1 text-sm text-ink-soft">
                              ישב לאחרונה: {current.last} · הבא בתור: {current.next}
                            </p>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : null}

                {demoTab === 'explain' ? (
                  <div className="space-y-3 p-5">
                    <div>
                      <p className="text-sm font-bold text-ink">למה עדי שובצה לנתיב 11-12</p>
                      <p className="mt-0.5 text-sm text-ink-soft">
                        ההסבר נשמר עם השיבוץ ואפשר לפתוח אותו שוב מהלוח
                      </p>
                    </div>
                    {[
                      'יש לה את ההסמכות שהנתיב דורש, והתקן של העמדה עדיין לא מלא.',
                      'שיר ישבה בנתיב הזה לאחרונה, ולכן עדי קיבלה עדיפות.',
                      'העומס שלה במשמרות האחרונות נמוך יותר משל המועמד הבא.',
                    ].map((reason) => (
                      <div
                        key={reason}
                        className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3.5 py-3 text-sm leading-6 text-ink"
                      >
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
                        <span>{reason}</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 bg-surface px-5 py-3 text-xs text-ink-soft">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="size-3 text-accent" aria-hidden />
                    הסמכה ותקן נשמרים בכל שיבוץ
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-ink">
                    <Users className="size-3 text-accent" aria-hidden />
                    שיבוץ ידני נשאר זמין על הלוח
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-b border-line/60 bg-card">
          <div className="mx-auto grid w-full max-w-[1200px] grid-cols-2 gap-6 px-4 py-10 sm:px-6 md:grid-cols-4 md:gap-8 md:py-12">
            <div className="text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums text-ink">3</p>
              <p className="mt-1.5 text-sm text-ink-soft">מחלקות לשיבוץ עמדות</p>
            </div>
            <div className="text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums text-ink">28</p>
              <p className="mt-1.5 text-sm text-ink-soft">ימי רוטציה שנבדקים לפני שיבוץ</p>
            </div>
            <div className="text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums text-ink">14</p>
              <p className="mt-1.5 text-sm text-ink-soft">ימי עומס ומנוחה לכל אדם</p>
            </div>
            <div className="text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums text-ink">100%</p>
              <p className="mt-1.5 text-sm text-ink-soft">שליטה מהנייד ומהדסקטופ</p>
            </div>
          </div>
        </section>

        <LandingModulesShowcase />

        <LandingComparison />

        <section id="features" className="mx-auto w-full max-w-[1200px] scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-[58ch]">
              <Badge tone="info">יכולות המערכת</Badge>
              <h2 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
                כל מה שצריך כדי לשבץ עמדות בראש שקט
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-soft">
                סננו לפי תחום כדי לראות איך שיבוצון בונה לוח עמדות הוגן וברור.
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

        <section id="how" className="scroll-mt-24 border-y border-line/60 bg-bg">
          <div className="mx-auto w-full max-w-[1200px] px-4 py-20 sm:px-6 lg:py-28">
            <div className="max-w-[54ch]">
              <Badge tone="neutral">איך זה עובד</Badge>
              <h2 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
                שלושה שלבים עד לוח עמדות מוכן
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

        <section className="mx-auto w-full max-w-[1200px] px-4 py-20 sm:px-6 lg:py-28">
          <div className="ui-card flex flex-col items-start justify-between gap-8 border-accent/30 bg-accent/[0.06] p-8 sm:flex-row sm:items-center sm:p-12">
            <div className="max-w-[52ch]">
              <h2 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
                מוכנים לשבץ עמדות בלי לבנות את הלוח ידנית?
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

      <footer className="border-t border-line/70 bg-bg">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm text-ink-soft sm:px-6">
          <div className="flex items-center gap-2">
            <BrandMark className="size-6" />
            <span className="font-semibold text-ink">שיבוצון</span>
            <span>· מערכת שיבוץ עמדות</span>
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
