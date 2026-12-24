import { describe, expect, it } from 'vitest'
import type { ShiftSchedule, Worker } from '../types'
import { INSPECTOR_SHIFT_TYPES } from './inspectorShifts'
import {
  assignedWorkerIds,
  filterDayCards,
  groupHistoryDays,
  historyDayLabel,
  monthKey,
  presentAssignedHealth,
  shiftCountsLabel,
  shiftMatchesSearch,
} from './historyList'

function worker(id: string, fullName: string): Worker {
  return {
    id,
    fullName,
    phone: '',
    certifications: [],
    status: 'active',
    isInspector: true,
    isManager: false,
  }
}

function shift(
  id: string,
  date: string,
  shiftType: ShiftSchedule['shiftType'],
  opts: {
    present?: string[]
    assignments?: { laneId: string; workerIds: string[] }[]
    activeLaneIds?: string[]
    audience?: ShiftSchedule['audience']
  } = {},
): ShiftSchedule {
  const assignments = opts.assignments ?? []
  return {
    id,
    date,
    shiftType,
    activeLaneIds: opts.activeLaneIds ?? assignments.map((a) => a.laneId),
    presentWorkerIds: opts.present ?? [],
    ...(opts.audience ? { audience: opts.audience } : {}),
    assignments,
    createdAt: '',
    updatedAt: id,
  }
}

describe('groupHistoryDays', () => {
  it('fills missing slots as null and sorts newest first', () => {
    const history = [
      shift('a', '2026-09-20', 'morning', {
        assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
      }),
      shift('b', '2026-09-20', 'night', {
        assignments: [{ laneId: 'l1', workerIds: ['w2'] }],
      }),
      shift('c', '2026-09-19', 'afternoonA', {
        assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
      }),
    ]
    const days = groupHistoryDays(history)
    expect(days.map((d) => d.date)).toEqual(['2026-09-20', '2026-09-19'])
    expect(days[0]!.slots.map((s) => s.shiftType)).toEqual([
      'morning',
      'afternoonA',
      'afternoonB',
      'night',
    ])
    expect(days[0]!.slots[0]!.shift?.id).toBe('a')
    expect(days[0]!.slots[1]!.shift).toBeNull()
    expect(days[0]!.slots[3]!.shift?.id).toBe('b')
  })

  it('keeps inspector days to morning, afternoon, and night', () => {
    const history = [
      shift('m', '2026-09-28', 'morning'),
      shift('a', '2026-09-28', 'afternoon'),
      shift('n', '2026-09-28', 'night'),
    ]
    const days = groupHistoryDays(history, { slotOrder: [...INSPECTOR_SHIFT_TYPES] })
    expect(days[0]!.slots.map((s) => s.shiftType)).toEqual([
      'morning',
      'afternoon',
      'night',
    ])
    expect(days[0]!.slots[1]!.shift?.id).toBe('a')
  })

  it('still shows a saved shift whose type is not in the current models', () => {
    const history = [
      shift('m', '2026-09-28', 'morning'),
      shift('x', '2026-09-28', 'afternoonA'),
    ]
    const days = groupHistoryDays(history, { slotOrder: [...INSPECTOR_SHIFT_TYPES] })
    expect(days[0]!.slots.map((s) => s.shiftType)).toEqual([
      'morning',
      'afternoon',
      'night',
      'afternoonA',
    ])
    expect(days[0]!.slots[3]!.shift?.id).toBe('x')
  })
})

describe('presentAssignedHealth', () => {
  it('ok when all present are assigned', () => {
    const s = shift('x', '2026-09-20', 'morning', {
      present: ['w1', 'w2'],
      assignments: [
        { laneId: 'l1', workerIds: ['w1'] },
        { laneId: 'l2', workerIds: ['w2'] },
      ],
    })
    expect(presentAssignedHealth(s)).toEqual({ kind: 'ok' })
  })

  it('reports unassigned present workers', () => {
    const s = shift('x', '2026-09-20', 'morning', {
      present: ['w1', 'w2', 'w3'],
      assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
    })
    const h = presentAssignedHealth(s)
    expect(h.kind).toBe('unassigned')
    if (h.kind === 'unassigned') {
      expect(h.count).toBe(2)
      expect(h.workerIds).toEqual(['w2', 'w3'])
    }
  })
})

describe('historyDayLabel / monthKey', () => {
  it('labels today and yesterday', () => {
    const now = new Date(2026, 8, 20)
    expect(historyDayLabel('2026-09-20', now).relative).toBe('היום')
    expect(historyDayLabel('2026-09-19', now).relative).toBe('אתמול')
    expect(historyDayLabel('2026-09-18', now).relative).toBeNull()
    expect(historyDayLabel('2026-09-20', now).dateText).toBe('20.9')
    expect(monthKey('2026-09-20')).toBe('2026-09')
  })
})

describe('search / filter / counts', () => {
  const workers = new Map([
    ['w1', worker('w1', 'עובד א')],
    ['w2', worker('w2', 'עובד ב')],
  ])

  it('matches inspector names', () => {
    const s = shift('x', '2026-09-20', 'morning', {
      present: ['w1'],
      assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
    })
    expect(shiftMatchesSearch(s, 'עובד א', workers)).toBe(true)
    expect(shiftMatchesSearch(s, 'עובד ב', workers)).toBe(false)
  })

  it('filters day cards by shift type', () => {
    const days = groupHistoryDays([
      shift('a', '2026-09-20', 'morning', {
        assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
      }),
      shift('b', '2026-09-20', 'night', {
        assignments: [{ laneId: 'l1', workerIds: ['w2'] }],
      }),
      shift('c', '2026-09-19', 'morning', {
        assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
      }),
    ])
    const filtered = filterDayCards(days, {
      search: '',
      shiftTypes: new Set(['night']),
      workersById: workers,
    })
    expect(filtered.map((d) => d.date)).toEqual(['2026-09-20'])
    expect(filtered[0]!.slots.some((s) => s.shiftType === 'night' && s.shift)).toBe(
      true,
    )
  })

  it('pluralizes counts without 1 נתיבים', () => {
    const s = shift('x', '2026-09-20', 'morning', {
      present: ['w1'],
      activeLaneIds: ['l1'],
      assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
    })
    expect(shiftCountsLabel(s)).toContain('נתיב אחד')
    expect(shiftCountsLabel(s)).not.toContain('1 נתיבים')
  })

  it('includes shift headcount and shortage when set', () => {
    const s: ShiftSchedule = {
      ...shift('x', '2026-09-20', 'morning', {
        present: ['w1', 'w2'],
        activeLaneIds: ['l1'],
        assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
      }),
      headcountStandard: 5,
    }
    const label = shiftCountsLabel(s)
    expect(label).toContain('תקן 5')
    expect(label).toContain('חסרים 3')
  })

  it('separates selector-round and shift counts with one separator each', () => {
    const s = shift('x', '2026-09-20', 'morning', {
      audience: 'selector',
      activeLaneIds: ['l1'],
      assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
    })
    const label = shiftCountsLabel(s)
    expect(label).toContain('סלקטורים · סבבים · נתיב אחד')
    expect(label).not.toContain('· ·')
  })
})

describe('assignedWorkerIds', () => {
  it('dedupes', () => {
    const s = shift('x', '2026-09-20', 'morning', {
      assignments: [
        { laneId: 'l1', workerIds: ['w1', 'w1'] },
        { laneId: 'l2', workerIds: ['w1', 'w2'] },
      ],
    })
    expect(assignedWorkerIds(s).sort()).toEqual(['w1', 'w2'])
  })
})
