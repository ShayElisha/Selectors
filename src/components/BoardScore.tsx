import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type {
  BoardScore as BoardScoreData,
  BoardScoreComponent,
} from '../lib/boardScore'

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
        className="flex size-[72px] items-center justify-center rounded-full sm:size-[92px]"
        style={{
          background: `conic-gradient(${color} 0 ${score}%, rgb(255 255 255 / 0.18) ${score}% 100%)`,
        }}
      >
        <div className="flex size-[56px] flex-col items-center justify-center rounded-full bg-black/35 backdrop-blur-sm sm:size-[74px]">
          <span className="font-display text-[22px] font-extrabold leading-none tabular-nums sm:text-[28px]">
            {score}
          </span>
          <span className="mt-0.5 text-[9px] font-semibold text-white/80">
            ציון שיבוץ
          </span>
        </div>
      </div>
      {delta != null && delta !== 0 ? (
        <p
          className={`mt-1 whitespace-nowrap text-[10px] font-bold tabular-nums sm:text-[11px] ${
            delta > 0 ? 'text-emerald-300' : 'text-red-300'
          }`}
          role="status"
        >
          {delta > 0 ? '▲' : '▼'} {delta > 0 ? `+${delta}` : delta} מהשינוי
          האחרון
        </p>
      ) : (
        <p className="mt-1 whitespace-nowrap text-[10.5px] font-semibold text-white/85 sm:text-[11px]">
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

/** "ממה מורכב הציון" card shown under the board hero. Collapsible; the
 * minimized state is remembered on this device. */
export function BoardScoreBreakdown({ data }: { data: BoardScoreData }) {
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem('boardScoreBreakdownOpen') !== '0'
    } catch {
      return true
    }
  })
  const toggle = () => {
    setOpen((prev) => {
      try {
        window.localStorage.setItem('boardScoreBreakdownOpen', prev ? '0' : '1')
      } catch {
        /* storage unavailable */
      }
      return !prev
    })
  }
  const visible = data.components.filter((component) =>
    VISIBLE_COMPONENT_KEYS.has(component.key),
  )
  if (visible.length === 0) return null
  const qualification = visible.filter((c) => c.key === 'qualification')
  const main = visible.filter((c) => c.key !== 'qualification' && c.maxPoints >= 3)
  const small = visible.filter((c) => c.key !== 'qualification' && c.maxPoints < 3)
  const rows: Array<Omit<BoardScoreComponent, 'key'> & { key: string }> = [
    ...main,
    ...qualification,
  ]
  if (small.length > 0) {
    const points = small.reduce((sum, c) => sum + c.points, 0)
    const maxPoints = small.reduce((sum, c) => sum + c.maxPoints, 0)
    rows.push({
      key: 'other',
      label: 'אחר',
      value: maxPoints > 0 ? Math.round((points / maxPoints) * 100) : 100,
      points: Math.round(points * 10) / 10,
      maxPoints,
    })
  }
  return (
    <div
      className="rounded-[22px] border border-line/70 bg-card px-3.5 py-3 shadow-[var(--shadow-panel)] no-print sm:px-4"
      role="region"
      aria-label="ממה מורכב ציון השיבוץ"
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center justify-between gap-2 text-start"
      >
        <span className="flex items-center gap-1.5 text-sm font-bold tracking-tight text-ink">
          ממה מורכב הציון
          <ChevronDown
            className={`size-4 text-ink-soft transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </span>
        <span
          className="font-display text-lg font-extrabold tabular-nums"
          style={{ color: scoreColor(data.score) }}
        >
          {data.score}/100
        </span>
      </button>
      {open ? (
        <>
      <ul className="mt-2 grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
        {rows.map((component) => {
          const pct = Math.max(0, Math.min(100, component.value))
          const tone =
            component.value >= 80
              ? 'text-ok'
              : component.value >= 60
                ? 'text-warn'
                : 'text-hard'
          const barTone =
            component.value >= 80
              ? 'bg-ok'
              : component.value >= 60
                ? 'bg-warn'
                : 'bg-hard'
          return (
            <li
              key={component.key}
              className="grid grid-cols-[minmax(0,1fr)_56px_52px] items-center gap-2.5 text-[13px] sm:grid-cols-[minmax(0,1fr)_72px_56px]"
            >
              <span className="truncate text-ink-soft">{component.label}</span>
              <span
                className="h-1.5 overflow-hidden rounded-full bg-surface"
                role="img"
                aria-label={`${component.label}: ${Math.round(pct)} אחוז`}
              >
                <span
                  className={`block h-full rounded-full ${barTone}`}
                  style={{ width: `${pct}%` }}
                />
              </span>
              <span className={`text-end font-bold tabular-nums ${tone}`}>
                {component.key === 'qualification'
                  ? component.value === 100
                    ? 'תקין'
                    : `${component.points} נק׳`
                  : `${component.points}/${component.maxPoints}`}
              </span>
            </li>
          )
        })}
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
        </>
      ) : data.mainReason ? (
        <p className="mt-1 truncate text-[12px] font-semibold text-warn">
          מה מוריד עכשיו: {data.mainReason}
        </p>
      ) : null}
    </div>
  )
}
