import { describe, expect, it } from 'vitest'
import { computeBoardScore, type BoardScoreInput } from './boardScore'
import type { Lane, ShiftSchedule, Worker } from '../types'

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
  }
}

const lanes = [
  lane('hard', 'נתיב קשה', {
    intensity: 'hard',
    requiredCertifications: ['forklift'],
  }),
  lane('med', 'נתיב בינוני', { intensity: 'medium' }),
  lane('easy', 'נתיב קל', { intensity: 'easy' }),
  lane('easy2', 'נתיב קל 2', { intensity: 'easy' }),
]

const workers = [
  worker('a', 'אבי', ['forklift']),
  worker('b', 'בני'),
  worker('c', 'גדי'),
  worker('d', 'דנה'),
]

function input(
  assignments: BoardScoreInput['assignments'],
  history: ShiftSchedule[] = [],
): BoardScoreInput {
  return {
    assignments,
    lanes,
    workers,
    history,
    date: '2026-03-10',
    shiftType: 'morning',
  }
}

const fullBoard = [
  { laneId: 'hard', workerIds: ['a'] },
  { laneId: 'med', workerIds: ['b'] },
  { laneId: 'easy', workerIds: ['c'] },
  { laneId: 'easy2', workerIds: ['d'] },
]

describe('computeBoardScore — live board score', () => {
  it('full legal board scores high with components and no violations', () => {
    const result = computeBoardScore(input(fullBoard))
    expect(result.legal).toBe(true)
    expect(result.score).toBeGreaterThanOrEqual(80)
    expect(result.score).toBeLessThanOrEqual(100)
    expect(result.understaffedSlots).toBe(0)
    expect(result.components.length).toBeGreaterThan(5)
    expect(
      result.components.find((c) => c.key === 'staffing')?.value,
    ).toBe(100)
    expect(
      result.components.find((c) => c.key === 'qualification')?.value,
    ).toBe(100)
  })

  it('missing תקן lowers the score and explains why', () => {
    const full = computeBoardScore(input(fullBoard))
    const holey = computeBoardScore(
      input(fullBoard.map((row) =>
        row.laneId === 'easy2' ? { ...row, workerIds: [] } : row,
      )),
    )
    expect(holey.score).toBeLessThan(full.score)
    expect(holey.understaffedSlots).toBe(1)
    expect(holey.reasons.join(' ')).toContain('לפי תקן')
  })

  it('unqualified worker drops the score more than a missing slot', () => {
    const holey = computeBoardScore(
      input(fullBoard.map((row) =>
        row.laneId === 'easy2' ? { ...row, workerIds: [] } : row,
      )),
    )
    const unqualified = computeBoardScore(
      input([
        { laneId: 'hard', workerIds: ['b'] }, // בני has no forklift cert
        { laneId: 'med', workerIds: ['a'] },
        { laneId: 'easy', workerIds: ['c'] },
        { laneId: 'easy2', workerIds: ['d'] },
      ]),
    )
    expect(unqualified.legal).toBe(false)
    expect(unqualified.score).toBeLessThan(holey.score)
    expect(Number.isFinite(unqualified.score)).toBe(true)
    expect(unqualified.mainReason).toContain('ללא הסמכה')
  })

  it('manual change moves the score (short return vs fresh worker)', () => {
    const history: ShiftSchedule[] = [
      {
        id: 'h1',
        date: '2026-03-09',
        shiftType: 'morning',
        activeLaneIds: lanes.map((l) => l.id),
        presentWorkerIds: workers.map((w) => w.id),
        assignments: [
          { laneId: 'hard', workerIds: ['a'] },
          { laneId: 'med', workerIds: ['b'] },
          { laneId: 'easy', workerIds: ['c'] },
          { laneId: 'easy2', workerIds: ['d'] },
        ],
        createdAt: '2026-03-09T00:00:00.000Z',
        updatedAt: '2026-03-09T00:00:00.000Z',
      },
    ]
    const repeated = computeBoardScore(input(fullBoard, history))
    const rotated = computeBoardScore(
      input(
        [
          { laneId: 'hard', workerIds: ['a'] },
          { laneId: 'med', workerIds: ['c'] },
          { laneId: 'easy', workerIds: ['d'] },
          { laneId: 'easy2', workerIds: ['b'] },
        ],
        history,
      ),
    )
    expect(rotated.score).not.toBe(repeated.score)
    expect(rotated.score).toBeGreaterThan(repeated.score)
  })

  it('מנהל שער lane never feeds rotation or short-return reasons', () => {
    const gateLane = lane('gate', 'מנהל שער', { intensity: 'medium' })
    const mgr = worker('mgr', 'מנהל')
    const history: ShiftSchedule[] = [
      {
        id: 'h1',
        date: '2026-03-09',
        shiftType: 'morning',
        activeLaneIds: ['gate', ...lanes.map((l) => l.id)],
        presentWorkerIds: ['mgr', ...workers.map((w) => w.id)],
        gateManagerWorkerId: 'mgr',
        assignments: [
          { laneId: 'gate', workerIds: ['mgr'] },
          { laneId: 'hard', workerIds: ['a'] },
          { laneId: 'med', workerIds: ['c'] },
          { laneId: 'easy', workerIds: ['d'] },
          { laneId: 'easy2', workerIds: ['b'] },
        ],
        createdAt: '2026-03-09T00:00:00.000Z',
        updatedAt: '2026-03-09T00:00:00.000Z',
      },
    ]
    const withGate = computeBoardScore({
      assignments: [
        { laneId: 'gate', workerIds: ['mgr'] },
        ...fullBoard,
      ],
      lanes: [gateLane, ...lanes],
      workers: [mgr, ...workers],
      history,
      date: '2026-03-10',
      shiftType: 'morning',
    })
    const withoutGate = computeBoardScore(input(fullBoard, history))
    expect(withGate.requiredSlots).toBe(withoutGate.requiredSlots)
    expect(withGate.score).toBe(withoutGate.score)
    expect(withGate.reasons.join(' ')).not.toContain('מנהל שער')
  })

  it('empty board does not crash and scores 0', () => {
    const result = computeBoardScore(input([]))
    expect(result.score).toBe(0)
    expect(Number.isFinite(result.score)).toBe(true)
    expect(result.mainReason).toContain('אין עדיין שיבוצים')
  })

  it('duplicate seating is illegal but finite', () => {
    const result = computeBoardScore(
      input([
        { laneId: 'hard', workerIds: ['a'] },
        { laneId: 'med', workerIds: ['a'] },
        { laneId: 'easy', workerIds: ['c'] },
        { laneId: 'easy2', workerIds: ['d'] },
      ]),
    )
    expect(result.legal).toBe(false)
    expect(Number.isFinite(result.score)).toBe(true)
    expect(result.reasons.join(' ')).toContain('יותר מנתיב אחד')
  })
})
