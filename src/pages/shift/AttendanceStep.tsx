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
  TraineeBadge,
} from '../../components/ui'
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

export function AttendanceStep(props: AttendanceStepProps) {
  const {
    data, draft, people, module, attendanceWorkers, attendanceQuery,
    setAttendanceQuery, lastSameType, morningShift,
    loadGuestCatalog, applyPresentSelection, setAllActiveWorkers,
    setGateManager, setManualPlacement, setTrainingPair, setView,
    setWindowAdjustment, setWorkerWindow, toggleWorker,
    setGuestPickerOpen, setGuestPickIds, filteredAttendance,
    continuingPreview, rosterOverlapByWorkerId, rosterOverlap,
    shiftRoster, guestIdSet,
  } = props
  return (
<section className="ui-panel-solid rounded-2xl border-brand/10 p-4 shadow-[var(--shadow-panel)] sm:p-5">
  {attendanceWorkers.length === 0 ? (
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
  ) : (
    <>
      <div className="mb-3 space-y-2.5 border-b border-line/70 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="ui-title">סימון נוכחות</h2>
          <p className="inline-flex rounded-full bg-brand/8 px-2.5 py-1 text-[12px] font-bold text-brand-deep tabular-nums">
            נוכחים: {draft.presentWorkerIds.length} מתוך{' '}
            {attendanceWorkers.length}
            {draft.gateManagerWorkerId
              ? ' · כולל מנהל משמרת'
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setAllActiveWorkers(true)}
            className="ui-btn ui-btn-secondary min-h-9 !px-2.5 !py-1 text-xs"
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
            className="ui-btn ui-btn-ghost min-h-9 !px-2.5 !py-1 text-xs disabled:opacity-60"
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
              className="ui-btn ui-btn-ghost min-h-9 !px-2.5 !py-1 text-xs"
              title="סמן מי שהשעות האישיות שלו ממשיכות למשמרת הזו"
            >
              ממשיכים מהבוקר
              {continuingPreview.workerIds.length
                ? ` (${continuingPreview.workerIds.length})`
                : ''}
            </button>
          ) : morningShift && !continuingPreview.sourceHadWindows ? (
            <span
              className="text-[11px] font-medium text-ink-soft"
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
              className="ui-btn ui-btn-ghost min-h-9 !px-2.5 !py-1 text-xs"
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
              className="ui-btn ui-btn-primary min-h-9 !px-2.5 !py-1 text-xs"
              title="משוך את כל העובדים ששובצו בסידור העבודה ושעותיהם חופפות למשמרת זו (כולל ממשיכים)"
            >
              מהסידור ({rosterOverlap.workers.length})
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setAllActiveWorkers(false)}
            className="ui-btn ui-btn-ghost min-h-9 !px-2.5 !py-1 text-xs"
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
            className="ui-btn ui-btn-ghost min-h-9 !px-2.5 !py-1 text-xs"
            title="הוסף מאורח ממחלקה אחרת"
          >
            הוסף מאורח
          </button>
        </div>
        <div className="relative">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-soft"
            aria-hidden
          />
          <input
            type="search"
            value={attendanceQuery}
            onChange={(e) => setAttendanceQuery(e.target.value)}
            placeholder="חיפוש לפי שם"
            aria-label={`חיפוש ${people.plural}`}
            className="ui-field min-h-10 w-full pe-3 ps-10"
          />
        </div>
      </div>
      <ul className="grid items-start gap-2 sm:grid-cols-2">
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
                className={`flex w-full flex-col rounded-2xl border transition-colors duration-150 ${
                  on || isGate
                    ? 'border-brand/40 bg-brand/[0.045] shadow-sm ring-2 ring-brand/10'
                    : 'border-line/80 bg-card hover:border-brand/25 hover:shadow-sm'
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
                    className={`flex size-6 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      on || (managerOnly && isGate)
                        ? 'border-brand bg-brand text-white shadow-sm'
                        : 'border-line bg-surface'
                    } ${managerOnly && !isGate ? 'opacity-40' : ''}`}
                    aria-hidden
                  >
                    {on || (managerOnly && isGate) ? (
                      <Check className="size-3" />
                    ) : null}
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
                        <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent">
                          אורח
                        </span>
                      ) : null}
                      {w.isManager ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-bold text-ink-soft ring-1 ring-line">
                          מנהל
                        </span>
                      ) : null}
                      {nightRec ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold text-warn ring-1 ring-warn/20">
                          <Moon className="size-3" aria-hidden />
                          יצא מלילה אתמול
                        </span>
                      ) : null}
                      {wasMorningGate ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand ring-1 ring-brand/25">
                          <Shield className="size-3" aria-hidden />
                          מנהל משמרת בבוקר
                        </span>
                      ) : wasMorning ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent ring-1 ring-accent/20">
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
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1 ${cls}`}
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
                          <span className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line">
                            ללא הסמכה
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
                    className={`m-1.5 flex min-h-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2.5 py-1.5 text-[10px] font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                      isGate
                        ? 'bg-brand text-white shadow-sm'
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
