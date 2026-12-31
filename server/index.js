import 'dotenv/config'
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { gzip } from 'node:zlib'
import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { createActiveUserMiddleware } from './activeUser.js'
import { runPiiMigration } from './piiMigration.js'
import { runHealthCheck } from './healthCheck.js'
import { notifyOpsAlert } from './alerts.js'
import { assertClientErrorRateLimit } from './clientErrorLimit.js'
import {
  appendClientAuditEvent,
  listAuditLogs,
} from './audit.js'
import {
  createSeedData,
  deleteShift,
  loginByPhone,
  migrateInspectorsDatabase,
  repairRosteringMetaSchema,
  migrateLegacyTenancy,
  publicData,
  listHistoryPage,
  listShiftVersions,
  listGuestWorkers,
  listCrossModuleConflictsForShift,
  listShiftHandoffs,
  createShiftHandoff,
  updateShiftHandoff,
  deleteShiftHandoff,
  readState,
  readPublicStateEncoded,
  readHistoryDetails,
  readHistoryRevisionForScope,
  clientRevisionIsCurrent,
  recordSelfHeal,
  restoreShiftVersion,
  requestPasswordReset,
  resendManagerTempPassword,
  upsertShift,
  signOffShiftsBulk,
  upsertWorkerRecord,
  deleteWorkerRecord,
  saveWorkerWindowPresetCollection,
  writeState,
  seedWorkerWindowsForAllOrgs,
} from './data.js'
import { getDb } from './db.js'
import {
  createRosterSwap,
  createMySwap,
  cancelMySwap,
  respondMySwap,
  addSwapMessage,
  getRosterShuttles,
  sendRosterShuttlesEmail,
  getRosterAttendance,
  saveRosterAttendance,
  getRosterCancellationsReport,
  getRosterAvailabilityHistory,
  getRosterShiftOverlap,
  deleteAvailability,
  deleteMyAvailability,
  generateRosterPeriod,
  getRosterPeriodBundle,
  listAvailability,
  listCoverageRules,
  listMyAvailability,
  listMyPublishedShifts,
  listMyRosterPool,
  listMySwaps,
  listRosterPeriods,
  archiveRosterPeriod,
  bulkUpsertAvailability,
  bulkUpsertMyAvailability,
  deleteRosterPeriod,
  exportRosterPeriodCsv,
  getRosterSettings,
  getRosterWorker,
  listRosterAudit,
  listRosterHistory,
  listRosterPoolWorkers,
  listRosterRoles,
  listRosterSwaps,
  listRosterVersions,
  publishRosterPeriod,
  purgeRosterPeriod,
  resetRosterShifts,
  restoreRosterVersion,
  saveCoverageRules,
  saveRosterAssignments,
  saveRosterRoles,
  saveRosterSettings,
  updateRosterSwap,
  updateRosterWorkerProfile,
  upsertAvailability,
  upsertRosterPeriod,
} from './rostering.js'
import { listSystemErrors, recordClientError, recordServerError } from './systemErrors.js'
import { sendTestEmail } from './mail.js'
import { applyPendingPasswordChange, changeOwnPassword, createStandaloneManager, deleteOrganization, disableOrgManager, ensureOrgIndexes, extendOrganizationRestore, listOrganizations, listOrgManagers, loginEmailForIdentity, purgeOrganization, readOrgAssignmentSettings, recordSuccessfulLogin, refreshLoginIdentity, refreshManagerSession, registerOrganization, verifyOrganizationRegistration, restoreOrganization, reviewOrganization, updateManagerModules, updateOrgAssignmentSettings, updateOrgProfile, updateOwnAvatar } from './orgs.js'
import {
  getWorkerContacts,
  getWorkerHome,
  getWorkerHistory,
  requireWorkerActor,
  requireWorkerRosteringScope,
  updateWorkerStatus,
} from './workerPortal.js'
import {
  listWorkerIncidents,
  reviewWorkerFaultReport,
  submitWorkerFault,
} from './workerIncidents.js'
import {
  listManagerEquipmentRequests,
  listWorkerEquipmentRequests,
  submitWorkerEquipmentRequest,
  updateManagerEquipmentRequest,
} from './equipmentRequests.js'
import {
  addWorkerPayEntry,
  addManagerPayEntry,
  deleteWorkerPayEntry,
  deleteManagerPayEntry,
  getWorkerPay,
  getManagerPay,
  saveWorkerPayRate,
  saveManagerPayRate,
} from './workerPay.js'
import {
  createWorkerNotice,
  listWorkerInbox,
  markAllWorkerNoticesRead,
  markWorkerNoticeRead,
} from './workerNotices.js'
import { assertRateLimit, clearRateLimit, clientKey } from './rateLimit.js'
import { scopeForRequest } from './scope.js'
import { assertSessionSecretConfigured, createSessionToken, getBearerToken, REMEMBERED_SESSION_TTL_MS, SESSION_TTL_MS, requireSuperAdmin, requireUser, sessionResponseBody, verifySessionToken } from './session.js'
import {
  assertPiiEncryptionConfigured,
  isPiiEncryptionEnabled,
} from './piiCrypto.js'
import { assertCookieMutationOrigin } from './csrf.js'
import { revokeSessionId } from './sessionRevocation.js'
import {
  logSessionLogin,
  logSessionRestoreFailure,
  sessionFailureCategory,
} from './sessionDiagnostics.js'
import { countActiveUsers, removeActiveSession, touchActiveSession } from './activeSessions.js'
import {
  acquireShiftEditLock,
  heartbeatShiftEditLock,
  readShiftEditLock,
  releaseShiftEditLock,
} from './shiftEditLocks.js'

assertSessionSecretConfigured()
assertPiiEncryptionConfigured()
if (!isPiiEncryptionEnabled()) {
  console.warn(
    'WARNING: PII encryption is disabled; personal information will be stored in plaintext. Set PII_ENCRYPTION_ENABLED=true and configure PII_ENCRYPTION_KEYS to re-enable encryption.',
  )
}
import { createLoginChallenge, verifyLoginChallenge } from './loginChallenge.js'
import { listBugReports, setBugReportHandled, submitBugReport } from './support.js'
import { listSystemMessages, createSystemMessage } from './messages.js'
import { runDailyLoadRest, scheduleLocalLoadRestCron } from './loadRest.js'
import {
  processBackgroundJobs,
  scheduleLocalBackgroundJobProcessor,
} from './backgroundJobs.js'
import {
  runShiftReminderPass,
  scheduleLocalShiftReminderCron,
} from './workerAlerts.js'

const PORT = Number(process.env.PORT || 3001)

const app = express()
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '')
  if (!acceptEncoding.includes('gzip')) return next()
  const origJson = res.json.bind(res)
  res.json = (body) => {
    if (res.headersSent) return res
    const raw = Buffer.from(JSON.stringify(body), 'utf8')
    if (raw.length < 1024) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      return res.end(raw)
    }
    gzip(raw, { level: 6 }, (err, compressed) => {
      if (res.headersSent) return
      if (err) {
        return origJson(body)
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Content-Encoding', 'gzip')
      res.setHeader('Vary', 'Accept-Encoding')
      res.setHeader('Content-Length', String(compressed.length))
      res.end(compressed)
    })
    return res
  }
  next()
})
// Only trust X-Forwarded-For behind a known proxy (Vercel, or explicit opt-in);
// otherwise a directly-exposed API would let clients spoof their IP and
// bypass IP-based rate limits.
if (process.env.VERCEL || process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1)
}
app.use(
  helmet({
    xFrameOptions: { action: 'deny' },
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: [
          "'self'",
          'https://fonts.googleapis.com',
          'https://fonts.gstatic.com',
          ...(process.env.NODE_ENV === 'production'
            ? []
            : ['https://vercel.live']),
          'ws:',
          'wss:',
        ],
        fontSrc: [
          "'self'",
          'data:',
          'https://fonts.gstatic.com',
          ...(process.env.NODE_ENV === 'production'
            ? []
            : ['https://vercel.live']),
        ],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        frameSrc:
          process.env.NODE_ENV === 'production'
            ? ["'none'"]
            : ["'self'", 'https://vercel.live'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'none'"],
        scriptSrc:
          process.env.NODE_ENV === 'production'
            ? ["'self'"]
            : ["'self'", 'https://vercel.live'],
        scriptSrcAttr: ["'none'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        workerSrc: ["'self'", 'blob:'],
        manifestSrc: ["'self'"],
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
)
const allowedOrigins = new Set(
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
app.use(
  cors({
    origin(origin, callback) {
      callback(null, !origin || allowedOrigins.has(origin))
    },
  }),
)
app.use('/api', (req, res, next) => {
  try {
    assertCookieMutationOrigin(req, allowedOrigins)
    next()
  } catch (error) {
    sendError(res, error)
  }
})
app.use((req, res, next) => {
  if (req.body != null && typeof req.body === 'object') {
    next()
    return
  }
  express.json({ limit: '5mb' })(req, res, next)
})

function publicErrorMessage(err, status = 500) {
  if (status >= 500) return 'שגיאת שרת. נסו שוב בעוד רגע.'
  const raw = String(err?.message || '')
  // Never leak OpenSSL / TLS handshake dumps (common on מאבטחים Atlas URI).
  if (
    /tlsv1 alert internal error|SSL alert number 80|EPROTO|ssl3_read_bytes|SSL routines|C[0-9A-F]+:error:/i.test(
      raw,
    )
  ) {
    return 'חיבור מאובטח לשרת נכשל זמנית. נסו שוב בעוד רגע.'
  }
  return raw || 'שגיאת שרת'
}

function sendError(res, err) {
  const status = err.status || 500
  if (status >= 500) {
    console.error(err?.message || err)
    void notifyOpsAlert('server-error', `שגיאת שרת ${status}`, [
      `${res.req?.method || ''} ${String(res.req?.path || '').slice(0, 120)}`,
      String(err?.message || err),
    ])
    void recordServerError(res.req, err, status).catch((logError) => {
      console.error('[system-errors] failed to persist server error', logError?.message || logError)
    })
  }
  const body = { error: publicErrorMessage(err, status) }
  if (err.current) body.current = err.current
  if (err.retryAfterSec) body.retryAfterSec = err.retryAfterSec
  if (err.code) body.code = err.code
  res.status(status).json(body)
}

app.use('/api', createActiveUserMiddleware(sendError))

function setSessionCookie(res, token, maxAgeSeconds = null) {
  const secure = process.env.NODE_ENV === 'production' || process.env.VERCEL
    ? '; Secure'
    : ''
  const remembered =
    Number.isFinite(Number(maxAgeSeconds)) && Number(maxAgeSeconds) > 0
  const maxAge = remembered
    ? `; Max-Age=${Math.floor(Number(maxAgeSeconds))}` +
      `; Expires=${new Date(Date.now() + Number(maxAgeSeconds) * 1000).toUTCString()}`
    : ''
  res.setHeader(
    'Set-Cookie',
    `getin_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${maxAge}${secure}`,
  )
}

function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' || process.env.VERCEL
    ? '; Secure'
    : ''
  res.setHeader(
    'Set-Cookie',
    `getin_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  )
}

function assertCronAuth(req) {
  const secret = process.env.CRON_SECRET?.trim()
  if (
    secret &&
    secret.length < 32 &&
    (process.env.NODE_ENV === 'production' || process.env.VERCEL)
  ) {
    const err = new Error('CRON_SECRET קצר מדי')
    err.status = 503
    throw err
  }
  if (!secret) {
    const err = new Error('CRON_SECRET לא מוגדר')
    err.status = 503
    throw err
  }
  const header = String(req.get('authorization') || '')
  const bearer = header.toLowerCase().startsWith('bearer ')
    ? header.slice(7).trim()
    : ''
  const bearerBuf = Buffer.from(bearer)
  const secretBuf = Buffer.from(secret)
  if (
    bearerBuf.length !== secretBuf.length ||
    !timingSafeEqual(bearerBuf, secretBuf)
  ) {
    const err = new Error('אין הרשאה')
    err.status = 401
    throw err
  }
}

/** Nightly load rest: −2 for workers who did not work the previous Israel day. */
app.post('/api/cron/load-rest', async (req, res) => {
  try {
    assertCronAuth(req)
    const date =
      typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)
        ? req.body.date
        : undefined
    const rest = await runDailyLoadRest({ date })
    const backgroundJobs = await processBackgroundJobs()
    res.json({ ...rest, backgroundJobs })
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/cron/load-rest', async (req, res) => {
  try {
    assertCronAuth(req)
    const date =
      typeof req.query?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : undefined
    const rest = await runDailyLoadRest({ date })
    const backgroundJobs = await processBackgroundJobs()
    res.json({ ...rest, backgroundJobs })
  } catch (err) {
    sendError(res, err)
  }
})

/** ~60-minute-before-shift reminders for workers (in-app notices). */
app.post('/api/cron/shift-reminders', async (req, res) => {
  try {
    assertCronAuth(req)
    res.json(await runShiftReminderPass())
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/cron/shift-reminders', async (req, res) => {
  try {
    assertCronAuth(req)
    res.json(await runShiftReminderPass())
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/cron/background-jobs', async (req, res) => {
  try {
    assertCronAuth(req)
    res.json({ processed: await processBackgroundJobs() })
  } catch (err) {
    sendError(res, err)
  }
})

/**
 * Daily PII maintenance: encrypts worker records still in plaintext and
 * scrubs audit logs. Idempotent and counts-only, so no database
 * credentials ever leave the deployment.
 */
app.get('/api/cron/migrate-pii', async (req, res) => {
  try {
    assertCronAuth(req)
    const result = await runPiiMigration({ apply: true })
    // Counts only, no PII: makes the daily run verifiable from runtime logs,
    // which are the only trace a cron invocation leaves behind.
    console.log(`[pii-migration] ${JSON.stringify(result)}`)
    res.json(result)
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/cron/health-check', async (req, res) => {
  try {
    assertCronAuth(req)
    const result = await runHealthCheck()
    res.status(result.ok ? 200 : 500).json(result)
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/health', async (_req, res) => {
  try {
    const targets = ['selectors']
    if (process.env.MONGODB_URI_INSPECTORS?.trim()) targets.push('inspectors')
    if (process.env.MONGODB_URI_SECURITY?.trim()) targets.push('security')
    if (process.env.MONGODB_URI_ROSTERING?.trim()) targets.push('rostering')
    await Promise.all(targets.map((target) => getDb(target)))
    res.json({ ok: true })
  } catch {
    res.status(500).json({ ok: false })
  }
})

app.post('/api/login', async (req, res) => {
  try {
    const phone = String(req.body?.phone || '')
    // Rate-limit by client IP (+ phone) so one attacker cannot lock out a victim phone globally.
    await assertRateLimit({
      key: `login:${clientKey(req)}:${phone.replace(/\D/g, '') || 'empty'}`,
      limit: 10,
      windowMs: 15 * 60_000,
    })
    await assertRateLimit({
      key: `login-ip:${clientKey(req)}`,
      limit: 40,
      windowMs: 15 * 60_000,
    })
    const result = await loginByPhone(phone, {
      password: req.body?.password,
      passwordConfirm: req.body?.passwordConfirm,
      newPassword: req.body?.newPassword,
      newPasswordConfirm: req.body?.newPasswordConfirm,
      rememberMe: req.body?.rememberMe === true,
      deferLoginAudit: true,
    })
    // Successful password step → clear IP+phone counters so a typo streak
    // does not punish a real manager after they finally get in.
    await clearRateLimit(`login:${clientKey(req)}:${phone.replace(/\D/g, '') || 'empty'}`)
    if (result.next) {
      res.json(result)
      return
    }
    const email = await loginEmailForIdentity(result)
    const { pendingPasswordHash, passwordChanged, ...identity } = result
    res.json(
      await createLoginChallenge(identity, {
        email,
        passwordChanged: Boolean(passwordChanged),
        pendingPasswordHash: pendingPasswordHash || null,
        rememberMe: req.body?.rememberMe === true,
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/login/verify', async (req, res) => {
  try {
    await assertRateLimit({
      key: `login-code:${clientKey(req)}`,
      limit: 30,
      windowMs: 15 * 60_000,
    })
    const challenge = await verifyLoginChallenge(
      req.body?.challengeId,
      req.body?.code,
    )
    let identity = challenge.identity
    if (challenge.pendingPasswordHash) {
      const tokenVersion = await applyPendingPasswordChange(
        identity.id,
        challenge.pendingPasswordHash,
      )
      identity = { ...identity, tokenVersion }
    }
    const user = await refreshLoginIdentity(identity)
    const rememberMe = challenge.rememberMe === true
    const sessionUser = { ...user, rememberMe }
    await recordSuccessfulLogin(user, {
      passwordChanged: challenge.passwordChanged,
    })
    const token = createSessionToken(sessionUser)
    const cookieMaxAgeSeconds = Math.ceil(
      (rememberMe ? REMEMBERED_SESSION_TTL_MS : SESSION_TTL_MS) / 1000,
    )
    setSessionCookie(res, token, cookieMaxAgeSeconds)
    logSessionLogin({ rememberMe, maxAgeSeconds: cookieMaxAgeSeconds })
    try {
      await touchActiveSession(verifySessionToken(token))
    } catch (error) {
      console.error('[active-sessions] login heartbeat failed', error?.message || error)
    }
    // Bearer backup for clients whose cookie jar does not survive
    // (iPhone home-screen icon): same token, same expiry/revocation.
    res.json(sessionResponseBody(sessionUser, token))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/password', async (req, res) => {
  try {
    const user = requireUser(req)
    await assertRateLimit({
      key: `password:${user.id}`,
      limit: 8,
      windowMs: 15 * 60_000,
    })
    res.json(await changeOwnPassword(user, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/profile/avatar', async (req, res) => {
  try {
    const user = requireUser(req)
    await assertRateLimit({
      key: `avatar:${user.id}`,
      limit: 20,
      windowMs: 15 * 60_000,
    })
    res.json(await updateOwnAvatar(user, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/roster/shifts', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.json(await listMyPublishedShifts(scope, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/roster/availability', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.json(
      await listMyAvailability(scope, actor, {
        from: req.query.from,
        to: req.query.to,
        kind: req.query.kind,
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/roster/availability/bulk', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.status(201).json(await bulkUpsertMyAvailability(scope, actor, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/worker/roster/availability/:id', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.json(await deleteMyAvailability(scope, actor, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/roster/swaps', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.json(await listMySwaps(scope, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/roster/swaps', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.status(201).json(await createMySwap(scope, actor, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/roster/swaps/:id/cancel', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.json(await cancelMySwap(scope, actor, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/roster/swaps/:id/respond', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.json(
      await respondMySwap(scope, actor, req.params.id, req.body?.decision),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/roster/swaps/:id/messages', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.json(await addSwapMessage(scope, actor, req.params.id, req.body?.text))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/swaps/:id/messages', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await addSwapMessage(scope, actor, req.params.id, req.body?.text))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/shuttles', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await getRosterShuttles(scope, req.query))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/shuttles/send', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    await assertRateLimit({
      key: `shuttles-send:${scope.orgId}:${actor.id}`,
      limit: 10,
      windowMs: 60 * 60_000,
    })
    res.json(await sendRosterShuttlesEmail(scope, req.body || {}, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/attendance', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await getRosterAttendance(scope, req.query))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/roster/attendance', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await saveRosterAttendance(scope, req.body || {}, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/reports/cancellations', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await getRosterCancellationsReport(scope, req.query))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/reports/availability-history', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await getRosterAvailabilityHistory(scope, req.query))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/shift-overlap', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await getRosterShiftOverlap(scope, req.query))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/org/managers', async (req, res) => {
  try {
    const { actor } = await scopeForRequest(req)
    if (!actor?.isOrgManager) {
      res.status(403).json({ error: 'רק מנהל ארגון יכול לנהל הרשאות מנהלים' })
      return
    }
    res.json(await listOrgManagers(actor.orgId))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/org/managers', async (req, res) => {
  try {
    const { actor } = await scopeForRequest(req)
    if (!actor?.isOrgManager) {
      res.status(403).json({ error: 'רק מנהל ארגון יכול להוסיף מנהלים' })
      return
    }
    res.status(201).json(await createStandaloneManager(actor.orgId, req.body || {}, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/org/managers/:id/modules', async (req, res) => {
  try {
    const { actor } = await scopeForRequest(req)
    if (!actor?.isOrgManager) {
      res.status(403).json({ error: 'רק מנהל ארגון יכול לעדכן גישה למודולים' })
      return
    }
    res.json(await updateManagerModules(actor.orgId, req.params.id, req.body?.modules || {}, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/org/managers/:id', async (req, res) => {
  try {
    const { actor } = await scopeForRequest(req)
    if (!actor?.isOrgManager) {
      res.status(403).json({ error: 'רק מנהל ארגון יכול להשבית מנהלים' })
      return
    }
    res.json(await disableOrgManager(actor.orgId, req.params.id, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/roster/workers', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerRosteringScope(req)
    res.json(await listMyRosterPool(scope, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/home', async (req, res) => {
  try {
    res.json(await getWorkerHome(req))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/history', async (req, res) => {
  try {
    res.json(await getWorkerHistory(req))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/contacts', async (req, res) => {
  try {
    res.json(await getWorkerContacts(req))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/incidents', async (req, res) => {
  try {
    res.json(await listWorkerIncidents(req))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/pay', async (req, res) => {
  try {
    res.json(await getWorkerPay(req, req.query || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/worker/pay/rate', async (req, res) => {
  try {
    await assertRateLimit({
      key: `worker-pay:${clientKey(req)}`,
      limit: 30,
      windowMs: 15 * 60_000,
    })
    res.json(await saveWorkerPayRate(req, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/pay/entries', async (req, res) => {
  try {
    await assertRateLimit({
      key: `worker-pay:${clientKey(req)}`,
      limit: 40,
      windowMs: 15 * 60_000,
    })
    res.status(201).json(await addWorkerPayEntry(req, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/worker/pay/entries/:id', async (req, res) => {
  try {
    res.json(await deleteWorkerPayEntry(req, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/manager/pay', async (req, res) => {
  try {
    res.json(await getManagerPay(req, req.query || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/manager/pay/rate', async (req, res) => {
  try {
    await assertRateLimit({
      key: `manager-pay:${clientKey(req)}`,
      limit: 30,
      windowMs: 15 * 60_000,
    })
    res.json(await saveManagerPayRate(req, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/manager/pay/entries', async (req, res) => {
  try {
    await assertRateLimit({
      key: `manager-pay:${clientKey(req)}`,
      limit: 40,
      windowMs: 15 * 60_000,
    })
    res.status(201).json(await addManagerPayEntry(req, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/manager/pay/entries/:id', async (req, res) => {
  try {
    res.json(await deleteManagerPayEntry(req, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/incidents', async (req, res) => {
  try {
    await assertRateLimit({
      key: `worker-incident:${clientKey(req)}`,
      limit: 20,
      windowMs: 15 * 60_000,
    })
    res.status(201).json(await submitWorkerFault(req, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/equipment-requests', async (req, res) => {
  try {
    res.json(await listWorkerEquipmentRequests(req))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/equipment-requests', async (req, res) => {
  try {
    await assertRateLimit({
      key: `worker-equipment:${clientKey(req)}`,
      limit: 20,
      windowMs: 15 * 60_000,
    })
    res
      .status(201)
      .json(await submitWorkerEquipmentRequest(req, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/equipment-requests', async (req, res) => {
  try {
    res.json(await listManagerEquipmentRequests(req))
  } catch (err) {
    sendError(res, err)
  }
})

app.patch('/api/equipment-requests/:id', async (req, res) => {
  try {
    await assertRateLimit({
      key: `equipment-update:${clientKey(req)}`,
      limit: 40,
      windowMs: 15 * 60_000,
    })
    res.json(
      await updateManagerEquipmentRequest(
        req,
        req.params.id,
        req.body || {},
      ),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/incidents/:id/review', async (req, res) => {
  try {
    await assertRateLimit({
      key: `incident-review:${clientKey(req)}`,
      limit: 40,
      windowMs: 15 * 60_000,
    })
    res.json(await reviewWorkerFaultReport(req, req.params.id, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/worker/notifications', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerActor(req)
    const { loadWorkerPortalBundle } = await import('./data.js')
    const state = await loadWorkerPortalBundle(scope, {
      workerIds: [actor.id],
      includeShifts: false,
      includeLanes: false,
      includeModels: false,
      includeQuestions: false,
    })
    res.json(
      await listWorkerInbox(actor, {
        scope,
        briefings: state.briefingSections || [],
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/notifications/:id/read', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerActor(req)
    res.json(await markWorkerNoticeRead(req.params.id, actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/notifications/read-all', async (req, res) => {
  try {
    const { actor, scope } = await requireWorkerActor(req)
    res.json(await markAllWorkerNoticesRead(actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/notices', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    await assertRateLimit({
      key: `worker-notice:${actor.id}`,
      limit: 20,
      windowMs: 15 * 60_000,
    })
    res
      .status(201)
      .json(await createWorkerNotice(req.body || {}, actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/worker/status', async (req, res) => {
  try {
    const user = requireUser(req)
    await assertRateLimit({
      key: `worker-status:${user.id}`,
      limit: 30,
      windowMs: 15 * 60_000,
    })
    res.json(await updateWorkerStatus(req, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/bug-reports', async (req, res) => {
  try {
    await assertRateLimit({
      key: `bug:${clientKey(req)}`,
      limit: 5,
      windowMs: 15 * 60_000,
    })
    const user = verifySessionToken(getBearerToken(req))
    res.status(201).json(await submitBugReport({ ...(req.body || {}), user }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/client-errors', async (req, res) => {
  try {
    await assertClientErrorRateLimit(req)
    const { message, stack, path } = req.body || {}
    if (
      typeof message !== 'string' ||
      message.trim().length === 0 ||
      message.length > 1000 ||
      (stack != null && (typeof stack !== 'string' || stack.length > 6000)) ||
      (path != null && (typeof path !== 'string' || path.length > 200))
    ) {
      const err = new Error('דיווח השגיאה אינו תקין')
      err.status = 400
      throw err
    }
    const item = await recordClientError({ message, stack, path }, req)
    res.status(201).json({ id: item.id })
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/admin/errors', async (req, res) => {
  try {
    requireSuperAdmin(req)
    res.json(await listSystemErrors(req.query))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/admin/active-users', async (req, res) => {
  try {
    requireSuperAdmin(req)
    res.json(await countActiveUsers())
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/bug-reports', async (req, res) => {
  try {
    requireSuperAdmin(req)
    res.json(await listBugReports())
  } catch (err) {
    sendError(res, err)
  }
})

app.patch('/api/bug-reports/:id', async (req, res) => {
  try {
    requireSuperAdmin(req)
    res.json(await setBugReportHandled(req.params.id, req.body?.handled === true))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/system-messages', async (req, res) => {
  try {
    requireUser(req)
    res.json(await listSystemMessages())
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/system-messages', async (req, res) => {
  try {
    requireSuperAdmin(req)
    res.status(201).json(await createSystemMessage(req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/password-reset', async (req, res) => {
  try {
    const phone = String(req.body?.phone || '')
    await assertRateLimit({
      key: `reset:${clientKey(req)}:${phone.replace(/\D/g, '') || 'empty'}`,
      limit: 5,
      windowMs: 15 * 60_000,
    })
    // Cap email-bombing a single mailbox, but keep the budget per phone generous vs login lockouts.
    await assertRateLimit({
      key: `reset-ip:${clientKey(req)}`,
      limit: 20,
      windowMs: 15 * 60_000,
    })
    res.json(await requestPasswordReset(phone))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/register', async (req, res) => {
  try {
    await assertRateLimit({
      key: `register:${clientKey(req)}`,
      limit: 5,
      windowMs: 15 * 60_000,
    })
    res.status(201).json(await registerOrganization(req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/register/verify', async (req, res) => {
  try {
    await assertRateLimit({
      key: `register-verify:${clientKey(req)}`,
      limit: 15,
      windowMs: 15 * 60_000,
    })
    res
      .status(201)
      .json(
        await verifyOrganizationRegistration(
          req.body?.registrationId,
          req.body?.code,
        ),
      )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/session', async (req, res) => {
  try {
    const tokenUser = verifySessionToken(getBearerToken(req))
    const user = req.activeUser || requireUser(req)
    const rememberMe = tokenUser?.rememberMe !== false
    const maxAgeSeconds = tokenUser?.exp
      ? Math.max(1, Math.ceil((Number(tokenUser.exp) - Date.now()) / 1000))
      : null
    if (user.role === 'super_admin') {
      const fresh = { ...user, rememberMe }
      const token = createSessionToken({ ...fresh, exp: tokenUser?.exp, jti: tokenUser?.jti })
      setSessionCookie(res, token, maxAgeSeconds)
      try {
        await touchActiveSession(verifySessionToken(token))
      } catch (error) {
        console.error('[active-sessions] heartbeat failed', error?.message || error)
      }
      res.json(sessionResponseBody(fresh, token))
      return
    }
    const fresh = req.activeUser || await refreshManagerSession(user)
    const requested = String(req.headers['x-app-module'] || '')
    if (
      (requested === 'selectors' ||
        requested === 'inspectors' ||
        requested === 'security') &&
      fresh.modules?.[requested]
    ) {
      fresh.module = requested
    }
    const token = createSessionToken({
      ...fresh,
      jti: tokenUser?.jti,
      exp: tokenUser?.exp,
      rememberMe,
    })
    setSessionCookie(res, token, maxAgeSeconds)
    try {
      await touchActiveSession(verifySessionToken(token))
    } catch (error) {
      console.error('[active-sessions] heartbeat failed', error?.message || error)
    }
    res.json(sessionResponseBody({ ...fresh, rememberMe }, token))
  } catch (err) {
    if (err?.status === 401) {
      const rawToken = getBearerToken(req)
      logSessionRestoreFailure(
        sessionFailureCategory({
          hasToken: Boolean(rawToken),
          tokenUser: verifySessionToken(rawToken),
          error: err,
        }),
      )
    }
    sendError(res, err)
  }
})

app.post('/api/logout', async (req, res) => {
  try {
    const user = requireUser(req)
    await revokeSessionId(user.jti, user.exp)
    try {
      await removeActiveSession(user.jti)
    } catch (error) {
      console.error('[active-sessions] logout cleanup failed', error?.message || error)
    }
    clearSessionCookie(res)
    res.json({ ok: true })
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/shift-presence', async (req, res) => {
  try {
    const user = requireUser(req)
    const shiftId = String(req.body?.shiftId || '')
    if (!shiftId || !user.orgId) {
      res.json({ others: [] })
      return
    }
    const db = await getDb()
    const col = db.collection('shift_presence')
    const now = new Date()
    await col.updateOne(
      { _id: `${user.orgId}:${shiftId}:${user.id}` },
      {
        $set: {
          orgId: user.orgId,
          shiftId,
          userId: user.id,
          name: user.fullName || 'מנהל',
          at: now,
        },
      },
      { upsert: true },
    )
    const since = new Date(Date.now() - 45_000)
    const rows = await col
      .find({
        orgId: user.orgId,
        shiftId,
        userId: { $ne: user.id },
        at: { $gte: since },
      })
      .toArray()
    res.json({ others: rows.map((row) => row.name).filter(Boolean) })
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/shift-edit-locks', async (req, res) => {
  try {
    const { scope, actor } = await scopeForRequest(req)
    const action = String(req.body?.action || 'acquire')
    const date = String(req.body?.date || '').trim()
    const shiftType = String(req.body?.shiftType || '').trim()
    const audience =
      String(req.body?.audience || '') === 'selector' ? 'selector' : 'inspector'
    const shiftId = String(req.body?.shiftId || '').trim() || undefined
    if (!date || !shiftType) {
      const err = new Error('חסרים פרטי המשמרת לנעילה')
      err.status = 400
      throw err
    }
    const base = {
      orgId: scope.orgId,
      module: scope.module,
      date,
      shiftType,
      audience,
      userId: actor.id,
      name: actor.fullName || 'מנהל',
      shiftId,
    }
    if (action === 'release') {
      res.json(await releaseShiftEditLock(base))
      return
    }
    if (action === 'heartbeat') {
      const result = await heartbeatShiftEditLock(base)
      if (!result.ok) {
        res.status(result.status || 409).json(result)
        return
      }
      res.json(result)
      return
    }
    if (action === 'status') {
      res.json(await readShiftEditLock(base))
      return
    }
    const result = await acquireShiftEditLock(base)
    if (!result.ok) {
      res.status(result.status || 409).json(result)
      return
    }
    res.json(result)
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/organizations', async (req, res) => {
  try {
    requireSuperAdmin(req)
    res.json(await listOrganizations())
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/organizations', async (req, res) => {
  try {
    requireSuperAdmin(req)
    const id = String(req.body?.id || req.query?.id || '')
    if (!id) {
      const err = new Error('חסר מזהה ארגון')
      err.status = 400
      throw err
    }
    res.json(await deleteOrganization(id))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/organizations/extend-restore', async (req, res) => {
  try {
    requireSuperAdmin(req)
    const id = String(req.body?.id || '')
    if (!id) {
      const err = new Error('חסר מזהה ארגון')
      err.status = 400
      throw err
    }
    res.json(await extendOrganizationRestore(id))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/organizations/purge', async (req, res) => {
  try {
    requireSuperAdmin(req)
    const id = String(req.body?.id || '')
    if (!id) {
      const err = new Error('חסר מזהה ארגון')
      err.status = 400
      throw err
    }
    res.json(await purgeOrganization(id, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/organizations/restore', async (req, res) => {
  try {
    requireSuperAdmin(req)
    const id = String(req.body?.id || '')
    if (!id) {
      const err = new Error('חסר מזהה ארגון')
      err.status = 400
      throw err
    }
    res.json(await restoreOrganization(id))
  } catch (err) {
    sendError(res, err)
  }
})

app.patch('/api/organizations', async (req, res) => {
  try {
    requireSuperAdmin(req)
    const id = String(req.body?.id || '')
    if (!id) {
      const err = new Error('חסר מזהה ארגון')
      err.status = 400
      throw err
    }
    res.json(await reviewOrganization(id, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/org-settings', async (req, res) => {
  try {
    const user = req.activeUser || requireUser(req)
    if (user.role !== 'org_manager' || !user.orgId) {
      const err = new Error('אין הרשאה להגדרות הארגון')
      err.status = 403
      throw err
    }
    res.json(await readOrgAssignmentSettings(user.orgId))
  } catch (err) {
    sendError(res, err)
  }
})

app.patch('/api/org-settings', async (req, res) => {
  try {
    const user = req.activeUser || requireUser(req)
    if (user.role !== 'org_manager' || !user.orgId) {
      const err = new Error('אין הרשאה להגדרות הארגון')
      err.status = 403
      throw err
    }
    if (!user.isOrgManager) {
      const err = new Error('רק מנהל הארגון יכול לשנות את אופן השיבוץ')
      err.status = 403
      throw err
    }
    const body = req.body || {}
    if (body.profile) {
      res.json({
        ...(await updateOrgAssignmentSettings(user.orgId, body, user)),
        organization: await updateOrgProfile(user.orgId, body.profile),
      })
      return
    }
    res.json(await updateOrgAssignmentSettings(user.orgId, body, user))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/history', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(
      await listHistoryPage(scope, {
        limit: req.query.limit,
        offset: req.query.offset,
        from: req.query.from,
        to: req.query.to,
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/data/history-details', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await readHistoryDetails(scope))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/data', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    const known = Number(req.headers['x-known-revision'])
    const knownHistory = Number(req.headers['x-known-history-revision'])
    const [isCurrent, liveHistoryRevision] = await Promise.all([
      Number.isFinite(known)
        ? clientRevisionIsCurrent(scope, known)
        : Promise.resolve(false),
      Number.isFinite(knownHistory)
        ? readHistoryRevisionForScope(scope)
        : Promise.resolve(null),
    ])
    if (isCurrent) {
      res.json({ unchanged: true, revision: known })
      return
    }
    const omitHistory =
      Number.isFinite(knownHistory) && knownHistory === liveHistoryRevision
    const encoded = await readPublicStateEncoded(scope, {
      lite: String(req.headers['x-history-detail'] || '') === 'lite',
      omitHistory,
    })
    const acceptsGzip = String(req.headers['accept-encoding'] || '').includes('gzip')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (acceptsGzip && encoded.gzip) {
      res.setHeader('Content-Encoding', 'gzip')
      res.setHeader('Vary', 'Accept-Encoding')
      res.setHeader('Content-Length', String(encoded.gzip.length))
      res.end(encoded.gzip)
      return
    }
    res.setHeader('Content-Length', String(encoded.json.length))
    res.end(encoded.json)
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/data', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    const expectedRevision =
      req.body?.expectedRevision ?? req.headers['x-expected-revision']
    const { expectedRevision: _er, ...data } = req.body || {}
    res.json(
      await writeState(data, {
        actor,
        scope,
        expectedRevision:
          expectedRevision === undefined || expectedRevision === ''
            ? undefined
            : Number(expectedRevision),
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/worker-window-presets', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    const body = req.body || {}
    res.json(
      await saveWorkerWindowPresetCollection(body.presets, {
        scope,
        expectedRevision:
          body.expectedRevision === undefined
            ? undefined
            : Number(body.expectedRevision),
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/periods', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listRosterPeriods(scope))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/periods', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.status(201).json(await upsertRosterPeriod(scope, req.body || {}, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/periods/:id', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await getRosterPeriodBundle(scope, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/roster/periods/:id/assignments', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(
      await saveRosterAssignments(scope, req.params.id, req.body || {}, actor),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/periods/:id/generate', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    await assertRateLimit({
      key: `roster-generate:${scope.orgId}:${actor.id}`,
      limit: 30,
      windowMs: 60 * 60_000,
    })
    res.json(
      await generateRosterPeriod(scope, req.params.id, req.body || {}, actor),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/periods/:id/publish', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await publishRosterPeriod(scope, req.params.id, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/periods/:id/versions', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listRosterVersions(scope, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/periods/:id/versions/:versionId/restore', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(
      await restoreRosterVersion(
        scope,
        req.params.id,
        req.params.versionId,
        actor,
      ),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/periods/:id/export.csv', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    const { csv, period } = await exportRosterPeriodCsv(scope, req.params.id)
    const safeName = String(period?.name || period?.id || 'roster')
      .replace(/[^\w\u0590-\u05FF\- ]+/g, '_')
      .slice(0, 60)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(`${safeName}.csv`)}`,
    )
    res.send(csv)
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/settings', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await getRosterSettings(scope))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/roster/settings', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await saveRosterSettings(scope, req.body || {}, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/audit', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(
      await listRosterAudit(scope, {
        periodId: req.query.periodId,
        limit: req.query.limit,
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/coverage', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listCoverageRules(scope))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/roster/coverage', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await saveCoverageRules(scope, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/availability', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(
      await listAvailability(scope, {
        from: req.query.from,
        to: req.query.to,
        workerId: req.query.workerId,
        kind: req.query.kind,
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

/** Manager self-service: my published shifts / constraints / swaps. */
app.get('/api/roster/me/shifts', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await listMyPublishedShifts(scope, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/me/availability', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(
      await listMyAvailability(scope, actor, {
        from: req.query.from,
        to: req.query.to,
        kind: req.query.kind,
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/me/availability/bulk', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.status(201).json(await bulkUpsertMyAvailability(scope, actor, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/roster/me/availability/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await deleteMyAvailability(scope, actor, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/me/swaps', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await listMySwaps(scope, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/me/swaps', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.status(201).json(await createMySwap(scope, actor, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/me/swaps/:id/cancel', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await cancelMySwap(scope, actor, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/me/workers', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await listMyRosterPool(scope, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/availability', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.status(201).json(await upsertAvailability(scope, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/availability/bulk', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.status(201).json(await bulkUpsertAvailability(scope, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/roster/availability/:id', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await deleteAvailability(scope, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/workers', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(
      await listRosterPoolWorkers(scope, {
        department: req.query.department,
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/workers/:id', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(
      await getRosterWorker(scope, req.params.id, req.query.department),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/roster/workers/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(
      await updateRosterWorkerProfile(
        scope,
        req.params.id,
        req.body || {},
        actor,
      ),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/roles', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(
      await listRosterRoles(scope, { department: req.query.department }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/roster/roles', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await saveRosterRoles(scope, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/history', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(
      await listRosterHistory(scope, { department: req.query.department }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/periods/:id/archive', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await archiveRosterPeriod(scope, req.params.id, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/roster/periods/:id', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await deleteRosterPeriod(scope, req.params.id))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/periods/:id/purge', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await purgeRosterPeriod(scope, req.params.id, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/reset', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await resetRosterShifts(scope, actor, req.body || {}))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/roster/swaps', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listRosterSwaps(scope))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/roster/swaps', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.status(201).json(await createRosterSwap(scope, req.body || {}, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.patch('/api/roster/swaps/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await updateRosterSwap(scope, req.params.id, req.body || {}, actor))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/workers', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.status(201).json(await upsertWorkerRecord(req.body || {}, actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/workers/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(
      await upsertWorkerRecord(
        { ...(req.body || {}), id: req.params.id },
        actor,
        { scope },
      ),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/workers/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await deleteWorkerRecord(req.params.id, actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/seed', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    if (!actor.isOrgManager) {
      const err = new Error('רק מנהל הארגון יכול לאפס את נתוני הארגון')
      err.status = 403
      throw err
    }
    if (req.body?.confirm !== 'RESET') {
      const err = new Error('לאיפוס יש לשלוח confirm: \"RESET\"')
      err.status = 400
      throw err
    }
    res.json(
      await writeState(createSeedData(), {
        action: 'data_reset',
        actor,
        scope,
        skipManagerInvites: true,
        expectedRevision:
          req.body?.expectedRevision != null
            ? Number(req.body.expectedRevision)
            : undefined,
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/shifts/sign-off', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    const body = req.body || {}
    const expectedRevision = body.expectedRevision
    res.json(
      await signOffShiftsBulk(body.ids, body.signature, actor, {
        scope,
        expectedRevision:
          expectedRevision === undefined ? undefined : Number(expectedRevision),
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.put('/api/shifts/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    const body = req.body || {}
    const expectedRevision = body.expectedRevision
    delete body.expectedRevision
    const compact = String(req.query.compact || '') === '1'
    const saved = await upsertShift(req.params.id, body, actor, {
      scope,
      compact,
      expectedRevision:
        expectedRevision === undefined ? undefined : Number(expectedRevision),
    })
    // compact=1 → only revision + the saved shift (keeps save responses small).
    if (compact) {
      const shift =
        saved.shift ||
        (saved.history || []).find((item) => item.id === req.params.id) ||
        body
      res.json({
        revision: Number(saved.revision ?? 0),
        shift: { ...shift, id: req.params.id },
      })
      return
    }
    res.json(saved)
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/shifts/:id/versions', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listShiftVersions(req.params.id, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/shifts/:id/versions/:versionId/restore', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    const expectedRevision = req.body?.expectedRevision
    res.json(
      await restoreShiftVersion(req.params.id, req.params.versionId, actor, {
        scope,
        expectedRevision:
          expectedRevision === undefined ? undefined : Number(expectedRevision),
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/shift-handoffs', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listShiftHandoffs({ scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/shift-handoffs', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.status(201).json(await createShiftHandoff(req.body || {}, actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.patch('/api/shift-handoffs/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await updateShiftHandoff(req.params.id, req.body || {}, actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/shift-handoffs/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.json(await deleteShiftHandoff(req.params.id, actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/shifts/:id/self-heal', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    const body = req.body || {}
    const expectedRevision = body.expectedRevision
    delete body.expectedRevision
    res.json(
      await recordSelfHeal(req.params.id, body, actor, {
        scope,
        expectedRevision:
          expectedRevision === undefined ? undefined : Number(expectedRevision),
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.delete('/api/shifts/:id', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    const expectedRevision = req.query.expectedRevision
    res.json(
      await deleteShift(req.params.id, actor, {
        scope,
        expectedRevision:
          expectedRevision === undefined ? undefined : Number(expectedRevision),
      }),
    )
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/audit', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listAuditLogs({ limit: req.query.limit, ...scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.get('/api/guest-workers', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listGuestWorkers(scope))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/shifts/cross-module-check', async (req, res) => {
  try {
    const { scope } = await scopeForRequest(req)
    res.json(await listCrossModuleConflictsForShift(req.body || {}, scope))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/audit', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    res.status(201).json(await appendClientAuditEvent(req.body || {}, actor, scope))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/resend-temp-password', async (req, res) => {
  try {
    const { actor, scope } = await scopeForRequest(req)
    if (!actor.isOrgManager) {
      const err = new Error('רק מנהל הארגון יכול לאפס סיסמה של משתמש')
      err.status = 403
      throw err
    }
    const workerId = String(req.body?.workerId || '')
    if (!workerId) {
      const err = new Error('חסר מזהה עובד')
      err.status = 400
      throw err
    }
    await assertRateLimit({
      key: `reinvite:${clientKey(req)}:${workerId}`,
      limit: 5,
      windowMs: 15 * 60_000,
    })
    res.json(await resendManagerTempPassword(workerId, actor, { scope }))
  } catch (err) {
    sendError(res, err)
  }
})

app.post('/api/mail-test', async (req, res) => {
  try {
    requireSuperAdmin(req)
    const result = await sendTestEmail()
    res.json({
      ok: true,
      queued: result.queued,
      devLogged: result.devLogged,
    })
  } catch (err) {
    sendError(res, err)
  }
})

async function start() {
  await getDb('selectors')
  await ensureOrgIndexes()
  await migrateLegacyTenancy()
  await migrateInspectorsDatabase()
  await repairRosteringMetaSchema().catch((err) =>
    console.error('repairRosteringMetaSchema failed', err),
  )
  
  // Removed automatic seeding - each org starts with empty worker windows
  // and configures them manually via the UI or by running:
  // node scripts/seed-worker-windows.js (if defaults are wanted)
  
  scheduleLocalLoadRestCron()
  scheduleLocalShiftReminderCron()
  scheduleLocalBackgroundJobProcessor()
  const httpServer = createServer(app)
  // Dynamic import: socket.io is only needed for direct local runs, not on
  // Vercel where every cold start would otherwise pay for loading it.
  const { attachRealtime } = await import('./realtime.js')
  attachRealtime(httpServer)
  httpServer.listen(PORT, () => {
    console.log(`API listening on http://127.0.0.1:${PORT}`)
  })
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href

if (isDirectRun) {
  start().catch((err) => {
    console.error('Failed to start server', err)
    process.exit(1)
  })
}

export default app
