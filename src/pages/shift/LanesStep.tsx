import { Check } from 'lucide-react'
import type { peopleLabelsForModule } from '../../auth'
import type { AppContextValue, ShiftDraft } from '../../context/AppContext'
import { IntensityBadge } from '../../components/ui'
import { isGateManagerLane } from '../../lib/gateManager'
import {
  effectiveStaffingStandard,
  staffingChoicesForLane,
} from '../../lib/shiftStaffing'
import {
  computeFeasibilityPreview,
  laneSelectionFromShift,
  lanesStepSummary,
  orderedCertChips,
} from '../../lib/shiftWizard'
import type { AppData, Lane, ShiftSchedule } from '../../types'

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
  return (
<section className="ui-panel-solid rounded-2xl border-brand/10 p-4 shadow-[var(--shadow-panel)] sm:p-5">
  {selectableLanes.length === 0 ? (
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
  ) : (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line/70 pb-3">
    <div>
      <h2 className="ui-title">בחירת נתיבים פעילים</h2>
          <p className="mt-1 text-[13px] text-ink-soft tabular-nums">
            נבחרו{' '}
            {
              draft.activeLaneIds.filter((id) => {
                const lane = data.lanes.find((l) => l.id === id)
                return lane && !isGateManagerLane(lane)
              }).length
            }{' '}
            מתוך {selectableLanes.length} ·{' '}
            {lanesStepSummary(
              draft.activeLaneIds.filter((id) => {
                const lane = data.lanes.find((l) => l.id === id)
                return lane && !isGateManagerLane(lane)
              }).length,
              feasibility.totalStandard,
            )}
      </p>
    </div>
        <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => setAllActiveLanes(true)}
            className="ui-btn ui-btn-secondary !py-1.5 text-xs"
      >
            בחירת הכל
      </button>
      <button
        type="button"
        onClick={() => setAllActiveLanes(false)}
            className="ui-btn ui-btn-ghost !py-1.5 text-xs"
      >
        ניקוי
      </button>
          <button
            type="button"
            disabled={!lastSameType}
            title={
              lastSameType
                ? undefined
                : 'אין משמרת שמורה קודמת מאותו סוג'
            }
            onClick={() => {
              if (!lastSameType) return
              const sel = laneSelectionFromShift(lastSameType)
              applyLaneSelection(
                sel.laneIds,
                sel.hadSavedStandards ? sel.staffingOverrides : {},
              )
            }}
            className="ui-btn ui-btn-ghost !py-1.5 text-xs disabled:opacity-40"
          >
            כמו במשמרת האחרונה מאותו סוג
          </button>
    </div>
  </div>
      {lastSameType &&
      !laneSelectionFromShift(lastSameType).hadSavedStandards ? (
        <p className="mb-2 text-[12px] text-ink-soft">
          במשמרת הקודמת לא נשמרו תקנים מותאמים — יוחל תקן 1 כברירת מחדל.
        </p>
      ) : null}
      <ul className="flex flex-col gap-1.5">
    {selectableLanes.map((lane) => {
      const on = draft.activeLaneIds.includes(lane.id)
          const std = effectiveStaffingStandard(
            lane,
            draft.staffingOverrides,
          )
          const overridden = std !== lane.staffingStandard
          const certs = orderedCertChips(
            data.certificationsCatalog,
            lane.requiredCertifications,
          )
      return (
        <li key={lane.id}>
              <div
                className={`flex min-h-[4.25rem] w-full items-center gap-3 rounded-2xl border px-3 py-2 transition duration-150 sm:gap-4 sm:px-4 ${
                  on
                    ? 'border-brand/35 bg-brand/[0.045] shadow-sm ring-1 ring-brand/15'
                    : 'border-line/80 bg-card hover:border-brand/25 hover:shadow-sm'
                }`}
              >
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
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-right focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  aria-pressed={on}
          >
            <span
                    className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${
                on
                  ? 'border-brand bg-brand text-white'
                        : 'border-line bg-surface'
              }`}
                    aria-hidden
            >
                    {on ? <Check className="size-3" /> : null}
            </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-bold text-ink sm:text-sm">
                        {lane.name}
                      </span>
                <IntensityBadge intensity={lane.intensity} />
                </span>
                    <span className="mt-0.5 flex flex-wrap gap-1">
                      {certs.length === 0 ? (
                        <span
                          className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line"
                          title="אין דרישת הסמכה"
                        >
                          פתוח לכל {people.thePlural}
                        </span>
                      ) : (
                        certs.map((c) => (
                          <span
                            key={c}
                            className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line"
                          >
                            {c}
                          </span>
                        ))
                      )}
                    </span>
                  </span>
                </button>
                <div
                  role="radiogroup"
                  aria-label={`תקן למשמרת עבור ${lane.name} (מקסימום ${lane.staffingStandard})`}
                  className={`flex shrink-0 flex-col items-end gap-0.5 ${
                    on ? '' : 'opacity-40'
                  }`}
                >
                  <div className="inline-flex rounded-xl bg-surface p-1 ring-1 ring-line/80">
                    {staffingChoicesForLane(lane).map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={std === n}
                        disabled={!on}
                        onClick={() =>
                          setLaneStaffingStandard(lane.id, n)
                        }
                        className={`min-h-10 min-w-10 rounded-lg text-[13px] font-bold tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed ${
                          std === n && on
                            ? 'bg-brand text-white'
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
    </>
  )}
</section>
      
  )
}
