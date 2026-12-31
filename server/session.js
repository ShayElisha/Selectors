import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const REMEMBERED_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const MIN_SECRET_LENGTH = 32

const PLACEHOLDER_SECRETS = new Set([
  'change-me-to-a-long-random-secret',
  'change-me-to-a-different-long-random-secret',
  'session-test-secret',
])

let ephemeralSecret = null

function isProductionRuntime() {
  return (
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.VERCEL || process.env.VERCEL_URL)
  )
}

function isPlaceholderSecret(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase()
  if (!normalized) return true
  if (PLACEHOLDER_SECRETS.has(normalized)) return true
  return /^change-me\b/i.test(normalized)
}

/**
 * Fail closed in production when SESSION_SECRET is missing/weak/placeholder.
 * Dev/test may use an ephemeral secret so local work still boots.
 */
export function assertSessionSecretConfigured() {
  const fromEnv = process.env.SESSION_SECRET?.trim() || ''
  if (fromEnv.length >= MIN_SECRET_LENGTH && !isPlaceholderSecret(fromEnv)) {
    return fromEnv
  }
  if (isProductionRuntime()) {
    throw new Error(
      `SESSION_SECRET must be a random string of at least ${MIN_SECRET_LENGTH} characters (placeholders are rejected)`,
    )
  }
  return null
}

function getSecret() {
  const configured = assertSessionSecretConfigured()
  if (configured) return configured
  if (!ephemeralSecret) {
    ephemeralSecret = randomBytes(32).toString('hex')
    console.warn(
      '[auth] SESSION_SECRET missing or too short — using ephemeral secret (sessions reset on restart). Set SESSION_SECRET (32+ chars) in .env.',
    )
  }
  return ephemeralSecret
}

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function fromB64url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4))
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad
  return Buffer.from(b64, 'base64')
}

/**
 * @param {{
 *   id: string,
 *   fullName: string,
 *   phone: string,
 *   role?: 'super_admin' | 'org_manager' | 'worker',
 *   orgId?: string | null,
 *   orgName?: string | null,
 *   modules?: { selectors?: boolean, inspectors?: boolean, security?: boolean },
 *   module?: 'selectors' | 'inspectors' | 'security' | null,
 *   tokenVersion?: number,
 *   exp?: number,
 * }} user
 * @returns {string}
 */
function superAdminEnvFingerprint() {
  return b64url(
    createHmac('sha256', getSecret())
      .update(
        [
          process.env.SUPER_ADMIN_PHONE || '',
          process.env.SUPER_ADMIN_PASSWORD || '',
          process.env.SUPER_ADMIN_EMAIL || '',
        ].join('\n'),
      )
      .digest(),
  ).slice(0, 32)
}

export function createSessionToken(user) {
  const rememberMe = user.rememberMe === true
  const payload = {
    jti: user.jti || randomUUID(),
    id: user.id,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role || 'org_manager',
    orgId: user.orgId || null,
    orgName: user.orgName || null,
    modules: {
      selectors: Boolean(user.modules?.selectors),
      inspectors: Boolean(user.modules?.inspectors),
      security: Boolean(user.modules?.security),
    },
    module: user.module || null,
    isOrgManager: Boolean(user.isOrgManager),
    staffKind: user.staffKind || null,
    tokenVersion: Number(user.tokenVersion || 0),
    // Changing super-admin env credentials revokes existing tokens.
    ...(user.role === 'super_admin'
      ? { envFingerprint: superAdminEnvFingerprint() }
      : {}),
    mfa: true,
    rememberMe,
    exp:
      Number.isFinite(Number(user.exp)) && Number(user.exp) > Date.now()
        ? Number(user.exp)
        : Date.now() + (rememberMe ? REMEMBERED_SESSION_TTL_MS : SESSION_TTL_MS),
  }
  const body = b64url(JSON.stringify(payload))
  const sig = b64url(createHmac('sha256', getSecret()).update(body).digest())
  return `${body}.${sig}`
}

/**
 * @param {string | null | undefined} token
 */
export function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  const expected = b64url(createHmac('sha256', getSecret()).update(body).digest())
  try {
    const a = fromB64url(sig)
    const b = fromB64url(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  } catch {
    return null
  }
  try {
    const payload = JSON.parse(fromB64url(body).toString('utf8'))
    if (!payload?.id || !payload?.phone || !payload?.exp || !payload?.role) return null
    if (payload.mfa !== true) return null
    if (
      payload.role === 'super_admin' &&
      payload.envFingerprint !== superAdminEnvFingerprint()
    ) {
      return null
    }
    if (
      payload.role !== 'super_admin' &&
      payload.role !== 'org_manager' &&
      payload.role !== 'worker'
    ) {
      return null
    }
    if (Date.now() > Number(payload.exp)) return null
    const module =
      payload.module === 'inspectors' ||
      payload.module === 'selectors' ||
      payload.module === 'security' ||
      payload.module === 'rostering'
        ? payload.module
        : null
    const modules = {
      selectors: Boolean(payload.modules?.selectors),
      inspectors: Boolean(payload.modules?.inspectors),
      security: Boolean(payload.modules?.security),
      rostering: Boolean(payload.modules?.rostering),
    }
    const enabledCount =
      Number(modules.selectors) +
      Number(modules.inspectors) +
      Number(modules.security) +
      Number(modules.rostering)
    return {
      id: String(payload.id),
      jti: String(payload.jti || ''),
      exp: Number(payload.exp),
      fullName: String(payload.fullName || ''),
      phone: String(payload.phone || ''),
      role: payload.role,
      orgId: payload.orgId ? String(payload.orgId) : null,
      orgName: payload.orgName ? String(payload.orgName) : null,
      modules,
      module,
      isOrgManager:
        payload.isOrgManager === true ||
        (payload.isOrgManager == null && enabledCount >= 2),
      staffKind:
        payload.staffKind === 'inspector' ||
        payload.staffKind === 'selector' ||
        payload.staffKind === 'security' ||
        payload.staffKind === 'roster'
          ? payload.staffKind
          : null,
      tokenVersion: Number(payload.tokenVersion || 0),
      rememberMe: payload.rememberMe !== false,
    }
  } catch {
    return null
  }
}

/**
 * Login/session response body: user plus the session token itself, so
 * clients whose cookie jar does not survive (iPhone home-screen icon) can
 * keep the same token as a Bearer backup. Same expiry and revocation as
 * the cookie; never log the returned token.
 */
export function sessionResponseBody(user, token) {
  return { ...user, token }
}

/** @param {import('http').IncomingMessage | { headers?: Record<string, string|string[]|undefined> }} req */
export function getBearerToken(req) {
  const headers = req.headers || {}
  const raw = headers.authorization ?? headers.Authorization
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value === 'string') {
    const m = value.match(/^Bearer\s+(.+)$/i)
    if (m) return m[1].trim()
  }
  const cookieHeader = headers.cookie ?? headers.Cookie
  const cookies = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader
  if (typeof cookies !== 'string') return null
  const cookie = cookies
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('getin_session='))
  if (!cookie) return null
  try {
    return decodeURIComponent(cookie.slice('getin_session='.length))
  } catch {
    return null
  }
}

/**
 * @param {import('http').IncomingMessage | { headers?: Record<string, string|string[]|undefined> }} req
 */
export function requireUser(req) {
  const user = verifySessionToken(getBearerToken(req))
  if (!user) {
    const err = new Error('נדרשת התחברות')
    err.status = 401
    throw err
  }
  return user
}

export function requireSuperAdmin(req) {
  const user = requireUser(req)
  if (user.role !== 'super_admin') {
    const err = new Error('נדרשת הרשאת סופר אדמין')
    err.status = 403
    throw err
  }
  return user
}
