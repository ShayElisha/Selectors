import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isSessionRestoreRequest,
  logSessionLogin,
  logSessionRestoreFailure,
  sessionFailureCategory,
} from './sessionDiagnostics.js'

describe('session diagnostics', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('recognizes only the session restore request', () => {
    expect(
      isSessionRestoreRequest({ method: 'GET', originalUrl: '/api/session' }),
    ).toBe(true)
    expect(
      isSessionRestoreRequest({ method: 'GET', originalUrl: '/api/session?x=1' }),
    ).toBe(true)
    // Inside the /api mount Express strips the prefix from req.url.
    expect(isSessionRestoreRequest({ method: 'GET', url: '/session' })).toBe(true)
    expect(
      isSessionRestoreRequest({ method: 'GET', originalUrl: '/api/data' }),
    ).toBe(false)
    expect(
      isSessionRestoreRequest({ method: 'POST', originalUrl: '/api/session' }),
    ).toBe(false)
  })

  it('categorizes restore failures without identifying data', () => {
    expect(sessionFailureCategory({ hasToken: false, tokenUser: null })).toBe(
      'no_cookie',
    )
    expect(sessionFailureCategory({ hasToken: true, tokenUser: null })).toBe(
      'invalid_token',
    )
    expect(
      sessionFailureCategory({
        hasToken: true,
        tokenUser: { id: 'manager-1' },
        error: { sessionFailureCategory: 'token_version' },
      }),
    ).toBe('token_version')
    expect(
      sessionFailureCategory({
        hasToken: true,
        tokenUser: { id: 'manager-1' },
        error: new Error('something with a phone 0500000000'),
      }),
    ).toBe('other_401')
  })

  it('logs only rememberMe and cookie max-age on login', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    logSessionLogin({ rememberMe: true, maxAgeSeconds: 2592000 })
    expect(info).toHaveBeenCalledWith(
      '[auth] login_verify rememberMe=%s cookieMaxAgeSeconds=%s',
      true,
      2592000,
    )
  })

  it('logs only the failure category on restore', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logSessionRestoreFailure('no_cookie')
    expect(warn).toHaveBeenCalledWith(
      '[auth] session_restore_failed category=%s',
      'no_cookie',
    )
    logSessionRestoreFailure('0500000000')
    expect(warn).toHaveBeenLastCalledWith(
      '[auth] session_restore_failed category=%s',
      'other_401',
    )
  })
})
