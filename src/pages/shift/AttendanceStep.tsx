import {
  Check,
  Moon,
  Sun,
  Search,
  Shield,
} from 'lucide-react'
import {
  needsAfternoonNightRecovery,
} from '../../algorithm'
import {
  peopleLabelsForModule,
} from '../../auth'
import {
  type RosterShiftOverlapWorker,
  type RosterShiftOverlapResponse,
} from '../../api'
import {
  notify,
} from '../../lib/notify'
import {
  isGateManagerLane,
} from '../../lib/gateManager'
import {
  Ltr,
  TraineeBadge,
} from '../../components/ui'
import { SHIFT_TYPE_LABELS } from '../../constants'
import { avatarColor } from '../../lib/avatarColor'
import {
  AttendanceWorkerExtras,
} from '../../components/AttendanceWorkerExtras'
import {
  collectContinuingAttendance,
  mergeWorkerWindowCatalog,
  presetsOverlappingShift,
  shiftFollowsMorning,
} from '../../lib/shiftCatalog'
import {
  computeFeasibilityPreview,
  formatSetupDateLine,
  orderedCertChips,
  presentIdsFromShift,
} from '../../lib/shiftWizard'

import type { AppContextValue, ShiftDraft } from '../../context/AppContext'
import type { AppData, ShiftSchedule, Worker } from '../../types'

export interface AttendanceStepProps {
  data: AppData
  draft: ShiftDraft
  people: ReturnType<typeof peopleLabelsForModule>
  module: AppContextValue['module']
  attendanceWorkers: Worker[]
  attendanceQuery: string
  setAttendanceQuery: (value: string) => void
  feasibility: ReturnType<typeof computeFeasibilityPreview>
  lastSameType: ShiftSchedule | null
  morningShift: ShiftSchedule | null
  loadGuestCatalog: () => Promise<void>
  applyPresentSelection: AppContextValue['applyPresentSelection']
  setAllActiveWorkers: AppContextValue['setAllActiveWorkers']
  setGateManager: AppContextValue['setGateManager']
  setManualPlacement: AppContextValue['setManualPlacement']
  setTrainingPair: AppContextValue['setTrainingPair']
  setView: AppContextValue['setView']
  setWindowAdjustment: AppContextValue['setWindowAdjustment']
  setWorkerWindow: AppContextValue['setWorkerWindow']
  toggleWorker: AppContextValue['toggleWorker']
  setGuestPickerOpen: (open: boolean) => void
  setGuestPickIds: (ids: string[] | ((prev: string[]) => string[])) => void
  filteredAttendance: Worker[]
  continuingPreview: ReturnType<typeof collectContinuingAttendance>
  rosterOverlapByWorkerId: Map<string, RosterShiftOverlapWorker>
  rosterOverlap: RosterShiftOverlapResponse | null
  shiftRoster: Worker[]
  guestIdSet: Set<string>
}

function workerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2)
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`
}

export function AttendanceStep(props: AttendanceStepProps) {
  const {
    data, draft, people, module, attendanceWorkers, attendanceQuery,
    setAttendanceQuery, feasibility, lastSameType, morningShift,
    loadGuestCatalog, applyPresentSelection, setAllActiveWorkers,
    setGateManager, setManualPlacement, setTrainingPair, setView,
    setWindowAdjustment, setWorkerWindow, toggleWorker,
    setGuestPickerOpen, setGuestPickIds, filteredAttendance,
    continuingPreview, rosterOverlapByWorkerId, rosterOverlap,
    shiftRoster, guestIdSet,
  } = props
  return (
<section aria-label="סימון נוכחות">
  {attendanceWorkers.length === 0 ? (
    <div className="ui-panel-solid rounded-[26px] border-brand/10 p-4 shadow-[var(--shadow-panel)] sm:p-5">
    <div className="ui-empty">
      <p className="ui-empty-title">אין {people.plural} פעילים</p>
      <p className="ui-empty-text">
        הוסיפו או הפעילו {people.plural} במאגר. מנהל בלבד לא מופיע בשיבוץ.
      </p>
      <button
        type="button"
        onClick={() => setView('workers')}
        className="ui-btn ui-btn-primary mt-2"
      >
        למאגר {people.plural}
      </button>
    </div>
    </div>
  ) : (
    <>
      <div className="relative mb-3 overflow-hidden rounded-[26px] hero-gradient p-4 text-white no-print sm:p-5">
        <div aria-hidden className="pointer-events-none absolute -left-14 -top-20 size-52 rounded-full hero-glow-a blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 right-14 size-52 rounded-full hero-glow-b blur-3xl" />
        <div className="relative">
          <p className="text-[12px] font-semibold text-white/85">
            {formatSetupDateLine(draft.date)}
            {SHIFT_TYPE_LABELS[draft.shiftType]
              ? ` · משמרת ${SHIFT_TYPE_LABELS[draft.shiftType]}`
              : ''}
          </p>
          <h2 className="mt-0.5 font-display text-[27px] font-extrabold leading-tight tracking-tight">
            סימון נוכחות
          </h2>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5 text-center">
              <p className="font-display text-[22px] font-extrabold leading-none">
                <Ltr>
                  {draft.presentWorkerIds.length}/{attendanceWorkers.length}
                </Ltr>
              </p>
              <p className="mt-1 text-[11.5px] text-white/90">
                נוכחים{draft.gateManagerWorkerId ? ' · כולל מנהל משמרת' : ''}
              </p>
            </div>
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5 text-center">
              <p className="font-display text-[22px] font-extrabold leading-none tabular-nums">
                {feasibility.totalStandard}
              </p>
              <p className="mt-1 text-[11.5px] text-white/90">תקן עמדות</p>
            </div>
            <div
              className={`rounded-2xl border px-3 py-2.5 text-center ${
                feasibility.insufficientCount > 0
                  ? 'border-hard/50 bg-hard/25'
                  : feasibility.tightCount > 0
                    ? 'border-amber-300/50 bg-amber-400/[0.18]'
                    : 'border-white/20 bg-white/[0.13]'
              }`}
            >
              <p
                className={`font-display text-[22px] font-extrabold leading-none ${
                  feasibility.insufficientCount > 0
                    ? 'text-red-200'
                    : feasibility.tightCount > 0
                      ? 'text-amber-300'
                      : ''
                }`}
              >
                {feasibility.insufficientCount > 0
                  ? 'חוסר'
                  : feasibility.tightCount > 0
                    ? 'הדוק'
                    : draft.activeLaneIds.length > 0 &&
                        draft.presentWorkerIds.length > 0
                      ? 'תקין'
                      : '—'}
              </p>
              <p className="mt-1 text-[11.5px] text-white/90">בדיקה מקדימה</p>
            </div>
          </div>
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAllActiveWorkers(true)}
            className="rounded-full bg-white px-4 py-2 text-[13px] font-extrabold hero-ink shadow-[0_10px_22px_rgb(0_0_0/0.2)] transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            כל הפעילים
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
              applyPresentSelection(presentIdsFromShift(lastSameType), {
                gateManagerWorkerId:
                  lastSameType.gateManagerWorkerId ?? null,
              })
            }}
            className="rounded-full bg-white/[0.14] px-4 py-2 text-[13px] font-bold text-white ring-1 ring-white/25 transition hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-40"
          >
            כמו במשמרת הקודמת
          </button>
          {continuingPreview.workerIds.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                const merged = [
                  ...new Set([
                    ...draft.presentWorkerIds,
                    ...continuingPreview.workerIds,
                  ]),
                ]
                applyPresentSelection(merged, {
                  workerWindows: {
                    ...(draft.workerWindows ?? {}),
                    ...continuingPreview.workerWindows,
                  },
                  windowAdjustments: continuingPreview.windowAdjustments,
                  ...(continuingPreview.gateManagerWorkerId
                    ? {
                        gateManagerWorkerId:
                          continuingPreview.gateManagerWorkerId,
                      }
                    : {}),
                })
                notify.success(
                  `סומנו ${continuingPreview.workerIds.length} ממשיכים מהמשמרת הקודמת`,
                )
              }}
              className="rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-bold text-white ring-1 ring-white/20 transition hover:bg-white/[0.16] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              title="סמן מי שהשעות האישיות שלו ממשיכות למשמרת הזו"
            >
              ממשיכים מהבוקר
              {continuingPreview.workerIds.length
                ? ` (${continuingPreview.workerIds.length})`
                : ''}
            </button>
          ) : morningShift && !continuingPreview.sourceHadWindows ? (
            <span
              className="text-[11px] font-medium text-white/80"
              title="שמרו שוב את משמרת הבוקר אחרי בחירת שעות אישיות"
            >
              אין שעות שמורות בבוקר להמשך
            </span>
          ) : null}
          {morningShift?.gateManagerWorkerId &&
          draft.gateManagerWorkerId !==
            morningShift.gateManagerWorkerId ? (
            <button
              type="button"
              onClick={() =>
                setGateManager(morningShift.gateManagerWorkerId!)
              }
              className="rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-bold text-white ring-1 ring-white/20 transition hover:bg-white/[0.16] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              title="המשך מנהל המשמרת מהבוקר"
            >
              מנהל משמרת מהבוקר
            </button>
          ) : null}
          {rosterOverlap && rosterOverlap.workers.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                const rosterIds = new Set(shiftRoster.map((w) => w.id))
                const matched = rosterOverlap.workers.filter((rw) =>
                  rosterIds.has(rw.workerId),
                )
                if (matched.length === 0) {
                  notify.info('אין עובדים תואמים מהסידור ברשימת העובדים')
                  return
                }
                const merged = [
                  ...new Set([
                    ...draft.presentWorkerIds,
                    ...matched.map((m) => m.workerId),
                  ]),
                ]
                const presets = data.workerWindowPresets ?? []
                const nextWindows: Record<string, string> = {
                  ...(draft.workerWindows ?? {}),
                }
                const toMin = (hhmm: string) => {
                  const [h, m] = hhmm.split(':').map(Number)
                  return (h || 0) * 60 + (m || 0)
                }
                for (const rw of matched) {
                  if (rw.relation !== 'exact' && !nextWindows[rw.workerId]) {
                    const sMin = toMin(rw.overlapStart)
                    const eMin = toMin(rw.overlapEnd)
                    const preset = presets.find(
                      (p) =>
                        (p.start % 1440) === sMin &&
                        (p.end % 1440) === eMin,
                    )
                    if (preset) nextWindows[rw.workerId] = preset.id
                  }
                }
                applyPresentSelection(merged, {
                  workerWindows: nextWindows,
                })
                const overlapCount = matched.filter(
                  (m) => m.relation !== 'exact',
                ).length
                notify.success(
                  overlapCount > 0
                    ? `נמשכו ${matched.length} עובדים מהסידור (מתוכם ${overlapCount} ממשיכים/חופפים)`
                    : `נמשכו ${matched.length} עובדים מסידור העבודה`,
                )
              }}
              className="rounded-full bg-white px-4 py-2 text-[13px] font-extrabold hero-ink shadow-[0_10px_22px_rgb(0_0_0/0.2)] transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              title="משוך את כל העובדים ששובצו בסידור העבודה ושעותיהם חופפות למשמרת זו (כולל ממשיכים)"
            >
              מהסידור ({rosterOverlap.workers.length})
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setAllActiveWorkers(false)}
            className="rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-bold text-white ring-1 ring-white/20 transition hover:bg-white/[0.16] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            ניקוי
          </button>
          <button
            type="button"
            onClick={() => {
              setGuestPickIds([])
              setGuestPickerOpen(true)
              void loadGuestCatalog()
            }}
            className="rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-bold text-white ring-1 ring-white/20 transition hover:bg-white/[0.16] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            title="הוסף מאורח ממחלקה אחרת"
          >
            הוסף מאורח
          </button>
        </div>
        <div className="relative mt-3">
          <Search
            className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-500"
            aria-hidden
          />
          <input
            type="search"
            value={attendanceQuery}
            onChange={(e) => setAttendanceQuery(e.target.value)}
            placeholder="חיפוש לפי שם"
            aria-label={`חיפוש ${people.plural}`}
            className="min-h-11 w-full rounded-2xl border border-white/40 bg-white/[0.96] pe-3 ps-10 text-[15px] text-slate-900 shadow-sm outline-none placeholder:text-slate-500 focus-visible:ring-2 focus-visible:ring-white"
          />
        </div>
        </div>
      </div>
      <ul className="grid items-start gap-2.5 sm:grid-cols-2">
        {filteredAttendance.map((w) => {
          const on = draft.presentWorkerIds.includes(w.id)
          const isGate = draft.gateManagerWorkerId === w.id
          const certs = orderedCertChips(
            data.certificationsCatalog,
            w.certifications,
          )
          const nightRec =
            shiftFollowsMorning(draft.shiftType) &&
            needsAfternoonNightRecovery(
              w.id,
              data.history,
              draft.date,
              draft.shiftType,
            )
          const wasMorning =
            Boolean(morningShift?.presentWorkerIds.includes(w.id))
          const wasMorningGate =
            morningShift?.gateManagerWorkerId === w.id
          const managerOnly = w.isManager && !w.isInspector
          return (
            <li key={w.id} className="min-w-0">
              <div
                className={`flex w-full flex-col rounded-[22px] border shadow-[0_8px_24px_rgb(15_42_107/0.07)] transition-colors duration-150 ${
                  on || isGate
                    ? 'border-brand bg-card ring-2 ring-brand/25'
                    : 'border-line/80 bg-card hover:border-brand/25'
                }`}
              >
                <div className="flex min-h-[4.25rem] items-stretch gap-1 sm:gap-1.5">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  disabled={managerOnly}
                  title={
                    managerOnly
                      ? 'מנהל בלבד — הפעילו «מנהל משמרת» כדי לכלול במשמרת'
                      : undefined
                  }
                  onClick={() => {
                    if (managerOnly) return
                    toggleWorker(w.id)
                  }}
                  onKeyDown={(e) => {
                    if (managerOnly) return
                    if (e.key === ' ') {
                      e.preventDefault()
                      toggleWorker(w.id)
                    }
                  }}
                  className={`flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-right transition-colors hover:bg-brand/[0.025] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:px-4 ${
                    managerOnly ? 'cursor-default opacity-90' : ''
                  }`}
                >
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                      on || (managerOnly && isGate)
                        ? 'border-brand bg-brand text-white shadow-sm'
                        : 'border-line bg-surface'
                    } ${managerOnly && !isGate ? 'opacity-40' : ''}`}
                    aria-hidden
                  >
                    {on || (managerOnly && isGate) ? (
                      <Check className="size-4" />
                    ) : null}
                  </span>
                  <span
                    className={`flex size-11 shrink-0 items-center justify-center rounded-2xl text-[14px] font-extrabold ring-1 ring-black/5 ${avatarColor(w.fullName)}`}
                    aria-hidden
                  >
                    {workerInitials(w.fullName)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-ink sm:text-[15px]">
                        {w.fullName}
                      </span>
                      {w.trainingRole === 'trainee' ? (
                        <TraineeBadge />
                      ) : null}
                      {guestIdSet.has(w.id) ? (
                        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent">
                          אורח
                        </span>
                      ) : null}
                      {w.isManager ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand-deep ring-1 ring-brand/20">
                          מנהל
                        </span>
                      ) : null}
                      {nightRec ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-[10px] font-bold text-warn ring-1 ring-warn/20">
                          <Moon className="size-3" aria-hidden />
                          יצא מלילה אתמול
                        </span>
                      ) : null}
                      {wasMorningGate ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-bold text-brand ring-1 ring-brand/25">
                          <Shield className="size-3" aria-hidden />
                          מנהל משמרת בבוקר
                        </span>
                      ) : wasMorning ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent ring-1 ring-accent/20">
                          <Sun className="size-3" aria-hidden />
                          היה בבוקר היום
                        </span>
                      ) : null}
                      {(() => {
                        const ro = rosterOverlapByWorkerId.get(w.id)
                        if (!ro) return null
                        const cls =
                          ro.relation === 'continuing' || ro.relation === 'extended'
                            ? 'bg-brand/10 text-brand ring-brand/25'
                            : ro.relation === 'late_join'
                              ? 'bg-accent-soft text-accent ring-accent/25'
                              : ro.relation === 'partial'
                                ? 'bg-warn-soft text-warn ring-warn/25'
                                : 'bg-surface text-ink-soft ring-line'
                        return (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${cls}`}
                            title={`סידור עבודה: ${ro.shiftModelName} (${ro.assignedStart}–${ro.assignedEnd}) · חופף ${ro.overlapStart}–${ro.overlapEnd}`}
                          >
                            {ro.badge}
                          </span>
                        )
                      })()}
                    </span>
                    {w.isInspector ? (
                      <span className="mt-0.5 flex flex-wrap gap-1">
                        {certs.length === 0 ? (
                          <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line">
                            ללא הסמכה
                          </span>
                        ) : (
                          certs.map((c) => (
                            <span
                              key={c}
                              className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line"
                            >
                              {c}
                            </span>
                          ))
                        )}
                      </span>
                    ) : (
                      <span className="mt-0.5 text-[11px] text-ink-soft">
                        ישובץ אוטומטית כמנהל משמרת
                      </span>
                    )}
                  </span>
                </button>
                {w.isManager ? (
                  <button
                    type="button"
                    aria-pressed={isGate}
                    onClick={(e) => {
                      e.stopPropagation()
                      setGateManager(isGate ? null : w.id)
                    }}
                    className={`m-2 flex min-h-11 shrink-0 flex-col items-center justify-center gap-0.5 self-center rounded-2xl px-3 py-2 text-[11px] font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                      isGate
                        ? 'brand-gradient text-white shadow-sm'
                        : 'bg-surface text-ink-soft ring-1 ring-line hover:bg-brand/10 hover:text-brand'
                    }`}
                    title={
                      isGate
                        ? 'בטל מנהל משמרת'
                        : 'הפעל כמנהל משמרת'
                    }
                  >
                    <Shield className="size-3.5" aria-hidden />
                    מנהל משמרת
                  </button>
                ) : null}
                </div>
                {on || isGate ? (
                  (() => {
                    const mentorPair = (draft.trainingPairs ?? []).find(
                      (pair) => pair.mentorId === w.id,
                    )
                    const preferredLaneId =
                      mentorPair?.laneId ??
                      draft.manualPlacements?.find(
                        (p) => p.workerId === w.id,
                      )?.laneId ??
                      ''
                    const showLaneSelect =
                      !isGate &&
                      module === 'inspectors' &&
                      w.trainingRole !== 'trainee'
                    return (
                      <AttendanceWorkerExtras
                        workerName={w.fullName}
                        windowId={draft.workerWindows?.[w.id] ?? ''}
                        windowPresets={presetsOverlappingShift(
                          draft.shiftType,
                          mergeWorkerWindowCatalog(
                            data.workerWindowPresets,
                            draft.workerWindowPresets,
                          ),
                        )}
                        onWindowChange={(windowId) =>
                          setWorkerWindow(w.id, windowId)
                        }
                        showLaneSelect={showLaneSelect}
                        laneId={showLaneSelect ? preferredLaneId : ''}
                        laneLockedByMentoring={Boolean(mentorPair)}
                        lanes={data.lanes.filter(
                          (lane) =>
                            draft.activeLaneIds.includes(lane.id) &&
                            !isGateManagerLane(lane),
                        )}
                        onLaneChange={(laneId) =>
                          setManualPlacement(w.id, laneId)
                        }
                        lateMinutes={
                          draft.windowAdjustments?.[w.id]
                            ?.lateMinutes ?? 0
                        }
                        onLateChange={(lateMinutes) =>
                          setWindowAdjustment(w.id, { lateMinutes })
                        }
                        earlyMinutes={
                          draft.windowAdjustments?.[w.id]
                            ?.earlyMinutes ?? 0
                        }
                        onEarlyChange={(earlyMinutes) =>
                          setWindowAdjustment(w.id, { earlyMinutes })
                        }
                      />
                    )
                  })()
                ) : null}
                {w.trainingRole === 'trainee' && on && !isGate ? (
                  <div className="border-t border-brand/15 px-2.5 py-2">
                    <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-brand">
                      <TraineeBadge />
                      שיבוץ חונך מראש
                    </p>
                    {(() => {
                      const pair = draft.trainingPairs?.find(
                        (item) => item.traineeId === w.id,
                      )
                      const mentors = data.workers.filter(
                        (mentor) =>
                          mentor.trainingRole === 'mentor' &&
                          mentor.status === 'active' &&
                          mentor.id !== w.id &&
                          draft.presentWorkerIds.includes(mentor.id) &&
                          mentor.id !== draft.gateManagerWorkerId,
                      )
                      const pairLanes = data.lanes.filter(
                        (lane) =>
                          draft.activeLaneIds.includes(lane.id) &&
                          !isGateManagerLane(lane),
                      )
                      const mentorBusy = mentors.filter((mentor) =>
                        (draft.trainingPairs ?? []).some(
                          (item) =>
                            item.mentorId === mentor.id &&
                            item.traineeId !== w.id,
                        ),
                      )
                      return (
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          <label className="text-[11px] font-semibold text-ink-soft">
                            חונך
                            <select
                              className="ui-field mt-0.5 w-full py-1.5 text-[13px]"
                              aria-label={`חונך למתלמד ${w.fullName}`}
                              value={pair?.mentorId ?? ''}
                              onChange={(e) => {
                                const mentorId = e.target.value
                                if (!mentorId) {
                                  setTrainingPair(w.id, null)
                                  return
                                }
                                const laneId =
                                  pair?.laneId || pairLanes[0]?.id
                                if (!laneId) return
                                setTrainingPair(w.id, {
                                  mentorId,
                                  laneId,
                                })
                              }}
                            >
                              <option value="">בחר חונך נוכח</option>
                              {mentors.map((mentor) => (
                                <option
                                  key={mentor.id}
                                  value={mentor.id}
                                  disabled={mentorBusy.some(
                                    (busy) => busy.id === mentor.id,
                                  )}
                                >
                                  {mentor.fullName}
                                  {mentorBusy.some(
                                    (busy) => busy.id === mentor.id,
                                  )
                                    ? ' (תפוס)'
                                    : ''}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-[11px] font-semibold text-ink-soft">
                            נתיב
                            <select
                              className="ui-field mt-0.5 w-full py-1.5 text-[13px]"
                              aria-label={`נתיב למתלמד ${w.fullName}`}
                              value={pair?.laneId ?? ''}
                              disabled={!pair?.mentorId}
                              onChange={(e) => {
                                const laneId = e.target.value
                                if (!laneId || !pair?.mentorId) {
                                  setTrainingPair(w.id, null)
                                  return
                                }
                                setTrainingPair(w.id, {
                                  mentorId: pair.mentorId,
                                  laneId,
                                })
                              }}
                            >
                              <option value="">בחר נתיב</option>
                              {pairLanes.map((lane) => (
                                <option key={lane.id} value={lane.id}>
                                  {lane.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          {mentors.length === 0 ? (
                            <p className="sm:col-span-2 text-[11px] text-warn">
                              סמנו נוכחות לחונך מוסמך כדי לקשור אותו למתלמד
                            </p>
                          ) : null}
                          {pair?.mentorId && pair.laneId ? (
                            <p className="sm:col-span-2 text-[11px] font-semibold text-ok">
                              יישבצו יחד בנתיב שנבחר בשיבוץ האוטומטי
                            </p>
                          ) : null}
                        </div>
                      )
                    })()}
                  </div>
                ) : null}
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
