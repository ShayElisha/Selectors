import { describe, expect, it } from 'vitest'
import { assertOrgManagerEdits } from './data.js'

describe('assertOrgManagerEdits', () => {
  const shiftManager = { isOrgManager: false, role: 'org_manager' }
  const orgManager = { isOrgManager: true, role: 'org_manager' }
  const orgBoss = {
    id: 'boss',
    isManager: true,
    isOrgManager: true,
    status: 'active',
    email: 'boss@example.com',
  }

  it('blocks shift managers from promoting a worker to isManager', () => {
    expect(() =>
      assertOrgManagerEdits(
        [{ id: 'w1', isManager: true, isOrgManager: false }],
        [{ id: 'w1', isManager: false, isOrgManager: false }],
        shiftManager,
      ),
    ).toThrow(/מנהל ארגון/)
  })

  it('allows org managers to promote shift managers', () => {
    expect(() =>
      assertOrgManagerEdits(
        [{ id: 'w1', isManager: true, isOrgManager: false }],
        [{ id: 'w1', isManager: false, isOrgManager: false }],
        orgManager,
      ),
    ).not.toThrow()
  })

  it('blocks shift managers from changing isOrgManager', () => {
    expect(() =>
      assertOrgManagerEdits(
        [{ id: 'w1', isManager: true, isOrgManager: true }],
        [{ id: 'w1', isManager: true, isOrgManager: false }],
        shiftManager,
      ),
    ).toThrow(/מנהל ארגון/)
  })

  it('blocks shift managers from changing an org manager email', () => {
    expect(() =>
      assertOrgManagerEdits(
        [{ ...orgBoss, email: 'new@example.com' }],
        [orgBoss],
        shiftManager,
      ),
    ).toThrow(/טלפון או אימייל של מנהל/)
  })

  it('blocks shift managers from changing a shift manager phone', () => {
    const peer = {
      id: 'peer',
      isManager: true,
      isOrgManager: false,
      phone: '0501234567',
      email: 'peer@example.com',
    }
    expect(() =>
      assertOrgManagerEdits(
        [{ ...peer, phone: '0509999999' }],
        [peer],
        shiftManager,
      ),
    ).toThrow(/טלפון או אימייל של מנהל/)
  })

  it('allows shift managers to edit non-identity fields of an org manager', () => {
    expect(() =>
      assertOrgManagerEdits(
        [{ ...orgBoss, city: 'חיפה' }],
        [orgBoss],
        shiftManager,
      ),
    ).not.toThrow()
  })

  it('allows shift managers to change a plain worker email', () => {
    const worker = { id: 'w1', isManager: false, isOrgManager: false, email: 'a@example.com' }
    expect(() =>
      assertOrgManagerEdits(
        [{ ...worker, email: 'b@example.com' }],
        [worker],
        shiftManager,
      ),
    ).not.toThrow()
  })

  it('allows org managers to change a manager email', () => {
    expect(() =>
      assertOrgManagerEdits(
        [{ ...orgBoss, email: 'new@example.com' }],
        [orgBoss],
        orgManager,
      ),
    ).not.toThrow()
  })

  it('blocks shift managers from deleting an org manager', () => {
    expect(() =>
      assertOrgManagerEdits([], [orgBoss], shiftManager),
    ).toThrow(/למחוק מנהל ארגון/)
  })

  it('blocks shift managers from deactivating an org manager', () => {
    expect(() =>
      assertOrgManagerEdits(
        [{ ...orgBoss, status: 'inactive' }],
        [orgBoss],
        shiftManager,
      ),
    ).toThrow(/להשבית מנהל ארגון/)
  })

  it('allows org managers to delete another org manager row', () => {
    expect(() => assertOrgManagerEdits([], [orgBoss], orgManager)).not.toThrow()
  })
})
