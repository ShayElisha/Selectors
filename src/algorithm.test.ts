import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BOARD_WEIGHTS,
  DEFAULT_PROGRESS_SEARCH_STARTS,
  HARD_EXPERIENCE_BOARD_WEIGHTS,
  LOAD_FAIR_BOARD_WEIGHTS,
  accumulateLoadBalance,
  placementBalancePoints,
  shiftBalanceDelta,
  buildLaneLastSeatings,
  buildWorkerProfile,
  calculateShiftWeightedRotationScore,
  computeWorkerLaneStats,
  dedupeShiftsByDateAndType,
  evaluateBoard,
  groupShiftsByDate,
  isBoardBetter,
  isQualified,
  needsAfternoonNightRecovery,
  runAssignmentAlgorithm,
  runAssignmentAlgorithmWithProgress,
  runMultiPassOptimization,
  sortCandidatesForLane,
  workerCompletedShift,
  type AssignmentProgress,
  type EvaluateBoardContext,
} from './algorithm'
import type { Lane, ShiftSchedule, Worker } from './types'

function worker(
  id: string,
  name: string,
  certifications: string[] = [],
): Worker {
  return {
    id,
    fullName: name,
    phone: '0500000000',
    certifications,
    status: 'active',
    isInspector: true,
    isManager: false,
  }
}

function lane(
  id: string,
  name: string,
  opts: Partial<Lane> & { intensity: Lane['intensity'] },
): Lane {
  return {
    id,
    name,
    staffingStandard: opts.staffingStandard ?? 1,
    requiredCertifications: opts.requiredCertifications ?? [],
    intensity: opts.intensity,
    ...(opts.afternoonHandoff ? { afternoonHandoff: true } : {}),
  }
}

function shift(
  id: string,
  date: string,
  shiftType: ShiftSchedule['shiftType'],
  assignments: ShiftSchedule['assignments'],
  presentWorkerIds: string[],
  activeLaneIds: string[],
): ShiftSchedule {
  return {
    id,
    date,
    shiftType,
    activeLaneIds,
    presentWorkerIds,
    assignments,
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
  }
}

function profilesFor(
  workers: Worker[],
  lanes: Lane[],
  history: ShiftSchedule[],
  shiftType: ShiftSchedule['shiftType'],
  date: string,
) {
  const map = new Map()
  for (const w of workers) {
    map.set(
      w.id,
      buildWorkerProfile(w.id, history, lanes, shiftType, date, 14),
    )
  }
  return map
}

describe('assignment algorithm — hard constraints & soft objectives', () => {
  const hard = lane('hard', 'קשה', {
    intensity: 'hard',
    requiredCertifications: ['forklift'],
  })
  const medium = lane('med', 'בינוני', { intensity: 'medium' })
  const easy = lane('easy', 'קל', { intensity: 'easy' })
  const customs = lane('customs', 'מכס', {
    intensity: 'medium',
    afternoonHandoff: true,
  })

  it('Test 1 — worker qualification is a hard constraint', () => {
    const alice = worker('a', 'Alice', [])
    const bob = worker('b', 'Bob', ['forklift'])
    const result = runAssignmentAlgorithm(
      [hard, easy],
      [alice, bob],
      [],
      [hard, easy],
      { date: '2026-03-10', shiftType: 'morning', rngSeed: 1 },
    )
    const hardAsg = result.assignments.find((a) => a.laneId === 'hard')
    expect(hardAsg?.workerIds).toEqual(['b'])
    expect(isQualified(alice, hard)).toBe(false)
    expect(isQualified(bob, hard)).toBe(true)
  })

  it('Test 2 — worker cannot be assigned twice in the same shift', () => {
    const workers = [
      worker('a', 'A', ['forklift']),
      worker('b', 'B'),
      worker('c', 'C'),
    ]
    const lanes = [hard, medium, easy]
    const result = runAssignmentAlgorithm(lanes, workers, [], lanes, {
      date: '2026-03-10',
      shiftType: 'morning',
      rngSeed: 2,
    })
    const ids = result.assignments.flatMap((a) => a.workerIds.filter(Boolean))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('Test 3 — night → afternoon recovery prefers easy over hard', () => {
    const recovering = worker('r', 'Recovering', ['forklift'])
    const fresh = worker('f', 'Fresh', ['forklift'])
    const extra = worker('e', 'Extra')
    const history = [
      shift(
        'n1',
        '2026-03-09',
        'night',
        [{ laneId: 'hard', workerIds: ['r'] }],
        ['r'],
        ['hard'],
      ),
    ]
    expect(
      needsAfternoonNightRecovery('r', history, '2026-03-10', 'afternoon'),
    ).toBe(true)
    expect(
      needsAfternoonNightRecovery('r', history, '2026-03-10', 'morning'),
    ).toBe(false)
    expect(
      needsAfternoonNightRecovery('r', history, '2026-03-11', 'afternoon'),
    ).toBe(false)
    expect(
      needsAfternoonNightRecovery('r', history, '2026-03-10', 'afternoonA'),
    ).toBe(true)
    expect(
      needsAfternoonNightRecovery('r', history, '2026-03-10', 'afternoonB'),
    ).toBe(true)

    const result = runAssignmentAlgorithm(
      [hard, easy, medium],
      [recovering, fresh, extra],
      history,
      [hard, easy, medium],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 3 },
    )
    const hardAsg = result.assignments.find((a) => a.laneId === 'hard')
    const easyAsg = result.assignments.find((a) => a.laneId === 'easy')
    expect(hardAsg?.workerIds.includes('r')).toBe(false)
    expect(easyAsg?.workerIds.includes('r')).toBe(true)
  })

  it('does not treat unfinished night workers as after-night the next day', () => {
    const leftEarly = shift(
      'n-early',
      '2026-03-09',
      'night',
      [{ laneId: 'easy', workerIds: ['a'] }],
      ['a'],
      ['easy'],
    )
    leftEarly.earlyLeaveAt = { a: 23 * 60 }

    const dropped = shift(
      'n-drop',
      '2026-03-09',
      'night',
      [{ laneId: 'easy', workerIds: ['b'] }],
      ['b'],
      ['easy'],
    )
    dropped.shiftDrops = [
      { workerId: 'b', kind: 'leave', minutes: 23 * 60, reason: 'ירידה' },
    ]

    const shortWindow = shift(
      'n-short',
      '2026-03-09',
      'night',
      [{ laneId: 'easy', workerIds: ['c'] }],
      ['c'],
      ['easy'],
    )
    shortWindow.workerWindows = { c: '2100-0000' }
    shortWindow.workerWindowPresets = [
      {
        id: '2100-0000',
        label: 'עד חצות',
        start: 21 * 60,
        end: 24 * 60,
        order: 0,
      },
    ]

    const finished = shift(
      'n-full',
      '2026-03-09',
      'night',
      [{ laneId: 'easy', workerIds: ['d'] }],
      ['d'],
      ['easy'],
    )

    expect(workerCompletedShift('a', leftEarly)).toBe(false)
    expect(workerCompletedShift('b', dropped)).toBe(false)
    expect(workerCompletedShift('c', shortWindow)).toBe(false)
    expect(workerCompletedShift('d', finished)).toBe(true)

    expect(
      needsAfternoonNightRecovery('a', [leftEarly], '2026-03-10', 'afternoon'),
    ).toBe(false)
    expect(
      needsAfternoonNightRecovery('b', [dropped], '2026-03-10', 'afternoon'),
    ).toBe(false)
    expect(
      needsAfternoonNightRecovery('c', [shortWindow], '2026-03-10', 'afternoon'),
    ).toBe(false)
    expect(
      needsAfternoonNightRecovery('d', [finished], '2026-03-10', 'afternoon'),
    ).toBe(true)
  })

  it('counts night placements in lane rotation', () => {
    const history = [
      shift(
        'n1',
        '2026-03-08',
        'night',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
      shift(
        'm1',
        '2026-03-05',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
    ]
    const profile = buildWorkerProfile(
      'a',
      history,
      [hard, easy],
      'morning',
      '2026-03-10',
      14,
    )
    expect(profile.rotationLaneCounts.get('hard')).toBe(2)
    expect(profile.rotationWeightedVisits.get('hard')).toBeCloseTo(1.5 + 1.2)
    expect(profile.daysSinceLastVisit.get('hard')).toBe(2)
    expect(profile.hardCount).toBe(2)
  })

  it('uses 28-day weighted lane rotation while keeping workload stats at 14 days', () => {
    const oldWorker = worker('old', 'ישן', ['forklift'])
    const recentWorker = worker('recent', 'עדכני', ['forklift'])
    const history = [
      shift(
        'old-visit',
        '2026-03-14',
        'morning',
        [{ laneId: 'hard', workerIds: ['old'] }],
        ['old'],
        ['hard'],
      ),
      shift(
        'recent-visit',
        '2026-03-25',
        'morning',
        [{ laneId: 'hard', workerIds: ['recent'] }],
        ['recent'],
        ['hard'],
      ),
    ]

    const oldProfile = buildWorkerProfile(
      oldWorker.id,
      history,
      [hard],
      'morning',
      '2026-03-30',
      14,
    )
    const recentProfile = buildWorkerProfile(
      recentWorker.id,
      history,
      [hard],
      'morning',
      '2026-03-30',
      14,
    )

    expect(oldProfile.rotationLaneCounts.get('hard')).toBe(1)
    expect(oldProfile.rotationWeightedVisits.get('hard')).toBeCloseTo(1.2 * 0.35)
    expect(oldProfile.hardCount).toBe(0)
    expect(oldProfile.shiftsSeen).toBe(0)
    expect(oldProfile.daysSinceLastDuty).toBeNull()

    expect(recentProfile.rotationLaneCounts.get('hard')).toBe(1)
    expect(recentProfile.rotationWeightedVisits.get('hard')).toBeCloseTo(1.2)
    expect(recentProfile.hardCount).toBe(1)
    expect(recentProfile.shiftsSeen).toBe(1)
    expect(recentProfile.daysSinceLastDuty).toBe(5)
  })

  it('computeWorkerLaneStats counts night shifts in lane totals', () => {
    const history = [
      shift(
        'n1',
        '2026-03-08',
        'night',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
      shift(
        'm1',
        '2026-03-05',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
      shift(
        'a1',
        '2026-03-06',
        'afternoon',
        [{ laneId: 'easy', workerIds: ['a'] }],
        ['a'],
        ['easy'],
      ),
    ]
    const [stats] = computeWorkerLaneStats(
      [worker('a', 'A')],
      [hard, easy],
      history,
    )
    expect(stats?.byLane.hard).toBe(2)
    expect(stats?.byLane.easy).toBe(1)
    expect(stats?.totalAssignments).toBe(3)
    expect(stats?.hardCount).toBe(2)
    expect(stats?.hardByShift.night).toBe(1)
    expect(stats?.nightEasyCount).toBe(0)
  })

  it('computeWorkerLaneStats counts selector rounds as shares of one shift', () => {
    const rounds = (laneId: string) => [
      {
        startMinutes: 360,
        endMinutes: 480,
        label: '06:00–08:00',
        assignments: [{ laneId, workerIds: ['a'] }],
      },
      {
        startMinutes: 480,
        endMinutes: 600,
        label: '08:00–10:00',
        assignments: [{ laneId: 'easy', workerIds: ['a'] }],
      },
    ]
    const history = [
      {
        ...shift('s1', '2026-03-05', 'morning', [], ['a'], ['hard', 'easy']),
        audience: 'selector' as const,
        rounds: rounds('hard'),
      },
      {
        ...shift('s2', '2026-03-06', 'morning', [], ['a'], ['hard']),
        audience: 'selector' as const,
        rounds: rounds('hard').map((r) =>
          r.label === '08:00–10:00'
            ? { ...r, assignments: [{ laneId: 'hard', workerIds: ['a'] }] }
            : r,
        ),
      },
    ]
    const [stats] = computeWorkerLaneStats(
      [worker('a', 'A')],
      [hard, easy],
      history,
    )
    expect(stats?.byLane.hard).toBeCloseTo(1.5)
    expect(stats?.byLane.easy).toBeCloseTo(0.5)
    expect(stats?.totalAssignments).toBeCloseTo(2)
    expect(stats?.hardCount).toBeCloseTo(1.5)
  })

  it('Test 4 — morning → afternoon handoff prefers afternoon-only on handoff lane', () => {
    const continuer = worker('c', 'Continuer')
    const afternoonOnly = worker('o', 'AfternoonOnly')
    const filler = worker('x', 'Filler')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'customs', workerIds: ['c'] }],
        ['c', 'x'],
        ['customs', 'easy'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, easy],
      [continuer, afternoonOnly, filler],
      history,
      [customs, easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 4 },
    )
    const customsAsg = result.assignments.find((a) => a.laneId === 'customs')
    expect(customsAsg?.workerIds[0]).toBe('o')
  })

  it('avoids assigning a morning worker to the same regular lane in the afternoon', () => {
    const morningWorker = worker('m', 'Morning')
    const afternoonWorker = worker('a', 'Afternoon')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'easy', workerIds: ['m'] }],
        ['m'],
        ['easy'],
      ),
    ]

    const result = runAssignmentAlgorithm(
      [easy],
      [morningWorker, afternoonWorker],
      history,
      [easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 41 },
    )

    expect(result.assignments[0]?.workerIds[0]).toBe('a')
  })

  it('preserves same-lane continuity on afternoon handoff lanes', () => {
    const morningCustomsWorker = worker('c', 'Customs')
    const otherMorningWorker = worker('x', 'Other')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [
          { laneId: 'customs', workerIds: ['c'] },
          { laneId: 'easy', workerIds: ['x'] },
        ],
        ['c', 'x'],
        ['customs', 'easy'],
      ),
    ]

    const result = runAssignmentAlgorithm(
      [customs],
      [morningCustomsWorker, otherMorningWorker],
      history,
      [customs, easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 42 },
    )

    expect(result.assignments[0]?.workerIds[0]).toBe('c')
  })

  it('morning→afternoon: does not keep hard→hard for long-shift continuers', () => {
    const hardHandoff = lane('hard-handoff', 'קשה החלפה', {
      intensity: 'hard',
      afternoonHandoff: true,
      requiredCertifications: ['forklift'],
    })
    const wasHard = worker('h', 'WasHard', ['forklift'])
    const wasEasy = worker('e', 'WasEasy', ['forklift'])
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [
          { laneId: 'hard-handoff', workerIds: ['h'] },
          { laneId: 'easy', workerIds: ['e'] },
        ],
        ['h', 'e'],
        ['hard-handoff', 'easy'],
      ),
    ]

    const result = runAssignmentAlgorithm(
      [hardHandoff, easy],
      [wasHard, wasEasy],
      history,
      [hardHandoff, easy],
      { date: '2026-03-10', shiftType: 'afternoonA', rngSeed: 77 },
    )

    const hardIds =
      result.assignments.find((a) => a.laneId === 'hard-handoff')?.workerIds ??
      []
    const easyIds =
      result.assignments.find((a) => a.laneId === 'easy')?.workerIds ?? []
    expect(hardIds[0]).toBe('e')
    expect(easyIds[0]).toBe('h')
  })

  it('morning→afternoon: does not keep easy→easy for long-shift continuers', () => {
    const easyHandoff = lane('easy-handoff', 'קלה החלפה', {
      intensity: 'easy',
      afternoonHandoff: true,
    })
    const hardOpen = lane('hard-open', 'קשה', {
      intensity: 'hard',
      requiredCertifications: ['forklift'],
    })
    // Both certified so the algorithm can actually swap intensities.
    const wasEasy = worker('e', 'WasEasy', ['forklift'])
    const wasHard = worker('h', 'WasHard', ['forklift'])
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [
          { laneId: 'easy-handoff', workerIds: ['e'] },
          { laneId: 'hard-open', workerIds: ['h'] },
        ],
        ['e', 'h'],
        ['easy-handoff', 'hard-open'],
      ),
    ]

    const result = runAssignmentAlgorithm(
      [easyHandoff, hardOpen],
      [wasEasy, wasHard],
      history,
      [easyHandoff, hardOpen],
      { date: '2026-03-10', shiftType: 'afternoonA', rngSeed: 78 },
    )

    const easyIds =
      result.assignments.find((a) => a.laneId === 'easy-handoff')?.workerIds ??
      []
    const hardIds =
      result.assignments.find((a) => a.laneId === 'hard-open')?.workerIds ?? []
    expect(easyIds[0]).toBe('h')
    expect(hardIds[0]).toBe('e')
  })

  it('Test 5 — hard workload balance prefers lower hard-count worker', () => {
    const heavy = worker('h', 'Heavy', ['forklift'])
    const light = worker('l', 'Light', ['forklift'])
    const filler = worker('z', 'Z')
    const history: ShiftSchedule[] = []
    for (let i = 1; i <= 5; i++) {
      const d = `2026-02-${String(i).padStart(2, '0')}`
      history.push(
        shift(
          `h${i}`,
          d,
          'morning',
          [{ laneId: 'hard', workerIds: ['h'] }],
          ['h'],
          ['hard'],
        ),
      )
    }
    const result = runAssignmentAlgorithm(
      [hard, easy],
      [heavy, light, filler],
      history,
      [hard, easy],
      { date: '2026-03-10', shiftType: 'morning', rngSeed: 5 },
    )
    const hardAsg = result.assignments.find((a) => a.laneId === 'hard')
    expect(hardAsg?.workerIds[0]).toBe('l')
  })

  it('prefers a low-load worker for a hard lane', () => {
    const light = worker('light', 'קלה', ['forklift'])
    const busy = worker('busy', 'עמוס', ['forklift'])
    const history: ShiftSchedule[] = []
    for (let i = 1; i <= 8; i++) {
      const d = `2026-03-${String(i).padStart(2, '0')}`
      history.push(
        shift(
          `b${i}`,
          d,
          'morning',
          [{ laneId: 'med', workerIds: ['busy'] }],
          ['busy'],
          ['med'],
        ),
      )
    }
    history.push(
      shift(
        'r1',
        '2026-03-02',
        'afternoon',
        [{ laneId: 'easy', workerIds: ['light'] }],
        ['light'],
        ['easy'],
      ),
    )
    const result = runAssignmentAlgorithm(
      [hard, easy],
      [light, busy],
      history,
      [hard, medium, easy],
      { date: '2026-03-16', shiftType: 'morning', rngSeed: 21 },
    )
    const hardAsg = result.assignments.find((a) => a.laneId === 'hard')
    expect(hardAsg?.workerIds[0]).toBe('light')
    const note = result.explanations.find((e) => e.workerId === 'light')
    expect(note?.reasons.some((r) => r.includes('עומס'))).toBe(true)
  })

  it('prefers a worker idle 4+ days for a hard lane over someone who worked recently', () => {
    const rested = worker('rested', 'נח', ['forklift'])
    const recent = worker('recent', 'טרי', ['forklift'])
    const history = [
      shift(
        'recent-1',
        '2026-03-15',
        'morning',
        [{ laneId: 'med', workerIds: ['recent'] }],
        ['recent'],
        ['med'],
      ),
      shift(
        'rested-1',
        '2026-03-11',
        'morning',
        [{ laneId: 'med', workerIds: ['rested'] }],
        ['rested'],
        ['med'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [hard, easy],
      [recent, rested],
      history,
      [hard, easy, medium],
      { date: '2026-03-16', shiftType: 'morning', rngSeed: 44 },
    )
    const hardAsg = result.assignments.find((a) => a.laneId === 'hard')
    expect(hardAsg?.workerIds[0]).toBe('rested')
    const note = result.explanations.find((e) => e.workerId === 'rested')
    expect(note?.reasons.some((r) => r.includes('לא עבד'))).toBe(true)
  })

  it('does not put a short-return worker on a hard lane just because their load is lower', () => {
    const quiet = worker('quiet', 'שקטה', ['forklift'])
    const steady = worker('steady', 'יציב', ['forklift'])
    const history = [
      shift(
        'q',
        '2026-03-15',
        'morning',
        [{ laneId: 'hard', workerIds: ['quiet'] }],
        ['quiet'],
        ['hard'],
      ),
    ]
    for (let i = 1; i <= 6; i++) {
      const d = `2026-03-${String(i + 8).padStart(2, '0')}`
      history.push(
        shift(
          `s${i}`,
          d,
          'morning',
          [{ laneId: 'easy', workerIds: ['steady'] }],
          ['steady'],
          ['easy'],
        ),
      )
    }
    const result = runAssignmentAlgorithm(
      [hard, easy],
      [quiet, steady],
      history,
      [hard, easy],
      { date: '2026-03-16', shiftType: 'morning', rngSeed: 22 },
    )
    const hardAsg = result.assignments.find((a) => a.laneId === 'hard')
    expect(hardAsg?.workerIds[0]).toBe('steady')
  })

  it('Test 6 — rotation fairness prefers farther last visit', () => {
    const recent = worker('r', 'Recent')
    const far = worker('f', 'Far')
    const history = [
      shift(
        's1',
        '2026-03-09',
        'morning',
        [{ laneId: 'easy', workerIds: ['r'] }],
        ['r'],
        ['easy'],
      ),
      shift(
        's2',
        '2026-02-20',
        'morning',
        [{ laneId: 'easy', workerIds: ['f'] }],
        ['f'],
        ['easy'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [easy],
      [recent, far],
      history,
      [easy],
      { date: '2026-03-10', shiftType: 'morning', rngSeed: 6 },
    )
    expect(result.assignments[0]?.workerIds[0]).toBe('f')
  })

  it('Test 7 — same lane repetition is discouraged when alternative exists', () => {
    const a = worker('a', 'A')
    const b = worker('b', 'B')
    const history = [
      shift(
        's1',
        '2026-03-09',
        'morning',
        [{ laneId: 'med', workerIds: ['a'] }],
        ['a'],
        ['med'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [medium],
      [a, b],
      history,
      [medium],
      { date: '2026-03-10', shiftType: 'morning', rngSeed: 7 },
    )
    expect(result.assignments[0]?.workerIds[0]).toBe('b')
  })

  it('does not return yesterday’s occupant when other qualified people exist', () => {
    const shahar = worker('shahar', 'שחר')
    const freshA = worker('a', 'א')
    const freshB = worker('b', 'ב')
    const customs = lane('customs', 'מכס', { intensity: 'medium' })
    const other = lane('other', 'אחר', { intensity: 'easy' })
    const history = [
      shift(
        'sat',
        '2026-03-14',
        'afternoon',
        [{ laneId: 'customs', workerIds: ['shahar'] }],
        ['shahar'],
        ['customs'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, other],
      [shahar, freshA, freshB],
      history,
      [customs, other],
      { date: '2026-03-15', shiftType: 'morning', rngSeed: 11 },
    )
    const customsIds =
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds ?? []
    expect(customsIds.includes('shahar')).toBe(false)
  })

  it('Test 8 — understaffing is reported when not enough workers', () => {
    const only = worker('a', 'Only', ['forklift'])
    const result = runAssignmentAlgorithm(
      [hard, medium, easy],
      [only],
      [],
      [hard, medium, easy],
      { date: '2026-03-10', shiftType: 'morning', rngSeed: 8 },
    )
    expect(result.understaffedLaneIds.length).toBeGreaterThan(0)
    expect(
      result.assignments.flatMap((a) => a.workerIds).filter(Boolean).length,
    ).toBe(1)
  })

  it('Test 9 — optimizer never violates qualification', () => {
    const alice = worker('a', 'Alice', [])
    const bob = worker('b', 'Bob', ['forklift'])
    const carol = worker('c', 'Carol')
    const lanes = [hard, medium, easy]
    const workers = [alice, bob, carol]
    const profiles = profilesFor(workers, lanes, [], 'morning', '2026-03-10')
    const illegal = [
      { laneId: 'hard', workerIds: ['a'] },
      { laneId: 'med', workerIds: ['b'] },
      { laneId: 'easy', workerIds: ['c'] },
    ]
    const opt = runMultiPassOptimization({
      assignments: illegal,
      unassignedWorkerIds: [],
      lanes,
      workersById: new Map(workers.map((w) => [w.id, w])),
      profiles,
      maxPasses: 20,
      currentShiftType: 'morning',
      recoveringIds: new Set(),
      morning: null,
      baselineAssignments: illegal,
    })
    for (const a of opt.assignments) {
      const ln = lanes.find((l) => l.id === a.laneId)!
      for (const wid of a.workerIds) {
        if (!wid) continue
        const w = workers.find((x) => x.id === wid)!
        expect(isQualified(w, ln)).toBe(true)
      }
    }
  })

  it('Test 10 — optimizer improves or preserves global objective', () => {
    const workers = [
      worker('a', 'A', ['forklift']),
      worker('b', 'B', ['forklift']),
      worker('c', 'C'),
      worker('d', 'D'),
    ]
    const lanes = [hard, medium, easy]
    const history = [
      shift(
        's1',
        '2026-03-08',
        'morning',
        [
          { laneId: 'hard', workerIds: ['a'] },
          { laneId: 'med', workerIds: ['c'] },
        ],
        ['a', 'c'],
        ['hard', 'med'],
      ),
    ]
    const profiles = profilesFor(workers, lanes, history, 'morning', '2026-03-10')
    const greedy = runAssignmentAlgorithm(lanes, workers, history, lanes, {
      date: '2026-03-10',
      shiftType: 'morning',
      rngSeed: 10,
      maxOptimizationPasses: 0,
    })
    const ctx: EvaluateBoardContext = {
      lanes,
      workersById: new Map(workers.map((w) => [w.id, w])),
      profiles,
      recoveringIds: new Set(),
      morning: null,
      currentShiftType: 'morning',
      baselineAssignments: greedy.assignments,
    }
    const before = evaluateBoard(greedy.assignments, ctx)
    expect(isBoardBetter({ ...before, score: 100 }, before)).toBe(false)
    expect(isBoardBetter(before, { ...before, score: 0 })).toBe(false)
    const opt = runMultiPassOptimization({
      assignments: greedy.assignments,
      unassignedWorkerIds: greedy.unassignedWorkerIds,
      lanes,
      workersById: ctx.workersById,
      profiles,
      maxPasses: 30,
      currentShiftType: 'morning',
      recoveringIds: new Set(),
      morning: null,
      baselineAssignments: greedy.assignments,
    })
    const after = evaluateBoard(opt.assignments, ctx)
    expect(after.legal).toBe(true)
    expect(
      isBoardBetter(after, before) || after.score >= before.score - 1e-6,
    ).toBe(true)
  })

  it('Test 11 — deterministic result with same seed', () => {
    const workers = [
      worker('a', 'A', ['forklift']),
      worker('b', 'B'),
      worker('c', 'C'),
      worker('d', 'D', ['forklift']),
    ]
    const lanes = [hard, medium, easy]
    const history = [
      shift(
        's1',
        '2026-03-05',
        'night',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
    ]
    const ctx = {
      date: '2026-03-10',
      shiftType: 'morning' as const,
      rngSeed: 'det-seed-42',
    }
    const r1 = runAssignmentAlgorithm(lanes, workers, history, lanes, ctx)
    const r2 = runAssignmentAlgorithm(lanes, workers, history, lanes, ctx)
    expect(r1.assignments).toEqual(r2.assignments)
    expect(r1.unassignedWorkerIds).toEqual(r2.unassignedWorkerIds)
  })

  it('Test 12 — optimizer does not make board worse than greedy', () => {
    const workers = [
      worker('a', 'A', ['forklift']),
      worker('b', 'B', ['forklift']),
      worker('c', 'C'),
      worker('d', 'D'),
      worker('e', 'E'),
    ]
    const lanes = [hard, medium, easy]
    const history: ShiftSchedule[] = []
    for (let i = 1; i <= 4; i++) {
      history.push(
        shift(
          `h${i}`,
          `2026-03-0${i}`,
          'morning',
          [
            { laneId: 'hard', workerIds: [i % 2 === 0 ? 'a' : 'b'] },
            { laneId: 'easy', workerIds: ['c'] },
          ],
          ['a', 'b', 'c'],
          ['hard', 'easy'],
        ),
      )
    }
    const profiles = profilesFor(workers, lanes, history, 'morning', '2026-03-10')
    const greedy = runAssignmentAlgorithm(lanes, workers, history, lanes, {
      date: '2026-03-10',
      shiftType: 'morning',
      rngSeed: 12,
      maxOptimizationPasses: 0,
    })
    const full = runAssignmentAlgorithm(lanes, workers, history, lanes, {
      date: '2026-03-10',
      shiftType: 'morning',
      rngSeed: 12,
      maxOptimizationPasses: 40,
    })
    const ctx: EvaluateBoardContext = {
      lanes,
      workersById: new Map(workers.map((w) => [w.id, w])),
      profiles,
      recoveringIds: new Set(),
      morning: null,
      currentShiftType: 'morning',
      baselineAssignments: greedy.assignments,
    }
    const gScore = evaluateBoard(greedy.assignments, ctx)
    const fScore = evaluateBoard(full.assignments, ctx)
    expect(fScore.legal).toBe(true)
    expect(fScore.score + 1e-6).toBeGreaterThanOrEqual(gScore.score)
  })

  it('edge — empty workers / empty lanes', () => {
    const emptyW = runAssignmentAlgorithm([easy], [], [], [easy], {
      date: '2026-03-10',
      shiftType: 'morning',
    })
    expect(emptyW.understaffedLaneIds).toEqual(['easy'])
    expect(emptyW.warnings.length).toBeGreaterThan(0)

    const emptyL = runAssignmentAlgorithm([], [worker('a', 'A')], [], [], {
      date: '2026-03-10',
      shiftType: 'morning',
    })
    expect(emptyL.assignments).toEqual([])
    expect(emptyL.unassignedWorkerIds).toEqual(['a'])
  })

  it('load fairness and hard experience pick different people for a hard lane', () => {
    const vet = worker('vet', 'ותיק', ['c'])
    const rest = worker('rest', 'נח', ['c'])
    const hard = lane('h', 'קשה', {
      intensity: 'hard',
      requiredCertifications: ['c'],
    })

    const other = lane('o', 'קשה אחר', {
      intensity: 'hard',
      requiredCertifications: ['c'],
    })
    const history = [
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
    ].map((date) =>
      shift(
        date,
        date,
        'morning',
        [{ laneId: 'o', workerIds: ['vet'] }],
        ['vet'],
        ['o'],
      ),
    )
    const shared = {
      date: '2026-03-10',
      shiftType: 'morning' as const,
    }
    const fair = runAssignmentAlgorithm([hard], [vet, rest], history, [hard, other], {
      ...shared,
      objective: 'loadFair',
    })
    const experienced = runAssignmentAlgorithm(
      [hard],
      [vet, rest],
      history,
      [hard, other],
      { ...shared, objective: 'hardExperience' },
    )
    expect(fair.assignments[0]?.workerIds).toEqual(['rest'])
    expect(experienced.assignments[0]?.workerIds).toEqual(['vet'])
    expect(fair.loadSpread ?? 0).toBeLessThanOrEqual(experienced.loadSpread ?? 0)
  })

  it('hard-experience ranking compares each worker against their own shift count', () => {
    const experienced = worker('experienced', 'מנוסה', ['forklift'])
    const occasional = worker('occasional', 'מדי פעם', ['forklift'])
    const profiles = profilesFor(
      [experienced, occasional],
      [hard],
      [],
      'morning',
      '2026-03-10',
    )
    profiles.get(experienced.id)!.hardCount = 2
    profiles.get(experienced.id)!.shiftsSeen = 2
    profiles.get(occasional.id)!.hardCount = 2
    profiles.get(occasional.id)!.shiftsSeen = 6

    const ranked = sortCandidatesForLane([occasional, experienced], {
      lane: hard,
      profiles,
      otherOpen: [],
      currentShiftType: 'morning',
      morning: null,
      recoveringIds: new Set(),
      objective: 'hardExperience',
    })

    expect(ranked[0]?.id).toBe(experienced.id)
  })

  it('globally avoids recent lane repeats when a full non-repeating assignment exists', () => {
    const laneOne = lane('one', 'נתיב ראשון', { intensity: 'easy' })
    const laneTwo = lane('two', 'נתיב שני', { intensity: 'medium' })
    const alice = worker('alice', 'אליס')
    const bob = worker('bob', 'בוב')
    const history = [
      shift(
        'previous',
        '2026-03-09',
        'morning',
        [
          { laneId: laneOne.id, workerIds: [alice.id] },
          { laneId: laneTwo.id, workerIds: [bob.id] },
        ],
        [alice.id, bob.id],
        [laneOne.id, laneTwo.id],
      ),
    ]

    const result = runAssignmentAlgorithm(
      [laneOne, laneTwo],
      [alice, bob],
      history,
      [laneOne, laneTwo],
      { date: '2026-03-10', shiftType: 'morning', rngSeed: 'no-repeat' },
    )

    expect(
      result.assignments.find((row) => row.laneId === laneOne.id)?.workerIds,
    ).toEqual([bob.id])
    expect(
      result.assignments.find((row) => row.laneId === laneTwo.id)?.workerIds,
    ).toEqual([alice.id])
    expect(result.warnings.some((warning) => warning.includes('נדרשו'))).toBe(false)
  })

  it('weights sum approximately to 1', () => {
    const sum = Object.values(DEFAULT_BOARD_WEIGHTS).reduce((a, b) => a + b, 0)
    expect(sum).toBeCloseTo(1, 5)
    expect(
      Object.values(LOAD_FAIR_BOARD_WEIGHTS).reduce((a, b) => a + b, 0),
    ).toBeCloseTo(1, 5)
    expect(
      Object.values(HARD_EXPERIENCE_BOARD_WEIGHTS).reduce((a, b) => a + b, 0),
    ).toBeCloseTo(1, 5)
  })

  it('prefers non-short-return worker when both are qualified', () => {
    const recent = worker('recent', 'Recent', ['forklift'])
    const fresh = worker('fresh', 'Fresh', ['forklift'])
    const history = [
      shift(
        'm1',
        '2026-03-09',
        'morning',
        [{ laneId: 'hard', workerIds: ['recent'] }],
        ['recent'],
        ['hard'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [hard],
      [recent, fresh],
      history,
      [hard],
      { date: '2026-03-10', shiftType: 'morning', rngSeed: 11 },
    )
    const hardAsg = result.assignments.find((a) => a.laneId === 'hard')
    expect(hardAsg?.workerIds[0]).toBe('fresh')
  })

  it('raw rotation score differentiates D≤1 cases that clamp to 0', () => {
    const yesterday = calculateShiftWeightedRotationScore(1, 1.5, 1.5)
    const earlierToday = calculateShiftWeightedRotationScore(0.5, 1.5, 1.5)
    const threeVisits = calculateShiftWeightedRotationScore(1, 4.5, 1.5)
    expect(yesterday.score).toBe(0)
    expect(earlierToday.score).toBe(0)
    expect(yesterday.rawScore).not.toBe(earlierToday.rawScore)
    expect(threeVisits.rawScore).toBeLessThan(yesterday.rawScore)
    expect(threeVisits.volumePenalty).toBeGreaterThan(yesterday.volumePenalty)
  })

  it('optimizer can fill an empty understaffed lane from unassigned', () => {
    const workers = [
      worker('a', 'A', ['forklift']),
      worker('b', 'B'),
      worker('c', 'C'),
    ]
    const lanes = [hard, easy]
    const profiles = profilesFor(workers, lanes, [], 'morning', '2026-03-10')
    // Greedy-like understaffed board: hard empty, easy filled, two free
    const understaffed = [
      { laneId: 'hard', workerIds: [] as string[] },
      { laneId: 'easy', workerIds: ['b'] },
    ]
    const opt = runMultiPassOptimization({
      assignments: understaffed,
      unassignedWorkerIds: ['a', 'c'],
      lanes,
      workersById: new Map(workers.map((w) => [w.id, w])),
      profiles,
      maxPasses: 20,
      currentShiftType: 'morning',
      recoveringIds: new Set(),
      morning: null,
      baselineAssignments: understaffed,
    })
    const hardAsg = opt.assignments.find((a) => a.laneId === 'hard')
    expect(hardAsg?.workerIds).toContain('a')
  })

  it('history duplicates are not double-counted in profile', () => {
    const dup1 = shift(
      's1',
      '2026-03-08',
      'morning',
      [{ laneId: 'hard', workerIds: ['a'] }],
      ['a'],
      ['hard'],
    )
    const dup2 = {
      ...dup1,
      id: 's2',
      updatedAt: '2026-03-08T12:00:00.000Z',
      assignments: [{ laneId: 'hard', workerIds: ['a'] }],
    }
    expect(dedupeShiftsByDateAndType([dup1, dup2])).toHaveLength(1)
    const p = buildWorkerProfile(
      'a',
      [dup1, dup2],
      [hard],
      'morning',
      '2026-03-10',
      14,
    )
    expect(p.hardCount).toBe(1)
    expect(p.shiftsSeen).toBe(1)
  })

  it('same-day morning hard counts toward afternoon load', () => {
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
    ]
    const p = buildWorkerProfile(
      'a',
      history,
      [hard],
      'afternoon',
      '2026-03-10',
      14,
    )
    expect(p.lastWasHard).toBe(true)
    expect(p.hardCount).toBe(1)
    expect(p.continuesFromMorning).toBe(true)
    // Morning points stay on the morning balance. Afternoon does not drop
    // on a day the person already worked.
    expect(p.load).toBe(0)
  })

  it('rest days decay cumulative load vs continuous work', () => {
    const continuous = [
      shift(
        'c1',
        '2026-03-08',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
      shift(
        'c2',
        '2026-03-09',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
    ]
    const withRest = [
      shift(
        'r1',
        '2026-03-08',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
      // 2026-03-09 — rest day (no shifts / not on duty)
    ]
    const pCont = buildWorkerProfile(
      'a',
      continuous,
      [hard],
      'morning',
      '2026-03-10',
      14,
    )
    const pRest = buildWorkerProfile(
      'a',
      withRest,
      [hard],
      'morning',
      '2026-03-10',
      14,
    )
    // Days off before the first shift stay at 0.
    // One hard morning (+3.5) then a rest day (−2) ends at 1.5.
    // Two hard mornings end at 7.
    expect(pRest.load).toBe(1.5)
    expect(pCont.load).toBeGreaterThan(pRest.load)
    expect(pCont.load).toBe(7)
  })
  it('day-easy credit and easy-only day decay lower load vs hard day', () => {
    const easyLane = lane('easy', 'קל', { intensity: 'easy' })
    const hardOnly = [
      shift(
        'h1',
        '2026-03-08',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
    ]
    const easyOnly = [
      shift(
        'e1',
        '2026-03-08',
        'morning',
        [{ laneId: 'easy', workerIds: ['a'] }],
        ['a'],
        ['easy'],
      ),
    ]
    const pHard = buildWorkerProfile(
      'a',
      hardOnly,
      [hard, easyLane],
      'morning',
      '2026-03-09',
      14,
    )
    const pEasy = buildWorkerProfile(
      'a',
      easyOnly,
      [hard, easyLane],
      'morning',
      '2026-03-09',
      14,
    )
    // Days off before the shift stay at 0.
    // Hard morning (+3.5) ends at 3.5. Easy morning (+1.5) ends at 1.5.
    expect(pHard.load).toBe(3.5)
    expect(pEasy.load).toBe(1.5)
    expect(pEasy.load).toBeLessThan(pHard.load)
  })
})

describe('accumulateLoadBalance', () => {
  it('scores morning heavier than afternoon and leaves night unchanged', () => {
    expect(shiftBalanceDelta('easy', 'morning')).toBe(1.5)
    expect(shiftBalanceDelta('easy', 'afternoon')).toBe(0.5)
    expect(shiftBalanceDelta('medium', 'morning')).toBe(2.5)
    expect(shiftBalanceDelta('medium', 'afternoon')).toBe(1)
    expect(shiftBalanceDelta('hard', 'morning')).toBe(3.5)
    expect(shiftBalanceDelta('hard', 'afternoon')).toBe(2)
    expect(shiftBalanceDelta('hard', 'afternoonA')).toBe(2)
    expect(shiftBalanceDelta('easy', 'night')).toBe(1)
    expect(shiftBalanceDelta('medium', 'night')).toBe(2)
    expect(shiftBalanceDelta('hard', 'night')).toBe(4)
    expect(placementBalancePoints('hard', 'afternoon', true)).toBe(2.4)
    expect(placementBalancePoints('medium', 'afternoon', true)).toBe(1.2)
    expect(placementBalancePoints('easy', 'afternoon', true)).toBe(0.6)
    expect(placementBalancePoints('hard', 'afternoonA', true)).toBe(2.4)
    expect(placementBalancePoints('hard', 'morning', true)).toBe(3.5)
  })

  const hardLane = lane('hard', 'קשה', {
    intensity: 'hard',
    requiredCertifications: [],
  })
  const easyLane = lane('easy', 'קל', { intensity: 'easy' })

  it('offsets a hard morning with one day off, and does not go below the floor', () => {
    const laneMap = new Map([['hard', hardLane]])
    const byDate = groupShiftsByDate([
      shift(
        'm1',
        '2026-03-08',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
    ])
    const balance = accumulateLoadBalance(
      'a',
      byDate,
      laneMap,
      '2026-03-08',
      '2026-03-09',
    )
    // hard morning +3.5, next day off −2 → 1.5.
    expect(balance.net).toBe(1.5)
    expect(balance.rose).toBe(3.5)
    expect(balance.fell).toBe(2)
    const floored = accumulateLoadBalance(
      'a',
      byDate,
      laneMap,
      '2026-03-08',
      '2026-03-11',
    )
    expect(floored.net).toBe(0)
    expect(floored.fell).toBe(3.5)
  })

  it('weighs a hard morning more than a hard afternoon, and stacks them the same day', () => {
    const laneMap = new Map([['hard', hardLane]])
    const one = accumulateLoadBalance(
      'a',
      groupShiftsByDate([
        shift(
          'm',
          '2026-03-08',
          'morning',
          [{ laneId: 'hard', workerIds: ['a'] }],
          ['a'],
          ['hard'],
        ),
      ]),
      laneMap,
      '2026-03-08',
      '2026-03-08',
    )
    const both = accumulateLoadBalance(
      'a',
      groupShiftsByDate([
        shift(
          'm',
          '2026-03-08',
          'morning',
          [{ laneId: 'hard', workerIds: ['a'] }],
          ['a'],
          ['hard'],
        ),
        shift(
          'a1',
          '2026-03-08',
          'afternoon',
          [{ laneId: 'hard', workerIds: ['a'] }],
          ['a'],
          ['hard'],
        ),
      ]),
      laneMap,
      '2026-03-08',
      '2026-03-08',
    )
    expect(one.net).toBe(3.5)
    const morning = accumulateLoadBalance(
      'a',
      groupShiftsByDate([
        shift(
          'm',
          '2026-03-08',
          'morning',
          [{ laneId: 'hard', workerIds: ['a'] }],
          ['a'],
          ['hard'],
        ),
        shift(
          'a1',
          '2026-03-08',
          'afternoon',
          [{ laneId: 'hard', workerIds: ['a'] }],
          ['a'],
          ['hard'],
        ),
      ]),
      laneMap,
      '2026-03-08',
      '2026-03-08',
      { family: 'morning' },
    )
    const afternoon = accumulateLoadBalance(
      'a',
      groupShiftsByDate([
        shift(
          'm',
          '2026-03-08',
          'morning',
          [{ laneId: 'hard', workerIds: ['a'] }],
          ['a'],
          ['hard'],
        ),
        shift(
          'a1',
          '2026-03-08',
          'afternoon',
          [{ laneId: 'hard', workerIds: ['a'] }],
          ['a'],
          ['hard'],
        ),
      ]),
      laneMap,
      '2026-03-08',
      '2026-03-08',
      { family: 'afternoon' },
    )
    expect(morning.net).toBe(3.5)
    expect(afternoon.net).toBe(2.4)
    expect(both.net).toBe(5.9)
  })

  it('counts an easy day as a small drop and a hard night as two hard days', () => {
    const laneMap = new Map([
      ['easy', easyLane],
      ['hard', hardLane],
    ])
    const easy = accumulateLoadBalance(
      'a',
      groupShiftsByDate([
        shift(
          'e1',
          '2026-03-08',
          'morning',
          [{ laneId: 'easy', workerIds: ['a'] }],
          ['a'],
          ['easy'],
        ),
      ]),
      laneMap,
      '2026-03-08',
      '2026-03-08',
    )
    const night = accumulateLoadBalance(
      'a',
      groupShiftsByDate([
        shift(
          'n1',
          '2026-03-08',
          'night',
          [{ laneId: 'hard', workerIds: ['a'] }],
          ['a'],
          ['hard'],
        ),
      ]),
      laneMap,
      '2026-03-08',
      '2026-03-08',
    )
    expect(easy.net).toBe(1.5)
    expect(night.net).toBe(4)
  })

  it('counts every selector round of one afternoon as one shift', () => {
    const laneMap = new Map([['hard', hardLane]])
    const base = shift(
      'r',
      '2026-03-08',
      'afternoon',
      [],
      ['a'],
      ['hard'],
    )
    const balance = accumulateLoadBalance(
      'a',
      groupShiftsByDate([
        {
          ...base,
          assignmentMode: 'rounds',
          rounds: [
            {
              startMinutes: 14 * 60,
              endMinutes: 16 * 60,
              label: '14:00–16:00',
              assignments: [{ laneId: 'hard', workerIds: ['a'] }],
            },
            {
              startMinutes: 16 * 60,
              endMinutes: 18 * 60,
              label: '16:00–18:00',
              assignments: [{ laneId: 'hard', workerIds: ['a'] }],
            },
          ],
        },
      ]),
      laneMap,
      '2026-03-08',
      '2026-03-08',
    )
    expect(balance.net).toBe(2)
  })

  it('treats present-only as not working, and does not fall below 0', () => {
    const laneMap = new Map([['hard', hardLane]])
    const byDate = groupShiftsByDate([
      shift('m1', '2026-03-08', 'morning', [], ['a'], ['hard']),
    ])
    const balance = accumulateLoadBalance(
      'a',
      byDate,
      laneMap,
      '2026-03-08',
      '2026-03-08',
    )
    expect(balance.net).toBe(0)
    expect(balance.rose).toBe(0)
    expect(balance.fell).toBe(0)
  })

  it('does not drop load on a day the inspector worked another shift', () => {
    const laneMap = new Map([['hard', hardLane]])
    const shifts = groupShiftsByDate([
      shift(
        'm',
        '2026-03-08',
        'morning',
        [{ laneId: 'hard', workerIds: ['a'] }],
        ['a'],
        ['hard'],
      ),
    ])
    const afternoon = accumulateLoadBalance(
      'a',
      shifts,
      laneMap,
      '2026-03-08',
      '2026-03-08',
      { family: 'afternoon' },
    )
    expect(afternoon.net).toBe(0)
    expect(afternoon.fell).toBe(0)
  })

  it('still counts gate manager as on duty without lane points', () => {
    const laneMap = new Map([['hard', hardLane]])
    const base = shift('m1', '2026-03-08', 'morning', [], ['a'], ['hard'])
    const byDate = groupShiftsByDate([
      { ...base, gateManagerWorkerId: 'a' },
    ])
    const balance = accumulateLoadBalance(
      'a',
      byDate,
      laneMap,
      '2026-03-08',
      '2026-03-08',
    )
    expect(balance.net).toBe(0)
    expect(balance.rose).toBe(0)
    expect(balance.fell).toBe(0)
  })
})

describe('benchmark smoke', () => {
  it('runs medium board and reports metrics', () => {
    const lanes: Lane[] = []
    for (let i = 0; i < 12; i++) {
      lanes.push(
        lane(`L${i}`, `Lane ${i}`, {
          intensity: i % 3 === 0 ? 'hard' : i % 3 === 1 ? 'medium' : 'easy',
          requiredCertifications: i % 4 === 0 ? ['forklift'] : [],
          staffingStandard: i % 5 === 0 ? 2 : 1,
        }),
      )
    }
    const workers: Worker[] = []
    for (let i = 0; i < 40; i++) {
      workers.push(
        worker(`W${i}`, `Worker ${i}`, i % 3 === 0 ? ['forklift'] : []),
      )
    }
    const history: ShiftSchedule[] = []
    for (let d = 1; d <= 7; d++) {
      const date = `2026-02-${String(d).padStart(2, '0')}`
      history.push(
        shift(
          `hist-${d}`,
          date,
          d % 3 === 0 ? 'night' : 'morning',
          lanes.slice(0, 8).map((l, idx) => ({
            laneId: l.id,
            workerIds: [`W${(d + idx) % 40}`],
          })),
          workers.map((w) => w.id),
          lanes.map((l) => l.id),
        ),
      )
    }

    const t0 = performance.now()
    const greedy = runAssignmentAlgorithm(lanes, workers, history, lanes, {
      date: '2026-03-01',
      shiftType: 'morning',
      rngSeed: 'bench',
      maxOptimizationPasses: 0,
    })
    const tGreedy = performance.now()
    const full = runAssignmentAlgorithm(lanes, workers, history, lanes, {
      date: '2026-03-01',
      shiftType: 'morning',
      rngSeed: 'bench',
      maxOptimizationPasses: 25,
    })
    const tFull = performance.now()

    const profiles = profilesFor(workers, lanes, history, 'morning', '2026-03-01')
    const ctx: EvaluateBoardContext = {
      lanes,
      workersById: new Map(workers.map((w) => [w.id, w])),
      profiles,
      recoveringIds: new Set(),
      morning: null,
      currentShiftType: 'morning',
      baselineAssignments: greedy.assignments,
    }
    const gEval = evaluateBoard(greedy.assignments, ctx)
    const fEval = evaluateBoard(full.assignments, ctx)

    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify(
        {
          greedyMs: +(tGreedy - t0).toFixed(1),
          fullMs: +(tFull - tGreedy).toFixed(1),
          assignments: full.assignments
            .flatMap((a) => a.workerIds)
            .filter(Boolean).length,
          understaffed: full.understaffedLaneIds.length,
          greedyScore: +gEval.score.toFixed(2),
          fullScore: +fEval.score.toFixed(2),
          minDaysSince: fEval.minDaysSince,
          totalRotation: +fEval.totalRotation.toFixed(1),
        },
        null,
        2,
      ),
    )

    expect(fEval.score + 1e-6).toBeGreaterThanOrEqual(gEval.score)
    expect(tFull - t0).toBeLessThan(30_000)
  })
})

describe('afternoon handoff — swap seat stays with the morning occupant', () => {
  const customs = lane('customs', 'מכס', {
    intensity: 'medium',
    afternoonHandoff: true,
  })
  const easy = lane('easy', 'קל', { intensity: 'easy' })
  const hard = lane('hard', 'קשה', {
    intensity: 'hard',
    requiredCertifications: ['forklift'],
  })

  it('keeps the morning occupant on the swap seat when no certified arrival came', () => {
    // Other morning continuer was also on medium — no hard/easy freeze to fix,
    // so same-lane handoff continuity should still win.
    const otherMedium = lane('other-med', 'בינוני אחר', { intensity: 'medium' })
    const occupant = worker('c', 'Continuer')
    const otherMorning = worker('x', 'OtherMorning')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [
          { laneId: 'customs', workerIds: ['c'] },
          { laneId: 'other-med', workerIds: ['x'] },
        ],
        ['c', 'x'],
        ['customs', 'other-med'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, otherMedium],
      [occupant, otherMorning],
      history,
      [customs, otherMedium],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 21 },
    )
    const customsIds =
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds ?? []
    const otherIds =
      result.assignments.find((a) => a.laneId === 'other-med')?.workerIds ?? []
    // The optimizer must not pull the other morning worker onto the swap seat.
    expect(customsIds).toEqual(['c'])
    expect(otherIds).toEqual(['x'])
    expect(result.warnings.join(' ')).toContain('ממשיך מבוקר')
  })

  it('prefers intensity switch over medium handoff keep when the other continuer was on easy', () => {
    const occupant = worker('c', 'Continuer')
    const otherMorning = worker('x', 'OtherMorning')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [
          { laneId: 'customs', workerIds: ['c'] },
          { laneId: 'easy', workerIds: ['x'] },
        ],
        ['c', 'x'],
        ['customs', 'easy'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, easy],
      [occupant, otherMorning],
      history,
      [customs, easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 21 },
    )
    // Avoid easy→easy: the morning-easy continuer takes medium handoff.
    expect(
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds,
    ).toEqual(['x'])
    expect(
      result.assignments.find((a) => a.laneId === 'easy')?.workerIds,
    ).toEqual(['c'])
  })

  it('still prefers a certified afternoon arrival over the morning occupant', () => {
    const occupant = worker('c', 'Continuer')
    const arrival = worker('o', 'AfternoonOnly')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'customs', workerIds: ['c'] }],
        ['c'],
        ['customs'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, easy],
      [occupant, arrival],
      history,
      [customs, easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 23 },
    )
    const customsIds =
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds ?? []
    expect(customsIds).toEqual(['o'])
  })

  it('puts last night’s worker on the afternoon handoff seat before other afternoon arrivals', () => {
    const nightWorker = worker('n', 'NightArrival')
    const restedArrival = worker('r', 'RestedArrival')
    const morningOccupant = worker('c', 'Continuer')
    const history = [
      shift(
        'night',
        '2026-03-09',
        'night',
        [{ laneId: 'easy', workerIds: ['n'] }],
        ['n'],
        ['easy'],
      ),
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'customs', workerIds: ['c'] }],
        ['c'],
        ['customs'],
      ),
      // Rested arrival sat customs recently — would win on rotation alone.
      shift(
        'prev',
        '2026-02-20',
        'morning',
        [{ laneId: 'customs', workerIds: ['n'] }],
        ['n'],
        ['customs'],
      ),
      shift(
        'prev2',
        '2026-03-01',
        'morning',
        [{ laneId: 'customs', workerIds: ['r'] }],
        ['r'],
        ['customs'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, easy],
      [nightWorker, restedArrival, morningOccupant],
      history,
      [customs, easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 77 },
    )
    const customsIds =
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds ?? []
    expect(customsIds).toEqual(['n'])
    const note = result.explanations.find(
      (item) => item.workerId === 'n' && item.laneId === 'customs',
    )
    expect(
      note?.reasons.some((reason) => reason.includes('אחרי לילה')),
    ).toBe(true)
  })

  it('still prefers night→afternoon for handoff even when an easy lane is open', () => {
    const nightWorker = worker('n', 'NightArrival')
    const other = worker('o', 'OtherAfternoon')
    const history = [
      shift(
        'night',
        '2026-03-09',
        'night',
        [{ laneId: 'hard', workerIds: ['n'] }],
        ['n'],
        ['hard'],
      ),
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'customs', workerIds: ['c'] }],
        ['c'],
        ['customs'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, easy],
      [nightWorker, other],
      history,
      [customs, easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 88 },
    )
    expect(
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds,
    ).toEqual(['n'])
    expect(
      result.assignments.find((a) => a.laneId === 'easy')?.workerIds,
    ).toEqual(['o'])
  })

  it('ranks same-tier candidates by whoever sat at the seat longest ago', () => {
    const recent = worker('r', 'Recent')
    const far = worker('f', 'Far')
    const morningWorker = worker('m', 'Morning')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'easy', workerIds: ['m'] }],
        ['m'],
        ['easy'],
      ),
      shift(
        's1',
        '2026-03-07',
        'morning',
        [{ laneId: 'customs', workerIds: ['r'] }],
        ['r'],
        ['customs'],
      ),
      shift(
        's2',
        '2026-02-28',
        'morning',
        [{ laneId: 'customs', workerIds: ['f'] }],
        ['f'],
        ['customs'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, easy],
      [recent, far, morningWorker],
      history,
      [customs, easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 24 },
    )
    const customsIds =
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds ?? []
    expect(customsIds[0]).toBe('f')
  })

  it('reads the latest selector round as the last person on the lane', () => {
    const history: ShiftSchedule[] = [
      {
        ...shift('s', '2026-03-15', 'morning', [], ['early', 'late'], ['hard']),
        rounds: [
          {
            startMinutes: 360,
            endMinutes: 480,
            label: '06:00–08:00',
            assignments: [{ laneId: 'hard', workerIds: ['early'] }],
          },
          {
            startMinutes: 480,
            endMinutes: 600,
            label: '08:00–10:00',
            assignments: [{ laneId: 'hard', workerIds: ['late'] }],
          },
        ],
      },
    ]
    const seating = buildLaneLastSeatings(history, '2026-03-16', 'morning')
    expect(seating.get('hard')?.workerIds).toEqual(['late'])
    expect(seating.get('hard')?.roundLabel).toBe('08:00–10:00')
    const profile = buildWorkerProfile(
      'late',
      history,
      [hard],
      'morning',
      '2026-03-16',
    )
    expect(profile.rotationLaneCounts.get('hard')).toBe(1)
    expect(profile.daysSinceLastVisit.get('hard')).toBe(1)
  })

  it('does not return the last occupant just because they rested longer', () => {
    const dana = worker('dana', 'דנה', ['forklift'])
    const yossi = worker('yossi', 'יוסי', ['forklift'])
    const history = [
      shift(
        'd',
        '2026-03-11',
        'night',
        [{ laneId: 'hard', workerIds: ['dana'] }],
        ['dana'],
        ['hard'],
      ),
      shift(
        'y',
        '2026-03-15',
        'morning',
        [{ laneId: 'easy', workerIds: ['yossi'] }],
        ['yossi'],
        ['easy'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [hard, easy],
      [dana, yossi],
      history,
      [hard, easy],
      {
        date: '2026-03-16',
        shiftType: 'morning',
        rngSeed: 31,
        roster: [dana, yossi],
      },
    )
    expect(result.assignments.find((row) => row.laneId === 'hard')?.workerIds[0]).toBe(
      'yossi',
    )
    const note = result.explanations.find(
      (item) => item.workerId === 'yossi' && item.laneId === 'hard',
    )
    expect(note?.reasons.some((reason) => reason.includes('האחרון מבין הנוכחים שישב'))).toBe(
      true,
    )
    expect(note?.reasons.some((reason) => reason.includes('דנה'))).toBe(true)
    expect(
      note?.reasons.some((reason) => reason.includes('אינו האחרון מבין הנוכחים')),
    ).toBe(true)
    expect(note?.reasons.some((reason) => reason.includes('מספרים מול'))).toBe(true)
    expect(note?.reasons.some((reason) => reason.includes('לילה'))).toBe(true)
  })

  it('keeps the last medium-lane occupant off that seat when anyone else is qualified', () => {
    const last = worker('last', 'אחרון')
    const other = worker('other', 'אחר')
    const medium = lane('medium', 'בינוני', { intensity: 'medium' })
    const history = [
      shift(
        'prev',
        '2026-03-14',
        'morning',
        [{ laneId: 'medium', workerIds: ['last'] }],
        ['last'],
        ['medium'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [medium, easy],
      [last, other],
      history,
      [medium, easy],
      { date: '2026-03-16', shiftType: 'morning', rngSeed: 45, roster: [last, other] },
    )
    expect(
      result.assignments.find((row) => row.laneId === 'medium')?.workerIds[0],
    ).toBe('other')
    expect(
      result.assignments.find((row) => row.laneId === 'easy')?.workerIds[0],
    ).toBe('last')
  })

  it('avoids a 4-day short return when a never-visited alternative exists', () => {
    const recent = worker('recent', 'חזרה')
    const fresh = worker('fresh', 'חדש')
    const history = [
      shift(
        'prev',
        '2026-03-12',
        'morning',
        [{ laneId: 'easy', workerIds: ['recent'] }],
        ['recent'],
        ['easy'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [easy],
      [recent, fresh],
      history,
      [easy],
      { date: '2026-03-16', shiftType: 'morning', rngSeed: 46 },
    )
    expect(result.assignments.find((row) => row.laneId === 'easy')?.workerIds).toEqual([
      'fresh',
    ])
  })

  it('falls back to another morning continuer only when the occupant does not continue', () => {
    // Tier 3: no after-night / afternoon-only AND the lane's own morning
    // occupant is not working the afternoon → only then pull a different
    // morning worker onto the swap seat.
    const otherMorning = worker('x', 'OtherMorning')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [
          { laneId: 'customs', workerIds: ['c'] }, // occupant 'c' went home
          { laneId: 'easy', workerIds: ['x'] },
        ],
        ['c', 'x'],
        ['customs', 'easy'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs, easy],
      [otherMorning], // only the other morning worker came for the afternoon
      history,
      [customs, easy],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 41 },
    )
    const customsIds =
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds ?? []
    expect(customsIds).toEqual(['x'])
  })

  it('reclassifies an afternoon arrival who is listed in the morning presentWorkerIds', () => {
    // Root-cause documentation: a worker is "afternoon-only" (tier 1) ONLY when
    // they are NOT in the morning shift's presentWorkerIds / assignments.
    // If the morning board lists them as present (even unseated), they become a
    // morning worker (tier 3) and the morning occupant (tier 2) wins מכס.
    // Fix on the data side: do NOT mark afternoon-only staff as present in the
    // morning board — "present" means present for THAT shift.
    const occupant = worker('c', 'Occupant')
    const freshArrival = worker('o', 'AfternoonOnly')
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'customs', workerIds: ['c'] }],
        ['c', 'o'], // 'o' is (incorrectly) marked present in the morning
        ['customs'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customs],
      [occupant, freshArrival],
      history,
      [customs],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 55 },
    )
    const customsIds =
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds ?? []
    // The occupant wins because the arrival was reclassified as a morning worker.
    expect(customsIds).toEqual(['c'])
  })

  it('warns and disables tier logic when no morning board is saved', () => {
    const occupant = worker('c', 'Occupant')
    const freshArrival = worker('o', 'AfternoonOnly')
    // No history at all: morningCtx.found === false → everyone is afternoon-only (tier 1).
    const result = runAssignmentAlgorithm(
      [customs],
      [occupant, freshArrival],
      [], // empty history
      [customs],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 56 },
    )
    // Without a morning board the handoff rules cannot run at all — the
    // algorithm warns and treats everyone as an afternoon arrival.
    expect(result.warnings.some((w) => w.includes('אין שיבוץ בוקר'))).toBe(true)
  })

  it('switches intensity for morning→afternoon continuers (hard↛hard, easy↛easy)', () => {
    // Different lane ids than morning so same-day lane-repeat does not force the swap.
    const hardMorning = worker('h', 'HardMorning')
    const easyMorning = worker('e', 'EasyMorning')
    const hardAm = lane('hard-am', 'קשה בוקר', { intensity: 'hard' })
    const easyAm = lane('easy-am', 'קל בוקר', { intensity: 'easy' })
    const hardPm = lane('hard-pm', 'קשה צהריים', { intensity: 'hard' })
    const easyPm = lane('easy-pm', 'קל צהריים', { intensity: 'easy' })
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [
          { laneId: 'hard-am', workerIds: ['h'] },
          { laneId: 'easy-am', workerIds: ['e'] },
        ],
        ['h', 'e'],
        ['hard-am', 'easy-am'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [hardPm, easyPm],
      [hardMorning, easyMorning],
      history,
      [hardAm, easyAm, hardPm, easyPm],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 91 },
    )
    expect(
      result.assignments.find((a) => a.laneId === 'hard-pm')?.workerIds,
    ).toEqual(['e'])
    expect(
      result.assignments.find((a) => a.laneId === 'easy-pm')?.workerIds,
    ).toEqual(['h'])
  })

  it('keeps the occupant when certified arrivals are absent but uncertified arrivals exist', () => {
    // Rule 1 (with certifications): the lane requires a certification, so a
    // fresh afternoon arrival WITHOUT it is not a candidate at all — the
    // morning occupant (certified, continuing) must stay.
    const customsCert = lane('customs', 'מכס', {
      intensity: 'medium',
      afternoonHandoff: true,
      requiredCertifications: ['customs'],
    })
    const occupant = worker('c', 'Continuer', ['customs'])
    const freshNoCert = worker('f', 'FreshNoCert', [])
    const history = [
      shift(
        'm1',
        '2026-03-10',
        'morning',
        [{ laneId: 'customs', workerIds: ['c'] }],
        ['c'],
        ['customs'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [customsCert],
      [occupant, freshNoCert],
      history,
      [customsCert],
      { date: '2026-03-10', shiftType: 'afternoon', rngSeed: 42 },
    )
    const customsIds =
      result.assignments.find((a) => a.laneId === 'customs')?.workerIds ?? []
    expect(customsIds).toEqual(['c'])
  })

  it('still seats the last occupant when they are the only qualified person', () => {
    const dana = worker('dana', 'דנה', ['forklift'])
    const other = worker('other', 'אחר')
    const history = [
      shift(
        'd',
        '2026-03-15',
        'morning',
        [{ laneId: 'hard', workerIds: ['dana'] }],
        ['dana'],
        ['hard'],
      ),
    ]
    const result = runAssignmentAlgorithm(
      [hard, easy],
      [dana, other],
      history,
      [hard, easy],
      { date: '2026-03-16', shiftType: 'morning', rngSeed: 32, roster: [dana, other] },
    )
    expect(result.assignments.find((row) => row.laneId === 'hard')?.workerIds).toEqual([
      'dana',
    ])
    expect(result.warnings.some((warning) => warning.includes('נדרשו'))).toBe(true)
    const note = result.explanations.find((item) => item.workerId === 'dana')
    expect(note?.reasons.some((reason) => reason.includes('האחרון מבין הנוכחים שישב בנתיב'))).toBe(
      true,
    )
  })

  it('optimizer replaces a repeated last occupant with someone who was not there', () => {
    const last = worker('last', 'אחרון')
    const fresh = worker('fresh', 'חדש')
    const lanes = [easy]
    const people = [last, fresh]
    const history = [
      shift(
        'prev',
        '2026-03-12',
        'afternoon',
        [{ laneId: 'easy', workerIds: ['last'] }],
        ['last'],
        ['easy'],
      ),
    ]
    const profiles = profilesFor(people, lanes, history, 'morning', '2026-03-16')
    const opt = runMultiPassOptimization({
      assignments: [{ laneId: 'easy', workerIds: ['last'] }],
      unassignedWorkerIds: ['fresh'],
      lanes,
      workersById: new Map(people.map((person) => [person.id, person])),
      profiles,
      maxPasses: 8,
      currentShiftType: 'morning',
      lastSeatings: buildLaneLastSeatings(history, '2026-03-16', 'morning'),
    })
    expect(opt.assignments[0]?.workerIds).toEqual(['fresh'])
    expect(opt.swapsPerformed).toBeGreaterThan(0)
  })

  it('optimizer does not return yesterday’s lane occupant to balance workload', () => {
    const yesterday = worker('yesterday', 'עבד אתמול', ['forklift'])
    const alternative = worker('alternative', 'מחליף', ['forklift'])
    const hardLane = lane('hard', 'קשה', {
      intensity: 'hard',
      requiredCertifications: ['forklift'],
    })
    const easyLane = lane('easy', 'קל', { intensity: 'easy' })
    const lanes = [hardLane, easyLane]
    const history = [
      shift(
        'prev',
        '2026-03-15',
        'afternoon',
        [{ laneId: 'hard', workerIds: ['yesterday'] }],
        ['yesterday'],
        ['hard'],
      ),
    ]
    const profiles = profilesFor(
      [yesterday, alternative],
      lanes,
      history,
      'morning',
      '2026-03-16',
    )
    profiles.get('yesterday')!.load = 0
    profiles.get('alternative')!.load = 10
    profiles.get('alternative')!.daysSinceLastDuty = 1

    const result = runMultiPassOptimization({
      assignments: [
        { laneId: 'hard', workerIds: ['alternative'] },
        { laneId: 'easy', workerIds: ['yesterday'] },
      ],
      unassignedWorkerIds: [],
      lanes,
      workersById: new Map([
        [yesterday.id, yesterday],
        [alternative.id, alternative],
      ]),
      profiles,
      maxPasses: 8,
      currentShiftType: 'morning',
      lastSeatings: buildLaneLastSeatings(history, '2026-03-16', 'morning'),
    })

    expect(
      result.assignments.find((row) => row.laneId === 'hard')?.workerIds,
    ).toEqual(['alternative'])
    expect(
      result.assignments.find((row) => row.laneId === 'easy')?.workerIds,
    ).toEqual(['yesterday'])
    expect(result.swapsPerformed).toBe(0)
  })
})

describe('progress runner — multi-start search with real progress', () => {
  function scenario() {
    const lanes: Lane[] = []
    for (let i = 0; i < 8; i++) {
      lanes.push(
        lane(`L${i}`, `Lane ${i}`, {
          intensity: i % 3 === 0 ? 'hard' : i % 3 === 1 ? 'medium' : 'easy',
          requiredCertifications: i % 4 === 0 ? ['forklift'] : [],
          staffingStandard: i % 5 === 0 ? 2 : 1,
        }),
      )
    }
    const workers: Worker[] = []
    for (let i = 0; i < 30; i++) {
      workers.push(
        worker(`W${i}`, `Worker ${i}`, i % 3 === 0 ? ['forklift'] : []),
      )
    }
    const history: ShiftSchedule[] = []
    for (let d = 1; d <= 6; d++) {
      const date = `2026-02-${String(d).padStart(2, '0')}`
      history.push(
        shift(
          `h-${d}`,
          date,
          d % 2 === 1 ? 'morning' : 'afternoon',
          lanes.slice(0, 6).map((l, idx) => ({
            laneId: l.id,
            workerIds: [`W${(d + idx) % 30}`],
          })),
          workers.map((w) => w.id),
          lanes.map((l) => l.id),
        ),
      )
    }
    return { lanes, workers, history }
  }

  const ctx = {
    date: '2026-03-01',
    shiftType: 'morning' as const,
    rngSeed: 'progress',
  }

  it('runs several starts, reports progress, and performs many board checks', async () => {
    const { lanes, workers, history } = scenario()
    const ticks: AssignmentProgress[] = []
    const result = await runAssignmentAlgorithmWithProgress(
      lanes,
      workers,
      history,
      lanes,
      ctx,
      {
        searchStarts: 4,
        yieldToUi: async () => {},
        onProgress: (p) => ticks.push({ ...p }),
      },
    )

    expect(result.searchStats?.starts).toBe(4)
    expect(result.searchStats?.evaluations).toBeGreaterThan(500)
    expect(ticks).toHaveLength(4)
    expect(ticks[3]?.percent).toBe(100)
    expect(ticks.every((t) => t.startsTotal === 4)).toBe(true)
    expect(ticks.every((t) => t.evaluations > 0)).toBe(true)

    // Deterministic: same inputs → same board.
    const again = await runAssignmentAlgorithmWithProgress(
      lanes,
      workers,
      history,
      lanes,
      ctx,
      { searchStarts: 4, yieldToUi: async () => {} },
    )
    expect(again.assignments).toEqual(result.assignments)

    // Multi-start is never worse than the classic single run.
    const single = runAssignmentAlgorithm(lanes, workers, history, lanes, ctx)
    const profiles = profilesFor(
      workers,
      lanes,
      history,
      'morning',
      '2026-03-01',
    )
    const evalCtx: EvaluateBoardContext = {
      lanes,
      workersById: new Map(workers.map((w) => [w.id, w])),
      profiles,
      recoveringIds: new Set(),
      morning: null,
      currentShiftType: 'morning',
      baselineAssignments: single.assignments,
    }
    const singleEval = evaluateBoard(single.assignments, evalCtx)
    const multiEval = evaluateBoard(result.assignments, evalCtx)
    expect(multiEval.score + 1e-6).toBeGreaterThanOrEqual(singleEval.score)
    expect(result.searchStats?.passes).toBeGreaterThan(0)
    expect(result.warnings.some((warning) => warning.includes('נבדקו'))).toBe(true)
  })

  it('single sync run exposes search telemetry too', () => {
    const { lanes, workers, history } = scenario()
    const single = runAssignmentAlgorithm(lanes, workers, history, lanes, ctx)
    expect(DEFAULT_PROGRESS_SEARCH_STARTS).toBe(1000)
    expect(single.searchStats?.starts).toBe(1)
    expect(single.searchStats?.evaluations).toBeGreaterThan(0)
  })

  it('uses 1000 complete starts by default', async () => {
    const laneOne = lane('one', 'נתיב', { intensity: 'easy' })
    const people = [worker('a', 'א'), worker('b', 'ב')]
    const result = await runAssignmentAlgorithmWithProgress(
      [laneOne],
      people,
      [],
      [laneOne],
      { date: '2026-03-10', shiftType: 'morning' },
      { yieldToUi: async () => {} },
    )

    expect(result.searchStats?.starts).toBe(1000)
    expect(result.assignments[0]?.workerIds).toHaveLength(1)
  })
})
