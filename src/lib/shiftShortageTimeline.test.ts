import { describe, expect, it } from 'vitest'
import type { ShiftSchedule } from '../types'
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
      models,
    )

    expect(timeline.map((stage) => ({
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

  it('omits headcount stages when the shift has no headcount standard', () => {
    expect(
      shiftShortageTimeline(
        shift({
          presentWorkerIds: ['a', 'b'],
          assignments: [{ laneId: 'lane-1', workerIds: ['a', 'b'] }],
        }),
        models,
      ),
    ).toEqual([])
  })
})
