import { Server } from 'socket.io'
import { getOrganization, refreshOrgSession } from './orgs.js'
import { getBearerToken, verifySessionToken } from './session.js'
import { isSessionIdRevoked } from './sessionRevocation.js'

/** @type {import('socket.io').Server | null} */
let io = null

export function scopeRoom(orgId, module) {
  return `org:${orgId}:${module}`
}

/** Same allowlist as the HTTP CORS layer in server/index.js. */
export function realtimeAllowedOrigins() {
  return new Set(
    [
      process.env.APP_URL,
      process.env.PUBLIC_APP_URL,
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
      ...(process.env.NODE_ENV === 'production'
        ? []
        : ['http://localhost:5173', 'http://127.0.0.1:5173']),
    ]
      .map((origin) => String(origin || '').replace(/\/+$/, ''))
      .filter(Boolean),
  )
}

export function isRealtimeOriginAllowed(origin) {
  return !origin || realtimeAllowedOrigins().has(origin)
}

/**
 * Revalidate a socket's session the same way HTTP requests are validated:
 * revocation (logout), account status/token version and current module
 * permissions from the DB, and an approved, non-deleted organization.
 * Returns the refreshed user, or throws.
 */
async function revalidateSocketUser(tokenUser) {
  if (!tokenUser || tokenUser.role !== 'org_manager' || !tokenUser.orgId) {
    throw new Error('unauthorized')
  }
  if (tokenUser.jti && (await isSessionIdRevoked(tokenUser.jti))) {
    throw new Error('unauthorized')
  }
  const refreshed = await refreshOrgSession(tokenUser)
  if (
    refreshed.role !== 'org_manager' ||
    String(refreshed.orgId) !== String(tokenUser.orgId)
  ) {
    throw new Error('unauthorized')
  }
  const org = await getOrganization(refreshed.orgId)
  if (!org || org.deletedAt || org.status !== 'approved') {
    throw new Error('unauthorized')
  }
  return {
    ...refreshed,
    jti: tokenUser.jti,
    module:
      tokenUser.module && refreshed.modules?.[tokenUser.module]
        ? tokenUser.module
        : refreshed.module,
  }
}

/**
 * Attach Socket.IO to the long-lived HTTP server (dev / start:api).
 * Clients join org+module rooms and receive `org:revision` pushes.
 */
export function attachRealtime(httpServer) {
  if (io) return io
  io = new Server(httpServer, {
    path: '/socket.io',
    cors: {
      origin(origin, callback) {
        callback(null, isRealtimeOriginAllowed(origin))
      },
      credentials: true,
    },
    // Prefer websocket; polling remains as transport fallback only.
    transports: ['websocket', 'polling'],
  })

  io.use(async (socket, next) => {
    try {
      // Cookie first via getBearerToken; handshake auth token is the backup
      // for clients whose cookie does not survive (iPhone home-screen icon).
      const handshakeToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token
          : null
      const tokenUser =
        verifySessionToken(getBearerToken(socket.request)) ||
        verifySessionToken(handshakeToken)
      socket.data.tokenUser = tokenUser
      socket.data.user = await revalidateSocketUser(tokenUser)
      next()
    } catch (err) {
      next(err instanceof Error ? err : new Error('unauthorized'))
    }
  })

  io.on('connection', (socket) => {
    if (!socket.data.user?.orgId) {
      socket.disconnect(true)
      return
    }

    const joinModule = (rawModule) => {
      const user = socket.data.user
      const module =
        rawModule === 'inspectors' ||
        rawModule === 'selectors' ||
        rawModule === 'security'
          ? rawModule
          : user.module
      if (!module || !user.modules?.[module]) return null
      const room = scopeRoom(user.orgId, module)
      // Leave every previous scope room so a socket only ever watches the
      // one module it most recently subscribed to.
      for (const joined of socket.rooms) {
        if (joined !== socket.id && joined !== room && joined.startsWith('org:')) {
          socket.leave(joined)
        }
      }
      socket.join(room)
      socket.data.room = room
      return { module, room }
    }

    // Auto-join active module from handshake, then allow switches.
    const initial =
      socket.handshake.auth?.module ||
      socket.handshake.query?.module ||
      socket.data.user.module
    joinModule(initial)

    socket.on('subscribe', async (payload, ack) => {
      try {
        // Permissions may have changed since the handshake (demotion,
        // module removal, logout, org suspension) — revalidate first.
        socket.data.user = await revalidateSocketUser(socket.data.tokenUser)
      } catch {
        if (typeof ack === 'function') ack({ ok: false })
        socket.disconnect(true)
        return
      }
      const joined = joinModule(payload?.module)
      if (typeof ack === 'function') {
        ack(joined ? { ok: true, ...joined } : { ok: false })
      }
    })
  })

  return io
}

export function getRealtime() {
  return io
}

/** Push a revision tip to every manager watching this org module. */
export function publishScopeRevision(scope, revision) {
  if (!io || !scope?.orgId || !scope?.module) return
  const rev = Number(revision)
  if (!Number.isFinite(rev)) return
  io.to(scopeRoom(scope.orgId, scope.module)).emit('org:revision', {
    orgId: String(scope.orgId),
    module: String(scope.module),
    revision: rev,
    at: new Date().toISOString(),
  })
}
