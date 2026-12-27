import { describe, expect, it } from 'vitest'
import type { Lane, ShiftSchedule, Worker, WorkerWindowPreset } from '../types'
import { roundCutsForWindows } from './shiftCatalog'

// Test fixture: standard worker window presets
const testWindowPresets: WorkerWindowPreset[] = [
  { id: '0445-1500', label: 'בוקר מוקדם', name: 'בוקר מוקדם', start: 4 * 60 + 45, end: 15 * 60, order: 0 },
  { id: '0600-1500', label: 'בוקר', name: 'בוקר', start: 6 * 60, end: 15 * 60, order: 1 },
  { id: '0600-1730', label: 'בוקר-צהריים ארוך', name: 'בוקר-צהריים ארוך', start: 6 * 60, end: 17 * 60 + 30, order: 2 },
  { id: '0600-1830', label: 'משמרת ארוכה', name: 'משמרת ארוכה', start: 6 * 60, end: 18 * 60 + 30, order: 3 },
  { id: '1430-2130', label: 'צהריים', name: 'צהריים', start: 14 * 60 + 30, end: 21 * 60 + 30, order: 4 },
]
import {
  applyLaneActivityHours,
  assignSelectorRounds,
  assignSelectorRoundsWithProgress,
  buildRoundWindows,
  rebuildRoundsPreservingPlacements,
  selectorLanes,
  setSelectorCell,
} from './selectorRounds'
import { DEFAULT_PROGRESS_SEARCH_STARTS } from '../algorithm'
import { windowCoversRound } from './shiftCatalog'

function lane(id: string, name: string, certs: string[] = []): Lane {
  return {
    id,
    name,
    staffingStandard: 1,
    requiredCertifications: certs,
    intensity: 'medium',
  }
}

function worker(id: string, fullName: string, certs: string[] = []): Worker {
  return {
    id,
    fullName,
    phone: '',
    certifications: certs,
    status: 'active',
    isInspector: true,
    isManager: false,
  }
}

describe('selectorLanes', () => {
  it('returns active lanes in catalog order', () => {
    const lanes = [lane('b', 'נתיב ב'), lane('a', 'נתיב א')]
    expect(selectorLanes(lanes, ['a', 'b']).map((item) => item.id)).toEqual([
      'b',
      'a',
    ])
  })

  it('excludes lanes disabled for rounds', () => {
    const lanes = [
      lane('a', 'נתיב א'),
      { ...lane('b', 'נתיב ב'), roundsDisabled: true },
    ]
    expect(selectorLanes(lanes, ['a', 'b']).map((item) => item.id)).toEqual(['a'])
  })
})

describe('buildRoundWindows', () => {
  it('starts each shift on the window start and steps two hours', () => {
    expect(buildRoundWindows('morning').map((w) => w.label)).toEqual([
      '06:00–08:00',
      '08:00–10:00',
      '10:00–12:00',
      '12:00–14:00',
      '14:00–15:00',
    ])
    expect(buildRoundWindows('afternoonA').map((w) => w.label)).toEqual([
      '14:30–16:30',
      '16:30–18:30',
    ])
    expect(buildRoundWindows('night').map((w) => w.label)).toEqual([
      '21:00–23:00',
      '23:00–01:00',
      '01:00–03:00',
      '03:00–05:00',
      '05:00–06:30',
    ])
  })

  it('follows exact custom boundaries when provided', () => {
    expect(
      buildRoundWindows(
        'morning',
        [],
        [],
        { start: 6 * 60, end: 15 * 60 },
        120,
        [6 * 60, 9 * 60, 12 * 60, 15 * 60],
      ).map((w) => w.label),
    ).toEqual(['06:00–09:00', '09:00–12:00', '12:00–15:00'])
  })
})

describe('rebuildRoundsPreservingPlacements', () => {
  it('rebuilds windows and copies overlapping lane placements', () => {
    const lanes = [lane('a', 'נתיב 1'), lane('b', 'נתיב 2')]
    const existing = [
      {
        startMinutes: 6 * 60,
        endMinutes: 8 * 60,
        label: '06:00–08:00',
        assignments: [
          { laneId: 'a', workerIds: ['w1'] },
          { laneId: 'b', workerIds: ['w2'] },
        ],
      },
      {
        startMinutes: 8 * 60,
        endMinutes: 10 * 60,
        label: '08:00–10:00',
        assignments: [
          { laneId: 'a', workerIds: ['w2'] },
          { laneId: 'b', workerIds: ['w1'] },
        ],
      },
    ]
    const { rounds, changed } = rebuildRoundsPreservingPlacements({
      existing,
      shiftType: 'morning',
      lanes,
      activeLaneIds: ['a', 'b'],
      bounds: { start: 6 * 60, end: 15 * 60 },
      roundMinutes: 120,
      customBoundaries: [6 * 60, 9 * 60, 12 * 60, 15 * 60],
    })
    expect(changed).toBe(true)
    expect(rounds.map((r) => r.label)).toEqual([
      '06:00–09:00',
      '09:00–12:00',
      '12:00–15:00',
    ])
    expect(rounds[0]?.assignments.find((a) => a.laneId === 'a')?.workerIds).toEqual([
      'w1',
    ])
  })

  it('can rebuild empty structure without copying placements', () => {
    const lanes = [lane('a', 'נתיב 1')]
    const existing = [
      {
        startMinutes: 6 * 60,
        endMinutes: 8 * 60,
        label: '06:00–08:00',
        assignments: [{ laneId: 'a', workerIds: ['w1'] }],
      },
    ]
    const { rounds } = rebuildRoundsPreservingPlacements({
      existing,
      shiftType: 'morning',
      lanes,
      activeLaneIds: ['a'],
      bounds: { start: 6 * 60, end: 15 * 60 },
      customBoundaries: [6 * 60, 9 * 60, 15 * 60],
      preservePlacements: false,
    })
    expect(rounds[0]?.assignments.find((a) => a.laneId === 'a')?.workerIds).toEqual([
      '',
    ])
  })
})

describe('assignSelectorRounds', () => {
  const lanes = [lane('a', 'נתיב 1'), lane('b', 'נתיב 2')]
  const workers = [worker('w1', 'אביב'), worker('w2', 'בני')]

  it('rotates selectors onto a different route each round', () => {
    const { rounds } = assignSelectorRounds({
      shiftType: 'morning',
      lanes,
      activeLaneIds: ['a', 'b'],
      workers,
    })
    const row = (i: number) =>
      rounds[i]!.assignments.map((a) => a.workerIds[0])
    const first = row(0)
    const second = row(1)
    expect(new Set(first).size).toBe(2)
    expect(second).not.toEqual(first)
    expect(rounds[0]!.assignments[0]!.workerIds[0]).not.toBe(
      rounds[1]!.assignments[0]!.workerIds[0],
    )
  })

  it('keeps a selector off a lane they are not certified for', () => {
    const certified = [
      lane('a', 'נתיב 1', ['מכס']),
      lane('b', 'נתיב 2'),
    ]
    const people = [
      worker('w1', 'אביב', ['מכס']),
      worker('w2', 'בני'),
    ]
    const { rounds } = assignSelectorRounds({
      shiftType: 'morning',
      lanes: certified,
      activeLaneIds: ['a', 'b'],
      workers: people,
    })
    rounds.forEach((round, index) => {
      const customs = round.assignments.find((a) => a.laneId === 'a')
      const previous = rounds[index - 1]?.assignments.find((a) => a.laneId === 'a')
      if (previous?.workerIds[0] === 'w1') {
        expect(customs?.workerIds[0] ?? '').not.toBe('w1')
      } else {
        expect(customs?.workerIds[0]).toBe('w1')
      }
      expect(customs?.workerIds ?? []).not.toContain('w2')
    })
  })

  it('opens the next shift off the person who sat the lane last, including a later round', () => {
    const history: ShiftSchedule[] = [
      {
        id: 'h',
        date: '2026-03-15',
        shiftType: 'morning',
        activeLaneIds: ['a', 'b'],
        presentWorkerIds: ['w1', 'w2'],
        assignments: [],
        rounds: [
          {
            startMinutes: 360,
            endMinutes: 480,
            label: '06:00–08:00',
            assignments: [
              { laneId: 'a', workerIds: ['w2'] },
              { laneId: 'b', workerIds: ['w1'] },
            ],
          },
          {
            startMinutes: 480,
            endMinutes: 600,
            label: '08:00–10:00',
            assignments: [
              { laneId: 'a', workerIds: ['w1'] },
              { laneId: 'b', workerIds: ['w2'] },
            ],
          },
        ],
        createdAt: '2026-03-15T00:00:00.000Z',
        updatedAt: '2026-03-15T00:00:00.000Z',
      },
    ]
    const { rounds, explanations, warnings } = assignSelectorRounds({
      shiftType: 'morning',
      lanes,
      activeLaneIds: ['a', 'b'],
      workers,
      history,
      date: '2026-03-16',
    })
    const firstA = rounds[0]!.assignments.find((row) => row.laneId === 'a')
    const secondA = rounds[1]!.assignments.find((row) => row.laneId === 'a')
    expect(firstA?.workerIds[0]).not.toBe('w1')
    expect(firstA?.workerIds[0]).not.toBe(secondA?.workerIds[0])
    expect(
      explanations.some((item) =>
        item.reasons.some(
          (reason) => reason.includes('אביב') && reason.includes('האחרון מבין הנוכחים בנתיב'),
        ),
      ),
    ).toBe(true)
    expect(warnings.some((warning) => warning.includes('נבדקו'))).toBe(true)
  })
})

describe('setSelectorCell', () => {
  it('moves a selector within the same round instead of duplicating them', () => {
    const { rounds } = assignSelectorRounds({
      shiftType: 'afternoon',
      lanes: [lane('a', 'נתיב 1'), lane('b', 'נתיב 2')],
      activeLaneIds: ['a', 'b'],
      workers: [worker('w1', 'אביב'), worker('w2', 'בני')],
    })
    const onA = rounds[0]!.assignments[0]!.workerIds[0]!
    const next = setSelectorCell(rounds, 0, 'b', 0, onA)
    const ids = next[0]!.assignments.flatMap((a) => a.workerIds.filter(Boolean))
    expect(ids.filter((id) => id === onA)).toHaveLength(1)
    expect(next[0]!.assignments[1]!.workerIds[0]).toBe(onA)
  })
})

describe('early 04:45 arrival', () => {
  it('opens the morning board at 04:45 and keeps later staff out of that round', () => {
    const { rounds } = assignSelectorRounds({
      shiftType: 'morning',
      lanes: [lane('a', 'נתיב 1'), lane('b', 'נתיב 2')],
      activeLaneIds: ['a', 'b'],
      workers: [worker('early', 'מוקדם'), worker('day', 'בוקר')],
      workerWindows: { early: '0445-1500' },
      workerWindowPresets: testWindowPresets,
      nightPartners: [worker('night', 'לילה')],
    })
    expect(rounds[0]!.label).toBe('04:45–06:00')
    const first = rounds[0]!.assignments.flatMap((row) =>
      row.workerIds.filter(Boolean),
    )
    expect(first).toContain('early')
    expect(first).not.toContain('day')
    expect(first).toContain('night')
    const afterSix = rounds.find((round) => round.label.startsWith('06:00'))!
    expect(afterSix.assignments[0]!.workerIds).not.toContain('night')
  })
})

describe('personal windows', () => {
  it('stops a 17:30 window before the end of afternoon A', () => {
    const cuts = roundCutsForWindows('afternoonA', ['0600-1730', '0600-1830'], testWindowPresets)
    const labels = buildRoundWindows('afternoonA', cuts).map((w) => w.label)
    expect(labels).toEqual(['14:30–16:30', '16:30–17:30', '17:30–18:30'])
    const { rounds } = assignSelectorRounds({
      shiftType: 'afternoonA',
      lanes: [lane('a', 'נתיב 1')],
      activeLaneIds: ['a'],
      workers: [worker('early', 'מוקדם'), worker('late', 'מאוחר')],
      workerWindows: { early: '0600-1730', late: '0600-1830' },
      workerWindowPresets: testWindowPresets,
    })
    const last = rounds[rounds.length - 1]!
    expect(last.label).toBe('17:30–18:30')
    expect(last.assignments[0]!.workerIds).toEqual(['late'])
  })

  it('clears an open draft outside lane activity hours', () => {
    const applied = applyLaneActivityHours(
      [
        {
          startMinutes: 6 * 60,
          endMinutes: 8 * 60,
          label: '06:00–08:00',
          assignments: [{ laneId: 'a', workerIds: ['w1'] }],
        },
        {
          startMinutes: 8 * 60,
          endMinutes: 10 * 60,
          label: '08:00–10:00',
          assignments: [{ laneId: 'a', workerIds: ['w1'] }],
        },
      ],
      [
        {
          ...lane('a', 'נתיב'),
          activeHours: [
            { start: 6 * 60, end: 8 * 60 },
            { start: 10 * 60, end: 12 * 60 },
          ],
        },
      ],
      ['נותרו 1 מקומות ריקים בסבבים — אין מספיק סלקטורים מוסמכים לכל הנתיבים'],
    )
    expect(applied.changed).toBe(true)
    expect(applied.rounds[0]!.assignments[0]!.workerIds).toEqual(['w1'])
    expect(applied.rounds[1]!.assignments[0]!.workerIds).toEqual([])
    expect(applied.warnings.some((warning) => warning.startsWith('נותרו'))).toBe(
      false,
    )
  })

  it('clears a disabled lane from open rounds without counting empty seats', () => {
    const applied = applyLaneActivityHours(
      [{
        startMinutes: 6 * 60,
        endMinutes: 8 * 60,
        label: '06:00–08:00',
        assignments: [{ laneId: 'a', workerIds: ['w1'] }],
      }],
      [{ ...lane('a', 'נתיב'), roundsDisabled: true }],
      [],
    )
    expect(applied.changed).toBe(true)
    expect(applied.rounds[0]?.assignments[0]?.workerIds).toEqual([])
    expect(applied.warnings).toEqual([])
  })
})

describe('hard assignment rules', () => {
  it('does not put a selector on the same lane for two consecutive rounds', () => {
    const { rounds, warnings } = assignSelectorRounds({
      shiftType: 'morning',
      lanes: [lane('a', 'נתיב 1')],
      activeLaneIds: ['a'],
      workers: [worker('w1', 'אביב')],
    })
    expect(rounds[0]!.assignments[0]!.workerIds[0]).toBe('w1')
    expect(rounds[1]!.assignments[0]!.workerIds[0]).toBe('')
    expect(warnings.some((warning) => warning.includes('רצף'))).toBe(true)
  })

  it('refuses a manual repeat of the same lane', () => {
    const { rounds } = assignSelectorRounds({
      shiftType: 'morning',
      lanes: [lane('a', 'נתיב 1'), lane('b', 'נתיב 2')],
      activeLaneIds: ['a', 'b'],
      workers: [worker('w1', 'אביב'), worker('w2', 'בני')],
    })
    const firstLane = rounds[0]!.assignments.find((row) =>
      row.workerIds.includes('w1'),
    )!.laneId
    const next = setSelectorCell(rounds, 1, firstLane, 0, 'w1')
    expect(next).toBe(rounds)
  })

  it('staggers half the selectors onto rounds that start 30 minutes later', () => {
    const workers = [
      worker('w1', 'אביב'),
      worker('w2', 'בני'),
      worker('w3', 'גל'),
      worker('w4', 'דנה'),
    ]
    const { rounds } = assignSelectorRounds({
      shiftType: 'morning',
      lanes: [lane('a', 'נתיב 1'), lane('b', 'נתיב 2')],
      activeLaneIds: ['a', 'b'],
      workers,
      stagger: true,
    })
    const half = rounds.filter((round) => round.cohort === 'half')
    const hour = rounds.filter((round) => round.cohort === 'hour')
    expect(half.length).toBeGreaterThan(0)
    expect(half[0]!.startMinutes).toBe(hour[0]!.startMinutes + 30)
    const placed = (cohort: 'hour' | 'half') =>
      new Set(
        rounds
          .filter((round) => round.cohort === cohort)
          .flatMap((round) => round.assignments.flatMap((row) => row.workerIds))
          .filter(Boolean),
      )
    const onHour = placed('hour')
    const onHalf = placed('half')
    expect([...onHour].some((id) => onHalf.has(id))).toBe(false)
  })

  it('keeps a late arrival mark from covering the opening round', () => {
    expect(
      windowCoversRound('0600-1500', 'morning', 6 * 60, 8 * 60, {
        lateMinutes: 30,
      }),
    ).toBe(false)
    expect(
      windowCoversRound('0600-1500', 'morning', 8 * 60, 10 * 60, {
        lateMinutes: 30,
      }),
    ).toBe(true)
  })
})

describe('assignSelectorRoundsWithProgress', () => {
  it('runs the same default start budget as single-mode assign', async () => {
    expect(DEFAULT_PROGRESS_SEARCH_STARTS).toBe(1000)
    const ticks: number[] = []
    const result = await assignSelectorRoundsWithProgress(
      {
        shiftType: 'morning',
        lanes: [lane('a', 'נתיב 1'), lane('b', 'נתיב 2')],
        activeLaneIds: ['a', 'b'],
        workers: [worker('w1', 'אביב'), worker('w2', 'בני'), worker('w3', 'גל')],
      },
      {
        searchStarts: 12,
        yieldToUi: async () => {},
        onProgress: (p) => ticks.push(p.startsDone),
      },
    )
    expect(result.searchStats?.starts).toBe(12)
    expect(result.searchStats?.evaluations).toBe(12)
    expect(ticks[ticks.length - 1]).toBe(12)
    expect(result.warnings.some((w) => w.includes('12'))).toBe(true)
    expect(result.rounds.length).toBeGreaterThan(0)
  })
})
