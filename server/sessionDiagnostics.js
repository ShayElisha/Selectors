/**
 * Privacy-safe auth diagnostics.
 *
 * These logs deliberately contain only booleans, durations and failure
 * categories — never tokens, cookies, phone numbers, names or account ids.
 * They exist to answer one question after a mobile browser is reopened:
 * did the session cookie arrive at all, and if it did, why was it rejected?
 */

const KNOWN_CATEGORIES = new Set([
  'no_cookie',
  'invalid_token',
  'revoked',
  'token_version',
  'account_unavailable',
  'org_unavailable',
  'other_401',
])

export function isSessionRestoreRequest(req) {
  if (!req || String(req.method || '').toUpperCase() !== 'GET') return false
  const raw = String(req.originalUrl || req.url || req.path || '')
  const path = raw.split('?')[0].replace(/\/+$/, '') || '/'
  return path === '/api/session' || path === '/session'
}

export function sessionFailureCategory({ hasToken, tokenUser, error } = {}) {
  const fromError = error?.sessionFailureCategory
  if (KNOWN_CATEGORIES.has(fromError)) return fromError
  if (!hasToken) return 'no_cookie'
  if (!tokenUser) return 'invalid_token'
  return 'other_401'
}

export function logSessionLogin({ rememberMe, maxAgeSeconds }) {
  console.info(
    '[auth] login_verify rememberMe=%s cookieMaxAgeSeconds=%s',
    rememberMe === true,
    Number.isFinite(Number(maxAgeSeconds)) ? Math.floor(Number(maxAgeSeconds)) : 0,
  )
}

export function logSessionRestoreFailure(category) {
  const safe = KNOWN_CATEGORIES.has(category) ? category : 'other_401'
  console.warn('[auth] session_restore_failed category=%s', safe)
}
