import { describe, expect, it } from 'vitest'
import { isUuid, resolveWorkerName } from './rosterWorkerDisplay'

describe('isUuid', () => {
  it('accepts standard UUIDs', () => {
    expect(isUuid('1a57741b-72f7-4c2a-9b1e-abcdef012345')).toBe(true)
  })

  it('rejects names and empty values', () => {
    expect(isUuid('ישראל ישראלי')).toBe(false)
    expect(isUuid('')).toBe(false)
    expect(isUuid(null)).toBe(false)
  })
})

describe('resolveWorkerName', () => {
  it('prefers live fullName', () => {
    const r = resolveWorkerName('abc', {
      fullName: 'דנה כהן',
      workerName: '1a57741b-72f7-4c2a-9b1e-abcdef012345',
    })
    expect(r).toEqual({
      displayName: 'דנה כהן',
      unresolved: false,
      rawId: 'abc',
    })
  })

  it('falls back to snapshot name', () => {
    const r = resolveWorkerName('abc', { workerName: 'יוסי לוי' })
    expect(r.displayName).toBe('יוסי לוי')
    expect(r.unresolved).toBe(false)
  })

  it('marks UUID-only values as unresolved', () => {
    const id = '1a57741b-72f7-4c2a-9b1e-abcdef012345'
    const r = resolveWorkerName(id, { workerName: id })
    expect(r.unresolved).toBe(true)
    expect(r.displayName).toBe('עובד לא מזוהה')
    expect(r.rawId).toBe(id)
  })
})
