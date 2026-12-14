import { describe, expect, it } from 'vitest'
import type { Lane, ShiftSchedule } from '../types'
import { shiftShortageTimeline } from './shiftShortageTimeline'

const models = [
  {
    id: 'afternoon',
    name: 'צהריים',
    startMinutes: 14 * 60 + 30,
    endMinutes: 21 * 60 + 30,
    order: 1,
  },
]

const lanes: Lane[] = [
  {
    id: 'lane-1',
    name: 'נתיב 9-10',
    staffingStandard: 2,
    requiredCertifications: [],
    intensity: 'hard',
  },
  {
    id: 'gate',
    name: 'מנהל שער',
    staffingStandard: 1,
    requiredCertifications: [],
    intensity: 'medium',
  },
]

function shift(partial: Partial<ShiftSchedule>): ShiftSchedule {
  return {
    id: 's1',
    date: '2026-12-14',
    shiftType: 'afternoon',
    presentWorkerIds: [],
    activeLaneIds: ['lane-1'],
    assignments: [],
    createdAt: '',
    updatedAt: '',
    ...partial,
  }
}

describe('shiftShortageTimeline', () => {
  it('records headcount shortage changes when personal hours start and end', () => {
    const timeline = shiftShortageTimeline(
      shift({
        headcountStandard: 3,
        presentWorkerIds: ['morning', 'late'],
        workerWindows: {
          morning: '0600-1830',
          late: '1800-2130',
        },
        assignments: [{ laneId: 'lane-1', workerIds: ['morning', 'late'] }],
      }),
      lanes,
      models,
    )

    expect(timeline.headcount.map((stage) => ({
      from: stage.fromMinutes,
      to: stage.toMinutes,
      deficit: stage.deficit,
      present: stage.present,
    }))).toEqual([
      { from: 870, to: 1080, deficit: 2, present: 1 },
      { from: 1080, to: 1110, deficit: 1, present: 2 },
      { from: 1110, to: 1290, deficit: 2, present: 1 },
    ])
  })

  it('records station shortage changes as lane coverage changes', () => {
    const timeline = shiftShortageTimeline(
      shift({
        presentWorkerIds: ['a', 'b'],
        assignments: [{ laneId: 'lane-1', workerIds: ['a', 'b'] }],
        staffingOverrides: { 'lane-1': 2 },
        seatSpan: { startMinutes: 870, endMinutes: 1290 },
        seatSegments: [
          { workerId: 'a', laneId: 'lane-1', fromMinutes: 870, toMinutes: 1290 },
          { workerId: 'b', laneId: 'lane-1', fromMinutes: 1110, toMinutes: 1290 },
        ],
      }),
      lanes,
      models,
    )

    expect(timeline.headcount).toEqual([])
    expect(
      timeline.stations.map((stage) => ({
        from: stage.fromMinutes,
        to: stage.toMinutes,
        deficit: stage.deficit,
        present: stage.present,
      })),
    ).toEqual([
      { from: 870, to: 1110, deficit: 1, present: 1 },
      { from: 1110, to: 1290, deficit: 0, present: 2 },
    ])
  })
})
