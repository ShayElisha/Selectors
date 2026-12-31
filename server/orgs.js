import {
  createHash,
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto'
import {
  getAuditCollection,
  getDb,
  getMetaCollection,
  operationalDbTargets,
  withDbTransaction,
} from './db.js'
import { appendAuditLog } from './audit.js'
import { isValidImageDataUrl } from './imageDataUrl.js'
import { piiLookupCandidates, sealWorkerPii } from './piiCrypto.js'
import {
  sendModulesOpenedEmail,
  sendNewOrganizationAdminEmail,
  sendOrganizationApprovedEmail,
  sendOrganizationCreatedEmail,
  sendOrganizationRejectedEmail,
  sendRegistrationCodeEmail,
  sendTempPasswordEmail,
} from './mail.js'
import {
  generateTempPassword,
  hashPassword,
  tempPasswordExpired,
  tempPasswordExpiresAt,
  validatePasswordRules,
  verifyPassword,
} from './password.js'

const ORG_COLLECTION = 'organizations'
const ACCOUNT_COLLECTION = 'accounts'
const OPERATIONAL_COLLECTIONS = [
  'workers',
  'lanes',
  'shifts',
  'certifications',
  'briefing_sections',
  'questions',
  'customs_brokers',
  'shift_models',
  'shift_versions',
  'shift_handoff_notes',
]

export function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '')
}

function normalizeEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase()
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email))
}

function passwordsMatch(left, right) {
  const a = createHash('sha256').update(String(left)).digest()
  const b = createHash('sha256').update(String(right)).digest()
  return timingSafeEqual(a, b)
}

function httpError(message, status, sessionFailureCategory) {
  const err = new Error(message)
  err.status = status
  // Internal diagnostic category only; sendError never exposes this field.
  if (sessionFailureCategory) err.sessionFailureCategory = sessionFailureCategory
  return err
}

/** Uniform auth failure — never reveal whether the phone/password/account exists. */
const AUTH_FAIL_MESSAGE = 'מספר הטלפון או הסיסמה אינם נכונים'
const REGISTER_FAIL_MESSAGE = 'לא ניתן להשלים את ההרשמה עם הפרטים שהוזנו'

async function bumpAccountTokenVersion(accountId) {
  if (!accountId) return 0
  const col = await accounts()
  const updated = await col.findOneAndUpdate(
    { _id: String(accountId) },
    {
      $inc: { tokenVersion: 1 },
      $set: { updatedAt: new Date().toISOString() },
    },
    { returnDocument: 'after' },
  )
  return Number(updated?.tokenVersion || 1)
}

function emptyModules() {
  return {
    selectors: false,
    inspectors: false,
    security: false,
    rostering: false,
  }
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
  return null
}

async function organizations() {
  const db = await getDb()
  return db.collection(ORG_COLLECTION)
}

async function accounts() {
  const db = await getDb()
  return db.collection(ACCOUNT_COLLECTION)
}

export async function ensureOrgIndexes() {
  const accountCol = await accounts()
  await accountCol.createIndex({ phone: 1 }, { unique: true })
  const orgCol = await organizations()
  await orgCol.createIndex(
    { legacy: 1 },
    { unique: true, partialFilterExpression: { legacy: true } },
  )
}

export async function getOrganization(id) {
  if (!id) return null
  const col = await organizations()
  return col.findOne({ _id: String(id) })
}

async function findAccountByPhone(phone) {
  const col = await accounts()
  return col.findOne({ phone: normalizePhone(phone) })
}

function normalizeStaffKind(value) {
  if (
    value === 'inspector' ||
    value === 'selector' ||
    value === 'security' ||
    value === 'roster'
  ) {
    return value
  }
  return 'selector'
}

/**
 * Org managers see every module opened for the organization.
 * Other managers/workers see only their staffKind side.
 */
function modulesForAccount(account, org) {
  const enabled = publicModules(org.modules)
  if (account?.isOrgManager) return enabled
  if (account?.allowedModules && typeof account.allowedModules === 'object') {
    return {
      selectors: Boolean(enabled.selectors && account.allowedModules.selectors),
      inspectors: Boolean(enabled.inspectors && account.allowedModules.inspectors),
      security: Boolean(enabled.security && account.allowedModules.security),
      rostering: Boolean(enabled.rostering && account.allowedModules.rostering),
    }
  }
  if (account?.staffKind === 'inspector') {
    return {
      selectors: false,
      inspectors: enabled.inspectors,
      security: false,
      rostering: false,
    }
  }
  if (account?.staffKind === 'security') {
    return {
      selectors: false,
      inspectors: false,
      security: enabled.security,
      rostering: false,
    }
  }
  if (account?.staffKind === 'roster') {
    return {
      selectors: false,
      inspectors: false,
      security: false,
      rostering: enabled.rostering,
    }
  }
  return {
    selectors: enabled.selectors,
    inspectors: false,
    security: false,
    rostering: false,
  }
}

/** True when any module DB still marks this phone as מנהל ארגון. */
async function workerMarksPhoneOrgManager(orgId, phone) {
  const normalized = normalizePhone(phone)
  if (!orgId || !normalized) return false
  for (const target of operationalDbTargets()) {
    try {
      const db = await getDb(target)
      const hit = await db.collection('workers').findOne({
        orgId: String(orgId),
        isOrgManager: true,
        $or: [{ phone: normalized }, { phone: String(phone || '') }],
      })
      if (hit) return true
    } catch (err) {
      console.error(
        `[orgs] org-manager worker lookup failed for ${target}:`,
        err?.message || err,
      )
    }
  }
  return false
}

/**
 * Repair accounts whose isOrgManager flag was wiped by an older cross-module
 * sync, so org managers again receive every enabled module on login/refresh.
 */
async function ensureOrgManagerFlag(account, org) {
  if (!account || !org) return account
  if (accountLoginRole(account) === 'worker') return account
  if (account.isOrgManager) return account

  const accountCol = await accounts()
  // Only an explicit org-manager marking on a worker record repairs the flag.
  // Being the primary account or the sole manager must not auto-promote:
  // that made demotion impossible and let an unauthenticated login attempt
  // mutate privileges.
  const shouldPromote = await workerMarksPhoneOrgManager(org._id, account.phone)

  if (!shouldPromote) return account

  await accountCol.updateOne(
    { _id: account._id },
    { $set: { isOrgManager: true, updatedAt: new Date().toISOString() } },
  )
  return { ...account, isOrgManager: true }
}

export async function refreshManagerSession(user) {
  return refreshOrgSession(user)
}

const sessionRefreshCache = new Map()
const SESSION_REFRESH_MS = process.env.NODE_ENV === 'test' ? 0 : 8000

function sessionRefreshKey(user) {
  return `${user.id}:${user.orgId}:${Number(user.tokenVersion || 0)}:${user.module || ''}:${user.role}`
}

function copySession(session) {
  return {
    ...session,
    modules: { ...(session.modules || {}) },
  }
}

/** Refresh session for organization managers and workers. */
export async function refreshOrgSession(user) {
  if (
    !user?.orgId ||
    (user.role !== 'org_manager' && user.role !== 'worker')
  ) {
    throw httpError('נדרשת התחברות', 401)
  }
  const cacheKey = sessionRefreshKey(user)
  const cached = sessionRefreshCache.get(cacheKey)
  if (cached && Date.now() - cached.at < SESSION_REFRESH_MS) {
    return copySession(cached.session)
  }
  const org = await getOrganization(user.orgId)
  if (!org || org.deletedAt) {
    throw httpError('הארגון נמחק. יש להתחבר מחדש.', 401, 'org_unavailable')
  }
  const accountCol = await accounts()
  let account =
    (await accountCol.findOne({ _id: String(user.id), orgId: String(user.orgId) })) ||
    (await accountCol.findOne({
      phone: normalizePhone(user.phone),
      orgId: String(user.orgId),
    }))
  if (!account || (account.status && account.status !== 'active')) {
    throw httpError(
      'החשבון אינו זמין. בדקו את פרטי הכניסה או פנו למנהל המערכת.',
      401,
      'account_unavailable',
    )
  }
  const expectedVersion = Number(account.tokenVersion || 0)
  const presentedVersion = Number(user.tokenVersion || 0)
  if (presentedVersion !== expectedVersion) {
    throw httpError('ההתחברות אינה בתוקף. יש להתחבר מחדש.', 401, 'token_version')
  }
  account = await ensureOrgManagerFlag(account, org)
  const session = sessionFromAccount(account, org)
  if (user.module && session.modules[user.module]) session.module = user.module
  sessionRefreshCache.set(cacheKey, { at: Date.now(), session: copySession(session) })
  if (sessionRefreshCache.size > 200) {
    const oldest = sessionRefreshCache.keys().next().value
    if (oldest) sessionRefreshCache.delete(oldest)
  }
  return session
}

function accountLoginRole(account) {
  if (account?.role === 'worker') return 'worker'
  if (account?.role === 'org_manager') return 'org_manager'
  // Legacy accounts were managers only.
  return 'org_manager'
}

function normalizeAvatarUrl(raw) {
  if (raw == null || raw === '') return ''
  const value = String(raw)
  if (!/^data:image\/(jpeg|png|webp);base64,/i.test(value)) {
    throw httpError('תמונת הפרופיל חייבת להיות PNG, JPG או WEBP', 400)
  }
  if (value.length > 180_000) {
    throw httpError('תמונת הפרופיל גדולה מדי', 400)
  }
  return value
}

function sessionFromAccount(account, org) {
  const modules = modulesForAccount(account, org)
  const role = accountLoginRole(account)
  const avatarUrl =
    typeof account.avatarUrl === 'string' && account.avatarUrl
      ? account.avatarUrl
      : null
  return {
    id: String(account._id),
    fullName: account.fullName || '',
    phone: account.phone,
    role,
    orgId: String(org._id),
    orgName: org.name || '',
    modules,
    module: defaultModule(modules),
    isOrgManager: role === 'org_manager' ? Boolean(account.isOrgManager) : false,
    staffKind: normalizeStaffKind(account.staffKind),
    avatarUrl,
    tokenVersion: Number(account.tokenVersion || 0),
  }
}

function orgGate(org, modules = publicModules(org?.modules)) {
  if (org?.deletedAt) {
    return {
      next: 'rejected',
      message: 'הארגון נמחק. אפשר לפנות לסופר אדמין.',
    }
  }
  if (!org || org.status === 'rejected') {
    return {
      next: 'rejected',
      message: 'בקשת הארגון נדחתה. אפשר לפנות לסופר אדמין.',
    }
  }
  if (org.status === 'suspended') {
    return {
      next: 'suspended',
      message: 'הגישה לארגון מושעית. אפשר לפנות לסופר אדמין.',
    }
  }
  if (org.status !== 'approved') {
    return {
      next: 'pending_approval',
      message: 'הארגון ממתין לאישור סופר אדמין. אחרי האישור אפשר להיכנס.',
    }
  }
  if (
    !modules.selectors &&
    !modules.inspectors &&
    !modules.security &&
    !modules.rostering
  ) {
    return {
      next: 'no_modules',
      message:
        'הארגון אושר, ועדיין לא נפתח מודול. סופר אדמין צריך לבחור סלקטורים, בודקים או מאבטחים.',
    }
  }
  return null
}

function superAdminIdentity(phone) {
  const configured = normalizePhone(process.env.SUPER_ADMIN_PHONE || '')
  const password = process.env.SUPER_ADMIN_PASSWORD || ''
  if (!configured || !password) return null
  if (normalizePhone(phone) !== configured) return null
  return {
    id: 'super-admin',
    fullName: 'סופר אדמין',
    phone: configured,
    role: 'super_admin',
    orgId: null,
    orgName: null,
    modules: emptyModules(),
    module: null,
    isOrgManager: false,
    staffKind: null,
  }
}

export async function loginEmailForIdentity(identity) {
  if (identity?.role === 'super_admin') {
    const email = normalizeEmail(process.env.SUPER_ADMIN_EMAIL)
    if (isValidEmail(email)) return email
    throw httpError('SUPER_ADMIN_EMAIL לא הוגדר ככתובת מייל תקינה בשרת', 503)
  }

  const account = await findAccountByPhone(identity?.phone)
  if (!account || account.status !== 'active') {
    throw httpError('מספר הטלפון או הסיסמה אינם נכונים', 401)
  }
  const email = normalizeEmail(account.email)
  if (!isValidEmail(email)) {
    throw httpError('לא הוגדרה כתובת מייל תקינה לאימות. פנו למנהל המערכת.', 503)
  }
  return email
}

export async function refreshLoginIdentity(identity) {
  if (identity?.role === 'super_admin') {
    const refreshed = superAdminIdentity(identity.phone)
    if (!refreshed) throw httpError('נדרשת התחברות', 401)
    return refreshed
  }

  const refreshed = await refreshManagerSession(identity)
  const org = await getOrganization(refreshed.orgId)
  const blocked = orgGate(org, refreshed.modules)
  if (blocked) throw httpError(blocked.message, 401)
  return refreshed
}

export async function recordSuccessfulLogin(
  identity,
  { passwordChanged = false } = {},
) {
  await appendAuditLog({
    action: 'login',
    actor: identity,
    ...(identity.role === 'org_manager' || identity.role === 'worker'
      ? { orgId: identity.orgId, module: identity.module }
      : {}),
    details:
      identity.role === 'super_admin'
        ? 'התחברות סופר אדמין לאחר אימות דו־שלבי'
        : identity.role === 'worker'
          ? passwordChanged
            ? 'הגדרת סיסמה קבועה והתחברות עובד לאחר אימות דו־שלבי'
            : 'התחברות עובד לאחר אימות דו־שלבי'
          : passwordChanged
            ? 'הגדרת סיסמה קבועה והתחברות לאחר אימות דו־שלבי'
            : 'התחברות למערכת לאחר אימות דו־שלבי',
  })
  if (identity.role === 'org_manager' || identity.role === 'worker') {
    await touchOrgLogin(identity.orgId)
  }
}

const PENDING_REGISTRATION_MS = 30 * 60_000
const PENDING_REGISTRATION_MAX_ATTEMPTS = 5

async function pendingRegistrations() {
  const db = await getDb()
  const col = db.collection('pending_registrations')
  await col
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch(() => {})
  return col
}

function registrationCodeHash(registrationId, code) {
  const secret = String(process.env.SESSION_SECRET || '')
  return createHmac('sha256', secret || 'registration')
    .update(`${registrationId}:${code}`)
    .digest('hex')
}

function maskEmailHint(email) {
  const [local, domain] = String(email).split('@')
  const visible = local.length > 1 ? `${local[0]}***${local.at(-1)}` : '*'
  return `${visible}@${domain}`
}

/**
 * Step 1 of registration: validate and email a one-time code to the address
 * being registered. No organization or account is created yet, so an
 * attacker cannot squat someone else's phone/email or flood the approval
 * queue without proving control of the mailbox.
 */
export async function registerOrganization(body) {
  const name = String(body?.organizationName || '').trim()
  const fullName = String(body?.fullName || '').trim()
  const phone = normalizePhone(body?.phone)
  const email = normalizeEmail(body?.email)
  const password = typeof body?.password === 'string' ? body.password : ''
  const passwordConfirm =
    typeof body?.passwordConfirm === 'string' ? body.passwordConfirm : ''

  if (name.length < 2) throw httpError('נא להזין שם ארגון', 400)
  if (fullName.length < 2) throw httpError('נא להזין שם מנהל', 400)
  if (phone.length < 9) throw httpError('נא להזין מספר טלפון תקין', 400)
  if (!isValidEmail(email)) throw httpError('נא להזין כתובת מייל תקינה', 400)
  const ruleError = validatePasswordRules(password)
  if (ruleError) throw httpError(ruleError, 400)
  if (password !== passwordConfirm) throw httpError('אימות הסיסמה אינו תואם', 400)

  const registrationId = randomUUID()
  const genericNext = {
    ok: true,
    next: 'verify_email',
    registrationId,
    emailHint: maskEmailHint(email),
    message: 'שלחנו קוד אימות למייל. הזינו אותו כדי להשלים את ההרשמה.',
  }

  // Already-registered phone (or the super admin's): same response shape,
  // but no code is sent and nothing is stored, so existence is not revealed
  // and the real owner's mailbox is not spammed.
  if (superAdminIdentity(phone) || (await findAccountByPhone(phone))) {
    await hashPassword(password)
    return genericNext
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const col = await pendingRegistrations()
  // One pending registration per phone/email.
  await col.deleteMany({ $or: [{ phone }, { email }] })
  await col.insertOne({
    _id: registrationId,
    organizationName: name,
    fullName,
    phone,
    email,
    passwordHash: await hashPassword(password),
    codeHash: registrationCodeHash(registrationId, code),
    attempts: 0,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + PENDING_REGISTRATION_MS),
  })
  try {
    await sendRegistrationCodeEmail({
      to: email,
      fullName,
      organizationName: name,
      code,
    })
  } catch (err) {
    await col.deleteOne({ _id: registrationId })
    console.error('[mail] registration code email failed', err?.message || err)
    throw httpError('שליחת קוד האימות למייל נכשלה. נסו שוב בעוד רגע.', 503)
  }
  return genericNext
}

/** Step 2: verify the emailed code, then create the pending organization. */
export async function verifyOrganizationRegistration(registrationId, code) {
  const id = typeof registrationId === 'string' ? registrationId : ''
  const value = typeof code === 'string' ? code.trim() : ''
  const fail = () => httpError('קוד האימות שגוי או שפג תוקפו', 401)
  if (!id || id.length > 64 || !/^\d{6}$/.test(value)) throw fail()

  const col = await pendingRegistrations()
  const pending = await col.findOneAndUpdate(
    {
      _id: id,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: PENDING_REGISTRATION_MAX_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: 'before' },
  )
  const doc = pending?.codeHash ? pending : pending?.value
  if (!doc?.codeHash) throw fail()
  const expected = Buffer.from(registrationCodeHash(id, value), 'hex')
  const actual = Buffer.from(String(doc.codeHash), 'hex')
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw fail()
  }
  const consumed = await col.deleteOne({ _id: id, codeHash: doc.codeHash })
  if (consumed.deletedCount !== 1) throw fail()

  if (superAdminIdentity(doc.phone) || (await findAccountByPhone(doc.phone))) {
    throw httpError(REGISTER_FAIL_MESSAGE, 400)
  }

  const now = new Date().toISOString()
  const orgId = randomUUID()
  const orgCol = await organizations()
  const accountCol = await accounts()
  await orgCol.insertOne({
    _id: orgId,
    name: doc.organizationName,
    status: 'pending',
    modules: emptyModules(),
    createdAt: now,
    updatedAt: now,
  })
  await accountCol.insertOne({
    _id: randomUUID(),
    orgId,
    fullName: doc.fullName,
    phone: doc.phone,
    email: doc.email,
    emailVerifiedAt: now,
    passwordHash: doc.passwordHash,
    mustChangePassword: false,
    status: 'active',
    isOrgManager: true,
    staffKind: 'selector',
    role: 'org_manager',
  })

  let mailed = false
  try {
    const sent = await sendOrganizationCreatedEmail({
      to: doc.email,
      fullName: doc.fullName,
      organizationName: doc.organizationName,
    })
    mailed = Boolean(sent?.queued)
  } catch (err) {
    console.error('[mail] organization created email failed', err?.message || err)
  }
  try {
    await sendNewOrganizationAdminEmail({
      organizationName: doc.organizationName,
      managerName: doc.fullName,
      phone: doc.phone,
      email: doc.email,
    })
  } catch (err) {
    console.error('[mail] new organization notice failed', err?.message || err)
  }

  return {
    ok: true,
    message: mailed
      ? 'הבקשה נשלחה למייל. אפשר להיכנס אחרי שאישור סופר אדמין יפתח מודול לארגון.'
      : 'הבקשה נשלחה. אפשר להיכנס אחרי שאישור סופר אדמין יפתח מודול לארגון.',
  }
}

export async function listOrganizations() {
  await purgeExpiredOrganizations()
  const orgCol = await organizations()
  const accountCol = await accounts()
  const orgs = await orgCol.find({}).sort({ createdAt: -1 }).toArray()
  const orgIds = orgs.map((org) => org._id)
  const managers = await accountCol
    .find({ orgId: { $in: orgIds }, status: 'active' })
    .toArray()
  const managersByOrg = new Map()
  for (const account of managers) {
    const list = managersByOrg.get(account.orgId) ?? []
    list.push(account)
    managersByOrg.set(account.orgId, list)
  }
  return orgs.map((org) => {
    const list = managersByOrg.get(org._id) ?? []
    const manager =
      list.find((account) => String(account._id) === String(org.primaryAccountId)) ||
      list[0]
    return orgSummary(org, manager)
  })
}

export async function reviewOrganization(id, patch) {
  const orgCol = await organizations()
  const org = await orgCol.findOne({ _id: String(id) })
  if (!org) throw httpError('הארגון לא נמצא', 404)

  const next = {}
  if (patch?.status != null) {
    const status = String(patch.status)
    if (
      status !== 'approved' &&
      status !== 'rejected' &&
      status !== 'pending' &&
      status !== 'suspended'
    ) {
      throw httpError('סטטוס לא תקין', 400)
    }
    if (org.deletedAt) throw httpError('הארגון ממתין לשחזור או למחיקה סופית', 400)
    const now = new Date().toISOString()
    next.status = status
    next.reviewedAt = now
    if (status === 'approved') next.approvedAt = now
    if (status === 'rejected') next.rejectedAt = now
    if (status === 'suspended') next.suspendedAt = now
  }
  if (patch?.modules != null) {
    next.modules = {
      selectors: Boolean(patch.modules.selectors),
      inspectors: Boolean(patch.modules.inspectors),
      security: Boolean(patch.modules.security),
      rostering: Boolean(patch.modules.rostering),
    }
  }
  const managerEmailPatch =
    patch?.managerEmail != null ? String(patch.managerEmail) : null
  if (Object.keys(next).length === 0 && managerEmailPatch == null) {
    throw httpError('אין שינוי לעדכון', 400)
  }

  let saved = org
  if (Object.keys(next).length > 0) {
    next.updatedAt = new Date().toISOString()
    await orgCol.updateOne({ _id: org._id }, { $set: next })
    saved = await orgCol.findOne({ _id: org._id })
  }
  if (managerEmailPatch != null) {
    await setOrganizationManagerEmail(String(org._id), managerEmailPatch)
    saved = await orgCol.findOne({ _id: org._id })
  }
  if (next.status === 'approved' && org.status !== 'approved') {
    await notifyOrganizationApproved(saved)
  }
  if (next.status === 'rejected' && org.status !== 'rejected') {
    await notifyOrganizationRejected(saved)
  }
  if (saved?.status === 'approved' && next.modules) {
    const opened =
      (next.modules.selectors && !org.modules?.selectors) ||
      (next.modules.inspectors && !org.modules?.inspectors) ||
      (next.modules.security && !org.modules?.security) ||
      (next.modules.rostering && !org.modules?.rostering)
    if (opened) await notifyModulesOpened(saved)
  }
  const rows = await listOrganizations()
  return rows.find((row) => row.id === String(saved._id)) || null
}

/** Super-admin: set/update the primary org manager login email (MFA destination). */
export async function setOrganizationManagerEmail(orgId, emailRaw) {
  const email = normalizeEmail(emailRaw)
  if (!isValidEmail(email)) throw httpError('נא להזין כתובת מייל תקינה', 400)
  const org = await getOrganization(orgId)
  if (!org) throw httpError('הארגון לא נמצא', 404)

  const accountCol = await accounts()
  let manager = null
  if (org.primaryAccountId) {
    manager = await accountCol.findOne({
      _id: String(org.primaryAccountId),
      orgId: String(orgId),
    })
  }
  if (!manager) {
    manager = await accountCol.findOne({
      orgId: String(orgId),
      status: 'active',
      isOrgManager: true,
    })
  }
  if (!manager) {
    manager = await accountCol.findOne({
      orgId: String(orgId),
      status: 'active',
      role: { $ne: 'worker' },
    })
  }
  if (!manager) {
    manager = await accountCol.findOne({ orgId: String(orgId), status: 'active' })
  }
  if (!manager) throw httpError('לא נמצא מנהל לארגון הזה', 404)

  const previous = normalizeEmail(manager.email)
  await accountCol.updateOne(
    { _id: manager._id },
    {
      $set: {
        email,
        isOrgManager: true,
        updatedAt: new Date().toISOString(),
      },
    },
  )

  // Best-effort: keep matching worker rows in module DBs in sync for the same phone.
  const phone = normalizePhone(manager.phone)
  const sealedEmail = sealWorkerPii({ email })
  for (const target of operationalDbTargets()) {
    try {
      const db = await getDb(target)
      await db.collection('workers').updateMany(
        {
          orgId: String(orgId),
          $or: [
            { phoneLookup: { $in: piiLookupCandidates(phone) } },
            { phone },
            { phone: manager.phone },
          ],
        },
        { $set: { ...sealedEmail, isOrgManager: true } },
      )
    } catch (err) {
      console.error(
        `[orgs] manager email sync failed for ${target}:`,
        err?.message || err,
      )
    }
  }

  await appendAuditLog({
    action: 'org_manager_email',
    orgId: String(orgId),
    details: previous
      ? 'מייל מנהל הארגון עודכן'
      : 'מייל מנהל הארגון הוגדר',
  })
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export async function restoreOrganization(id) {
  const orgCol = await organizations()
  const org = await orgCol.findOne({ _id: String(id) })
  if (!org) throw httpError('הארגון לא נמצא', 404)
  if (!org.deletedAt) throw httpError('הארגון לא מסומן למחיקה', 400)
  if (Date.now() > restoreDeadline(org)) {
    throw httpError('חלון השחזור נסגר', 400)
  }
  await orgCol.updateOne(
    { _id: org._id },
    { $set: { updatedAt: new Date().toISOString() }, $unset: { deletedAt: '' } },
  )
  await appendAuditLog({
    action: 'org_restore',
    details: `שוחזר הארגון ${org.name || org._id}`,
  })
  const rows = await listOrganizations()
  return rows.find((row) => row.id === String(org._id)) || null
}

async function purgeExpiredOrganizations() {
  const orgCol = await organizations()
  const marked = await orgCol.find({ deletedAt: { $exists: true, $nin: [null, ''] } }).toArray()
  const now = Date.now()
  for (const org of marked) {
    if (restoreDeadline(org) < now) await hardDeleteOrganization(String(org._id))
  }
}

export async function extendOrganizationRestore(id) {
  const orgCol = await organizations()
  const org = await orgCol.findOne({ _id: String(id) })
  if (!org) throw httpError('הארגון לא נמצא', 404)
  if (!org.deletedAt) throw httpError('הארגון לא מסומן למחיקה', 400)
  const deleted = new Date(org.deletedAt).getTime()
  const cap = deleted + DELETE_RESTORE_MAX_MS
  const current = restoreDeadline(org)
  if (current >= cap) throw httpError('חלון השחזור כבר באורך המרבי', 400)
  const next = Math.min(current + 7 * DAY_MS, cap)
  const restoreUntil = new Date(next).toISOString()
  await orgCol.updateOne(
    { _id: org._id },
    { $set: { restoreUntil, updatedAt: new Date().toISOString() } },
  )
  await appendAuditLog({
    action: 'org_restore',
    details: `חלון השחזור של ${org.name || org._id} הוארך`,
  })
  const rows = await listOrganizations()
  return rows.find((row) => row.id === String(org._id)) || null
}

export async function purgeOrganization(id, body = {}) {
  const orgCol = await organizations()
  const org = await orgCol.findOne({ _id: String(id) })
  if (!org) throw httpError('הארגון לא נמצא', 404)
  if (!org.deletedAt) throw httpError('קודם מסמנים את הארגון למחיקה', 400)
  const confirmName = String(body.confirmName || '').trim()
  if (confirmName !== String(org.name || '').trim()) {
    throw httpError('שם הארגון אינו תואם', 400)
  }
  const expected = process.env.SUPER_ADMIN_PASSWORD || ''
  if (!passwordsMatch(String(body.password || ''), expected)) {
    throw httpError('סיסמת סופר אדמין שגויה', 401)
  }
  await hardDeleteOrganization(String(org._id))
  return { ok: true }
}

export async function deleteOrganization(id) {
  const orgId = String(id || '')
  if (!orgId) throw httpError('חסר מזהה ארגון', 400)
  const orgCol = await organizations()
  const org = await orgCol.findOne({ _id: orgId })
  if (!org) throw httpError('הארגון לא נמצא', 404)

  const now = new Date().toISOString()
  await orgCol.updateOne(
    { _id: orgId },
    { $set: { deletedAt: now, updatedAt: now } },
  )
  await appendAuditLog({
    action: 'org_delete',
    details: `סומן למחיקה הארגון ${org.name || orgId}. אפשר לשחזר בתוך 7 ימים.`,
  })
  return { ok: true, deletedAt: now }
}

async function hardDeleteOrganization(id) {
  const orgId = String(id || '')
  if (!orgId) return
  const orgCol = await organizations()
  const org = await orgCol.findOne({ _id: orgId })
  if (!org) return

  const targets = ['selectors']
  if (process.env.MONGODB_URI_INSPECTORS?.trim()) targets.push('inspectors')
  if (process.env.MONGODB_URI_SECURITY?.trim()) targets.push('security')
  if (process.env.MONGODB_URI_ROSTERING?.trim()) targets.push('rostering')
  for (const target of targets) {
    const db = await getDb(target)
    for (const name of OPERATIONAL_COLLECTIONS) {
      await db.collection(name).deleteMany({ orgId })
    }
    const meta = await getMetaCollection(target)
    await meta.deleteMany({ _id: { $regex: `^${escapeRegex(orgId)}:` } })
    const audit = await getAuditCollection(target)
    await audit.deleteMany({ orgId })
  }

  const accountCol = await accounts()
  await withDbTransaction(async (session) => {
    const opts = session ? { session } : {}
    await accountCol.deleteMany({ orgId }, opts)
    await orgCol.deleteOne({ _id: orgId }, opts)
  })

  await appendAuditLog({
    action: 'org_delete',
    details: `נמחק הארגון ${org.name || orgId}`,
  })
  return { ok: true }
}

async function managerForMail(org) {
  const accountCol = await accounts()
  const managers = await accountCol
    .find({ orgId: String(org._id), status: 'active' })
    .toArray()
  return (
    managers.find((account) => account.isOrgManager && isValidEmail(account.email)) ||
    managers.find((account) => isValidEmail(account.email)) ||
    null
  )
}

async function notifyOrganizationRejected(org) {
  const manager = await managerForMail(org)
  if (!manager) return
  try {
    await sendOrganizationRejectedEmail({
      to: normalizeEmail(manager.email),
      fullName: manager.fullName || '',
      organizationName: org.name || '',
    })
  } catch (err) {
    console.error('[mail] organization rejected email failed', err?.message || err)
  }
}

async function notifyModulesOpened(org) {
  const manager = await managerForMail(org)
  if (!manager) return
  try {
    await sendModulesOpenedEmail({
      to: normalizeEmail(manager.email),
      fullName: manager.fullName || '',
      organizationName: org.name || '',
      modules: publicModules(org.modules),
    })
  } catch (err) {
    console.error('[mail] modules email failed', err?.message || err)
  }
}

async function notifyOrganizationApproved(org) {
  const accountCol = await accounts()
  const managers = await accountCol
    .find({ orgId: String(org._id), status: 'active' })
    .toArray()
  const manager =
    managers.find((account) => account.isOrgManager && isValidEmail(account.email)) ||
    managers.find((account) => isValidEmail(account.email))
  if (!manager) return
  try {
    await sendOrganizationApprovedEmail({
      to: normalizeEmail(manager.email),
      fullName: manager.fullName || '',
      organizationName: org.name || '',
    })
  } catch (err) {
    console.error('[mail] organization approved email failed', err?.message || err)
  }
}

const MAX_PASSWORD_CODE_ATTEMPTS = 10

async function registerFailedPasswordCodeAttempt(account) {
  const col = await accounts()
  const updated = await col.findOneAndUpdate(
    { _id: account._id },
    { $inc: { passwordCodeAttempts: 1 } },
    { returnDocument: 'after' },
  )
  const attempts = Number(
    updated?.passwordCodeAttempts ??
      Number(account.passwordCodeAttempts || 0) + 1,
  )
  if (attempts >= MAX_PASSWORD_CODE_ATTEMPTS) {
    // Burn the outstanding codes; a manager must issue a fresh one.
    await col.updateOne(
      { _id: account._id },
      {
        $set: { passwordExpiresAt: new Date(0).toISOString() },
        $unset: { passwordResetHash: '', passwordResetExpiresAt: '' },
      },
    )
  }
}

/**
 * Apply a new permanent password after MFA succeeded. Bumps tokenVersion so
 * every other session is revoked at the moment the password actually changes.
 */
export async function applyPendingPasswordChange(accountId, pendingPasswordHash) {
  if (!accountId || !pendingPasswordHash) return null
  const col = await accounts()
  await col.updateOne(
    { _id: String(accountId) },
    {
      $set: {
        passwordHash: pendingPasswordHash,
        mustChangePassword: false,
        passwordCodeAttempts: 0,
      },
      $unset: {
        passwordExpiresAt: '',
        passwordResetHash: '',
        passwordResetExpiresAt: '',
      },
    },
  )
  return bumpAccountTokenVersion(accountId)
}

export async function authenticateManager(phoneRaw, credentials = {}) {
  const phone = normalizePhone(phoneRaw)
  if (!phone) throw httpError('נא להזין מספר טלפון', 400)

  const superAdmin = superAdminIdentity(phone)
  let account = superAdmin ? null : await findAccountByPhone(phone)
  const password = typeof credentials.password === 'string' ? credentials.password : ''
  if (!password) return { next: 'login', phone }

  if (!superAdmin && !account) {
    // Spend the same scrypt work as a real account check so response
    // timing does not reveal whether the phone is registered.
    await verifyPassword(
      password.slice(0, 256),
      'scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    )
    throw httpError('מספר הטלפון או הסיסמה אינם נכונים', 401)
  }

  const org = account ? await getOrganization(account.orgId) : null
  if (account && !org) throw httpError('הארגון לא נמצא', 401)
  if (account && account.status !== 'active') {
    throw httpError('מספר הטלפון או הסיסמה אינם נכונים', 401)
  }

  const identity = superAdmin || sessionFromAccount(account, org)
  const storedHash = superAdmin ? '' : account.passwordHash || ''
  const mustChangePassword = superAdmin ? false : Boolean(account.mustChangePassword)
  const newPassword =
    typeof credentials.newPassword === 'string' ? credentials.newPassword : ''
  const newPasswordConfirm =
    typeof credentials.newPasswordConfirm === 'string'
      ? credentials.newPasswordConfirm
      : typeof credentials.passwordConfirm === 'string'
        ? credentials.passwordConfirm
        : ''

  if (superAdmin) {
    const expected = process.env.SUPER_ADMIN_PASSWORD || ''
    if (!passwordsMatch(password, expected)) throw httpError(AUTH_FAIL_MESSAGE, 401)
    if (!credentials.deferLoginAudit) await recordSuccessfulLogin(identity)
    return identity
  }

  if (!storedHash) {
    throw httpError(AUTH_FAIL_MESSAGE, 401)
  }
  // Temp/reset codes are 6 digits; permanent passwords can never be, so a
  // 6-digit submission while a code is active counts against a global
  // per-account cap. Distributed guessing across IPs cannot bypass it.
  const codeIsActive =
    mustChangePassword ||
    (Boolean(account.passwordResetHash) &&
      !tempPasswordExpired(account.passwordResetExpiresAt))
  const submittingCode = /^\d{6}$/.test(password)
  if (
    submittingCode &&
    codeIsActive &&
    Number(account.passwordCodeAttempts || 0) >= MAX_PASSWORD_CODE_ATTEMPTS
  ) {
    throw httpError(AUTH_FAIL_MESSAGE, 401)
  }
  let ok = await verifyPassword(password, storedHash)
  let usingPasswordReset = false
  if (!ok) {
    const resetHash = account.passwordResetHash || ''
    const resetValid =
      Boolean(resetHash) &&
      !tempPasswordExpired(account.passwordResetExpiresAt) &&
      (await verifyPassword(password, resetHash))
    if (!resetValid) {
      if (submittingCode && codeIsActive) {
        await registerFailedPasswordCodeAttempt(account)
      }
      throw httpError(AUTH_FAIL_MESSAGE, 401)
    }
    usingPasswordReset = true
  }
  if (
    !usingPasswordReset &&
    mustChangePassword &&
    tempPasswordExpired(account.passwordExpiresAt)
  ) {
    throw httpError('הסיסמה הזמנית פגה אחרי 24 שעות. בקשו סיסמה חדשה.', 400)
  }

  const blocked = orgGate(org, modulesForAccount(account, org))
  if (blocked) return { ...blocked, phone }

  if (mustChangePassword || usingPasswordReset) {
    if (!newPassword) return { next: 'change_password', phone }
    const ruleError = validatePasswordRules(newPassword)
    if (ruleError) throw httpError(ruleError, 400)
    if (newPassword !== newPasswordConfirm) throw httpError('אימות הסיסמה אינו תואם', 400)
    if (newPassword === password) {
      throw httpError('יש לבחור סיסמה קבועה שונה מהסיסמה הזמנית', 400)
    }
    // Do not save yet: the new password is applied only after the email
    // MFA challenge succeeds (applyPendingPasswordChange), so knowing a
    // temp/reset code alone cannot lock the real owner out.
    const pendingPasswordHash = await hashPassword(newPassword)
    return { ...identity, pendingPasswordHash, passwordChanged: true }
  }

  if (!credentials.deferLoginAudit) await recordSuccessfulLogin(identity)
  return identity
}

async function touchOrgLogin(orgId) {
  if (!orgId) return
  const orgCol = await organizations()
  await orgCol.updateOne(
    { _id: String(orgId) },
    { $set: { lastLoginAt: new Date().toISOString() } },
  )
}

const DAY_MS = 24 * 60 * 60 * 1000
const DELETE_RESTORE_MS = 7 * DAY_MS
const DELETE_RESTORE_MAX_MS = 28 * DAY_MS

function restoreDeadline(org) {
  const deleted = new Date(org?.deletedAt || '').getTime()
  if (!Number.isFinite(deleted)) return 0
  const base = deleted + DELETE_RESTORE_MS
  const extra = org?.restoreUntil ? new Date(org.restoreUntil).getTime() : 0
  return Math.max(base, Number.isFinite(extra) ? extra : 0)
}

function orgSummary(org, manager) {
  return {
    id: String(org._id),
    name: org.name || '',
    status: org.deletedAt ? 'deleted' : org.status || 'pending',
    modules: publicModules(org.modules),
    createdAt: org.createdAt || '',
    approvedAt: org.approvedAt || '',
    rejectedAt: org.rejectedAt || '',
    suspendedAt: org.suspendedAt || '',
    lastLoginAt: org.lastLoginAt || '',
    deletedAt: org.deletedAt || '',
    restoreUntil: org.restoreUntil || '',
    manager: manager
      ? {
          fullName: manager.fullName || '',
          phone: manager.phone || '',
          email: manager.email || '',
        }
      : null,
  }
}

export async function requestAccountPasswordReset(phoneRaw) {
  const phone = normalizePhone(phoneRaw)
  if (!phone) throw httpError('נא להזין מספר טלפון', 400)
  const generic = {
    ok: true,
    message: 'אם המספר רשום במערכת, נשלח קוד איפוס למייל המשויך.',
  }
  const started = Date.now()
  const padResponse = async () => {
    // Keep response timing similar whether or not the phone exists.
    const elapsed = Date.now() - started
    const minMs = 400
    if (elapsed < minMs) {
      await new Promise((resolve) => setTimeout(resolve, minMs - elapsed))
    }
  }
  if (superAdminIdentity(phone)) {
    await padResponse()
    return generic
  }

  const account = await findAccountByPhone(phone)
  if (!account || account.status === 'inactive' || !isValidEmail(account.email)) {
    await padResponse()
    return generic
  }

  const tempPassword = generateTempPassword()
  try {
    await sendTempPasswordEmail({
      to: account.email,
      fullName: account.fullName,
      tempPassword,
      reason: 'reset',
    })
  } catch (e) {
    // Same generic 200 as "unknown phone" — never reveal that the account exists.
    console.error('password reset mail failed', e)
    await padResponse()
    return generic
  }

  // Keep the current password and existing sessions intact until the code
  // is actually used; otherwise anyone who knows a phone number could log
  // the owner out repeatedly just by requesting resets.
  const passwordResetHash = await hashPassword(tempPassword)
  const col = await accounts()
  await col.updateOne(
    { _id: account._id },
    {
      $set: {
        passwordResetHash,
        passwordResetExpiresAt: new Date(
          Date.now() + 60 * 60_000,
        ).toISOString(),
        passwordCodeAttempts: 0,
      },
    },
  )
  await appendAuditLog({
    action: 'password_reset',
    actor: {
      id: String(account._id),
      fullName: account.fullName,
      phone: account.phone,
    },
    orgId: account.orgId,
    // Do not include the mailbox address — prevents enumeration via audit leaks.
    details: 'קוד איפוס סיסמה נשלח למייל המשויך לחשבון',
  })
  await padResponse()
  return generic
}

export async function upsertManagerAccount({
  orgId,
  workerId,
  fullName,
  phone,
  email,
  passwordHash,
  mustChangePassword,
  staffKind,
  isOrgManager,
  role,
}) {
  const normalized = normalizePhone(phone)
  if (!orgId || !normalized) return
  const col = await accounts()
  const existing = await col.findOne({ phone: normalized })
  if (existing && String(existing.orgId) !== String(orgId)) {
    throw httpError(`מספר הטלפון של ${fullName || 'המשתמש'} שייך לארגון אחר`, 409)
  }
  const loginRole = role === 'worker' ? 'worker' : 'org_manager'
  const nextEmail = normalizeEmail(email)
  const fields = {
    orgId: String(orgId),
    fullName: String(fullName || ''),
    phone: normalized,
    status: 'active',
    role: loginRole,
  }
  // Keep an existing login email when a module-local worker row has none.
  if (isValidEmail(nextEmail)) {
    fields.email = nextEmail
  } else if (!existing || !isValidEmail(existing.email)) {
    fields.email = nextEmail
  }
  if (passwordHash) {
    fields.passwordHash = passwordHash
    fields.mustChangePassword = Boolean(mustChangePassword)
    if (mustChangePassword) {
      fields.passwordExpiresAt = tempPasswordExpiresAt()
      fields.passwordCodeAttempts = 0
    }
    else fields.passwordExpiresAt = ''
  }
  if (
    staffKind === 'inspector' ||
    staffKind === 'selector' ||
    staffKind === 'security'
  ) {
    fields.staffKind = staffKind
  }
  if (typeof isOrgManager === 'boolean') {
    fields.isOrgManager = loginRole === 'org_manager' ? Boolean(isOrgManager) : false
  }
  if (existing) {
    await col.updateOne({ _id: existing._id }, { $set: fields })
    return
  }
  await col.insertOne({
    _id: workerId ? String(workerId) : randomUUID(),
    mustChangePassword: Boolean(mustChangePassword),
    passwordHash: passwordHash || '',
    isOrgManager: loginRole === 'org_manager' ? Boolean(isOrgManager) : false,
    staffKind: normalizeStaffKind(staffKind),
    role: loginRole,
    ...fields,
  })
}

/**
 * Revoke login for a worker/manager account and bump tokenVersion so existing
 * sessions stop working on the next authenticated request.
 */
export async function disableWorkerAccount(orgId, workerId, phoneRaw = '') {
  if (!orgId) return
  const col = await accounts()
  const phone = normalizePhone(phoneRaw)
  const clauses = []
  if (workerId) clauses.push({ _id: String(workerId) })
  if (phone) clauses.push({ phone })
  if (clauses.length === 0) return
  await col.updateMany(
    { orgId: String(orgId), $or: clauses },
    {
      $set: { status: 'inactive', updatedAt: new Date().toISOString() },
      $inc: { tokenVersion: 1 },
    },
  )
}

export async function ensureLegacyManagerAccounts(orgId, workers) {
  const col = await accounts()
  for (const worker of workers || []) {
    if (!worker?.isManager || worker.status === 'inactive') continue
    const phone = normalizePhone(worker.phone)
    if (!phone || superAdminIdentity(phone)) continue
    const existing = await col.findOne({ phone })
    if (existing && String(existing.orgId) !== String(orgId)) continue
    if (existing?.passwordHash) continue
    try {
      await upsertManagerAccount({
        orgId,
        workerId: worker.id,
        fullName: worker.fullName,
        phone,
        email: worker.email,
        passwordHash: worker.passwordHash || existing?.passwordHash || '',
        mustChangePassword: Boolean(worker.mustChangePassword),
      })
    } catch (err) {
      if (err.status !== 409) throw err
    }
  }
}

export async function createLegacyOrganization(workers) {
  const orgCol = await organizations()
  const existing = await orgCol.findOne({ legacy: true })
  if (existing) {
    await ensureLegacyManagerAccounts(existing._id, workers)
    return String(existing._id)
  }

  const now = new Date().toISOString()
  const orgId = randomUUID()
  await orgCol.insertOne({
    _id: orgId,
    name: 'הארגון הקיים',
    status: 'approved',
    legacy: true,
    modules: {
      selectors: true,
      inspectors: true,
      security: false,
      rostering: false,
    },
    createdAt: now,
    updatedAt: now,
  })

  for (const worker of workers || []) {
    if (!worker?.isManager || worker.status === 'inactive') continue
    const phone = normalizePhone(worker.phone)
    if (!phone || superAdminIdentity(phone)) continue
    try {
      await upsertManagerAccount({
        orgId,
        workerId: worker.id,
        fullName: worker.fullName,
        phone,
        email: worker.email,
        passwordHash: worker.passwordHash || '',
        mustChangePassword: Boolean(worker.mustChangePassword),
      })
    } catch (err) {
      if (err.status !== 409) throw err
    }
  }
  return orgId
}

export function publicAssignmentModes(org) {
  const raw =
    org?.assignmentModes && typeof org.assignmentModes === 'object'
      ? org.assignmentModes
      : {}
  return {
    selectors: raw.selectors === 'single' ? 'single' : 'rounds',
    inspectors: raw.inspectors === 'rounds' ? 'rounds' : 'single',
    security: raw.security === 'single' ? 'single' : 'rounds',
    rostering: raw.rostering === 'rounds' ? 'rounds' : 'single',
  }
}

function assignmentModeLabel(mode) {
  return mode === 'rounds' ? 'שיבוץ בסבבים' : 'שיבוץ אחד לכל המשמרת'
}

const ROUND_CHOICES = [60, 90, 120, 180]

export function publicRoundMinutes(org) {
  const raw = org?.roundMinutes || {}
  const pick = (value) =>
    ROUND_CHOICES.includes(Number(value)) ? Number(value) : 120
  return {
    selectors: pick(raw.selectors),
    inspectors: pick(raw.inspectors),
    security: pick(raw.security),
    rostering: pick(raw.rostering),
  }
}

export function publicStaggerRounds(org) {
  const raw =
    org?.staggerRounds && typeof org.staggerRounds === 'object'
      ? org.staggerRounds
      : {}
  return {
    selectors: raw.selectors === true,
    inspectors: raw.inspectors === true,
    security: raw.security === true,
    rostering: raw.rostering === true,
  }
}

export function publicSelectorRoundHours(org) {
  const raw =
    org?.selectorRoundHours && typeof org.selectorRoundHours === 'object'
      ? org.selectorRoundHours
      : {}
  const byShift = {}
  const src =
    raw.byShift && typeof raw.byShift === 'object' ? raw.byShift : {}
  for (const [shiftId, value] of Object.entries(src)) {
    const id = String(shiftId || '').trim()
    if (!id || !Array.isArray(value)) continue
    const points = [
      ...new Set(
        value
          .map((item) => Number(item))
          .filter((n) => Number.isFinite(n) && n >= 0)
          .map((n) => Math.round(n)),
      ),
    ].sort((a, b) => a - b)
    if (points.length > 0) byShift[id] = points
  }
  return {
    enabled: raw.enabled === true,
    byShift,
  }
}

export async function readOrgAssignmentSettings(orgId) {
  const org = await getOrganization(orgId)
  if (!org) throw httpError('הארגון לא נמצא', 404)
  return {
    modules: publicModules(org.modules),
    assignmentModes: publicAssignmentModes(org),
    roundMinutes: publicRoundMinutes(org),
    staggerRounds: publicStaggerRounds(org),
    selectorRoundHours: publicSelectorRoundHours(org),
    organization: publicOrgProfile(org),
  }
}

export function listOrgPortalContacts(org) {
  const raw = Array.isArray(org?.portalContacts) ? org.portalContacts : []
  const out = []
  const seenPhones = new Set()
  for (const item of raw) {
    if (out.length >= 20) break
    const name = String(item?.name || '').trim()
    const role = String(item?.role || '').trim().slice(0, 40)
    const phone = normalizePhone(item?.phone)
    if (name.length < 2 || name.length > 60) continue
    if (phone.length < 9) continue
    if (seenPhones.has(phone)) continue
    seenPhones.add(phone)
    out.push({
      id: String(item?.id || randomUUID()),
      name,
      role,
      phone,
    })
  }
  return out
}

function normalizePortalContactsInput(raw) {
  if (raw == null) return null
  if (!Array.isArray(raw)) throw httpError('רשימת אנשי קשר אינה תקינה', 400)
  if (raw.length > 20) throw httpError('ניתן לשמור עד 20 אנשי קשר', 400)
  const out = []
  const seenPhones = new Set()
  for (const item of raw) {
    const name = String(item?.name || '').trim()
    const role = String(item?.role || '').trim().slice(0, 40)
    const phone = normalizePhone(item?.phone)
    if (!name && !phone && !role) continue
    if (name.length < 2 || name.length > 60) {
      throw httpError('שם איש קשר צריך להיות בין 2 ל־60 תווים', 400)
    }
    if (phone.length < 9) {
      throw httpError(`מספר טלפון לא תקין עבור ${name}`, 400)
    }
    if (seenPhones.has(phone)) {
      throw httpError(`מספר הטלפון של ${name} כפול ברשימה`, 400)
    }
    seenPhones.add(phone)
    out.push({
      id: String(item?.id || randomUUID()),
      name,
      role,
      phone,
    })
  }
  return out
}

function publicOrgProfile(org) {
  const logo = typeof org?.logo === 'string' ? org.logo : ''
  return {
    name: String(org?.name || ''),
    logo: isValidImageDataUrl(logo, 180_000) ? logo : '',
    portalContacts: listOrgPortalContacts(org),
  }
}

export async function updateOrgProfile(orgId, profile) {
  const orgCol = await organizations()
  const org = await orgCol.findOne({ _id: String(orgId) })
  if (!org) throw httpError('הארגון לא נמצא', 404)
  const name = String(profile?.name || '').trim()
  if (name.length < 2 || name.length > 80) {
    throw httpError('שם הארגון צריך להיות בין 2 ל־80 תווים', 400)
  }
  let logo = profile?.logo == null ? publicOrgProfile(org).logo : String(profile.logo)
  if (logo) {
    if (!isValidImageDataUrl(logo, 180_000)) {
      throw httpError('הלוגו צריך להיות תמונה קטנה מסוג PNG, JPG או WEBP', 400)
    }
  } else {
    logo = ''
  }
  const portalContacts = normalizePortalContactsInput(profile?.portalContacts)
  const fields = { name, logo, updatedAt: new Date().toISOString() }
  if (portalContacts) fields.portalContacts = portalContacts
  await orgCol.updateOne({ _id: org._id }, { $set: fields })
  const details = []
  if (name !== org.name) details.push(`שם הארגון עודכן ל־${name}`)
  if (logo !== (org.logo || '')) details.push('לוגו הארגון עודכן')
  if (portalContacts) details.push('אנשי קשר לפורטל העובדים עודכנו')
  await appendAuditLog({
    action: 'org_profile',
    orgId: String(org._id),
    details: details.join(' · ') || 'פרטי הארגון עודכנו',
  })
  return publicOrgProfile({
    name,
    logo,
    portalContacts: portalContacts ?? org.portalContacts,
  })
}

export async function updateOrgAssignmentSettings(orgId, patch, actor) {
  const orgCol = await organizations()
  const org = await orgCol.findOne({ _id: String(orgId) })
  if (!org) throw httpError('הארגון לא נמצא', 404)
  const current = publicAssignmentModes(org)
  const next = { ...current }
  const modes =
    patch?.assignmentModes && typeof patch.assignmentModes === 'object'
      ? patch.assignmentModes
      : patch
  if (modes?.selectors != null) {
    if (modes.selectors !== 'rounds' && modes.selectors !== 'single') {
      throw httpError('אופן שיבוץ לא תקין לסלקטורים', 400)
    }
    next.selectors = modes.selectors
  }
  if (modes?.inspectors != null) {
    if (modes.inspectors !== 'rounds' && modes.inspectors !== 'single') {
      throw httpError('אופן שיבוץ לא תקין לבודקים', 400)
    }
    next.inspectors = modes.inspectors
  }
  if (modes?.security != null) {
    if (modes.security !== 'rounds' && modes.security !== 'single') {
      throw httpError('אופן שיבוץ לא תקין למאבטחים', 400)
    }
    next.security = modes.security
  }
  if (modes?.rostering != null) {
    if (modes.rostering !== 'rounds' && modes.rostering !== 'single') {
      throw httpError('אופן שיבוץ לא תקין לסידור עבודה', 400)
    }
    next.rostering = modes.rostering
  }
  const minutes = publicRoundMinutes(org)
  const minutePatch = patch?.roundMinutes
  if (minutePatch && typeof minutePatch === 'object') {
    for (const key of ['selectors', 'inspectors', 'security', 'rostering']) {
      if (ROUND_CHOICES.includes(Number(minutePatch[key]))) {
        minutes[key] = Number(minutePatch[key])
      }
    }
  }
  const stagger = publicStaggerRounds(org)
  const staggerPatch = patch?.staggerRounds
  if (staggerPatch && typeof staggerPatch === 'object') {
    for (const key of ['selectors', 'inspectors', 'security', 'rostering']) {
      if (typeof staggerPatch[key] === 'boolean') stagger[key] = staggerPatch[key]
    }
  }
  const previousRoundHours = publicSelectorRoundHours(org)
  let roundHours = previousRoundHours
  if (patch?.selectorRoundHours && typeof patch.selectorRoundHours === 'object') {
    roundHours = publicSelectorRoundHours({
      selectorRoundHours: patch.selectorRoundHours,
    })
  }
  const sameModes =
    next.selectors === current.selectors &&
    next.inspectors === current.inspectors &&
    next.security === current.security &&
    next.rostering === current.rostering
  const previousMinutes = publicRoundMinutes(org)
  const sameMinutes =
    minutes.selectors === previousMinutes.selectors &&
    minutes.inspectors === previousMinutes.inspectors &&
    minutes.security === previousMinutes.security &&
    minutes.rostering === previousMinutes.rostering
  const previousStagger = publicStaggerRounds(org)
  const sameStagger =
    stagger.selectors === previousStagger.selectors &&
    stagger.inspectors === previousStagger.inspectors &&
    stagger.security === previousStagger.security &&
    stagger.rostering === previousStagger.rostering
  const sameRoundHours =
    roundHours.enabled === previousRoundHours.enabled &&
    JSON.stringify(roundHours.byShift) === JSON.stringify(previousRoundHours.byShift)
  if (sameModes && sameMinutes && sameStagger && sameRoundHours) {
    return {
      modules: publicModules(org.modules),
      assignmentModes: current,
      roundMinutes: minutes,
      staggerRounds: stagger,
      selectorRoundHours: roundHours,
      organization: publicOrgProfile(org),
    }
  }
  await orgCol.updateOne(
    { _id: org._id },
    {
      $set: {
        assignmentModes: next,
        roundMinutes: minutes,
        staggerRounds: stagger,
        selectorRoundHours: roundHours,
        updatedAt: new Date().toISOString(),
      },
    },
  )
  const details = [
    next.selectors !== current.selectors
      ? `סלקטורים: ${assignmentModeLabel(next.selectors)}`
      : '',
    next.inspectors !== current.inspectors
      ? `בודקים: ${assignmentModeLabel(next.inspectors)}`
      : '',
    next.security !== current.security
      ? `מאבטחים: ${assignmentModeLabel(next.security)}`
      : '',
    !sameRoundHours ? 'שעות החלפת סבבים לסלקטורים עודכנו' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  await appendAuditLog({
    action: 'assignment_settings',
    actor: actor || null,
    orgId: String(org._id),
    details: details || 'עדכון אופן שיבוץ',
  })
  return {
    modules: publicModules(org.modules),
    assignmentModes: next,
    roundMinutes: minutes,
    staggerRounds: stagger,
    selectorRoundHours: roundHours,
    organization: publicOrgProfile(org),
  }
}

/** Update the signed-in user's own profile photo (data URL) or clear it. */
export async function updateOwnAvatar(user, body) {
  if (
    (user?.role !== 'org_manager' && user?.role !== 'worker') ||
    !user.orgId
  ) {
    throw httpError('רק משתמשי ארגון יכולים לעדכן תמונת פרופיל', 400)
  }
  const clear = body?.avatarUrl == null || body?.avatarUrl === ''
  const avatarUrl = clear ? '' : normalizeAvatarUrl(body.avatarUrl)
  const col = await accounts()
  const account = await col.findOne({
    _id: String(user.id),
    orgId: String(user.orgId),
  })
  if (!account) throw httpError('לא נמצא חשבון לעדכון תמונה', 404)
  if (clear) {
    await col.updateOne(
      { _id: account._id },
      { $unset: { avatarUrl: '' }, $set: { updatedAt: new Date().toISOString() } },
    )
  } else {
    await col.updateOne(
      { _id: account._id },
      { $set: { avatarUrl, updatedAt: new Date().toISOString() } },
    )
  }
  await appendAuditLog({
    action: clear ? 'avatar_clear' : 'avatar_update',
    actor: user,
    orgId: user.orgId,
    module: user.module,
    details: clear ? 'הסרת תמונת פרופיל' : 'עדכון תמונת פרופיל',
  })
  return { avatarUrl: avatarUrl || null }
}

export async function changeOwnPassword(user, body) {
  if (
    (user?.role !== 'org_manager' && user?.role !== 'worker') ||
    !user.orgId
  ) {
    throw httpError('סיסמת סופר אדמין משתנה רק בהגדרות השרת', 400)
  }
  const currentPassword = String(body?.currentPassword || '')
  const newPassword = String(body?.newPassword || '')
  const newPasswordConfirm = String(body?.newPasswordConfirm || '')
  if (!currentPassword) throw httpError('נא להזין את הסיסמה הנוכחית', 400)
  const ruleError = validatePasswordRules(newPassword)
  if (ruleError) throw httpError(ruleError, 400)
  if (newPassword !== newPasswordConfirm) throw httpError('אימות הסיסמה אינו תואם', 400)
  if (newPassword === currentPassword) {
    throw httpError('הסיסמה החדשה חייבת להיות שונה מהנוכחית', 400)
  }

  const col = await accounts()
  const account = await col.findOne({
    _id: String(user.id),
    orgId: String(user.orgId),
  })
  if (!account?.passwordHash) throw httpError('לא נמצא חשבון לעדכון סיסמה', 400)
  const ok = await verifyPassword(currentPassword, account.passwordHash)
  if (!ok) throw httpError('הסיסמה הנוכחית שגויה', 400)

  const passwordHash = await hashPassword(newPassword)
  await col.updateOne(
    { _id: account._id },
    {
      $set: { passwordHash, mustChangePassword: false },
      $unset: {
        passwordExpiresAt: '',
        passwordResetHash: '',
        passwordResetExpiresAt: '',
      },
    },
  )
  await bumpAccountTokenVersion(account._id)
  await appendAuditLog({
    action: 'password_change',
    actor: user,
    orgId: user.orgId,
    module: user.module,
    details: 'החלפת סיסמה',
  })
  return { ok: true }
}

/** List all manager accounts in an organization (org managers + standalone/shift managers). */
export async function listOrgManagers(orgId) {
  const org = await getOrganization(orgId)
  if (!org) throw httpError('הארגון לא נמצא', 404)
  const col = await accounts()
  const rows = await col
    .find({ orgId: String(orgId), role: 'org_manager', status: { $ne: 'deleted' } })
    .sort({ createdAt: 1 })
    .toArray()
  return {
    orgModules: publicModules(org.modules),
    items: rows.map((a) => ({
      id: String(a._id),
      fullName: String(a.fullName || ''),
      phone: String(a.phone || ''),
      email: String(a.email || ''),
      status: String(a.status || 'active'),
      isOrgManager: Boolean(a.isOrgManager),
      managerOnly: Boolean(a.managerOnly),
      staffKind: a.staffKind || null,
      modules: modulesForAccount(a, org),
    })),
  }
}

/** Create a standalone manager account (not a worker) with custom module access. */
export async function createStandaloneManager(orgId, body, actor) {
  const org = await getOrganization(orgId)
  if (!org) throw httpError('הארגון לא נמצא', 404)
  const fullName = String(body?.fullName || '').trim()
  const phone = normalizePhone(body?.phone)
  const email = normalizeEmail(body?.email)
  if (!fullName) throw httpError('שם מלא חסר')
  if (!phone) throw httpError('מספר טלפון לא תקין')
  if (!isValidEmail(email)) throw httpError('כתובת מייל לא תקינה')

  const col = await accounts()
  const existing = await col.findOne({ phone })
  if (existing && String(existing.orgId) !== String(orgId)) {
    throw httpError('מספר הטלפון משויך לארגון אחר', 409)
  }

  const enabled = publicModules(org.modules)
  const rawMods = body?.modules || {}
  const allowedModules = {
    selectors: Boolean(enabled.selectors && rawMods.selectors),
    inspectors: Boolean(enabled.inspectors && rawMods.inspectors),
    security: Boolean(enabled.security && rawMods.security),
    rostering: Boolean(enabled.rostering && rawMods.rostering),
  }

  const tempPassword = generateTempPassword()
  const passwordHash = await hashPassword(tempPassword)
  const now = new Date()

  if (existing) {
    await col.updateOne(
      { _id: existing._id },
      {
        $set: {
          fullName,
          email,
          role: 'org_manager',
          status: 'active',
          managerOnly: true,
          allowedModules,
          updatedAt: now,
        },
      },
    )
  } else {
    await col.insertOne({
      _id: randomUUID(),
      orgId: String(orgId),
      fullName,
      phone,
      email,
      role: 'org_manager',
      status: 'active',
      isOrgManager: false,
      managerOnly: true,
      allowedModules,
      passwordHash,
      mustChangePassword: true,
      passwordExpiresAt: tempPasswordExpiresAt(),
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now,
    })
    void sendTempPasswordEmail({
      to: email,
      fullName,
      tempPassword,
      organizationName: org.name,
    }).catch(() => undefined)
  }

  await appendAuditLog({
    action: 'manager_create',
    actor,
    orgId: String(orgId),
    module: actor?.module || 'selectors',
    details: `הוספת מנהל ${fullName}`,
  })
  return listOrgManagers(orgId)
}

/** Update which modules a manager account can access. */
export async function updateManagerModules(orgId, managerId, rawMods, actor) {
  const org = await getOrganization(orgId)
  if (!org) throw httpError('הארגון לא נמצא', 404)
  const col = await accounts()
  const existing = await col.findOne({ _id: String(managerId), orgId: String(orgId) })
  if (!existing) throw httpError('המנהל לא נמצא', 404)
  if (existing.isOrgManager) {
    throw httpError('למנהל ארגון יש גישה לכל המודולים הפעילים בארגון', 400)
  }
  const enabled = publicModules(org.modules)
  const allowedModules = {
    selectors: Boolean(enabled.selectors && rawMods?.selectors),
    inspectors: Boolean(enabled.inspectors && rawMods?.inspectors),
    security: Boolean(enabled.security && rawMods?.security),
    rostering: Boolean(enabled.rostering && rawMods?.rostering),
  }
  await col.updateOne(
    { _id: existing._id },
    { $set: { allowedModules, updatedAt: new Date() } },
  )
  await bumpAccountTokenVersion(existing._id)
  await appendAuditLog({
    action: 'manager_modules',
    actor,
    orgId: String(orgId),
    module: actor?.module || 'selectors',
    details: `עדכון מודולים למנהל ${existing.fullName || existing.phone}`,
  })
  return listOrgManagers(orgId)
}

/** Disable a standalone manager account. */
export async function disableOrgManager(orgId, managerId, actor) {
  const col = await accounts()
  const existing = await col.findOne({ _id: String(managerId), orgId: String(orgId) })
  if (!existing) throw httpError('המנהל לא נמצא', 404)
  if (existing.isOrgManager) {
    throw httpError('לא ניתן להשבית מנהל ארגון', 400)
  }
  await col.updateOne(
    { _id: existing._id },
    { $set: { status: 'disabled', updatedAt: new Date() } },
  )
  await bumpAccountTokenVersion(existing._id)
  await appendAuditLog({
    action: 'manager_disable',
    actor,
    orgId: String(orgId),
    module: actor?.module || 'selectors',
    details: `השבתת מנהל ${existing.fullName || existing.phone}`,
  })
  return listOrgManagers(orgId)
}
