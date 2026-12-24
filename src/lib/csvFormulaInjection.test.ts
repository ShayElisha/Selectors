import { describe, expect, it } from 'vitest'
import { buildAuditCsv } from './auditExport'
import { buildCancellationsCsv } from './cancellationsExport'
import { buildHistoryCsv } from './historyExport'
import { buildIncidentsCsv } from './incidentsExport'
import { buildTrackingCsv } from './trackingExport'
import type { Lane, ShiftSchedule, Worker } from '../types'

const FORMULAS = ['=2+2', '+2+2', '-2+2', '@SUM(A1)', '\t=2+2', '\r=2+2', '  =2+2']

const worker = (fullName: string): Worker => ({
  id: 'w1',
  fullName,
  phone: '050',
  certifications: [],
  status: 'active',
  isInspector: true,
  isManager: false,
})

const lane = (name: string): Lane => ({
  id: 'l1',
  name,
  staffingStandard: 1,
  requiredCertifications: [],
  intensity: 'medium',
})

const shift = (): ShiftSchedule => ({
  id: 's1',
  date: '2026-09-20',
  shiftType: 'morning',
  presentWorkerIds: ['w1'],
  activeLaneIds: ['l1'],
  assignments: [{ laneId: 'l1', workerIds: ['w1'] }],
  createdAt: '2026-09-20T06:00:00.000Z',
  updatedAt: '2026-09-20T06:00:00.000Z',
})

describe('CSV formula injection', () => {
  it.each(FORMULAS)('neutralizes %j in audit, history, incidents, tracking and cancellations exports', (formula) => {
    const audit = buildAuditCsv(
      [
        {
          id: '1',
          at: '2026-09-20T10:00:00.000Z',
          action: 'login',
          details: formula,
          actor: { id: 'u1', fullName: formula, phone: '' },
        },
      ],
      { totalLogs: 1, filteredCount: 1 },
    )
    expect(audit).toContain(`'${formula}`)

    const history = buildHistoryCsv([shift()], {
      workers: [worker(formula)],
      lanes: [lane(formula)],
    })
    expect(history).toContain(`'${formula}`)

    const incidents = buildIncidentsCsv(
      [
        {
          id: 'i1',
          kind: 'event',
          title: formula,
          description: formula,
          severity: 'low',
          status: 'open',
          createdAt: '2026-09-20T10:00:00.000Z',
          createdBy: formula,
          updatedAt: '2026-09-20T10:00:00.000Z',
          updatedBy: formula,
        },
      ],
      [lane('מכס')],
    )
    expect(incidents).toContain(`'${formula}`)

    const tracking = buildTrackingCsv(
      [worker(formula)],
      [lane(formula)],
      new Map(),
    )
    expect(tracking).toContain(`'${formula}`)

    const cancellations = buildCancellationsCsv(
      [
        {
          shift: shift(),
          drop: {
            workerId: 'w1',
            kind: 'cancel',
            minutes: -5,
            reason: formula,
          },
          workerName: formula,
        },
      ],
      [lane('מכס')],
    )
    expect(cancellations).toContain(`'${formula}`)
    // Numeric cells stay numeric (not prefixed as formulas).
    expect(cancellations).toContain(',-5,')
  })
})
