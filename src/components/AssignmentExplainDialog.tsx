import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, X } from 'lucide-react'
import { INTENSITY_LABELS, SHIFT_TYPE_LABELS } from '../constants'
import { avatarColor } from '../lib/avatarColor'
import {
  explainStatTiles,
  initialsForName,
  splitExplanationReasons,
  type ExplainCandidateStats,
} from '../lib/explainPresentation'
import { buildLaneSummaries } from '../lib/laneExplain'
import { notify } from '../lib/notify'
import type { Intensity, Lane, ShiftType } from '../types'

export type ExplainPlacement = {
  workerId: string
  workerName: string
  reasons: string[]
  decision?: string
  stats?: ExplainCandidateStats
}

export type ExplainGroup = {
  laneId: string
  laneName: string
  laneSummary?: string
  intensity?: Intensity
  required?: number
  placements: ExplainPlacement[]
}

type ExplanationInput = {
  laneId: string
  workerId: string
  reasons: string[]
  laneSummary?: string
  decision?: string
  candidateRanking?: (ExplainCandidateStats & { workerId: string })[]
}

export function groupExplanations(
  explanations: ExplanationInput[],
  lanes: { id: string; name: string; intensity?: Intensity; staffingStandard?: number }[],
  workers: { id: string; fullName: string }[],
): ExplainGroup[] {
  const laneById = new Map(lanes.map((lane) => [lane.id, lane]))
  const workerName = new Map(workers.map((worker) => [worker.id, worker.fullName]))
  const summaries = buildLaneSummaries(explanations, lanes as Lane[])
  const order: string[] = []
  const byLane = new Map<string, ExplainGroup>()
  for (const item of explanations) {
    if (!item.reasons.length) continue
    let group = byLane.get(item.laneId)
    if (!group) {
      const storedSummary = explanations.find(
        (row) => row.laneId === item.laneId && row.laneSummary,
      )?.laneSummary
      const lane = laneById.get(item.laneId)
      group = {
        laneId: item.laneId,
        laneName: lane?.name ?? 'נתיב',
        laneSummary: storedSummary ?? summaries.get(item.laneId),
        intensity: lane?.intensity,
        required: lane?.staffingStandard,
        placements: [],
      }
      byLane.set(item.laneId, group)
      order.push(item.laneId)
    }
    const self = item.candidateRanking?.find(
      (candidate) => candidate.workerId === item.workerId,
    )
    group.placements.push({
      workerId: item.workerId,
      workerName: workerName.get(item.workerId) ?? 'לא ידוע',
      reasons: item.reasons,
      decision: item.decision,
      stats: self
        ? {
            daysSinceLastVisit: self.daysSinceLastVisit,
            rotationScore: self.rotationScore,
            recentLoad: self.recentLoad,
          }
        : undefined,
    })
  }
  return order.map((id) => byLane.get(id)!)
}

export function visibleExplanationReasons(reasons: string[], hideTechnical = true): string[] {
  if (!hideTechnical) return reasons
  return reasons.filter((reason) => !reason.includes('סדר מילוי') && !reason.includes('#'))
}

const INTENSITY_CHIP: Record<Intensity, string> = {
  easy: 'bg-easy-soft text-easy ring-easy/25',
  medium: 'bg-warn-soft text-warn ring-warn/25',
  hard: 'bg-hard-soft text-hard ring-hard/25',
}

export function ExplainIntensityChip({ intensity }: { intensity: Intensity }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${INTENSITY_CHIP[intensity]}`}
    >
      {INTENSITY_LABELS[intensity]}
    </span>
  )
}

/**
 * One worker's explanation: worker card, big-number tiles (only when the
 * structured candidate ranking was stored), reason rows with ✓/!, the
 * "למה לא X" comparison card, and the decision note. Shared by the kiosk
 * lane detail, the board/history dialog, and the station map, so every
 * surface speaks the same language in the current theme colors.
 */
export function ExplainWorkerCard({
  workerName,
  reasons,
  badges,
  onDark = false,
}: {
  workerName: string
  reasons: string[]
  badges?: ReactNode
  /** Card sits on the hero gradient (kiosk header). */
  onDark?: boolean
}) {
  const split = splitExplanationReasons(reasons)
  const subtitle = split.chosenFrom
    ? `למה שובץ כאן · ${split.chosenFrom}`
    : 'למה שובץ כאן'
  return (
      <div
        className={
          onDark
            ? 'flex items-center gap-3 rounded-[18px] border border-white/20 bg-white/10 px-3.5 py-3'
            : 'flex items-center gap-3 rounded-[18px] border border-line bg-surface px-3.5 py-3'
        }
      >
        <span
          className={`flex size-12 shrink-0 items-center justify-center rounded-2xl text-[17px] font-extrabold ${avatarColor(workerName)}`}
          aria-hidden
        >
          {initialsForName(workerName)}
        </span>
        <div className="min-w-0">
          <p
            className={`flex flex-wrap items-center gap-1.5 font-display text-[17px] font-extrabold leading-tight ${onDark ? 'text-white' : 'text-ink'}`}
          >
            {workerName}
            {badges}
          </p>
          <p className={`mt-0.5 text-[12.5px] leading-snug ${onDark ? 'text-white/85' : 'text-ink-soft'}`}>
            {subtitle}
          </p>
        </div>
      </div>
  )
}

export function ExplainPlacementBody({
  workerName,
  reasons,
  decision,
  stats,
  badges,
  onDark = false,
  hideWorkerCard = false,
}: {
  workerName: string
  reasons: string[]
  decision?: string
  stats?: ExplainCandidateStats
  badges?: ReactNode
  onDark?: boolean
  /** Worker card already rendered elsewhere (kiosk hero header). */
  hideWorkerCard?: boolean
}) {
  const split = splitExplanationReasons(reasons)
  const tiles = explainStatTiles(stats)
  return (
    <div>
      {hideWorkerCard ? null : (
        <ExplainWorkerCard
          workerName={workerName}
          reasons={reasons}
          badges={badges}
          onDark={onDark}
        />
      )}

      {tiles.length > 0 ? (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {tiles.map((tile) => (
            <div
              key={tile.label}
              className="rounded-2xl border border-line bg-surface px-2 py-2.5 text-center"
            >
              <p className="font-display text-[19px] font-extrabold leading-none tabular-nums text-ink">
                {tile.value}
              </p>
              <p className="mt-1 text-[11px] leading-tight text-ink-soft">{tile.label}</p>
            </div>
          ))}
        </div>
      ) : null}

      {split.reasons.length > 0 ? (
        <ul className="mt-1 divide-y divide-line/60">
          {split.reasons.map((reason, index) => (
            <li key={index} className="flex items-start gap-2.5 py-2.5 text-[13.5px] leading-relaxed text-text">
              <span
                className={`mt-0.5 flex size-[26px] shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold ${
                  reason.tone === 'warn'
                    ? 'bg-warn-soft text-warn'
                    : 'bg-ok-soft text-ok'
                }`}
                aria-hidden
              >
                {reason.tone === 'warn' ? '!' : '✓'}
              </span>
              <span className="min-w-0">{reason.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-ink-soft">אין הסבר שמור לשיבוץ הזה.</p>
      )}

      {split.whyNot.map((entry) => (
        <div
          key={entry.name}
          className="mt-3 rounded-2xl border border-brand/20 bg-brand-soft/40 px-3.5 py-3 text-[13.5px] leading-relaxed text-text"
        >
          <p className="font-bold text-ink">למה לא {entry.name}?</p>
          <p className="mt-1">{entry.text}</p>
        </div>
      ))}

      {decision ? (
        <div className="mt-3 rounded-2xl border border-line bg-surface px-3.5 py-3 text-[13.5px] leading-relaxed text-text">
          <p className="font-bold text-ink">מה הכריע?</p>
          <p className="mt-1">{decision}</p>
        </div>
      ) : null}
    </div>
  )
}

export function AssignmentExplainDialog({
  open,
  onClose,
  date,
  shiftType,
  groups,
  whyNotByLane = [],
  returnFocusRef,
}: {
  open: boolean
  onClose: () => void
  date: string
  shiftType: ShiftType
  groups: ExplainGroup[]
  /** Per-lane list of people who were present but not seated here, with plain reasons. */
  whyNotByLane?: {
    laneId: string
    laneName: string
    people: { workerName: string; reasons: string[] }[]
  }[]
  returnFocusRef?: RefObject<HTMLButtonElement | null>
}) {
  const modalRef = useRef<HTMLDivElement | null>(null)
  const [hideTechnical, setHideTechnical] = useState(true)
  const [copyFlash, setCopyFlash] = useState(false)

  const text = useMemo(() => {
    const header = `הסבר שיבוץ · ${new Date(`${date}T12:00:00`).toLocaleDateString('he-IL')} · ${SHIFT_TYPE_LABELS[shiftType]}`
    const blocks = groups.map((group) => {
      const people = group.placements
        .map((placement) => {
          const reasons = visibleExplanationReasons(placement.reasons, hideTechnical)
          const bullets = reasons.map((reason) => `  • ${reason}`).join('\n')
          return bullets ? `${placement.workerName}\n${bullets}` : placement.workerName
        })
        .join('\n')
      const header = group.laneSummary
        ? `${group.laneName}\n${group.laneSummary}`
        : group.laneName
      return `${header}\n${people}`
    })
    return [header, ...blocks].join('\n\n')
  }, [date, groups, hideTechnical, shiftType])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const copy = async () => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      window.prompt('העתיקו את ההסבר:', text)
    }
    setCopyFlash(true)
    notify.success('ההסבר הועתק')
    window.setTimeout(() => setCopyFlash(false), 1500)
  }

  const close = () => {
    onClose()
    returnFocusRef?.current?.focus()
  }

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-end justify-center bg-ink/50 p-3 no-print sm:items-center sm:p-4">
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="explain-modal-title"
        className="flex max-h-[92dvh] w-full max-w-lg flex-col animate-fade-up overflow-hidden rounded-[28px] border border-line bg-card shadow-xl sm:max-h-[85vh]"
      >
        <div className="hero-gradient relative shrink-0 px-5 py-5">
          <button
            type="button"
            onClick={close}
            className="absolute end-4 top-4 flex size-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            aria-label="סגור"
          >
            <X className="size-4" aria-hidden />
          </button>
          <p className="text-[12px] font-semibold text-white/85">
            {new Date(`${date}T12:00:00`).toLocaleDateString('he-IL')} ·{' '}
            {SHIFT_TYPE_LABELS[shiftType]}
          </p>
          <h3
            id="explain-modal-title"
            className="mt-1 font-display text-[26px] font-extrabold leading-tight text-white"
          >
            הסבר השיבוץ
          </h3>
          <p className="mt-1 text-[13px] text-white/85">
            למה כל בודק שובץ בנתיב שלו
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {groups.length === 0 ? (
            <p className="text-sm text-ink-soft">אין הסבר שמור למשמרת הזו.</p>
          ) : (
            groups.map((group) => (
              <section key={group.laneId} className="mb-6 last:mb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-display text-[19px] font-extrabold text-ink">
                    {group.laneName}
                  </h4>
                  {group.intensity ? (
                    <ExplainIntensityChip intensity={group.intensity} />
                  ) : null}
                  {group.required ? (
                    <span className="inline-flex items-center rounded-full bg-surface px-2.5 py-1 text-[11px] font-bold text-ink-soft ring-1 ring-line">
                      מאויש {group.placements.length}/{group.required}
                    </span>
                  ) : null}
                </div>
                {group.laneSummary ? (
                  <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
                    {group.laneSummary}
                  </p>
                ) : null}
                <div className="mt-3 space-y-5">
                  {group.placements.map((placement) => (
                    <ExplainPlacementBody
                      key={`${group.laneId}-${placement.workerId}`}
                      workerName={placement.workerName}
                      reasons={visibleExplanationReasons(
                        placement.reasons,
                        hideTechnical,
                      )}
                      decision={placement.decision}
                      stats={placement.stats}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
          {whyNotByLane.some((lane) => lane.people.length > 0) ? (
            <div className="mt-6 space-y-3 border-t border-line/80 pt-4">
              <h4 className="font-display text-[17px] font-extrabold text-ink">
                למה מישהו לא נבחר?
              </h4>
              {whyNotByLane.map((lane) =>
                lane.people.length ? (
                  <div
                    key={`why-${lane.laneId}`}
                    className="rounded-2xl border border-warn/25 bg-warn-soft/40 px-3.5 py-3"
                  >
                    <p className="text-[13px] font-bold text-warn">{lane.laneName}</p>
                    <ul className="mt-2 space-y-2.5">
                      {lane.people.map((person) => (
                        <li key={`${lane.laneId}-${person.workerName}`}>
                          <p className="text-[13px] font-bold text-ink">
                            {person.workerName}
                          </p>
                          <ul className="mt-1 space-y-1">
                            {person.reasons.map((reason, index) => (
                              <li
                                key={index}
                                className="flex items-start gap-2 text-[12.5px] leading-relaxed text-text"
                              >
                                <span
                                  className="mt-0.5 flex size-[20px] shrink-0 items-center justify-center rounded-full bg-warn-soft text-[11px] font-extrabold text-warn"
                                  aria-hidden
                                >
                                  !
                                </span>
                                <span className="min-w-0">{reason}</span>
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap gap-2 border-t border-line px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => setHideTechnical((value) => !value)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:text-sm"
          >
            {hideTechnical ? 'הצג פרטים טכניים' : 'הסתר פרטים טכניים'}
          </button>
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:text-sm"
          >
            {copyFlash ? (
              <Check className="size-3.5 text-ok" aria-hidden />
            ) : (
              <Copy className="size-3.5" aria-hidden />
            )}
            {copyFlash ? 'הועתק' : 'העתק'}
          </button>
          <button
            type="button"
            onClick={close}
            className="brand-gradient ms-auto inline-flex flex-1 items-center justify-center rounded-xl px-3.5 py-2 text-xs font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:flex-none sm:px-5 sm:text-sm"
          >
            סגור
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
