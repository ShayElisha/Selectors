import { useState } from 'react'
import {
  BadgeCheck,
  CheckCircle2,
  Clock,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react'
import { Badge } from './DesignSystem'

type DepartmentId = 'selectors' | 'inspectors' | 'security'

const PEOPLE = ['נועה אלמוג', 'יואב ברק', 'מאיה שקד', 'איתי גפן'] as const
const STATIONS = ['עמדת אלון', 'עמדת נחל', 'עמדת גפן', 'עמדת רימון'] as const

const DEPARTMENTS: {
  id: DepartmentId
  label: string
  icon: typeof Users
  mode: string
  summary: string
  rules: string[]
}[] = [
  {
    id: 'selectors',
    label: 'סלקטורים',
    icon: Users,
    mode: 'ברירת מחדל: שיבוץ בסבבים',
    summary: 'המשמרת מתחלקת לסבבים, ובכל סבב האנשים משובצים מחדש לנתיבים.',
    rules: [
      'סלקטור לא נשאר באותו נתיב שני סבבים ברצף.',
      'אפשר להפעיל סבבים מדורגים: חלק מתחלפים בשעה עגולה וחלק בחצי שעה.',
      'אצל סלקטורים אפשר לקבוע שעות החלפה מדויקות לכל משמרת.',
      'נתיב נפתח רק בשעות הפעילות שהוגדרו לו.',
      'חלון שעות אישי מכניס אדם רק לסבבים שבתוך החלון שלו.',
      'מנהל שער שמונה למשמרת יושב בעמדת מנהל השער, ולא בנתיבים הרגילים.',
      'אפשר להוסיף מאורח ממחלקה אחרת. המאורח נספר בנוכחות ומשובץ ידנית בלבד.',
    ],
  },
  {
    id: 'inspectors',
    label: 'בודקים',
    icon: BadgeCheck,
    mode: 'ברירת מחדל: שיבוץ אחד לכל המשמרת',
    summary: 'כל אדם משובץ לנתיב אחד, ונשאר בו עד סוף המשמרת.',
    rules: [
      'משמרות ברירת המחדל הן בוקר, צהריים ולילה.',
      'במשמרת צהריים, נתיב שמסומן כהחלפת צהריים מתמלא קודם.',
      'שעות שיא יכולות להעלות את התקן של נתיב לאותה משמרת.',
      'חלון שעות אישי, איחור ויציאה מוקדמת נכנסים לחישוב העומס.',
      'שכר ועמילי מכס זמינים במודול הבודקים.',
      'לנתיב נכנס רק מי שמחזיק בכל ההסמכות שהוא דורש, ובלי לחרוג מהתקן.',
    ],
  },
  {
    id: 'security',
    label: 'מאבטחים',
    icon: Shield,
    mode: 'ברירת מחדל: שיבוץ בסבבים',
    summary: 'המשמרת מתחלקת לסבבים, ובכל סבב האנשים משובצים מחדש לנתיבים.',
    rules: [
      'אפשר לבחור בהגדרות השיבוץ גם שיבוץ אחד לכל המשמרת.',
      'כשהמחלקה עובדת בסבבים, אפשר להפעיל סבבים מדורגים.',
      'אורך הסבב ניתן להגדרה: שעה, שעה וחצי, שעתיים או שלוש שעות.',
      'משמרות ברירת המחדל הן בוקר, צהריים א, צהריים ב ולילה.',
      'לנתיב נכנס רק מי שמחזיק בכל ההסמכות שהוא דורש.',
      'אותו אדם לא משובץ לשני נתיבים באותו זמן.',
    ],
  },
]

function rotatedStations(step: number) {
  return STATIONS.map((station, index) => ({
    station,
    person: PEOPLE[(index + step) % PEOPLE.length],
  }))
}

export function LandingModulesShowcase() {
  const [department, setDepartment] = useState<DepartmentId>('selectors')
  const [round, setRound] = useState(0)
  const [stagger, setStagger] = useState(false)
  const [peak, setPeak] = useState(false)
  const [securityRounds, setSecurityRounds] = useState(true)
  const [securityRound, setSecurityRound] = useState(0)

  const current = DEPARTMENTS.find((item) => item.id === department) ?? DEPARTMENTS[0]
  const Icon = current.icon

  return (
    <section id="modules" className="scroll-mt-24 border-b border-[var(--landing-line)]">
      <div className="mx-auto w-full max-w-[1200px] px-4 py-20 sm:px-6 lg:py-28">
        <div className="max-w-[62ch]">
          <Badge tone="info">כללי שיבוץ לפי מחלקה</Badge>
          <h2 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.02em] text-ink sm:text-4xl">
            כל מחלקה משבצת עמדות לפי הכללים שלה
          </h2>
          <p className="mt-3 text-base leading-7 text-ink-soft">
            מנהל הארגון בוחר לכל מחלקה שיבוץ בסבבים או שיבוץ אחד לכל המשמרת.
            ההדגמה כאן מציגה את ברירת המחדל ואת הכללים שקיימים בשיבוץ עצמו.
          </p>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-3">
          {DEPARTMENTS.map((item) => {
            const ItemIcon = item.icon
            const active = item.id === department
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setDepartment(item.id)}
                className={`landing-dept-tab text-right ${active ? 'is-active' : ''}`}
                aria-pressed={active}
              >
                <span className="flex items-center gap-2 font-display text-base font-bold">
                  <ItemIcon className="size-4" aria-hidden />
                  {item.label}
                </span>
                <span className="mt-1 block text-sm opacity-80">{item.mode}</span>
              </button>
            )
          })}
        </div>

        <div className="landing-dept-panel mt-5 overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-5 sm:px-6">
            <div className="flex items-start gap-3">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-soft text-brand">
                <Icon className="size-5" aria-hidden />
              </span>
              <div>
                <h3 className="font-display text-xl font-bold text-ink">{current.label}</h3>
                <p className="mt-1 text-sm leading-6 text-ink-soft">{current.summary}</p>
              </div>
            </div>
            <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-bold text-brand">
              {current.mode}
            </span>
          </div>

          <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.05fr_0.95fr]">
            <div>
              <p className="text-sm font-bold text-ink">מה קיים בשיבוץ של המחלקה</p>
              <ul className="mt-4 space-y-2.5">
                {current.rules.map((rule) => (
                  <li key={rule} className="flex items-start gap-2.5 text-sm leading-6 text-ink-soft">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-ink">הדגמה פיקטיבית</p>
                  <p className="mt-0.5 text-xs text-ink-soft">
                    {department === 'selectors'
                      ? stagger
                        ? 'מחצית מהאנשים מסומנים להחלפה בחצי שעה'
                        : `סבב ${round + 1}: כל אדם עובר לנתיב אחר`
                      : department === 'inspectors'
                        ? peak
                          ? 'שעות השיא מעלות את התקן של עמדת נחל'
                          : 'כל משובץ נשאר באותו נתיב עד סוף המשמרת'
                        : securityRounds
                          ? `סבב ${securityRound + 1} במשמרת המאבטחים`
                          : 'שיבוץ אחד לכל המשמרת, לפי הגדרת המחלקה'}
                  </p>
                </div>
                {department === 'selectors' ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="ui-btn ui-btn-sm ui-btn-primary"
                      onClick={() => setRound((value) => value + 1)}
                    >
                      <RefreshCw className="size-3.5" aria-hidden />
                      סבב הבא
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn-sm ui-btn-secondary"
                      onClick={() => setStagger((value) => !value)}
                    >
                      {stagger ? 'בטל סבבים מדורגים' : 'סבבים מדורגים'}
                    </button>
                  </div>
                ) : null}
                {department === 'inspectors' ? (
                  <button
                    type="button"
                    className="ui-btn ui-btn-sm ui-btn-primary"
                    onClick={() => setPeak((value) => !value)}
                  >
                    <Clock className="size-3.5" aria-hidden />
                    {peak ? 'בטל שעות שיא' : 'הצג שעות שיא'}
                  </button>
                ) : null}
                {department === 'security' ? (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="ui-btn ui-btn-sm ui-btn-secondary"
                      onClick={() => setSecurityRounds((value) => !value)}
                    >
                      {securityRounds ? 'עבור לשיבוץ אחד' : 'עבור לסבבים'}
                    </button>
                    {securityRounds ? (
                      <button
                        type="button"
                        className="ui-btn ui-btn-sm ui-btn-primary"
                        onClick={() => setSecurityRound((value) => value + 1)}
                      >
                        <RefreshCw className="size-3.5" aria-hidden />
                        סבב הבא
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="mt-4 space-y-2">
                {department === 'selectors'
                  ? rotatedStations(round).map((row, index) => (
                      <div
                        key={row.station}
                        className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card px-3.5 py-3"
                      >
                        <div>
                          <p className="text-xs text-ink-soft">{row.station}</p>
                          <p className="text-sm font-bold text-ink">{row.person}</p>
                        </div>
                        <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-bold text-brand">
                          {stagger && index % 2 === 1 ? 'החלפה ב־:30' : 'החלפה בשעה עגולה'}
                        </span>
                      </div>
                    ))
                  : null}

                {department === 'inspectors'
                  ? STATIONS.map((station, index) => (
                      <div
                        key={station}
                        className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card px-3.5 py-3"
                      >
                        <div>
                          <p className="text-xs text-ink-soft">{station}</p>
                          <p className="text-sm font-bold text-ink">
                            {PEOPLE[index]}
                            {peak && station === 'עמדת נחל' ? ' · תמר רימון' : ''}
                          </p>
                        </div>
                        <span className="rounded-full bg-ok-soft px-2.5 py-1 text-xs font-bold text-ok">
                          {peak && station === 'עמדת נחל' ? 'תקן 2 בשעות שיא' : 'כל המשמרת'}
                        </span>
                      </div>
                    ))
                  : null}

                {department === 'security'
                  ? (securityRounds ? rotatedStations(securityRound) : rotatedStations(0)).map(
                      (row) => (
                        <div
                          key={row.station}
                          className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card px-3.5 py-3"
                        >
                          <div>
                            <p className="text-xs text-ink-soft">{row.station}</p>
                            <p className="text-sm font-bold text-ink">{row.person}</p>
                          </div>
                          <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-bold text-brand">
                            {securityRounds ? 'סבב נוכחי' : 'כל המשמרת'}
                          </span>
                        </div>
                      ),
                    )
                  : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
