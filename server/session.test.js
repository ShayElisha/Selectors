import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSessionToken,
  getBearerToken,
  sessionResponseBody,
  verifySessionToken,
} from './session.js'

function encode(value) {
  return Buffer.from(value)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function signedToken(payload) {
  const body = encode(JSON.stringify(payload))
  const signature = encode(
    createHmac('sha256', process.env.SESSION_SECRET).update(body).digest(),
  )
  return `${body}.${signature}`
}

describe('email-verified session tokens', () => {
  beforeEach(() => {
    vi.stubEnv('SESSION_SECRET', 'session-test-secret-long-enough-32c')
    vi.stubEnv('NODE_ENV', 'test')
    vi.stubEnv('VERCEL', '')
    vi.stubEnv('VERCEL_URL', '')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('marks newly issued sessions as email-verified and embeds tokenVersion', () => {
    const token = createSessionToken({
      id: 'manager-1',
      fullName: 'Manager',
      phone: '0501234567',
      role: 'org_manager',
      orgId: 'org-1',
      modules: { selectors: true },
      module: 'selectors',
      tokenVersion: 3,
    })

    expect(verifySessionToken(token)).toMatchObject({
      id: 'manager-1',
      role: 'org_manager',
      orgId: 'org-1',
      tokenVersion: 3,
    })
  })

  it('preserves the original expiry when a session cookie is refreshed', () => {
    const exp = Date.now() + 60_000
    const token = createSessionToken({
      id: 'manager-1',
      fullName: 'Manager',
      phone: '0501234567',
      role: 'org_manager',
      orgId: 'org-1',
      modules: { selectors: true },
      exp,
    })

    expect(verifySessionToken(token)?.exp).toBe(exp)
  })

  it('rejects sessions issued before email verification was required', () => {
    const token = signedToken({
      id: 'manager-1',
      fullName: 'Manager',
      phone: '0501234567',
      role: 'org_manager',
      orgId: 'org-1',
      modules: { selectors: true },
      exp: Date.now() + 60_000,
    })

    expect(verifySessionToken(token)).toBeNull()
  })

  it('rejects placeholder SESSION_SECRET in production', async () => {
    vi.resetModules()
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('SESSION_SECRET', 'change-me-to-a-long-random-secret')
    const { assertSessionSecretConfigured } = await import('./session.js')
    expect(() => assertSessionSecretConfigured()).toThrow(/SESSION_SECRET/)
  })

  it('returns the token in the login/session body as a cookie backup', () => {
    const user = { id: 'manager-1', rememberMe: true }
    const token = createSessionToken({
      ...user,
      fullName: 'Manager',
      phone: '0501234567',
      role: 'org_manager',
      orgId: 'org-1',
      modules: { selectors: true },
      module: 'selectors',
    })
    const body = sessionResponseBody(user, token)
    expect(body.token).toBe(token)
    expect(verifySessionToken(body.token)?.id).toBe('manager-1')
  })

  it('accepts a Bearer token with no cookie at all', () => {
    const token = createSessionToken({
      id: 'manager-1',
      fullName: 'Manager',
      phone: '0501234567',
      role: 'org_manager',
      orgId: 'org-1',
      modules: { selectors: true },
      module: 'selectors',
      rememberMe: true,
    })
    const req = { headers: { authorization: `Bearer ${token}` } }
    expect(getBearerToken(req)).toBe(token)
    expect(verifySessionToken(getBearerToken(req))?.rememberMe).toBe(true)
  })

  it('prefers Bearer over a stale cookie and falls back to the cookie', () => {
    expect(
      getBearerToken({
        headers: {
          authorization: 'Bearer fresh.token',
          cookie: 'getin_session=stale.token',
        },
      }),
    ).toBe('fresh.token')
    expect(
      getBearerToken({ headers: { cookie: 'getin_session=cookie.token' } }),
    ).toBe('cookie.token')
    expect(getBearerToken({ headers: {} })).toBeNull()
  })
})
