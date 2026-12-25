import { getOrganization, refreshManagerSession } from './orgs.js'
import { requireUser } from './session.js'

function requestedModule(req) {
  const headers = req.headers || {}
  const rawHeader = headers['x-app-module'] ?? headers['X-App-Module']
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader
  const query = req.query?.module
  const raw = String(header || query || '')
  if (
    raw === 'inspectors' ||
    raw === 'selectors' ||
    raw === 'security' ||
    raw === 'rostering'
  ) {
    return raw
  }
  return ''
}

function publicModules(modules) {
  return {
    selectors: Boolean(modules?.selectors),
    inspectors: Boolean(modules?.inspectors),
    security: Boolean(modules?.security),
    rostering: Boolean(modules?.rostering),
  }
}

function defaultModule(modules) {
  if (modules?.selectors) return 'selectors'
  if (modules?.inspectors) return 'inspectors'
  if (modules?.security) return 'security'
  if (modules?.rostering) return 'rostering'
  return ''
}

/**
 * Operational data is always one organization plus one module.
 * Super admin does not read or write scheduling data.
 */
export async function scopeForRequest(req) {
  const tokenUser = req.activeUser || requireUser(req)
  if (tokenUser.role !== 'org_manager' || !tokenUser.orgId) {
    const err = new Error('אין הרשאה לנתוני ארגון')
    err.status = 403
    throw err
  }
  const [actor, org] = await Promise.all([
    req.activeUser || refreshManagerSession(tokenUser),
    getOrganization(tokenUser.orgId),
  ])
  if (!org || org.deletedAt) {
    const err = new Error('הארגון נמחק. יש להתחבר מחדש.')
    err.status = 401
    throw err
  }
  if (org.status !== 'approved') {
    const err = new Error('הארגון אינו מאושר')
    err.status = 403
    throw err
  }
  const modules = publicModules(org.modules)
  // Org managers may open any enabled module; shift managers stay on their own modules.
  const actorModules = actor.isOrgManager
    ? modules
    : publicModules(actor.modules)
  let module = requestedModule(req)
  if (!module) {
    module = defaultModule(actorModules) || defaultModule(modules)
  }
  if (!module || !modules[module]) {
    const err = new Error('המודול הזה לא פתוח לארגון')
    err.status = 403
    throw err
  }
  if (!actorModules[module]) {
    const err = new Error('רק מנהל ארגון יכול לעבור בין מודולים')
    err.status = 403
    throw err
  }
  return {
    actor,
    org,
    scope: { orgId: String(org._id), module },
  }
}
