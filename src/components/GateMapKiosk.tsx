import { useEffect, useMemo, useState } from 'react'
import { Pencil, Shield, X } from 'lucide-react'
import { explainSavedBoard } from '../algorithm'
import { INTENSITY_LABELS } from '../constants'
import { useApp } from '../context/AppContext'
import { isGateManagerLane } from '../lib/gateManager'
import {
  ExplainIntensityChip,
  ExplainPlacementBody,
  ExplainWorkerCard,
  visibleExplanationReasons,
} from './AssignmentExplainDialog'
import { GuestBadge, Ltr, TraineeBadge } from './ui'
import { resolvePersonName, useGuestWorkers, workersWithGuests } from '../lib/guestWorkers'
import { effectiveStaffingStandard } from '../lib/shiftStaffing'
import { laneLiveStatus, type LaneLiveStatus } from '../lib/laneLiveStatus'
import {
  formatShiftModelWindow,
  resolveShiftModels,
  shiftModelById,
  shiftModelLabel,
} from '../lib/shiftModels'
import { formatShiftDate } from '../lib/hebrew'
import { computeBoardScore } from '../lib/boardScore'
import { avatarColor } from '../lib/avatarColor'
import { workerWindowById } from '../lib/shiftCatalog'
import type {
  Intensity,
  Lane,
  LaneAssignment,
  SelectorRound,
  ShiftSchedule,
  StaffingStandard,
  Worker,
} from '../types'

export type GatePerson = {
  id: string
  name: string
  trainingRole?: 'trainee' | 'mentor'
  guest?: boolean
  windowLabel?: string
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2)
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`
}

export type GateIsland = {
  laneId: string
  name: string
  intensity: Intensity
  required: StaffingStandard
  workers: GatePerson[]
  endedWorkers: GatePerson[]
  missing: number
  autoClosed: boolean
  manuallyReopened: boolean
  notes?: string
}

function minutesOfDay(date = new Date()): number {
  return date.getHours() * 60 + date.getMinutes()
}

function roundContains(round: SelectorRound, minutes: number): boolean {
  const start = round.startMinutes
  const end = round.endMinutes
  if (end > start) return minutes >= start && minutes < end
  return minutes >= start || minutes < end
}

/** Live round if possible; otherwise nearest upcoming, else last. */
export function spotlightRoundIndex(
  rounds: SelectorRound[],
  minutes = minutesOfDay(),
): number {
  if (rounds.length === 0) return 0
  const live = rounds.findIndex((round) => roundContains(round, minutes))
  if (live >= 0) return live
  const upcoming = rounds.findIndex((round) => {
    if (round.endMinutes > round.startMinutes) return minutes < round.startMinutes
    return minutes < round.startMinutes && minutes >= round.endMinutes
  })
  if (upcoming >= 0) return upcoming
  return rounds.length - 1
}

function peopleFromIds(
  ids: string[],
  workers: Worker[],
  shift?: ShiftSchedule,
  guests?: { id: string; fullName: string }[],
  presets?: Parameters<typeof workerWindowById>[1],
): GatePerson[] {
  return ids.filter(Boolean).map((id) => {
    const worker = workers.find((item) => item.id === id)
    const preset = shift
      ? workerWindowById(shift.workerWindows?.[id], presets)
      : undefined
    return {
      id,
      name: resolvePersonName(id, worker?.fullName, shift, guests),
      trainingRole: worker?.trainingRole,
      guest: Boolean(shift?.guestWorkerIds?.includes(id)),
      windowLabel: preset?.label ?? 'כל המשמרת',
    }
  })
}

function islandsFromAssignments(
  shift: ShiftSchedule,
  lanes: Lane[],
  workers: Worker[],
  assignments: LaneAssignment[],
  liveStatuses: Map<string, LaneLiveStatus>,
  guests?: { id: string; fullName: string }[],
  presets?: Parameters<typeof workerWindowById>[1],
): GateIsland[] {
  const order = new Map(lanes.map((lane, index) => [lane.id, index]))
  const islands: GateIsland[] = []
  for (const laneId of shift.activeLaneIds) {
    const lane = lanes.find((item) => item.id === laneId)
    if (!lane || isGateManagerLane(lane)) continue
    const row = assignments.find((item) => item.laneId === laneId)
    const liveStatus = liveStatuses.get(laneId)
    const assigned = peopleFromIds(
      liveStatus?.activeWorkerIds ?? row?.workerIds ?? [],
      workers,
      shift,
      guests,
      presets,
    )
    const ended = peopleFromIds(
      liveStatus?.currentShiftEndedWorkerIds ?? [],
      workers,
      shift,
      guests,
      presets,
    )
    const required =
      liveStatus?.required ??
      effectiveStaffingStandard(lane, shift.staffingOverrides)
    islands.push({
      laneId,
      name: lane.name,
      intensity: lane.intensity,
      required,
      workers: assigned,
      endedWorkers: ended,
      missing: liveStatus?.missing ?? Math.max(0, required - assigned.length),
      autoClosed: liveStatus?.autoClosed ?? false,
      manuallyReopened: liveStatus?.manuallyReopened ?? false,
      notes: row?.notes,
    })
  }
  return islands.sort(
    (a, b) =>
      (order.get(a.laneId) ?? 0) - (order.get(b.laneId) ?? 0) ||
      a.name.localeCompare(b.name, 'he'),
  )
}

function IslandNode({
  island,
  delayMs,
  selected,
  onSelect,
}: {
  island: GateIsland
  delayMs: number
  selected: boolean
  onSelect: () => void
}) {
  const empty = island.workers.length === 0
  return (
    <button
      type="button"
      className={`gate-island gate-island--${island.intensity} ${
        island.missing > 0 ? 'gate-island--gap' : ''
      } ${island.autoClosed ? 'gate-island--closed' : ''} ${
        empty ? 'gate-island--empty' : ''
      } ${selected ? 'is-selected' : ''}`}
      style={{ animationDelay: `${delayMs}ms` }}
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`פרטי עמדה ${island.name}`}
    >
      <div className="gate-island__card">
        <header className="gate-island__head">
          <h3 className="gate-island__title">{island.name}</h3>
          <span className={`gate-island__chip gate-island__chip--${island.intensity}`}>
            {INTENSITY_LABELS[island.intensity]}
          </span>
        </header>
        <p className="gate-island__meta">
          תקן {island.required} ·{' '}
          {island.missing > 0 ? (
            <span className="gate-island__meta-gap">חסר {island.missing}</span>
          ) : (
            'מאויש'
          )}
        </p>
        {island.autoClosed ? (
          <span className="inline-flex w-fit rounded-md bg-hard-soft px-1.5 py-0.5 text-[10px] font-bold text-hard ring-1 ring-hard/20">
            סגור אוטומטית · חסר מחליף
          </span>
        ) : island.manuallyReopened ? (
          <span className="inline-flex w-fit rounded-md bg-ok-soft px-1.5 py-0.5 text-[10px] font-bold text-ok ring-1 ring-ok/20">
            נפתח ידנית
          </span>
        ) : null}
        <ul className="gate-island__people">
          {island.workers.map((person) => (
            <li key={person.id} className="gate-island__person">
              <span
                className={`gate-island__avatar ${avatarColor(person.name)}`}
                aria-hidden
              >
                {initialsFor(person.name)}
              </span>
              <span className="min-w-0">
                <span className="gate-island__person-name">
                  <span className="truncate">{person.name}</span>
                  {person.trainingRole === 'trainee' ? <TraineeBadge /> : null}
                  {person.guest ? <GuestBadge /> : null}
                </span>
                {person.windowLabel ? (
                  <span className="gate-island__person-hours">
                    {person.windowLabel}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
          {island.missing > 0 ? (
            <li className="gate-island__vacant">חסר {island.missing}</li>
          ) : null}
        </ul>
        {island.endedWorkers.length > 0 ? (
          <p className="text-[11px] font-medium text-ink-soft">
            הסתיימו שעות: {island.endedWorkers.map((person) => person.name).join(' · ')}
          </p>
        ) : null}
      </div>
    </button>
  )
}

export function GateMapKiosk({
  shift,
  lanes,
  workers,
  onEdit,
  editLabel = 'עריכת שיבוץ',
}: {
  shift: ShiftSchedule
  lanes: Lane[]
  workers: Worker[]
  onEdit?: () => void
  editLabel?: string
}) {
  const { data, module } = useApp()
  const guestCatalog = useGuestWorkers()
  const roster = useMemo(
    () => workersWithGuests(workers, shift, guestCatalog),
    [workers, shift, guestCatalog],
  )
  const [now, setNow] = useState(() => Date.now())
  const [selectedLaneId, setSelectedLaneId] = useState<string | null>(null)
  const rounds = shift.rounds ?? []
  const hasRounds = rounds.length > 0

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(id)
  }, [])

  const activeRoundIndex = useMemo(
    () => (hasRounds ? spotlightRoundIndex(rounds, minutesOfDay(new Date(now))) : 0),
    [hasRounds, rounds, now],
  )

  const activeRound = hasRounds ? rounds[activeRoundIndex] : null

  const currentAssignments = useMemo(() => {
    if (hasRounds) return rounds[activeRoundIndex]?.assignments ?? []
    return shift.assignments
  }, [hasRounds, rounds, activeRoundIndex, shift.assignments])

  const shiftModels = useMemo(
    () => resolveShiftModels(data.shiftModels, module),
    [data.shiftModels, module],
  )
  const liveStatuses = useMemo(
    () =>
      new Map(
        shift.activeLaneIds.flatMap((laneId) => {
          const lane = lanes.find((item) => item.id === laneId)
          return lane
            ? [
                [
                  laneId,
                  laneLiveStatus({
                    shift,
                    history: [],
                    lane,
                    models: shiftModels,
                    presets: data.workerWindowPresets ?? [],
                    now,
                  }),
                ] as const,
              ]
            : []
        }),
      ),
    [
      data.workerWindowPresets,
      lanes,
      now,
      shift,
      shiftModels,
    ],
  )

  const islands = useMemo(
    () =>
      islandsFromAssignments(
        shift,
        lanes,
        roster,
        currentAssignments,
        liveStatuses,
        guestCatalog,
        data.workerWindowPresets,
      ),
    [
      shift,
      lanes,
      roster,
      currentAssignments,
      liveStatuses,
      guestCatalog,
      data.workerWindowPresets,
    ],
  )

  useEffect(() => {
    if (selectedLaneId && !islands.some((island) => island.laneId === selectedLaneId)) {
      setSelectedLaneId(null)
    }
  }, [islands, selectedLaneId])

  const explanations = useMemo(() => {
    const activeLanes = lanes
      .filter(
        (lane) =>
          shift.activeLaneIds.includes(lane.id) && !isGateManagerLane(lane),
      )
      .map((lane) => ({
        ...lane,
        staffingStandard: effectiveStaffingStandard(lane, shift.staffingOverrides),
      }))
    const rebuilt = explainSavedBoard({
      assignments: currentAssignments,
      activeLanes,
      presentWorkers: workers.filter(
        (worker) =>
          shift.presentWorkerIds.includes(worker.id) &&
          worker.id !== shift.gateManagerWorkerId,
      ),
      history: data.history.filter((item) => item.id !== shift.id),
      allLanes: lanes,
      date: shift.date,
      shiftType: shift.shiftType,
    })
    const byKey = new Map<string, (typeof rebuilt)[number]>()
    for (const item of rebuilt) {
      byKey.set(`${item.laneId}:${item.workerId}`, item)
    }
    for (const item of shift.explanations ?? []) {
      const reasons = visibleExplanationReasons(item.reasons)
      if (!reasons.length && !item.decision) continue
      const key = `${item.laneId}:${item.workerId}`
      const prev = byKey.get(key)
      byKey.set(key, {
        ...prev,
        ...item,
        laneId: item.laneId,
        workerId: item.workerId,
        reasons: item.reasons?.length ? item.reasons : prev?.reasons ?? [],
        candidateRanking: item.candidateRanking ?? prev?.candidateRanking,
        decision: item.decision ?? prev?.decision,
      })
    }
    return [...byKey.values()]
  }, [
    currentAssignments,
    data.history,
    lanes,
    shift.activeLaneIds,
    shift.date,
    shift.explanations,
    shift.gateManagerWorkerId,
    shift.id,
    shift.presentWorkerIds,
    shift.shiftType,
    shift.staffingOverrides,
    workers,
  ])

  const selected = islands.find((island) => island.laneId === selectedLaneId) ?? null

  const ramashName =
    shift.gateManagerWorkerId
      ? resolvePersonName(
          shift.gateManagerWorkerId,
          roster.find((worker) => worker.id === shift.gateManagerWorkerId)?.fullName,
          shift,
          guestCatalog,
        )
      : undefined

  const assignedIds = new Set(
    currentAssignments.flatMap((item) => item.workerIds),
  )
  const endedWorkerIds = new Set(
    [...liveStatuses.values()].flatMap(
      (status) => status.currentShiftEndedWorkerIds,
    ),
  )
  const unassigned = shift.presentWorkerIds
    .filter(
      (id) =>
        !assignedIds.has(id) &&
        id !== shift.gateManagerWorkerId &&
        !endedWorkerIds.has(id),
    )
    .map((id) => {
      const worker = roster.find((item) => item.id === id)
      return {
        id,
        name: resolvePersonName(id, worker?.fullName, shift, guestCatalog),
        trainingRole: worker?.trainingRole,
        guest: Boolean(shift.guestWorkerIds?.includes(id)),
      } satisfies GatePerson
    })

  const boardScore = useMemo(() => {
    const activeLanes = lanes
      .filter(
        (lane) =>
          shift.activeLaneIds.includes(lane.id) && !isGateManagerLane(lane),
      )
      .map((lane) => ({
        ...lane,
        staffingStandard: effectiveStaffingStandard(lane, shift.staffingOverrides),
      }))
    if (activeLanes.length === 0) return null
    return computeBoardScore({
      assignments: currentAssignments,
      lanes: activeLanes,
      workers: workers.filter(
        (worker) =>
          shift.presentWorkerIds.includes(worker.id) &&
          worker.id !== shift.gateManagerWorkerId &&
          !shift.guestWorkerIds?.includes(worker.id),
      ),
      history: data.history.filter((item) => item.id !== shift.id),
      date: shift.date,
      shiftType: shift.shiftType,
    }).score
  }, [
    currentAssignments,
    data.history,
    lanes,
    shift.activeLaneIds,
    shift.date,
    shift.gateManagerWorkerId,
    shift.guestWorkerIds,
    shift.id,
    shift.presentWorkerIds,
    shift.shiftType,
    shift.staffingOverrides,
    workers,
  ])

  const missingTotal = islands.reduce((sum, island) => sum + island.missing, 0)
  const staffed = islands.reduce(
    (sum, island) => sum + Math.min(island.required, island.workers.length),
    0,
  )
  const required = islands.reduce((sum, island) => sum + island.required, 0)

  const shiftModel = shiftModelById(shiftModels, shift.shiftType)
  const weekday = new Intl.DateTimeFormat('he-IL', { weekday: 'long' }).format(
    new Date(`${shift.date}T12:00:00`),
  )
  const coveragePct = required > 0 ? Math.round((staffed / required) * 100) : 100

  return (
    <div className="gate-map" role="region" aria-label="מפת שער חיה">
      <section className="gate-hero hero-gradient" aria-label="סיכום משמרת">
        <span className="gate-hero__glow hero-glow-a" aria-hidden />
        <span className="gate-hero__glow gate-hero__glow--b hero-glow-b" aria-hidden />
        <div className="gate-hero__main">
          <p className="gate-hero__eyebrow">
            {weekday} · <Ltr>{formatShiftDate(shift.date)}</Ltr>
            {activeRound ? (
              <>
                {' · סבב '}
                <Ltr>{activeRound.label}</Ltr>
              </>
            ) : null}
          </p>
          <h2 className="gate-hero__title">
            משמרת {shiftModelLabel(shiftModels, shift.shiftType)}
          </h2>
          <p className="gate-hero__meta">
            {shiftModel ? (
              <Ltr>{formatShiftModelWindow(shiftModel)}</Ltr>
            ) : null}
            {ramashName ? (
              <>
                {shiftModel ? ' · ' : null}
                <Shield className="gate-hero__shield" aria-hidden />
                מנהל משמרת {ramashName}
              </>
            ) : null}
          </p>
          <div className="gate-hero__actions">
            {onEdit ? (
              <button type="button" className="gate-hero__btn gate-hero__btn--primary" onClick={onEdit}>
                <Pencil className="size-4" aria-hidden />
                {editLabel}
              </button>
            ) : null}
            {boardScore != null ? (
              <span className="gate-hero__btn gate-hero__btn--ghost">
                ציון שיבוץ {boardScore}
              </span>
            ) : null}
            {missingTotal > 0 ? (
              <span className="gate-hero__btn gate-hero__btn--gap">
                חסרים {missingTotal} לפי תקן
              </span>
            ) : null}
          </div>
        </div>
        <div
          className="gate-hero__ring"
          style={{
            background: `conic-gradient(var(--color-ok) 0 ${coveragePct}%, rgb(255 255 255 / 0.18) ${coveragePct}% 100%)`,
          }}
          role="img"
          aria-label={`כיסוי ${staffed} מתוך ${required}`}
        >
          <div className="gate-hero__ring-inner">
            <span className="gate-hero__ring-value tabular-nums">
              {staffed}/{required}
            </span>
            <span className="gate-hero__ring-label">
              {missingTotal > 0 ? `חסר ${missingTotal}` : 'כיסוי מלא'}
            </span>
          </div>
        </div>
      </section>

      <div className="gate-map__stage">
        <div className="gate-map__corridor" aria-hidden>
          <span className="gate-map__beam" />
          <span className="gate-map__beam gate-map__beam--delay" />
        </div>
        <div className="gate-map__grid">
          {islands.map((island, index) => (
            <IslandNode
              key={island.laneId}
              island={island}
              delayMs={index * 55}
              selected={island.laneId === selectedLaneId}
              onSelect={() =>
                setSelectedLaneId((current) =>
                  current === island.laneId ? null : island.laneId,
                )
              }
            />
          ))}
        </div>
      </div>

      {hasRounds ? (
        <div className="gate-map__timeline" aria-label="סבבים">
          {rounds.map((round, index) => {
            const state =
              index === activeRoundIndex
                ? 'is-live'
                : index < activeRoundIndex
                  ? 'is-past'
                  : 'is-next'
            return (
              <div
                key={`${round.startMinutes}-${round.label}`}
                className={`gate-map__tick ${state}`}
              >
                <span className="gate-map__tick-dot" aria-hidden />
                <span className="gate-map__tick-label">
                  <Ltr>{round.label}</Ltr>
                </span>
              </div>
            )
          })}
        </div>
      ) : null}

      {unassigned.length > 0 ? (
        <div className="gate-map__bench">
          <span className="gate-map__bench-label">לא שובצו</span>
          <ul className="gate-map__bench-list">
            {unassigned.map((person) => (
              <li key={person.id} className="gate-map__bench-person">
                <span className="truncate">{person.name}</span>
                {person.trainingRole === 'trainee' ? <TraineeBadge /> : null}
                {person.guest ? <GuestBadge /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {selected ? (
        <div
          className="gate-detail"
          role="dialog"
          aria-modal="true"
          aria-label={`הסבר שיבוץ · ${selected.name}`}
        >
          <button
            type="button"
            className="gate-detail__backdrop board-kiosk__exit"
            aria-label="סגירה"
            onClick={() => setSelectedLaneId(null)}
          />
          <div className="gate-detail__panel">
            <header className="gate-detail__head hero-gradient">
              <button
                type="button"
                className="gate-detail__close board-kiosk__exit"
                onClick={() => setSelectedLaneId(null)}
                aria-label="סגירת ההסבר"
              >
                <X className="size-5" aria-hidden />
              </button>
              <p className="gate-detail__eyebrow">הסבר שיבוץ</p>
              <h3 className="gate-detail__title">{selected.name}</h3>
              <div className="gate-detail__chips">
                <ExplainIntensityChip intensity={selected.intensity} />
                <span className="gate-detail__chip">
                  מאויש {selected.workers.length}/{selected.required}
                </span>
                {activeRound ? (
                  <span className="gate-detail__chip">
                    <Ltr>{activeRound.label}</Ltr>
                  </span>
                ) : null}
              </div>
              {selected.workers.length === 1
                ? (() => {
                    const person = selected.workers[0]!
                    const explanation = explanations.find(
                      (item) =>
                        item.laneId === selected.laneId &&
                        item.workerId === person.id,
                    )
                    return (
                      <div className="gate-detail__hero-person">
                        <ExplainWorkerCard
                          workerName={person.name}
                          reasons={
                            explanation
                              ? visibleExplanationReasons(explanation.reasons)
                              : []
                          }
                          badges={
                            <>
                              {person.trainingRole === 'trainee' ? (
                                <TraineeBadge />
                              ) : null}
                              {person.guest ? <GuestBadge /> : null}
                            </>
                          }
                          onDark
                        />
                      </div>
                    )
                  })()
                : null}
            </header>

            <div className="gate-detail__body">
              {selected.workers.length === 0 ? (
                <p className="gate-detail__empty">אין משובצים בעמדה הזו כרגע.</p>
              ) : (
                selected.workers.map((person) => {
                  const explanation = explanations.find(
                    (item) =>
                      item.laneId === selected.laneId &&
                      item.workerId === person.id,
                  )
                  const reasons = explanation
                    ? visibleExplanationReasons(explanation.reasons)
                    : []
                  const self = explanation?.candidateRanking?.find(
                    (candidate) => candidate.workerId === person.id,
                  )
                  const single = selected.workers.length === 1
                  return (
                    <section key={person.id}>
                      {single ? (
                        <ExplainPlacementBody
                          hideWorkerCard
                          workerName={person.name}
                          reasons={reasons}
                          decision={explanation?.decision}
                          stats={
                            self
                              ? {
                                  daysSinceLastVisit: self.daysSinceLastVisit,
                                  rotationScore: self.rotationScore,
                                  recentLoad: self.recentLoad,
                                }
                              : undefined
                          }
                        />
                      ) : (
                        <ExplainPlacementBody
                          workerName={person.name}
                          reasons={reasons}
                          decision={explanation?.decision}
                          stats={
                            self
                              ? {
                                  daysSinceLastVisit: self.daysSinceLastVisit,
                                  rotationScore: self.rotationScore,
                                  recentLoad: self.recentLoad,
                                }
                              : undefined
                          }
                          badges={
                            <>
                              {person.trainingRole === 'trainee' ? (
                                <TraineeBadge />
                              ) : null}
                              {person.guest ? <GuestBadge /> : null}
                            </>
                          }
                        />
                      )}
                    </section>
                  )
                })
              )}
              {selected.autoClosed ? (
                <p className="rounded-2xl bg-hard-soft px-3.5 py-3 text-[13px] font-semibold text-hard">
                  הנתיב נסגר אוטומטית: אין מספיק עובדים פעילים ואין משמרת חלופית שמכסה כעת.
                </p>
              ) : null}
              {selected.endedWorkers.length > 0 ? (
                <p className="text-[12px] text-ink-soft">
                  הסתיימו שעות: {selected.endedWorkers.map((person) => person.name).join(' · ')}
                </p>
              ) : null}
              {selected.notes ? (
                <p className="gate-detail__notes">{selected.notes}</p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
