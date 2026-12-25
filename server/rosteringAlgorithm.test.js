import { describe, expect, it } from 'vitest'
import { generateRoster } from './rosteringAlgorithm.js'

describe('generateRoster', () => {
  const workers = [
    { id: 'w1', fullName: 'א', status: 'active', certifications: [] },
    { id: 'w2', fullName: 'ב', status: 'active', certifications: [] },
    { id: 'w3', fullName: 'ג', status: 'active', certifications: [] },
  ]
  const shiftModels = [
    { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 },
    { id: 'afternoon', name: 'צהריים', startMinutes: 870, endMinutes: 1290, order: 1 },
  ]

  it('fills required coverage', () => {
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-08',
      workers,
      shiftModels,
      coverageRules: [
        { weekday: 1, shiftModelId: 'morning', requiredCount: 2 },
        { weekday: 1, shiftModelId: 'afternoon', requiredCount: 1 },
        { weekday: 2, shiftModelId: 'morning', requiredCount: 1 },
      ],
      availability: [],
      lockedAssignments: [],
    })
    expect(result.report.filled).toBeGreaterThan(0)
    expect(result.assignments.length).toBe(result.report.filled)
    // one worker cannot appear twice on the same day
    const byDay = new Map()
    for (const row of result.assignments) {
      const key = `${row.date}:${row.workerId}`
      expect(byDay.has(key)).toBe(false)
      byDay.set(key, true)
    }
  })

  it('supports multi-weekday and date-range coverage', () => {
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-10',
      workers,
      shiftModels,
      coverageRules: [
        {
          weekdays: [1, 2, 3],
          shiftModelId: 'morning',
          requiredCount: 1,
        },
        {
          dateFrom: '2026-12-09',
          dateTo: '2026-12-10',
          shiftModelId: 'afternoon',
          requiredCount: 1,
        },
      ],
      availability: [],
      lockedAssignments: [],
      params: { minRestHours: 0, maxShiftsPerWeek: 7 },
    })
    // 3 morning days (Mon–Wed) + 2 afternoon days in range
    expect(result.report.required).toBe(5)
    const mornings = result.assignments.filter((a) => a.shiftModelId === 'morning')
    const afternoons = result.assignments.filter(
      (a) => a.shiftModelId === 'afternoon',
    )
    expect(mornings.length).toBe(3)
    expect(afternoons.length).toBe(2)
    expect(
      afternoons.every((a) => a.date >= '2026-12-09' && a.date <= '2026-12-10'),
    ).toBe(true)
    expect(
      mornings.every((a) => ['2026-12-07', '2026-12-08', '2026-12-09'].includes(a.date)),
    ).toBe(true)
  })

  it('skips manager-only staff on regular slots and keeps dual-role workers', () => {
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-07',
      workers: [
        { id: 'mgr', fullName: 'מנהל בלבד', status: 'active', isManager: true, isInspector: false },
        { id: 'both', fullName: 'מנהל ועובד', status: 'active', isManager: true, isInspector: true },
        { id: 'w', fullName: 'עובד', status: 'active', isInspector: true },
      ],
      shiftModels,
      coverageRules: [
        { weekday: 1, shiftModelId: 'morning', requiredCount: 5 },
      ],
      availability: [],
      lockedAssignments: [],
      params: { minRestHours: 0, maxShiftsPerWeek: 7 },
    })
    const ids = new Set(result.assignments.map((a) => a.workerId))
    expect(ids.has('mgr')).toBe(false)
    expect(ids.has('both')).toBe(true)
    expect(ids.has('w')).toBe(true)
  })

  it('honors per-role minimum counts inside a shift', () => {
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-07',
      workers: [
        {
          id: 'c1',
          fullName: 'מוסמך1',
          status: 'active',
          isInspector: true,
          certifications: ['מלגזה'],
        },
        {
          id: 'c2',
          fullName: 'מוסמך2',
          status: 'active',
          isInspector: true,
          certifications: ['מלגזה'],
        },
        {
          id: 'plain',
          fullName: 'רגיל',
          status: 'active',
          isInspector: true,
          certifications: [],
        },
      ],
      shiftModels,
      coverageRules: [
        {
          weekday: 1,
          shiftModelId: 'morning',
          requiredCount: 2,
          requiredRoles: [{ name: 'מלגזה', minCount: 2 }],
        },
      ],
      availability: [],
      lockedAssignments: [],
      params: { minRestHours: 0, maxShiftsPerWeek: 7 },
    })
    const morning = result.assignments.filter((a) => a.shiftModelId === 'morning')
    expect(morning.length).toBe(2)
    expect(morning.every((a) => a.certifications?.includes('מלגזה'))).toBe(true)
    expect(result.report.warnings.some((w) => w.type === 'role_unfilled')).toBe(
      false,
    )
  })

  it('fills manager-role coverage with manager-only staff', () => {
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-07',
      workers: [
        { id: 'mgr', fullName: 'מנהל בלבד', status: 'active', isManager: true, isInspector: false },
        { id: 'w', fullName: 'עובד', status: 'active', isInspector: true },
      ],
      shiftModels,
      coverageRules: [
        {
          weekday: 1,
          shiftModelId: 'morning',
          requiredCount: 1,
          requiredRoleIds: ['מנהל'],
        },
      ],
      availability: [],
      lockedAssignments: [],
      params: { minRestHours: 0, maxShiftsPerWeek: 7 },
    })
    expect(result.report.filled).toBe(1)
    expect(result.assignments[0]?.workerId).toBe('mgr')
  })

  it('fills up to preferredCount (max target) not only the minimum', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({
      id: `p${i + 1}`,
      fullName: `פ${i + 1}`,
      status: 'active',
      isInspector: true,
      certifications: [],
    }))
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-07',
      workers: many,
      shiftModels,
      coverageRules: [
        {
          weekday: 1,
          shiftModelId: 'morning',
          requiredCount: 2,
          preferredCount: 4,
        },
      ],
      availability: [],
      lockedAssignments: [],
      params: { minRestHours: 0, maxShiftsPerWeek: 7 },
    })
    expect(result.report.required).toBe(2)
    expect(result.report.target).toBe(4)
    expect(result.report.filled).toBe(4)
    expect(
      result.assignments.filter((a) => a.shiftModelId === 'morning').length,
    ).toBe(4)
  })

  it('fills every required slot across all shifts without holes', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      id: `w${i + 1}`,
      fullName: `ע${i + 1}`,
      status: 'active',
      isInspector: true,
      certifications: [],
    }))
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-13',
      workers: many,
      shiftModels,
      coverageRules: [
        {
          weekdays: [0, 1, 2, 3, 4, 5, 6],
          shiftModelId: 'morning',
          requiredCount: 2,
        },
        {
          weekdays: [0, 1, 2, 3, 4, 5, 6],
          shiftModelId: 'afternoon',
          requiredCount: 2,
        },
      ],
      availability: [],
      lockedAssignments: [],
    })
    expect(result.report.required).toBe(28)
    expect(result.report.filled).toBe(28)
    expect(result.report.coveragePct).toBe(100)
    expect(result.report.warnings).toEqual([])
    for (const date of [
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]) {
      const morning = result.assignments.filter(
        (a) => a.date === date && a.shiftModelId === 'morning',
      )
      const afternoon = result.assignments.filter(
        (a) => a.date === date && a.shiftModelId === 'afternoon',
      )
      expect(morning.length).toBe(2)
      expect(afternoon.length).toBe(2)
    }
  })

  it('keeps locked assignments', () => {
    const locked = [
      {
        id: 'lock-1',
        date: '2026-12-07',
        shiftModelId: 'morning',
        workerId: 'w1',
        locked: true,
        source: 'locked',
      },
    ]
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-07',
      workers,
      shiftModels,
      coverageRules: [
        { weekday: 1, shiftModelId: 'morning', requiredCount: 2 },
      ],
      availability: [{ workerId: 'w1', date: '2026-12-07', kind: 'off' }],
      lockedAssignments: locked,
    })
    expect(
      result.assignments.some(
        (row) => row.workerId === 'w1' && row.shiftModelId === 'morning',
      ),
    ).toBe(true)
  })

  it('allows contiguous overtime extension up to maxDailyHours and prefers continuing worker', () => {
    const extModels = [
      { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 }, // 06:00-14:30 (8.5h)
      { id: 'ext_a', name: 'הארכת א', startMinutes: 870, endMinutes: 1080, order: 1 }, // 14:30-18:00 (3.5h, total 12h)
    ]
    const result = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-07',
      workers: [{ id: 'w1', fullName: 'עובד 1', status: 'active' }],
      shiftModels: extModels,
      coverageRules: [
        { weekday: 1, shiftModelId: 'morning', requiredCount: 1 },
        { weekday: 1, shiftModelId: 'ext_a', requiredCount: 1 },
      ],
      availability: [],
      params: { allowContiguousOvertime: true, maxDailyHours: 12 },
    })
    expect(result.assignments.length).toBe(2)
    expect(result.assignments.every((a) => a.workerId === 'w1')).toBe(true)
  })

  it('blocks contiguous overtime when exceeding maxDailyHours or disabled', () => {
    const extModels = [
      { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 }, // 8.5h
      { id: 'ext_long', name: 'הארכה ארוכה', startMinutes: 870, endMinutes: 1140, order: 1 }, // 4.5h -> total 13h
    ]
    const overCap = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-07',
      workers: [{ id: 'w1', fullName: 'עובד 1', status: 'active' }],
      shiftModels: extModels,
      coverageRules: [
        { weekday: 1, shiftModelId: 'morning', requiredCount: 1 },
        { weekday: 1, shiftModelId: 'ext_long', requiredCount: 1 },
      ],
      availability: [],
      params: { allowContiguousOvertime: true, maxDailyHours: 12 },
    })
    expect(overCap.assignments.length).toBe(1)

    const disabled = generateRoster({
      fromDate: '2026-12-07',
      toDate: '2026-12-07',
      workers: [{ id: 'w1', fullName: 'עובד 1', status: 'active' }],
      shiftModels: [
        { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 },
        { id: 'ext_a', name: 'הארכת א', startMinutes: 870, endMinutes: 1080, order: 1 },
      ],
      coverageRules: [
        { weekday: 1, shiftModelId: 'morning', requiredCount: 1 },
        { weekday: 1, shiftModelId: 'ext_a', requiredCount: 1 },
      ],
      availability: [],
      params: { allowContiguousOvertime: false, maxDailyHours: 12 },
    })
    expect(disabled.assignments.length).toBe(1)
  })

  it('prevents scheduling more than maxConsecutiveDays in a row', () => {
    const result = generateRoster({
      fromDate: '2026-12-06',
      toDate: '2026-12-12', // 7 days
      workers: [{ id: 'w1', fullName: 'עובד 1', status: 'active' }],
      shiftModels: [
        { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 },
      ],
      coverageRules: [
        { weekdays: [0, 1, 2, 3, 4, 5, 6], shiftModelId: 'morning', requiredCount: 1 },
      ],
      availability: [],
      params: { maxShiftsPerWeek: 7, maxConsecutiveDays: 6, minRestHours: 8 },
    })
    expect(result.assignments.length).toBe(6)
  })

  it('reduces regular shift filling when overlapping special shifts already cover slots', () => {
    const workers = Array.from({ length: 8 }, (_, i) => ({
      id: `w${i + 1}`,
      fullName: `עובד ${i + 1}`,
      status: 'active',
    }))
    const result = generateRoster({
      fromDate: '2026-12-17',
      toDate: '2026-12-17',
      workers,
      shiftModels: [
        { id: 'afternoon', name: 'צהריים', startMinutes: 870, endMinutes: 1290, order: 0 },
        { id: 'b_short', name: 'משמרת ב קצר', startMinutes: 870, endMinutes: 1110, isSpecial: true, order: 1 },
        { id: 'b_rev', name: 'משמרת ב הפוך', startMinutes: 1110, endMinutes: 1290, isSpecial: true, order: 2 },
      ],
      coverageRules: [
        { weekdays: [4], shiftModelId: 'afternoon', requiredCount: 4 },
        { weekdays: [4], shiftModelId: 'b_short', requiredCount: 2 },
        { weekdays: [4], shiftModelId: 'b_rev', requiredCount: 2 },
      ],
      availability: [],
    })
    const afternoonCount = result.assignments.filter((a) => a.shiftModelId === 'afternoon').length
    const shortCount = result.assignments.filter((a) => a.shiftModelId === 'b_short').length
    const revCount = result.assignments.filter((a) => a.shiftModelId === 'b_rev').length
    expect(shortCount).toBe(2)
    expect(revCount).toBe(2)
    expect(afternoonCount).toBe(2)
    expect(result.report.warnings.length).toBe(0)
  })

  it('staggers rest days across the week and does not abort fillPass on a single stuck slot', () => {
    const workers = Array.from({ length: 7 }, (_, i) => ({
      id: `w${i + 1}`,
      fullName: `עובד ${i + 1}`,
      status: 'active',
    }))
    const result = generateRoster({
      fromDate: '2026-12-13',
      toDate: '2026-12-19', // 7 days (Sun–Sat)
      workers,
      shiftModels: [
        { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 },
      ],
      coverageRules: [
        { weekdays: [0, 1, 2, 3, 4, 5, 6], shiftModelId: 'morning', requiredCount: 6 },
      ],
      availability: [],
      params: { maxShiftsPerWeek: 6, maxConsecutiveDays: 6, minRestHours: 8 },
    })
    // 7 workers × 6 shifts/week = 42 total shifts = 6 per day across ALL 7 days with 0 missing!
    expect(result.assignments.length).toBe(42)
    expect(result.report.warnings.length).toBe(0)
  })

  it('never exceeds maxShiftsPerWeek distinct work days even with special-shift extensions', () => {
    const workers = Array.from({ length: 22 }, (_, i) => ({
      id: `w${i + 1}`,
      fullName: `עובד ${i + 1}`,
      status: 'active',
    }))
    const result = generateRoster({
      fromDate: '2026-12-13',
      toDate: '2026-12-19', // Sun–Sat Israeli week
      workers,
      shiftModels: [
        { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 },
        { id: 'afternoon', name: 'צהריים', startMinutes: 870, endMinutes: 1290, order: 1 },
        { id: 'night', name: 'לילה', startMinutes: 1290, endMinutes: 360, order: 2 },
        { id: 'b_short', name: 'משמרת ב קצר', startMinutes: 870, endMinutes: 1110, isSpecial: true, order: 3 },
      ],
      coverageRules: [
        { weekdays: [0, 1, 2, 3, 4, 5, 6], shiftModelId: 'morning', requiredCount: 10 },
        { weekdays: [0, 1, 2, 3, 4, 5, 6], shiftModelId: 'afternoon', requiredCount: 10 },
        { weekdays: [0, 1, 2, 3, 4, 5, 6], shiftModelId: 'night', requiredCount: 2 },
      ],
      availability: [],
      params: { maxShiftsPerWeek: 5, maxConsecutiveDays: 6, minRestHours: 8, allowContiguousOvertime: true },
    })
    const daysByWorker = new Map()
    const extByWorker = new Map()
    for (const a of result.assignments) {
      if (!daysByWorker.has(a.workerId)) daysByWorker.set(a.workerId, new Set())
      const set = daysByWorker.get(a.workerId)
      if (set.has(a.date)) {
        extByWorker.set(a.workerId, (extByWorker.get(a.workerId) || 0) + 1)
      } else {
        set.add(a.date)
      }
    }
    for (const [, set] of daysByWorker) {
      expect(set.size).toBeLessThanOrEqual(5)
    }
    for (const [, ext] of extByWorker) {
      expect(ext).toBeLessThanOrEqual(4)
    }
    const specialAssigned = result.assignments.filter((a) => a.shiftModelId === 'b_short').length
    expect(specialAssigned).toBeGreaterThan(0)
  }, 20_000)

  it('spreads shortages evenly via water-filling and returns actionable extra-shift recommendations', () => {
    const workers = Array.from({ length: 10 }, (_, i) => ({
      id: `w${i + 1}`,
      fullName: `עובד ${i + 1}`,
      status: 'active',
    }))
    const result = generateRoster({
      fromDate: '2026-12-13',
      toDate: '2026-12-19', // 7 days × 10 required = 70 demand vs 50 capacity
      workers,
      shiftModels: [
        { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 },
      ],
      coverageRules: [
        { weekdays: [0, 1, 2, 3, 4, 5, 6], shiftModelId: 'morning', requiredCount: 10 },
      ],
      availability: [],
      params: { maxShiftsPerWeek: 5, maxConsecutiveDays: 6, minRestHours: 8 },
    })
    const perDay = new Map()
    for (const a of result.assignments) {
      perDay.set(a.date, (perDay.get(a.date) || 0) + 1)
    }
    const counts = [...perDay.values()]
    // Every single day should get 7–8 workers (min >= 6, max - min <= 2), NEVER 10 vs 0!
    expect(counts.length).toBe(7)
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(6)
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2)
    expect(result.report.recommendations.extraShiftCandidates.length).toBeGreaterThan(0)
    expect(result.report.multiStartRuns).toBeGreaterThanOrEqual(1)
  })

  it('uses recentAssignments multi-week history to give weekend rest priority', () => {
    const workers = [
      { id: 'w1', fullName: 'עובד 1', status: 'active' },
      { id: 'w2', fullName: 'עובד 2', status: 'active' },
    ]
    const result = generateRoster({
      fromDate: '2026-12-18', // Friday
      toDate: '2026-12-18',
      workers,
      shiftModels: [
        { id: 'morning', name: 'בוקר', startMinutes: 360, endMinutes: 870, order: 0 },
      ],
      coverageRules: [
        { weekdays: [5], shiftModelId: 'morning', requiredCount: 1 },
      ],
      availability: [],
      recentAssignments: [
        { workerId: 'w1', date: '2026-12-11', shiftModelId: 'morning' },
        { workerId: 'w1', date: '2026-12-12', shiftModelId: 'morning' },
        { workerId: 'w1', date: '2026-12-04', shiftModelId: 'morning' },
      ],
      params: { maxShiftsPerWeek: 5, multiStarts: 1 },
    })
    expect(result.assignments).toHaveLength(1)
    expect(result.assignments[0].workerId).toBe('w2')
  })
})
