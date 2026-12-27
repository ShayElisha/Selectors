import { describe, expect, it } from 'vitest'
import {
  explainStatTiles,
  initialsForName,
  splitExplanationReasons,
} from './explainPresentation'

describe('splitExplanationReasons', () => {
  it('separates chosen-from and why-not lines without changing wording', () => {
    const split = splitExplanationReasons([
      'נבדק מי ישב אחרון ב«נתיב 11-12»: קיריל ליטבק, במשמרת בוקר בתאריך 25.12.2026 (לפני יומיים).',
      'נבחר מבין 6 מועמדים פנויים לנתיב',
      'קיבל 4 עמדות קשות ב־9 משמרות אחרונות — נבחר כי עדיין מאוזן יחסית',
      'למה לא שי אלישע: עומס נמוך יותר (2 מול 7.5 של שי אלישע); מספרים מול שי אלישע: מרווח 17 ימים',
    ])
    expect(split.chosenFrom).toBe('נבחר מבין 6 מועמדים פנויים לנתיב')
    expect(split.reasons).toHaveLength(2)
    expect(split.reasons[0]!.tone).toBe('ok')
    expect(split.reasons[1]!.tone).toBe('warn')
    expect(split.whyNot).toEqual([
      {
        name: 'שי אלישע',
        text: 'עומס נמוך יותר (2 מול 7.5 של שי אלישע); מספרים מול שי אלישע: מרווח 17 ימים',
      },
    ])
  })

  it('marks compromise reasons as warn and plain reasons as ok', () => {
    const split = splitExplanationReasons([
      'עומס 2 ב־14 הימים האחרונים, נמוך משאר הנוכחים — עדיפות לעמדה קשה',
      'לא נמצאה חלופה מוסמכת פנויה עם מרווח טוב יותר לנתיב זה — מילוי תקן גובר על רוטציה',
      'היה המועמד היחיד הפנוי והמוסמך לנתיב',
    ])
    expect(split.chosenFrom).toContain('המועמד היחיד')
    expect(split.reasons.map((reason) => reason.tone)).toEqual(['ok', 'warn'])
  })
})

describe('explainStatTiles', () => {
  it('builds tiles only from stored candidate stats', () => {
    expect(
      explainStatTiles({ daysSinceLastVisit: 17, rotationScore: 96, recentLoad: 2 }),
    ).toEqual([
      { value: '17 ימים', label: 'מאז ביקור אחרון בנתיב' },
      { value: '96', label: 'ציון רוטציה' },
      { value: '2', label: 'עומס המשמרת · 14 ימים לפני היום' },
    ])
    expect(explainStatTiles(undefined)).toEqual([])
    expect(
      explainStatTiles({ daysSinceLastVisit: null, rotationScore: 80.4, recentLoad: 2.5 })[0],
    ).toEqual({ value: 'לא ביקר', label: 'מאז ביקור אחרון בנתיב' })
  })
})

describe('initialsForName', () => {
  it('takes first letters of first two name parts', () => {
    expect(initialsForName('מעיין באסטקאר')).toBe('מב')
    expect(initialsForName('שי')).toBe('שי')
    expect(initialsForName('')).toBe('?')
  })
})
