import { beforeEach, describe, expect, it, vi } from 'vitest'

const { inserted, sentMail, readState } = vi.hoisted(() => ({
  inserted: [],
  sentMail: [],
  readState: vi.fn(),
}))

vi.mock('./db.js', () => ({
  getDb: vi.fn(async () => ({
    collection: (name) => ({
      insertOne: async (doc) => {
        inserted.push([name, doc])
        return { insertedId: doc._id }
      },
      find: () => ({
        toArray: async () => {
          if (name === 'roster_periods') {
            return [{ id: 'period-1', department: 'selectors' }]
          }
          if (name === 'roster_assignments') {
            return [
              {
                workerId: 'w1',
                workerName: 'Fallback',
                periodId: 'period-1',
                shiftModelId: 'morning',
              },
            ]
          }
          return []
        },
      }),
    }),
  })),
  getMetaCollection: vi.fn(async () => ({
    findOne: async () => ({ revision: 1 }),
    updateOne: async () => ({}),
  })),
  mapDbError: (err) => err,
}))
vi.mock('./data.js', () => ({ readState }))
vi.mock('./orgs.js', () => ({
  getOrganization: vi.fn(async () => ({
    _id: 'org-1',
    modules: { selectors: true, rostering: true },
  })),
}))
vi.mock('./rosteringAlgorithm.js', () => ({ generateRoster: vi.fn() }))
vi.mock('./mail.js', () => ({
  sendMail: vi.fn(async (mail) => {
    sentMail.push(mail)
  }),
}))

import {
  createRosterSwap,
  listMyRosterPool,
  listRosterPoolWorkers,
  sendRosterShuttlesEmail,
} from './rostering.js'

const scope = { orgId: 'org-1', module: 'rostering' }
const evilWorker = {
  id: 'w1',
  fullName: '<script>alert(1)</script>',
  phone: '050-1234567',
  email: 'w1@example.com',
  city: '<b>City</b>',
  address: '<img src=x onerror=alert(1)>',
  apartment: '"><svg onload=alert(1)>',
  managerNotes: 'private note',
  certifications: [],
  isInspector: true,
  status: 'active',
}

describe('rostering security fixes', () => {
  beforeEach(() => {
    inserted.length = 0
    sentMail.length = 0
    readState.mockReset().mockResolvedValue({
      workers: [evilWorker],
      shiftModels: [],
      certificationsCatalog: [],
    })
  })

  it('ignores client id/messages/createdAt when creating a swap', async () => {
    const { item } = await createRosterSwap(
      scope,
      {
        id: 'existing-swap-id',
        kind: 'swap',
        fromWorkerId: 'w1',
        toWorkerId: 'w2',
        date: '2026-10-12',
        messages: [{ senderId: 'w2', text: 'forged' }],
        createdAt: '2000-01-01T00:00:00.000Z',
      },
      { id: 'manager-1', fullName: 'Manager' },
    )

    expect(item.id).not.toBe('existing-swap-id')
    expect(item.messages).toEqual([])
    expect(item.createdAt).not.toBe('2000-01-01T00:00:00.000Z')
    const swapInsert = inserted.find(([name]) => name === 'roster_swaps')
    expect(swapInsert[1]._id).toBe(`org-1:rostering:${item.id}`)
    expect(swapInsert[1].messages).toEqual([])
  })

  it('strips private coworker fields from the worker pool but not the manager pool', async () => {
    const mine = await listMyRosterPool(scope, {
      id: 'w2',
      module: 'selectors',
    })
    expect(mine.items[0]).not.toHaveProperty('managerNotes')
    expect(mine.items[0]).not.toHaveProperty('address')
    expect(mine.items[0]).not.toHaveProperty('apartment')
    expect(mine.items[0]).not.toHaveProperty('email')
    expect(mine.items[0].fullName).toBe(evilWorker.fullName)

    const managers = await listRosterPoolWorkers(scope, {
      department: 'selectors',
    })
    expect(managers.items[0].managerNotes).toBe('private note')
    expect(managers.items[0].address).toBe(evilWorker.address)
    expect(managers.items[0].email).toBe('w1@example.com')
  })

  it('escapes user fields in the shuttles email HTML', async () => {
    await sendRosterShuttlesEmail(
      scope,
      {
        to: 'shuttles@example.com',
        date: '2026-10-12',
        department: 'selectors',
        note: '<a href="https://evil.example">click</a>',
      },
      { id: 'manager-1', fullName: 'Manager' },
    )

    expect(sentMail).toHaveLength(1)
    const html = sentMail[0].html
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('<svg onload')
    expect(html).not.toContain('<a href="https://evil.example">')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&lt;img')
  })
})
