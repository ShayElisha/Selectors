import { createServer } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { io as ioClient } from 'socket.io-client'

const state = vi.hoisted(() => ({
  revoked: false,
  modules: { inspectors: true, selectors: true, security: false },
  orgStatus: 'approved',
}))

vi.mock('./session.js', () => ({
  getBearerToken: () => 'tok',
  verifySessionToken: () => ({
    id: 'u1',
    jti: 'jti-1',
    role: 'org_manager',
    orgId: 'org1',
    module: 'inspectors',
    modules: { inspectors: true, selectors: true, security: false },
  }),
}))

vi.mock('./sessionRevocation.js', () => ({
  isSessionIdRevoked: async () => state.revoked,
}))

vi.mock('./orgs.js', () => ({
  refreshOrgSession: async (user) => ({
    id: user.id,
    role: 'org_manager',
    orgId: 'org1',
    module: 'inspectors',
    modules: { ...state.modules },
  }),
  getOrganization: async () => ({
    _id: 'org1',
    status: state.orgStatus,
    deletedAt: null,
  }),
}))

describe('realtime', () => {
  /** @type {import('node:http').Server | null} */
  let httpServer = null
  /** @type {import('socket.io').Server | null} */
  let io = null
  /** @type {import('socket.io-client').Socket | null} */
  let client = null

  beforeEach(() => {
    state.revoked = false
    state.modules = { inspectors: true, selectors: true, security: false }
    state.orgStatus = 'approved'
  })

  afterEach(async () => {
    client?.disconnect()
    client = null
    if (io) {
      await new Promise((resolve) => io.close(() => resolve(undefined)))
      io = null
    }
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(() => resolve(undefined)))
      httpServer = null
    }
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  async function connect(module = 'inspectors') {
    httpServer = createServer()
    const realtime = await import('./realtime.js')
    io = realtime.attachRealtime(httpServer)
    await new Promise((resolve) => httpServer.listen(0, resolve))
    const { port } = httpServer.address()
    client = ioClient(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      auth: { module },
    })
    await new Promise((resolve, reject) => {
      client.once('connect', resolve)
      client.once('connect_error', reject)
    })
    return realtime
  }

  it('pushes org:revision to subscribed managers', async () => {
    const { publishScopeRevision, scopeRoom } = await connect()
    expect(scopeRoom('org1', 'inspectors')).toBe('org:org1:inspectors')

    const got = new Promise((resolve) => {
      client.once('org:revision', resolve)
    })
    publishScopeRevision({ orgId: 'org1', module: 'inspectors' }, 42)
    const event = await got
    expect(event).toMatchObject({
      orgId: 'org1',
      module: 'inspectors',
      revision: 42,
    })
  })

  it('rejects a revoked session at handshake', async () => {
    state.revoked = true
    httpServer = createServer()
    const { attachRealtime } = await import('./realtime.js')
    io = attachRealtime(httpServer)
    await new Promise((resolve) => httpServer.listen(0, resolve))
    const { port } = httpServer.address()
    client = ioClient(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      auth: { module: 'inspectors' },
    })
    const err = await new Promise((resolve) => {
      client.once('connect', () => resolve(null))
      client.once('connect_error', resolve)
    })
    expect(err).toBeTruthy()
  })

  it('leaves the previous room when subscribing to another module', async () => {
    const { publishScopeRevision } = await connect('inspectors')
    const ack = await new Promise((resolve) => {
      client.emit('subscribe', { module: 'selectors' }, resolve)
    })
    expect(ack).toMatchObject({ ok: true, module: 'selectors' })

    const events = []
    client.on('org:revision', (event) => events.push(event))
    publishScopeRevision({ orgId: 'org1', module: 'inspectors' }, 1)
    publishScopeRevision({ orgId: 'org1', module: 'selectors' }, 2)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(events).toEqual([
      expect.objectContaining({ module: 'selectors', revision: 2 }),
    ])
  })

  it('disconnects on subscribe when permissions were revoked meanwhile', async () => {
    await connect('inspectors')
    state.revoked = true
    const ack = await new Promise((resolve) => {
      client.emit('subscribe', { module: 'selectors' }, resolve)
    })
    expect(ack).toEqual({ ok: false })
  })

  it('only allows configured origins', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('APP_URL', 'https://app.example.com/')
    vi.stubEnv('PUBLIC_APP_URL', '')
    vi.stubEnv('VERCEL_URL', '')
    const { isRealtimeOriginAllowed } = await import('./realtime.js')
    expect(isRealtimeOriginAllowed('https://app.example.com')).toBe(true)
    expect(isRealtimeOriginAllowed('https://evil.example.com')).toBe(false)
    expect(isRealtimeOriginAllowed('http://localhost:5173')).toBe(false)
    expect(isRealtimeOriginAllowed(undefined)).toBe(true)
  })
})
