import { useEffect, useRef, useState } from 'react'
import type { BoardScore as BoardScoreData } from '../lib/boardScore'

/**
 * Score change caused by the most recent board edit. The first score seen
 * for a board (or after resetKey changes, e.g. another shift is opened)
 * has no delta; later changes report the signed difference.
 */
export function useScoreDelta(score: number, resetKey: string): number | null {
  const prevRef = useRef<{ key: string; score: number } | null>(null)
  const [delta, setDelta] = useState<number | null>(null)

  useEffect(() => {
    const prev = prevRef.current
    if (!prev || prev.key !== resetKey) {
      prevRef.current = { key: resetKey, score }
      setDelta(null)
      return
    }
    if (prev.score !== score) {
      setDelta(score - prev.score)
      prevRef.current = { key: resetKey, score }
    }
  }, [score, resetKey])

  return delta
}

export function scoreColor(score: number): string {
  if (score >= 80) return '#34d399'
  if (score >= 60) return '#fbbf24'
  return '#f87171'
}

export function scoreLabel(score: number): string {
  if (score >= 80) return 'שיבוץ טוב'
  if (score >= 60) return 'שיבוץ סביר'
  return 'שיבוץ חלש'
}

/** Conic-gradient score ring for the board hero. */
export function BoardScoreRing({
  score,
  delta,
}: {
  score: number
  delta: number | null
}) {
  const color = scoreColor(score)
  return (
    <div className="shrink-0 text-center" aria-label={`ציון שיבוץ ${score} מתוך 100`}>
      <div
        className="flex size-[76px] items-center justify-center rounded-full sm:size-[92px]"
        style={{
          background: `conic-gradient(${color} 0 ${score}%, rgb(255 255 255 / 0.18) ${score}% 100%)`,
        }}
      >
        <div className="flex size-[60px] flex-col items-center justify-center rounded-full bg-black/35 backdrop-blur-sm sm:size-[74px]">
          <span className="font-display text-[24px] font-extrabold leading-none tabular-nums sm:text-[28px]">
            {score}
          </span>
          <span className="mt-0.5 text-[9px] font-semibold text-white/80">
            ציון שיבוץ
          </span>
        </div>
      </div>
      {delta != null && delta !== 0 ? (
        <p
          className={`mt-1 text-[11px] font-bold tabular-nums ${
            delta > 0 ? 'text-emerald-300' : 'text-red-300'
          }`}
          role="status"
        >
          {delta > 0 ? '▲' : '▼'} {delta > 0 ? `+${delta}` : delta} מהשינוי
          האחרון
        </p>
      ) : (
        <p className="mt-1 text-[11px] font-semibold text-white/85">
          {scoreLabel(score)}
        </p>
      )}
    </div>
  )
}

const VISIBLE_COMPONENT_KEYS = new Set([
  'staffing',
  'qualification',
  'rotation',
  'recovery',
  'hardBalance',
  'workload',
  'handoff',
])

/** "ממה מורכב הציון" card shown under the board hero. */
export function BoardScoreBreakdown({ data }: { data: BoardScoreData }) {
  const components = data.components.filter((component) =>
    VISIBLE_COMPONENT_KEYS.has(component.key),
  )
  if (components.length === 0) return null
  return (
    <div
      className="rounded-[22px] border border-line/70 bg-card px-3.5 py-3 shadow-[var(--shadow-panel)] no-print sm:px-4"
      role="region"
      aria-label="ממה מורכב ציון השיבוץ"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-bold tracking-tight text-ink">
          ממה מורכב הציון
        </h4>
        <span
          className="font-display text-lg font-extrabold tabular-nums"
          style={{ color: scoreColor(data.score) }}
        >
          {data.score}/100
        </span>
      </div>
      <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {components.map((component) => (
          <li
            key={component.key}
            className="flex items-center justify-between gap-3 text-[13px]"
          >
            <span className="text-ink-soft">{component.label}</span>
            <span
              className={`font-bold tabular-nums ${
                component.value >= 80
                  ? 'text-ok'
                  : component.value >= 60
                    ? 'text-warn'
                    : 'text-hard'
              }`}
            >
              {component.key === 'qualification'
                ? component.value === 100
                  ? 'תקין'
                  : `${component.points} נק׳`
                : `${component.points}/${component.maxPoints}`}
            </span>
          </li>
        ))}
      </ul>
      {data.mainReason ? (
        <p className="mt-2.5 rounded-xl bg-warn-soft/80 px-3 py-2 text-[12px] font-semibold text-warn">
          מה מוריד עכשיו: {data.mainReason}
        </p>
      ) : (
        <p className="mt-2.5 rounded-xl bg-ok-soft/80 px-3 py-2 text-[12px] font-semibold text-ok">
          אין כרגע גורם מרכזי שמוריד את הציון.
        </p>
      )}
    </div>
  )
}
