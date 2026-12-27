const ROWS: { place: string; worth: string }[] = [
  { place: 'יום בלי עבודה', worth: '2−' },
  { place: 'נתיב קל בבוקר', worth: '+1.5' },
  { place: 'נתיב קל בצהריים', worth: '+0.5' },
  { place: 'נתיב בינוני בבוקר', worth: '+2.5' },
  { place: 'נתיב בינוני בצהריים', worth: '+1' },
  { place: 'נתיב קשה בבוקר', worth: '+3.5' },
  { place: 'נתיב קשה בצהריים', worth: '+2' },
  { place: 'המשך מבוקר לצהריים', worth: 'צהריים ×1.20' },
  { place: 'נתיב קל בלילה', worth: '+1' },
  { place: 'נתיב בינוני בלילה', worth: '+2' },
  { place: 'נתיב קשה בלילה', worth: '+4' },
]

export function LoadExplainer() {
  return (
    <details className="rounded-[18px] border border-line/80 bg-card px-4 py-3 text-[13px] leading-relaxed text-ink-soft shadow-[0_8px_24px_rgb(15_42_107/0.08)]">
      <summary className="cursor-pointer font-semibold text-ink">
        איך מחושב העומס
      </summary>
      <div className="mt-2 space-y-2">
        <p>
          המספרים נפרדים: בוקר, צהריים ולילה. כל אחד מהם מאזן של 14 הימים שלו. «עומס כולל» במעקב ובאנליטיקה הוא סכום שלושת המאזנים עד סוף הטווח, ואילו בהסבר שיבוץ מוצג רק מאזן משפחת המשמרת הנוכחית ב־14 הימים שלפני היום. העומס יורד רק ביום שהבודק לא עבד בכלל, גם אם סומן נוכח. עבודה במשמרת אחת לא מורידה את האחרות. מי שעבד בבוקר וממשיך לצהריים מקבל את נקודות הצהריים כפול 1.20. אף מספר לא יורד מתחת ל־0.
        </p>
        <ul className="space-y-1">
          {ROWS.map((row) => (
            <li
              key={row.place}
              className="flex flex-wrap justify-between gap-x-3 gap-y-0.5"
            >
              <span>{row.place}</span>
              <span className="font-semibold text-ink">{row.worth}</span>
            </li>
          ))}
        </ul>
        <p>
          נתיב קשה בבוקר לא נכנס לעומס הצהריים, ונתיב קשה בצהריים לא נכנס לעומס
          הבוקר. יום בלי בוקר לא מוסיף לבוקר, ויום בלי צהריים לא מוסיף לצהריים.
          אצל סלקטורים כל הסבבים של אותה משמרת נספרים כמשמרת אחת.
        </p>
        <p>
          ליד המספר מופיע כמה הוא עלה וכמה ירד. ימי חופש אחרי שהמאזן כבר ב־0
          לא מתווספים לירידה.
        </p>
      </div>
    </details>
  )
}
