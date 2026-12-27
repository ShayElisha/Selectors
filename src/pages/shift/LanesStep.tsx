import { Check } from 'lucide-react'
import type { peopleLabelsForModule } from '../../auth'
import { SHIFT_TYPE_LABELS } from '../../constants'
import type { AppContextValue, ShiftDraft } from '../../context/AppContext'
import { IntensityBadge, Ltr } from '../../components/ui'
import { isGateManagerLane } from '../../lib/gateManager'
import {
  effectiveStaffingStandard,
  staffingChoicesForLane,
} from '../../lib/shiftStaffing'
import {
  computeFeasibilityPreview,
  formatSetupDateLine,
  laneSelectionFromShift,
  orderedCertChips,
} from '../../lib/shiftWizard'
import type { AppData, Intensity, Lane, ShiftSchedule } from '../../types'

export interface LanesStepProps {
  data: AppData
  draft: ShiftDraft
  people: ReturnType<typeof peopleLabelsForModule>
  feasibility: ReturnType<typeof computeFeasibilityPreview>
  lastSameType: ShiftSchedule | null
  selectableLanes: Lane[]
  hasFilledBoard: boolean
  applyLaneSelection: AppContextValue['applyLaneSelection']
  setAllActiveLanes: AppContextValue['setAllActiveLanes']
  setLaneStaffingStandard: AppContextValue['setLaneStaffingStandard']
  setView: AppContextValue['setView']
  toggleLane: AppContextValue['toggleLane']
}

const INTENSITY_BAR: Record<Intensity, string> = {
  easy: 'bg-easy',
  medium: 'bg-warn',
  hard: 'bg-hard',
}

/** Lanes step of the shift wizard, extracted from ShiftPage. */
export function LanesStep({
  data,
  draft,
  people,
  feasibility,
  lastSameType,
  selectableLanes,
  hasFilledBoard,
  applyLaneSelection,
  setAllActiveLanes,
  setLaneStaffingStandard,
  setView,
  toggleLane,
}: LanesStepProps) {
  if (selectableLanes.length === 0) {
    return (
      <section className="ui-panel-solid rounded-[26px] border-brand/10 p-4 shadow-[var(--shadow-panel)] sm:p-5">
        <div className="ui-empty">
          <p className="ui-empty-title">עדיין אין נתיבים</p>
          <p className="ui-empty-text">הגדירו נתיבים לפני השיבוץ.</p>
          <button
            type="button"
            onClick={() => setView('lanes')}
            className="ui-btn ui-btn-primary mt-2"
          >
            למסך נתיבים
          </button>
        </div>
      </section>
    )
  }

  const selectedCount = draft.activeLaneIds.filter((id) => {
    const lane = data.lanes.find((l) => l.id === id)
    return lane && !isGateManagerLane(lane)
  }).length
  const shiftLabel = SHIFT_TYPE_LABELS[draft.shiftType]

  return (
    <section aria-label="בחירת נתיבים פעילים">
      <div className="relative mb-3 overflow-hidden rounded-[26px] hero-gradient p-4 text-white no-print sm:p-5">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-14 -top-20 size-52 rounded-full hero-glow-a blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 right-14 size-52 rounded-full hero-glow-b blur-3xl"
        />
        <div className="relative">
          <p className="text-[12px] font-semibold text-white/85">
            {formatSetupDateLine(draft.date)}
            {shiftLabel ? ` · משמרת ${shiftLabel}` : ''}
          </p>
          <h2 className="mt-0.5 font-display text-[27px] font-extrabold leading-tight tracking-tight">
            בחירת נתיבים פעילים
          </h2>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5 text-center">
              <p className="font-display text-[22px] font-extrabold leading-none">
                <Ltr>
                  {selectedCount}/{selectableLanes.length}
                </Ltr>
              </p>
              <p className="mt-1 text-[11.5px] text-white/90">נתיבים נבחרו</p>
            </div>
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5 text-center">
              <p className="font-display text-[22px] font-extrabold leading-none tabular-nums">
                {feasibility.totalStandard}
              </p>
              <p className="mt-1 text-[11.5px] text-white/90">תקן כולל</p>
            </div>
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5 text-center">
              <p className="font-display text-[22px] font-extrabold leading-none tabular-nums">
                {feasibility.present}
              </p>
              <p className="mt-1 text-[11.5px] text-white/90">נוכחים</p>
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAllActiveLanes(true)}
              className="rounded-full bg-white px-4 py-2 text-[13px] font-extrabold hero-ink shadow-[0_10px_22px_rgb(0_0_0/0.2)] transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              בחירת הכל
            </button>
            <button
              type="button"
              disabled={!lastSameType}
              title={
                lastSameType ? undefined : 'אין משמרת שמורה קודמת מאותו סוג'
              }
              onClick={() => {
                if (!lastSameType) return
                const sel = laneSelectionFromShift(lastSameType)
                applyLaneSelection(
                  sel.laneIds,
                  sel.hadSavedStandards ? sel.staffingOverrides : {},
                )
              }}
              className="rounded-full bg-white/[0.14] px-4 py-2 text-[13px] font-bold text-white ring-1 ring-white/25 transition hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40"
            >
              כמו במשמרת האחרונה מאותו סוג
            </button>
            <button
              type="button"
              onClick={() => setAllActiveLanes(false)}
              className="rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-bold text-white ring-1 ring-white/20 transition hover:bg-white/[0.16] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              ניקוי
            </button>
          </div>
        </div>
      </div>

      {lastSameType && !laneSelectionFromShift(lastSameType).hadSavedStandards ? (
        <p className="mb-3 rounded-2xl bg-warn-soft px-4 py-3 text-[13px] font-medium text-warn">
          במשמרת הקודמת לא נשמרו תקנים מותאמים — יוחל תקן 1 כברירת מחדל.
        </p>
      ) : null}

      <ul className="flex flex-col gap-2">
        {selectableLanes.map((lane) => {
          const on = draft.activeLaneIds.includes(lane.id)
          const std = effectiveStaffingStandard(lane, draft.staffingOverrides)
          const overridden = std !== lane.staffingStandard
          const certs = orderedCertChips(
            data.certificationsCatalog,
            lane.requiredCertifications,
          )
          return (
            <li key={lane.id}>
              <div
                className={`relative flex min-h-[4.5rem] w-full items-center gap-3 overflow-hidden rounded-[22px] border py-3 pe-3 ps-4 shadow-[0_8px_24px_rgb(15_42_107/0.07)] transition duration-150 sm:gap-4 sm:pe-4 sm:ps-5 ${
                  on
                    ? 'border-brand/40 bg-card ring-2 ring-brand/15'
                    : 'border-line/80 bg-card hover:border-brand/25'
                }`}
              >
                <span
                  aria-hidden
                  className={`absolute inset-y-0 start-0 w-1.5 ${INTENSITY_BAR[lane.intensity]} ${on ? '' : 'opacity-50'}`}
                />
                <button
                  type="button"
                  onClick={() => {
                    if (on && hasFilledBoard) {
                      const hasPeople = draft.assignments
                        .find((a) => a.laneId === lane.id)
                        ?.workerIds.some(Boolean)
                      if (
                        hasPeople &&
                        !window.confirm(
                          `בנתיב «${lane.name}» יש משובצים. הסרה תוריד אותם מהלוח. להמשיך?`,
                        )
                      ) {
                        return
                      }
                    }
                    toggleLane(lane.id)
                  }}
                  className="flex min-w-0 flex-1 items-center gap-3 text-right focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  aria-pressed={on}
                >
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                      on
                        ? 'border-brand bg-brand text-white shadow-sm'
                        : 'border-line bg-surface'
                    }`}
                    aria-hidden
                  >
                    {on ? <Check className="size-4" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[15px] font-bold text-ink">
                        {lane.name}
                      </span>
                      <IntensityBadge intensity={lane.intensity} />
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      {certs.length === 0 ? (
                        <span
                          className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line"
                          title="אין דרישת הסמכה"
                        >
                          פתוח לכל {people.thePlural}
                        </span>
                      ) : (
                        <>
                          <span className="text-[11px] font-medium text-ink-soft">
                            הסמכה:
                          </span>
                          {certs.map((c) => (
                            <span
                              key={c}
                              className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line"
                            >
                              {c}
                            </span>
                          ))}
                        </>
                      )}
                    </span>
                  </span>
                </button>
                <div
                  role="radiogroup"
                  aria-label={`תקן למשמרת עבור ${lane.name} (מקסימום ${lane.staffingStandard})`}
                  className={`flex shrink-0 flex-col items-end gap-0.5 ${on ? '' : 'opacity-40'}`}
                >
                  <div className="inline-flex rounded-full bg-surface p-1 ring-1 ring-line/80">
                    {staffingChoicesForLane(lane).map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={std === n}
                        disabled={!on}
                        onClick={() => setLaneStaffingStandard(lane.id, n)}
                        className={`min-h-10 min-w-10 rounded-full text-[14px] font-bold tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed ${
                          std === n && on
                            ? 'brand-gradient text-white shadow-sm'
                            : 'text-ink-soft'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  {on && overridden ? (
                    <span className="text-[10px] font-medium text-accent">
                      עד {lane.staffingStandard} · נבחר {std}
                    </span>
                  ) : on ? (
                    <span className="text-[10px] text-ink-soft">
                      מקסימום {lane.staffingStandard}
                    </span>
                  ) : null}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
