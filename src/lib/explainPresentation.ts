/**
 * Presentation helpers for assignment explanations.
 *
 * Explanations are stored as plain Hebrew sentences (see buildPlacementReasons
 * in algorithm.ts). These helpers only split and classify that existing text
 * for display; they never invent numbers or change the wording.
 */

export type ExplainReasonTone = 'ok' | 'warn'

export type SplitExplanation = {
  /** "נבחר מבין N מועמדים…" line, shown next to "למה שובץ כאן". */
  chosenFrom: string | null
  /** Main reasons, in original order. */
  reasons: { text: string; tone: ExplainReasonTone }[]
  /** "למה לא X: …" comparisons, shown as their own card. */
  whyNot: { name: string; text: string }[]
}

const WARN_MARKERS = [
  'אבל',
  'למרות',
  'לא נמצא',
  'לא נמצאה',
  'עדיף לא',
  'אין עמדה',
  'הייתה חלופה',
  'חזרה קצרה',
  'מילוי תקן גובר',
  'עדיין מאוזן',
  'לא הייתה חלופה',
  'אין מספיק',
]

export function explainReasonTone(text: string): ExplainReasonTone {
  return WARN_MARKERS.some((marker) => text.includes(marker)) ? 'warn' : 'ok'
}

export function splitExplanationReasons(reasons: string[]): SplitExplanation {
  const result: SplitExplanation = { chosenFrom: null, reasons: [], whyNot: [] }
  for (const raw of reasons) {
    const text = raw.trim()
    if (!text) continue
    const whyNot = text.match(/^למה לא (.+?):\s*(.+)$/s)
    if (whyNot) {
      result.whyNot.push({ name: whyNot[1]!.trim(), text: whyNot[2]!.trim() })
      continue
    }
    if (
      result.chosenFrom === null &&
      (text.startsWith('נבחר מבין') || text.startsWith('היה המועמד היחיד'))
    ) {
      result.chosenFrom = text
      continue
    }
    result.reasons.push({ text, tone: explainReasonTone(text) })
  }
  return result
}

export type ExplainCandidateStats = {
  daysSinceLastVisit: number | null
  rotationScore: number
  recentLoad: number
}

export type ExplainStatTile = { value: string; label: string }

/**
 * Big-number tiles from the structured candidate ranking saved with the
 * explanation. Returns an empty list when no ranking was stored, so older
 * shifts simply skip the tiles instead of showing invented numbers.
 */
export function explainStatTiles(
  stats: ExplainCandidateStats | undefined,
): ExplainStatTile[] {
  if (!stats) return []
  const load = Number.isInteger(stats.recentLoad)
    ? String(stats.recentLoad)
    : stats.recentLoad.toFixed(1)
  return [
    {
      value:
        stats.daysSinceLastVisit == null
          ? 'לא ביקר'
          : stats.daysSinceLastVisit === 0
            ? 'היום'
            : stats.daysSinceLastVisit === 1
              ? 'יום אחד'
              : `${stats.daysSinceLastVisit} ימים`,
      label: 'מאז ביקור אחרון בנתיב',
    },
    { value: String(Math.round(stats.rotationScore)), label: 'ציון רוטציה' },
    { value: load, label: 'עומס המשמרת · 14 ימים לפני היום' },
  ]
}

export function initialsForName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2)
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`
}
