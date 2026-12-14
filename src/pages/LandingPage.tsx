import { useEffect, useRef, useState } from 'react'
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

type FeatureCategory = 'all' | 'assignment' | 'operations' | 'reports' | 'manage'

const FEATURES = [
  {
    icon: Sparkles,
    category: 'assignment' as const,
    title: 'שיבוץ אוטומטי',
    text: 'מריצים שיבוץ כנקודת פתיחה. המערכת ממלאת עמדות לפי הסמכה, תקן, קושי ורוטציה, עם סרגל התקדמות עד שהלוח מוכן.',
  },
  {
    icon: SlidersHorizontal,
    category: 'assignment' as const,
    title: 'שיבוץ ידני על הלוח',
    text: 'אפשר להזיז אדם בין עמדות, לנעול נתיב ולפתוח אותו מחדש. בשיבוץ ידני מי שחסר הסמכה מסומן על הלוח.',
  },
  {
    icon: FileSpreadsheet,
    category: 'assignment' as const,
    title: 'הסבר לכל שיבוץ',
    text: 'לכל אדם ששובץ יש הסבר למה הוא נבחר: מי ישב אחרון בעמדה, כמה זמן עבר, ומה העומס מול המועמד הבא.',
  },
  {
    icon: Layers,
    category: 'assignment' as const,
    title: 'סבבים או עמדה לכל המשמרת',
    text: 'לכל מחלקה אפשר לבחור אם האנשים נשארים בנתיב אחד או מתחלפים בסבבים. סלקטור לא נשאר באותו נתיב שני סבבים ברצף.',
  },
  {
    icon: Clock,
    category: 'assignment' as const,
    title: 'שעות אישיות ויציאה מוקדמת',
    text: 'אפשר לתת חלון שעות אישי, לסמן איחור או יציאה מוקדמת, והעומס מחושב לפי השעות שבאמת ישבו בעמדה.',
  },
  {
    icon: RotateCcw,
    category: 'assignment' as const,
    title: 'מילוי חוזר באמצע המשמרת',
    text: 'כשמישהו יורד באמצע, המערכת מציעה איך למלא את העמדות שוב. אפשר לאשר את ההצעה או לתקן ידנית.',
  },
  {
    icon: Lock,
    category: 'assignment' as const,
    title: 'חתימה, נעילה וגרסאות',
    text: 'בסגירת משמרת הלוח ננעל בחתימה. משמרות פתוחות אפשר לנעול יחד, ואפשר לשחזר גרסה קודמת של שיבוץ.',
  },
  {
    icon: Printer,
    category: 'assignment' as const,
    title: 'ייצוא, הדפסה ושיתוף',
    text: 'אחרי שמירה אפשר לייצא תמונת לוח, להדפיס לתלייה, ולהכין טקסט לשיתוף עם העמדות והאנשים.',
  },
  {
    icon: Map,
    category: 'operations' as const,
    title: 'מפת עמדות חיה',
    text: 'מפה של העמדות והכיסוי לפי השיבוץ השמור, כולל מי חסר בעמדה ומי לא משובץ בסבב הנוכחי.',
  },
  {
    icon: BarChart3,
    category: 'operations' as const,
    title: 'מעקב נתיבים',
    text: 'מפת חום של כמה פעמים כל אדם ישב בכל נתיב, עם סינון, מיון והשוואת עומס לממוצע הצוות.',
  },
  {
    icon: ShieldCheck,
    category: 'operations' as const,
    title: 'אירועים ותקלות',
    text: 'יומן אירועים תפעוליים ותקלות ציוד, עם חומרה, סטטוס וטיפול. דיווחי עובדים נפתחים אחרי אישור מנהל.',
  },
  {
    icon: FileSpreadsheet,
    category: 'operations' as const,
    title: 'תדריכים ובנק שאלות',
    text: 'סעיפי תדריך משותפים לצוות, ובנק שאלות ותשובות לתדרוך ולתרגול.',
  },
  {
    icon: Clock,
    category: 'operations' as const,
    title: 'ביטולים, ציוד ומסירת משמרת',
    text: 'מעקב אחרי אי־הגעות, ביטולים ויציאות מוקדמות, בקשות ציוד, ומסירה מוכנה למשמרת הבאה.',
  },
  {
    icon: Users,
    category: 'operations' as const,
    title: 'עמילי מכס',
    text: 'מאגר חברות ואנשי קשר עם מספרים לחיוג מהיר, ככלי עזר לתפעול היומיומי.',
  },
  {
    icon: BarChart3,
    category: 'reports' as const,
    title: 'סטטיסטיקות ואנליזה',
    text: 'עומס לפי בוקר, צהריים ולילה, פער הוגנות בין אנשים, ואירועים כמו חזרה מהירה לאותה עמדה. אפשר לייצא לאקסל.',
  },
  {
    icon: FileSpreadsheet,
    category: 'reports' as const,
    title: 'היסטוריית שיבוצים',
    text: 'כל משמרת שמורה נשארת לפתיחה, להשוואה ולשחזור גרסה קודמת.',
  },
  {
    icon: FileSpreadsheet,
    category: 'reports' as const,
    title: 'שכר, נוכחות ויומן פעולות',
    text: 'סיכום שעות ונוכחות לייצוא, ויומן שמראה מי שינה מה ומתי, כולל לפני ואחרי.',
  },
  {
    icon: Users,
    category: 'manage' as const,
    title: 'אנשים, נתיבים והסמכות',
    text: 'מאגר כוח אדם עם פרופיל והסמכות, נתיבים עם תקן ועוצמה, וקטלוג הסמכות שקובע מי כשיר לכל עמדה.',
  },
  {
    icon: Clock,
    category: 'manage' as const,
    title: 'משמרות ושעות אישיות',
    text: 'מגדירים מתי כל משמרת מתחילה ונגמרת, ושומרים חלונות שעות אישיים שמופיעים בבחירת המשמרת.',
  },
  {
    icon: ShieldCheck,
    category: 'manage' as const,
    title: 'מנהלים, הרשאות ופורטל עובדים',
    text: 'מנהל הארגון קובע גישה לכל מודול. לעובדים יש פורטל אישי, ולארגון יש הגדרות שיבוץ לכל מחלקה.',
  },
  {
    icon: Layers,
    category: 'manage' as const,
    title: 'סידור עבודה',
    text: 'מודול נפרד לסידור משמרות: תקופות, אילוצים, חופשות, החלפות, נוכחות, הסעות ודוחות סידור.',
  },
] as const

const CATEGORY_TABS: { id: FeatureCategory; label: string }[] = [
  { id: 'all', label: `כל היכולות (${FEATURES.length})` },
  { id: 'assignment', label: 'שיבוץ עמדות' },
  { id: 'operations', label: 'תפעול' },
  { id: 'reports', label: 'דוחות' },
  { id: 'manage', label: 'ניהול' },
]

const CAPABILITY_GROUPS = [
  {
    title: 'שיבוץ עמדות',
    items: [
      'שיבוץ אוטומטי ושיבוץ ידני',
      'הסבר לכל שיבוץ',
      'סבבים והחלפת צהריים',
      'שעות אישיות ויציאה מוקדמת',
      'מילוי חוזר באמצע המשמרת',
      'חתימה, נעילה ושחזור גרסאות',
      'ייצוא לוח, הדפסה ושיתוף',
    ],
  },
  {
    title: 'תפעול',
    items: [
      'מפת עמדות חיה',
      'מעקב נתיבים',
      'אירועים ותקלות',
      'תדריכים ובנק שאלות',
      'ביטולים וחוסרים',
      'בקשות ציוד',
      'מסירת משמרת',
      'נעילת משמרות',
      'עמילי מכס',
    ],
  },
  {
    title: 'דוחות',
    items: [
      'מרכז דוחות',
      'סטטיסטיקות ואנליזה',
      'היסטוריית שיבוצים',
      'שכר ונוכחות',
      'יומן פעולות',
    ],
  },
  {
    title: 'ניהול',
    items: [
      'אנשים ופרופילים',
      'נתיבים ועמדות',
      'קטלוג הסמכות',
      'מודלי משמרות',
      'שעות אישיות',
      'ניהול מנהלים והרשאות',
      'הגדרות שיבוץ',
      'פורטל עובדים',
    ],
  },
  {
    title: 'סידור עבודה',
    items: [
      'תקופות סידור ולוח שבועי',
      'אילוצים וזמינות',
      'חופשות',
      'בקשות והחלפות',
      'נוכחות מחלקות',
      'הסעות',
      'דוחות סידור',
    ],
  },
] as const

const STEPS = [
  {
    num: '01',
    title: 'מגדירים עמדות, תקנים והסמכות',
    text: 'קובעים אילו נתיבים פעילים, כמה אנשים צריך בכל עמדה, ואילו הסמכות נדרשות כדי לשבת בה.',
    highlight: 'עמדות קשות, בינוניות וקלות, כל אחת עם תקן משלה.',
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
  { code: 'א1', name: 'עמדת אלון', intensity: 'בינוני', person: 'נועה אלמוג', filled: true },
  { code: 'א2', name: 'עמדת נחל', intensity: 'קשה', person: 'יואב ברק', filled: true },
  { code: 'ב1', name: 'עמדת גפן', intensity: 'קשה', person: 'מאיה שקד', filled: false },
  { code: 'ב2', name: 'עמדת רימון', intensity: 'קל', person: 'איתי גפן', filled: true },
  { code: 'ג1', name: 'עמדת תמר', intensity: 'קל', person: 'תמר רימון', filled: true },
] as const

const ROTATION_ROWS = [
  { lane: 'עמדת נחל', last: 'יואב ברק', next: 'מאיה שקד', gap: 'לפני 6 ימים' },
  { lane: 'עמדת גפן', last: 'ליאור נחל', next: 'יואב ברק', gap: 'לפני 4 ימים' },
  { lane: 'עמדת רימון', last: 'איתי גפן', next: 'תמר רימון', gap: 'לפני 8 ימים' },
] as const

type DemoTab = 'board' | 'rotation' | 'explain'

const MARQUEE = [
  'שיבוץ אוטומטי',
  'שיבוץ ידני על הלוח',
  'הסבר לכל שיבוץ',
  'סבבים והחלפת צהריים',
  'שעות אישיות',
  'מילוי חוזר',
  'מפת עמדות חיה',
  'מעקב נתיבים',
  'חתימה ונעילה',
  'ייצוא והדפסה',
  'היסטוריית שיבוצים',
  'הסמכות ותקן',
] as const

function useLandingMotion(rootRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) return

    root.classList.add('landing-motion')
    const targets = root.querySelectorAll<HTMLElement>(
      '.landing-feature, .landing-stat, .landing-dept-panel, .landing-dept-tab, .ui-card, .landing-board-stage, .landing-cta-band, .landing-hero-copy',
    )
    targets.forEach((node, index) => {
      node.classList.add('landing-reveal')
      node.style.setProperty('--reveal-delay', `${Math.min(index % 6, 5) * 70}ms`)
    })

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in')
            observer.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.16, rootMargin: '0px 0px -8% 0px' },
    )
    targets.forEach((node) => observer.observe(node))

    const onMove = (event: PointerEvent) => {
      const rect = root.getBoundingClientRect()
      root.style.setProperty('--spot-x', `${event.clientX - rect.left}px`)
      root.style.setProperty('--spot-y', `${event.clientY + window.scrollY}px`)
    }
    root.addEventListener('pointermove', onMove)

    const stage = root.querySelector<HTMLElement>('.landing-board-stage')
    const board = root.querySelector<HTMLElement>('.landing-board')
    const onTilt = (event: PointerEvent) => {
      if (!stage || !board || event.pointerType === 'touch') return
      const box = stage.getBoundingClientRect()
      const x = (event.clientX - box.left) / box.width - 0.5
      const y = (event.clientY - box.top) / box.height - 0.5
      board.style.transform = `rotateY(${x * -10}deg) rotateX(${y * 8}deg) translateY(-4px)`
    }
    const onLeave = () => {
      if (board) board.style.transform = ''
    }
    stage?.addEventListener('pointermove', onTilt)
    stage?.addEventListener('pointerleave', onLeave)

    const counters = root.querySelectorAll<HTMLElement>('[data-count]')
    const countObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const el = entry.target as HTMLElement
        const end = Number(el.dataset.count || '0')
        const suffix = el.dataset.suffix || ''
        const start = performance.now()
        const tick = (now: number) => {
          const progress = Math.min(1, (now - start) / 900)
          const eased = 1 - (1 - progress) ** 3
          el.textContent = `${Math.round(end * eased)}${suffix}`
          if (progress < 1) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
        countObserver.unobserve(el)
      }
    }, { threshold: 0.6 })
    counters.forEach((node) => countObserver.observe(node))

    return () => {
      observer.disconnect()
      countObserver.disconnect()
      root.removeEventListener('pointermove', onMove)
      stage?.removeEventListener('pointermove', onTilt)
      stage?.removeEventListener('pointerleave', onLeave)
      root.classList.remove('landing-motion')
    }
  }, [rootRef])
}

export function LandingPage() {
  const rootRef = useRef<HTMLDivElement>(null)
  useLandingMotion(rootRef)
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
    <div ref={rootRef} className="landing-page flex min-h-dvh flex-col text-text">
      <div className="landing-aurora" aria-hidden>
        <span className="landing-orb landing-orb-a" />
        <span className="landing-orb landing-orb-b" />
        <span className="landing-orb landing-orb-c" />
      </div>
      <header className="landing-header sticky top-0 z-40 w-full">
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
            <a href="#capabilities" className="transition hover:text-ink">
              מה יש במערכת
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
        <section className="landing-hero">
          <div className="relative mx-auto grid w-full max-w-[1200px] items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-16 lg:py-24">
            <div className="landing-hero-copy lg:col-span-6">
              <div className="landing-kicker">
                <Sparkles className="size-4" aria-hidden />
                לוח שיבוץ עמדות לצוותי שטח
              </div>

              <h1 className="mt-6 font-display text-[2.15rem] font-extrabold leading-[1.18] tracking-[-0.025em] sm:text-5xl lg:text-[3.35rem]">
                שיבוץ עמדות הוגן, לפי הסמכה ורוטציה —{' '}
                <span className="landing-shine">בלחיצת כפתור אחת.</span>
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

            <div id="preview" className="landing-board-stage scroll-mt-24 lg:col-span-6">
              <span className="landing-float landing-float-a">הסמכה</span>
              <span className="landing-float landing-float-b">תקן</span>
              <span className="landing-float landing-float-c">רוטציה</span>
              <div className="landing-board">
                <div className="landing-board-bar">
                  <div className="flex items-center gap-1 rounded-full bg-black/15 p-1">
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
                        className={`landing-tab ${demoTab === t.id ? 'is-active' : ''}`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <span className="rounded-full bg-[var(--color-brand-button)] px-2.5 py-1 text-xs font-bold text-white">
                    הדגמה פיקטיבית
                  </span>
                </div>

                {demoTab === 'board' ? (
                  <div className="space-y-4 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold">
                          משמרת צהריים · לוח לדוגמה
                        </p>
                        <p className="mt-0.5 text-sm opacity-75">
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

                    <div className="space-y-2">
                      {BOARD_LANES.map((lane) => {
                        const filled = lane.filled || autoFilled
                        return (
                          <div
                            key={lane.name}
                            className={`landing-slot ${filled ? 'is-filled' : 'is-empty'}`}
                          >
                            <span className="landing-post">{lane.code}</span>
                            <div>
                              <p className="text-sm font-bold">{lane.name}</p>
                              <p className="text-xs opacity-70">{lane.intensity}</p>
                            </div>
                            {filled ? (
                              <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                                {lane.person}
                                {!lane.filled ? (
                                  <Check className="size-3.5 text-[var(--landing-amber)]" aria-hidden />
                                ) : null}
                              </span>
                            ) : (
                              <span className="text-sm font-bold text-[var(--landing-amber)]">עמדה ריקה</span>
                            )}
                          </div>
                        )
                      })}
                    </div>

                    <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold">עמדות מאוישות</span>
                        <span className="tabular-nums font-bold text-[var(--landing-amber)]">
                          {filledCount}/{BOARD_LANES.length}
                        </span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/20">
                        <div
                          className={`h-full rounded-full bg-[var(--landing-amber)] transition-all duration-500 ${
                            autoFilled ? 'w-full' : 'w-4/5'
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
                        <p className="text-sm font-bold">רוטציה בין עמדות</p>
                        <p className="mt-0.5 text-sm opacity-75">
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
                            className="landing-slot is-filled"
                          >
                            <span className="landing-post">{String(index + 1).padStart(2, '0')}</span>
                            <div>
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-sm font-bold">{current.lane}</span>
                                <span className="text-xs opacity-70">{current.gap}</span>
                              </div>
                              <p className="mt-1 text-sm opacity-80">
                                ישב לאחרונה: {current.last} · הבא בתור: {current.next}
                              </p>
                            </div>
                            <span />
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : null}

                {demoTab === 'explain' ? (
                  <div className="space-y-3 p-5">
                    <div>
                      <p className="text-sm font-bold">למה מאיה שקד שובצה לעמדת גפן</p>
                      <p className="mt-0.5 text-sm opacity-75">
                        ההסבר נשמר עם השיבוץ ואפשר לפתוח אותו שוב מהלוח
                      </p>
                    </div>
                    {[
                      'יש לה את ההסמכות שהעמדה דורשת, והתקן עדיין לא מלא.',
                      'ליאור נחל ישב בעמדה הזו לאחרונה, ולכן מאיה קיבלה עדיפות.',
                      'העומס שלה במשמרות האחרונות נמוך יותר משל המועמד הבא.',
                    ].map((reason) => (
                      <div
                        key={reason}
                        className="landing-slot is-filled text-sm leading-6"
                      >
                        <CheckCircle2 className="size-4 shrink-0 text-[var(--landing-amber)]" aria-hidden />
                        <span>{reason}</span>
                        <span />
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-5 py-3 text-xs opacity-80">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="size-3 text-[var(--landing-amber)]" aria-hidden />
                    הסמכה ותקן נשמרים בכל שיבוץ
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Users className="size-3 text-[var(--landing-amber)]" aria-hidden />
                    שיבוץ ידני נשאר זמין על הלוח
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="landing-stats border-b border-[var(--landing-line)]">
          <div className="mx-auto grid w-full max-w-[1200px] grid-cols-2 gap-4 px-4 py-10 sm:px-6 md:grid-cols-4 md:gap-5 md:py-12">
            <div className="landing-stat text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums" data-count="3">3</p>
              <p className="mt-1.5 text-sm opacity-75">מחלקות לשיבוץ עמדות</p>
            </div>
            <div className="landing-stat text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums" data-count="28">28</p>
              <p className="mt-1.5 text-sm opacity-75">ימי רוטציה שנבדקים לפני שיבוץ</p>
            </div>
            <div className="landing-stat text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums" data-count="14">14</p>
              <p className="mt-1.5 text-sm opacity-75">ימי עומס ומנוחה לכל אדם</p>
            </div>
            <div className="landing-stat text-center">
              <p className="font-display text-3xl font-extrabold tabular-nums" data-count="100" data-suffix="%">100%</p>
              <p className="mt-1.5 text-sm opacity-75">שליטה מהנייד ומהדסקטופ</p>
            </div>
          </div>
        </section>

        <div className="landing-marquee" aria-hidden>
          <div className="landing-marquee-track">
            {[...MARQUEE, ...MARQUEE].map((item, index) => (
              <span key={`${item}-${index}`}>{item}</span>
            ))}
          </div>
        </div>

        <LandingModulesShowcase />

        <LandingComparison />

        <section id="features" className="mx-auto w-full max-w-[1200px] scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-[58ch]">
              <Badge tone="info">יכולות המערכת</Badge>
              <h2 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
                היכולות האמיתיות של שיבוצון
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-soft">
                אלה המסכים והפעולות שקיימים במערכת, לפי שיבוץ עמדות, תפעול, דוחות וניהול.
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
                      ? 'bg-[var(--color-brand-button)] text-white shadow-sm'
                      : 'bg-[var(--landing-card)] text-ink-soft ring-1 ring-[var(--landing-line)] hover:text-ink'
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
                  className="landing-feature flex flex-col gap-4"
                >
                  <div className="flex size-12 items-center justify-center rounded-2xl bg-[var(--landing-amber-soft)] text-[var(--landing-board)]">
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

        <section id="capabilities" className="scroll-mt-24 border-y border-[var(--landing-line)]">
          <div className="mx-auto w-full max-w-[1200px] px-4 py-20 sm:px-6 lg:py-28">
            <div className="max-w-[58ch]">
              <Badge tone="info">מה יש במערכת</Badge>
              <h2 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
                כל היכולות לפי תחומי העבודה
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-soft">
                הרשימה משקפת את המסכים שקיימים בשיבוצון, ולא הדגמה כללית.
              </p>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {CAPABILITY_GROUPS.map((group) => (
                <article key={group.title} className="landing-feature">
                  <h3 className="font-display text-lg font-bold text-ink">{group.title}</h3>
                  <ul className="mt-4 space-y-2">
                    {group.items.map((item) => (
                      <li key={item} className="flex items-start gap-2 text-sm leading-6 text-ink-soft">
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--landing-amber)]" aria-hidden />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className="scroll-mt-24 border-y border-[var(--landing-line)]">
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
                    className={`landing-feature relative text-right transition ${
                      isActive ? 'ring-2 ring-[var(--landing-amber)]' : ''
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
          <div className="landing-cta-band flex flex-col items-start justify-between gap-8 p-8 sm:flex-row sm:items-center sm:p-12">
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

      <footer className="border-t border-[var(--landing-line)]">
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
