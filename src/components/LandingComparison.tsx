import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Sparkles, TrendingUp, XCircle } from 'lucide-react'
import { Badge } from './DesignSystem'

const COMPARISON_ROWS = [
  {
    topic: 'שיבוץ אנשים לעמדות',
    without: 'בונים את הלוח ידנית בכל משמרת, ומגלים חוסר רק כשהעמדה כבר ריקה.',
    withApp: 'שיבוץ אוטומטי ממלא כל נתיב לפי תקן, הסמכה וקושי, ואפשר לתקן על הלוח.',
    metric: 'לוח עמדות בלחיצה',
  },
  {
    topic: 'חזרה לאותה עמדה',
    without: 'אותם אנשים חוזרים לאותם נתיבים, והעומס מתחלק לא שווה.',
    withApp: 'הרוטציה מעדיפה את מי שלא ישב לאחרונה בנתיב, ומאזנת עומס בין המשמרות.',
    metric: 'רוטציה של 28 ימים',
  },
  {
    topic: 'הסמכות ותקן בעמדה',
    without: 'קל לשים בעמדה מי שלא מוסמך לה, או יותר אנשים ממה שהנתיב צריך.',
    withApp: 'לעמדה נכנס רק מי שעומד בדרישות שלה, ובלי לחרוג מהתקן.',
    metric: 'כללים נשמרים בכל שיבוץ',
  },
  {
    topic: 'למה מישהו שובץ לעמדה',
    without: 'אין הסבר, וכל שינוי נראה כמו החלטה שרירותית.',
    withApp: 'לכל אדם נשמר הסבר: מי ישב שם לאחרונה, כמה זמן עבר, ומה העומס.',
    metric: 'הסבר פתוח מהלוח',
  },
  {
    topic: 'שינוי באמצע המשמרת',
    without: 'הזזה ידנית שוברת את שאר הלוח, וקשה לראות מי יושב איפה עכשיו.',
    withApp: 'אפשר להזיז, לנעול ולפתוח עמדה, והמפה החיה מראה את השיבוץ הנוכחי.',
    metric: 'שליטה על הלוח החי',
  },
  {
    topic: 'שיבוץ לכמה מחלקות',
    without: 'לכל מחלקה יש דרך אחרת לשבץ עמדות, בלי היסטוריה משותפת.',
    withApp: 'סלקטורים, בודקים ומאבטחים משובצים לעמדות לפי הכללים של כל מחלקה.',
    metric: 'לוח עמדות לכל מחלקה',
  },
] as const

export function LandingComparison() {
  const [focus, setFocus] = useState<'both' | 'without' | 'with'>('both')

  return (
    <section id="compare" className="scroll-mt-24 border-b border-[var(--landing-line)]">
      <div className="mx-auto w-full max-w-[1200px] px-4 py-20 sm:px-6 lg:py-28">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-[60ch]">
            <Badge tone="warn">ההבדל בשטח</Badge>
            <h2 className="mt-4 font-display text-3xl font-extrabold tracking-[-0.025em] text-ink sm:text-4xl">
              מה קורה בארגון <span className="text-[var(--landing-amber)]">עם שיבוצון</span> — ומה קורה בלעדיו?
            </h2>
            <p className="mt-3 text-base leading-7 text-ink-soft">
              השוואה ישירה בין שיבוץ עמדות ידני לבין לוח שנבנה לפי הסמכה, תקן ורוטציה.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-surface p-1 ring-1 ring-line/70">
            {(
              [
                { id: 'both', label: 'השוואה מלאה' },
                { id: 'without', label: 'בלי שיבוצון' },
                { id: 'with', label: 'עם שיבוצון' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFocus(opt.id)}
                className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                  focus === opt.id
                    ? 'bg-accent text-white shadow-sm'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* High-impact summary banners */}
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {focus !== 'with' ? (
            <div className="ui-card border-danger/30 bg-danger/[0.03] p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-danger/15 text-danger">
                    <AlertTriangle className="size-5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="font-display text-base font-bold text-ink">בלי שיבוצון</h3>
                    <p className="text-sm text-ink-soft">אקסל, WhatsApp וכיבוי שריפות יומיומי</p>
                  </div>
                </div>
                <Badge tone="hard">סיכון תפעולי גבוה</Badge>
              </div>
              <div className="mt-5 space-y-3">
                {COMPARISON_ROWS.map((row) => (
                  <div
                    key={row.topic}
                    className="flex items-start gap-3 rounded-xl border border-danger/15 bg-card p-4"
                  >
                    <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink">{row.topic}</p>
                      <p className="mt-1 text-sm leading-6 text-ink-soft">{row.without}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {focus !== 'without' ? (
            <div className="ui-card border-ok/35 bg-ok/[0.03] p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-ok/15 text-ok">
                    <Sparkles className="size-5" aria-hidden />
                  </span>
                  <div>
                    <h3 className="font-display text-base font-bold text-ink">עם שיבוצון</h3>
                    <p className="text-sm text-ink-soft">אוטומציה מלאה, שליטה בזמן אמת ושקט תפעולי</p>
                  </div>
                </div>
                <Badge tone="ok">יעילות מקסימלית</Badge>
              </div>
              <div className="mt-5 space-y-3">
                {COMPARISON_ROWS.map((row) => (
                  <div
                    key={row.topic}
                    className="flex flex-col gap-2 rounded-xl border border-ok/20 bg-card p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-ink">{row.topic}</p>
                        <p className="mt-1 text-sm leading-6 text-ink-soft">
                          {row.withApp}
                        </p>
                      </div>
                    </div>
                    <span className="ms-7 shrink-0 self-start rounded-full bg-ok/10 px-2.5 py-1 text-xs font-bold text-ok sm:ms-0">
                      {row.metric}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Bottom ROI highlight strip */}
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="ui-card flex items-center gap-3 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <Clock className="size-5" aria-hidden />
            </span>
            <div>
              <p className="font-display text-lg font-extrabold tabular-nums text-ink">
                שיבוץ עמדות
              </p>
              <p className="text-sm text-ink-soft">לוח מלא לפי תקן, הסמכה ורוטציה</p>
            </div>
          </div>
          <div className="ui-card flex items-center gap-3 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ok/10 text-ok">
              <CheckCircle2 className="size-5" aria-hidden />
            </span>
            <div>
              <p className="font-display text-lg font-extrabold tabular-nums text-ink">
                תקן והסמכה
              </p>
              <p className="text-sm text-ink-soft">כל עמדה מקבלת רק מי שכשיר לשבת בה</p>
            </div>
          </div>
          <div className="ui-card flex items-center gap-3 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <TrendingUp className="size-5" aria-hidden />
            </span>
            <div>
              <p className="font-display text-lg font-extrabold tabular-nums text-ink">
                שליטה מכל מקום
              </p>
              <p className="text-sm text-ink-soft">עדכון חי לכל המנהלים והצוותים בנייד</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
