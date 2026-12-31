import { refreshOrgSession } from './orgs.js'
import { getBearerToken, verifySessionToken } from './session.js'
import { isSessionIdRevoked } from './sessionRevocation.js'
import {
  isSessionRestoreRequest,
  logSessionRestoreFailure,
  sessionFailureCategory,
} from './sessionDiagnostics.js'

export function createActiveUserMiddleware(sendError) {
  return async (req, res, next) => {
    const rawToken = getBearerToken(req)
    const tokenUser = verifySessionToken(rawToken)
    const restoring = isSessionRestoreRequest(req)
    try {
      if (tokenUser?.jti && (await isSessionIdRevoked(tokenUser.jti))) {
        if (restoring) logSessionRestoreFailure('revoked')
        const error = new Error('ההתחברות אינה בתוקף. יש להתחבר מחדש.')
        error.status = 401
        sendError(res, error)
        return
      }
    } catch (error) {
      sendError(res, error)
      return
    }
    if (tokenUser?.role !== 'org_manager' && tokenUser?.role !== 'worker') {
      next()
      return
    }
    try {
      req.activeUser = await refreshOrgSession(tokenUser)
      next()
    } catch (error) {
      if (restoring && error?.status === 401) {
        logSessionRestoreFailure(
          sessionFailureCategory({ hasToken: Boolean(rawToken), tokenUser, error }),
        )
      }
      sendError(res, error)
    }
  }
}
