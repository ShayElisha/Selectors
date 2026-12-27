import { describe, expect, it } from 'vitest'
import {
  buildLaneLastSeatings,
  computeWorkerLaneStats,
  computeWorkerLoad,
} from '../algorithm'
import { hardLoadByWeekday, monthlyLoadTrend } from './orgHealth'
import { shiftPlacements } from './shiftPlacements'
import type { Lane, ShiftSchedule, Worker } from '../types'

const hard: Lane = {
  id: 'hard',
  name: 'נתיב קשה',
  staffingStandard: 1,
  requiredCertifications: [],
  intensity: 'hard',
}
const easy: Lane = {
  id: 'easy',
  name: 'נתיב קל',
  staffingStandard: 1,
  requiredCertifications: [],
  intensity: 'easy',
}
const gate: Lane = {
  id: 'gate',
  name: 'מנהל שער',
  staffingStandard: 1,
  requiredCertifications: [],
  intensity: 'medium',
}
const lanes = [hard, easy, gate]

const workerA: Worker = {
  id: 'a',
  fullName: 'א',
  phone: '0500000000',
  certifications: [],
  status: 'active',
  isInspector: true,
  isManager: false,
}

function shift(
  id: string,
  date: string,
  shiftType: ShiftSchedule['shiftType'],
  assignments: ShiftSchedule['assignments'],
  extra: Partial<ShiftSchedule> = {},
): ShiftSchedule {
  return {
    id,
    date,
    shiftType,
    activeLaneIds: assignments.map((a) => a.laneId),
    presentWorkerIds: ['a'],
    assignments,
    createdAt: `${date}T00:00:00.000Z`,
    updatedAt: `${date}T00:00:00.000Z`,
    ...extra,
  }
}

describe('last occupant ordering', () => {
  it('orders by date then shift sequence, night crossing midnight included', () => {
    const history = [
      shift('m', '2026-03-14', 'morning', [
        { laneId: 'hard', workerIds: ['morning-person'] },
      ]),
      shift('a', '2026-03-14', 'afternoonB', [
        { laneId: 'hard', workerIds: ['afternoon-person'] },
      ]),
      // Night dated 14.3 starts that evening and ends 15.3 morning: it is
      // later than the 14.3 afternoon and earlier than the 15.3 morning.
      shift('n', '2026-03-14', 'night', [
        { laneId: 'hard', workerIds: ['night-person'] },
      ]),
    ]
    const seating = buildLaneLastSeatings(history, '2026-03-15', 'morning', 28, lanes)
    expect(seating.get('hard')?.workerIds).toEqual(['night-person'])
    expect(seating.get('hard')?.shiftType).toBe('night')
  })

  it('same-day earlier shift counts, later and future shifts do not', () => {
    const history = [
      shift('prev', '2026-03-14', 'morning', [
        { laneId: 'hard', workerIds: ['prev'] },
      ]),
      shift('today-morning', '2026-03-15', 'morning', [
        { laneId: 'hard', workerIds: ['today'] },
      ]),
      shift('today-night', '2026-03-15', 'night', [
        { laneId: 'hard', workerIds: ['later-today'] },
      ]),
      shift('future', '2026-03-16', 'morning', [
        { laneId: 'hard', workerIds: ['future'] },
      ]),
    ]
    const seating = buildLaneLastSeatings(
      history,
      '2026-03-15',
      'afternoon',
      28,
      lanes,
    )
    expect(seating.get('hard')?.workerIds).toEqual(['today'])
    expect(seating.get('hard')?.daysSince).toBe(0.5)
  })

  it('duplicate saved shift: latest updatedAt wins, not insertion order', () => {
    const older = shift(
      'dup-old',
      '2026-03-14',
      'morning',
      [{ laneId: 'hard', workerIds: ['old-save'] }],
      { updatedAt: '2026-03-14T08:00:00.000Z' },
    )
    const newer = shift(
      'dup-new',
      '2026-03-14',
      'morning',
      [{ laneId: 'hard', workerIds: ['new-save'] }],
      { updatedAt: '2026-03-14T09:00:00.000Z' },
    )
    const seating = buildLaneLastSeatings(
      [newer, older],
      '2026-03-15',
      'morning',
      28,
      lanes,
    )
    expect(seating.get('hard')?.workerIds).toEqual(['new-save'])
  })

  it('gate manager lane is not a rotating seat', () => {
    const history = [
      shift('g', '2026-03-14', 'morning', [
        { laneId: 'gate', workerIds: ['mgr'] },
        { laneId: 'hard', workerIds: ['a'] },
      ]),
    ]
    const seating = buildLaneLastSeatings(history, '2026-03-15', 'morning', 28, lanes)
    expect(seating.has('gate')).toBe(false)
    expect(seating.get('hard')?.workerIds).toEqual(['a'])
  })

  it('last among present: absent actual last is skipped, earlier present counts', () => {
    const history = [
      shift('earlier', '2026-03-12', 'morning', [
        { laneId: 'hard', workerIds: ['present-earlier'] },
      ]),
      shift('actual-last', '2026-03-14', 'morning', [
        { laneId: 'hard', workerIds: ['absent-last'] },
      ]),
    ]
    const seating = buildLaneLastSeatings(
      history,
      '2026-03-15',
      'morning',
      28,
      lanes,
      ['present-earlier', 'someone-else'],
    )
    expect(seating.get('hard')?.workerIds).toEqual(['present-earlier'])
    expect(seating.get('hard')?.date).toBe('2026-03-12')
  })

  it('last among present: no present worker sat the lane, no last occupant', () => {
    const history = [
      shift('actual-last', '2026-03-14', 'morning', [
        { laneId: 'hard', workerIds: ['absent-last'] },
      ]),
    ]
    const seating = buildLaneLastSeatings(
      history,
      '2026-03-15',
      'morning',
      28,
      lanes,
      ['present-a', 'present-b'],
    )
    expect(seating.has('hard')).toBe(false)
  })

  it('last among present: present actual last stays the last occupant', () => {
    const history = [
      shift('earlier', '2026-03-12', 'morning', [
        { laneId: 'hard', workerIds: ['earlier'] },
      ]),
      shift('actual-last', '2026-03-14', 'morning', [
        { laneId: 'hard', workerIds: ['present-last'] },
      ]),
    ]
    const seating = buildLaneLastSeatings(
      history,
      '2026-03-15',
      'morning',
      28,
      lanes,
      ['earlier', 'present-last'],
    )
    expect(seating.get('hard')?.workerIds).toEqual(['present-last'])
    expect(seating.get('hard')?.date).toBe('2026-03-14')
  })
})

describe('load consistency fixes', () => {
  it('gate lane row earns no load and no stats, but blocks the rest drop', () => {
    const history = [
      shift('h1', '2026-03-10', 'morning', [
        { laneId: 'hard', workerIds: ['a'] },
      ]),
      shift(
        'g1',
        '2026-03-11',
        'morning',
        [{ laneId: 'gate', workerIds: ['a'] }],
        { gateManagerWorkerId: 'a' },
      ),
    ]
    const [stats] = computeWorkerLaneStats([workerA], lanes, history, {
      fromDate: '2026-03-01',
      toDate: '2026-03-11',
    })
    // Hard morning = 3.5; gate day adds nothing and is not a rest day,
    // so the balance stays 3.5 instead of dropping to 1.5.
    expect(stats?.morningLoad).toBe(3.5)
    expect(stats?.byLane.gate).toBe(0)
    expect(stats?.totalAssignments).toBe(1)
  })

  it('duplicate placement in one shift counts once, highest points wins', () => {
    const history = [
      shift('d1', '2026-03-10', 'morning', [
        { laneId: 'easy', workerIds: ['a'] },
        { laneId: 'hard', workerIds: ['a'] },
      ]),
    ]
    const [stats] = computeWorkerLaneStats([workerA], lanes, history, {
      fromDate: '2026-03-01',
      toDate: '2026-03-10',
    })
    expect(stats?.morningLoad).toBe(3.5)
    expect(stats?.totalAssignments).toBe(1)
    expect(stats?.hardCount).toBe(1)
    expect(stats?.easyCount).toBe(0)
  })

  it('duplicate saved shifts and future shifts do not double stats', () => {
    const base = shift('s1', '2026-03-10', 'morning', [
      { laneId: 'hard', workerIds: ['a'] },
    ])
    const dup = { ...base, id: 's1-copy' }
    const future = shift('f1', '2999-01-01', 'morning', [
      { laneId: 'hard', workerIds: ['a'] },
    ])
    const [stats] = computeWorkerLaneStats([workerA], lanes, [base, dup, future])
    expect(stats?.totalAssignments).toBe(1)
    expect(stats?.hardCount).toBe(1)
    const trend = monthlyLoadTrend([base, dup, future], lanes)
    expect(trend).toEqual([{ month: '2026-03', load: 3.5 }])
    const weekday = hardLoadByWeekday([base, dup, future], lanes)
    expect(weekday.reduce((sum, r) => sum + r.hard, 0)).toBe(1)
  })

  it('profile load equals tracking total load (sum of families)', () => {
    const history = [
      shift('m', '2026-03-10', 'morning', [
        { laneId: 'hard', workerIds: ['a'] },
      ]),
      shift('n', '2026-03-10', 'night', [
        { laneId: 'easy', workerIds: ['a'] },
      ]),
    ]
    const profile = computeWorkerLoad('a', history, lanes, 14, '2026-03-10')
    const [stats] = computeWorkerLaneStats([workerA], lanes, history, {
      fromDate: '2026-02-25',
      toDate: '2026-03-10',
    })
    expect(profile).toBe(4.5)
    expect(stats?.effectiveLoad).toBe(profile)
  })

  it('early leave with a personal window ending at leave time is not discounted twice', () => {
    const s = shift(
      'e1',
      '2026-03-10',
      'morning',
      [{ laneId: 'hard', workerIds: ['a'] }],
      {
        workerWindows: { a: '0600-1200' },
        workerWindowPresets: [
          { id: '0600-1200', label: '06:00–12:00', start: 360, end: 720, order: 0 },
        ],
        earlyLeaveAt: { a: 720 },
      },
    )
    const [placement] = shiftPlacements(s)
    // 06:00–12:00 of 06:00–15:00 = 6/9, not (6/9) * (6/9).
    expect(placement?.weight).toBeCloseTo(6 / 9)
  })

  it('early leave inside a selector round counts proportionally', () => {
    const s = shift('r1', '2026-03-10', 'morning', [], {
      assignmentMode: 'rounds',
      rounds: [
        {
          startMinutes: 360,
          endMinutes: 480,
          label: '06:00–08:00',
          assignments: [{ laneId: 'hard', workerIds: ['a'] }],
        },
        {
          startMinutes: 480,
          endMinutes: 600,
          label: '08:00–10:00',
          assignments: [{ laneId: 'hard', workerIds: ['a'] }],
        },
      ],
      earlyLeaveAt: { a: 540 },
    })
    const placements = shiftPlacements(s)
    expect(placements[0]?.weight).toBeCloseTo(0.5)
    expect(placements[1]?.weight).toBeCloseTo(0.25)
  })

  it('corrupt minutes never produce NaN load', () => {
    const s = shift('x1', '2026-03-10', 'morning', [], {
      assignmentMode: 'rounds',
      rounds: [
        {
          startMinutes: Number.NaN,
          endMinutes: Number.NaN,
          label: 'bad',
          assignments: [{ laneId: 'hard', workerIds: ['a'] }],
        },
      ],
    })
    const placements = shiftPlacements(s)
    expect(placements[0]?.weight).toBe(0)
    const [stats] = computeWorkerLaneStats([workerA], lanes, [s], {
      fromDate: '2026-03-01',
      toDate: '2026-03-10',
    })
    expect(Number.isFinite(stats?.effectiveLoad)).toBe(true)
    expect(stats?.effectiveLoad).toBe(0)
  })

  it('personal window weight uses the saved seat span when present', () => {
    const s = shift(
      'c1',
      '2026-03-10',
      'morning',
      [{ laneId: 'hard', workerIds: ['a'] }],
      {
        workerWindows: { a: '0600-1430' },
        workerWindowPresets: [
          { id: '0600-1430', label: '06:00–14:30', start: 360, end: 870, order: 0 },
        ],
        seatSpan: { startMinutes: 360, endMinutes: 870 },
      },
    )
    const [placement] = shiftPlacements(s)
    expect(placement?.weight).toBe(1)
  })
})
