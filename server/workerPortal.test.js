import { beforeEach, describe, expect, it, vi } from 'vitest'

const { state } = vi.hoisted(() => ({
  state: { actor: null, org: null },
}))

vi.mock('./data.js', () => ({
  findScopedWorkers: vi.fn(),
  loadWorkerPortalBundle: vi.fn(),
  upsertShift: vi.fn(),
}))
vi.mock('./orgs.js', () => ({
  getOrganization: vi.fn(async () => state.org),
  listOrgPortalContacts: vi.fn(),
  normalizePhone: (phone) => String(phone || '').replace(/\D/g, ''),
  refreshOrgSession: vi.fn(async () => state.actor),
}))
vi.mock('./session.js', () => ({
  requireUser: vi.fn(() => ({
    id: 'worker-1',
    role: 'worker',
    orgId: 'org-1',
  })),
}))
vi.mock('./audit.js', () => ({ appendAuditLog: vi.fn() }))
vi.mock('./workerShiftContinuity.js', () => ({
  workerHoursInterval: vi.fn(),
}))

import {
  requireWorkerRosteringScope,
  workerOperationEventsFor,
} from './workerPortal.js'

describe('workerOperationEventsFor', () => {
  it('returns only the current worker’s events and omits private actor details', () => {
    const shift = {
      shiftOperationEvents: [
        {
          id: 'mine',
          kind: 'worker_moved',
          workerId: 'worker-1',
          effectiveAt: '2025-01-01T08:00:00.000Z',
          recordedAt: '2025-01-01T08:10:00.000Z',
          fromLaneName: 'שער א',
          toLaneName: 'שער ב',
          actorName: 'מנהל',
        },
        {
          id: 'theirs',
          kind: 'worker_moved',
          workerId: 'worker-2',
          actorName: 'מנהל אחר',
        },
      ],
    }

    expect(workerOperationEventsFor(shift, 'worker-1')).toEqual([
      {
        id: 'mine',
        kind: 'worker_moved',
        effectiveAt: '2025-01-01T08:00:00.000Z',
        recordedAt: '2025-01-01T08:10:00.000Z',
        fromLaneName: 'שער א',
        toLaneName: 'שער ב',
      },
    ])
  })
})

describe('requireWorkerRosteringScope', () => {
  beforeEach(() => {
    state.org = {
      _id: 'org-1',
      status: 'approved',
      modules: { selectors: true, rostering: true },
    }
  })

  it('rejects a worker without the rostering module even when the org has it open', async () => {
    state.actor = {
      id: 'worker-1',
      role: 'worker',
      orgId: 'org-1',
      module: 'selectors',
      modules: { selectors: true },
    }
    await expect(requireWorkerRosteringScope({})).rejects.toMatchObject({
      status: 403,
    })
  })

  it('allows a worker who holds the rostering module', async () => {
    state.actor = {
      id: 'worker-1',
      role: 'worker',
      orgId: 'org-1',
      module: 'selectors',
      modules: { selectors: true, rostering: true },
    }
    const { scope } = await requireWorkerRosteringScope({})
    expect(scope).toEqual({ orgId: 'org-1', module: 'rostering' })
  })
})
