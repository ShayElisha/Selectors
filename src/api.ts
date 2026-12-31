import type { AppData, ShiftHandoffNote, ShiftSchedule, ShiftVersionSummary, Worker } from './types'
import {
  clearClientAuthStorage,
  loadAppDataCache,
  loadSession,
  type SessionUser,
} from './auth'

export class ApiError extends Error {
  status: number
  current?: AppData

  constructor(message: string, status: number, current?: AppData) {
    super(sanitizeApiMessage(message))
    this.status = status
    this.current = current
  }
}

/** Hide OpenSSL / TLS dumps that sometimes surface from Atlas (esp. מאבטחים). */
function sanitizeApiMessage(message: string): string {
  const raw = String(message || '')
  if (
    /tlsv1 alert internal error|SSL alert number 80|EPROTO|ssl3_read_bytes|SSL routines|C[0-9A-F]+:error:/i.test(
      raw,
    )
  ) {
    return 'חיבור מאובטח לשרת נכשל זמנית. נסו שוב בעוד רגע.'
  }
  return raw
}

// Public auth endpoints must not carry a stale backup token: the active-user
// middleware would reject the fresh login attempt before it starts.
const PUBLIC_AUTH_PATHS = [
  '/api/login',
  '/api/register',
  '/api/password-reset',
  '/api/client-errors',
]

function authHeaders(path: string): HeadersInit {
  const s = loadSession()
  const headers: Record<string, string> = {}
  if (s?.module) headers['X-App-Module'] = s.module
  const token = s?.token
  if (
    typeof token === 'string' &&
    token.includes('.') &&
    !PUBLIC_AUTH_PATHS.some((prefix) => path.startsWith(prefix))
  ) {
    // Cookie backup: iPhone home-screen storage drops the session cookie
    // but keeps localStorage, so the same token rides as Bearer instead.
    headers.Authorization = `Bearer ${token}`
  }
  return headers
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(authHeaders(path) as Record<string, string>),
    ...(path.startsWith('/api/roster/') ? { 'X-App-Module': 'rostering' } : {}),
    ...((init?.headers as Record<string, string>) ?? {}),
  }
  let res = await fetch(path, { ...init, headers, credentials: 'same-origin' })
  if (res.status === 304) {
    const method = (init?.method ?? 'GET').toUpperCase()
    if (method === 'GET' && path === '/api/data') {
      const cached = loadAppDataCache()
      if (cached) return cached as T
    }
    res = await fetch(path, {
      ...init,
      cache: 'reload',
      headers,
      credentials: 'same-origin',
    })
  }
  if (!res.ok) {
    let message = `API error ${res.status}`
    let current: AppData | undefined
    try {
      const body = (await res.json()) as {
        error?: string
        current?: AppData
      }
      if (body?.error) message = body.error
      if (body?.current) current = body.current
    } catch {
      /* ignore */
    }
    if (res.status === 401) {
      clearClientAuthStorage()
    }
    throw new ApiError(message, res.status, current)
  }
  return res.json() as Promise<T>
}

export type AppDataFetch =
  | AppData
  | { unchanged: true; revision: number }
  | (Omit<AppData, 'history'> & { historyOmitted: true; history?: ShiftSchedule[] })

export function fetchAppData(
  module?: 'selectors' | 'inspectors' | 'security' | 'rostering',
  knownRevision?: number,
  options?: {
    liteHistory?: boolean
    knownHistoryRevision?: number
  },
): Promise<AppDataFetch> {
  const headers: Record<string, string> = {}
  if (module) headers['X-App-Module'] = module
  if (knownRevision != null && Number.isFinite(knownRevision)) {
    headers['X-Known-Revision'] = String(knownRevision)
  }
  if (options?.liteHistory) headers['X-History-Detail'] = 'lite'
  if (
    options?.knownHistoryRevision != null &&
    Number.isFinite(options.knownHistoryRevision)
  ) {
    headers['X-Known-History-Revision'] = String(options.knownHistoryRevision)
  }
  return request<AppDataFetch>('/api/data', {
    headers,
  })
}

export type HistoryDetailRow = {
  id: string
  explanations?: ShiftSchedule['explanations']
  shiftEvents?: ShiftSchedule['shiftEvents']
  shiftOperationEvents?: ShiftSchedule['shiftOperationEvents']
}

export function fetchHistoryDetails(
  module?: 'selectors' | 'inspectors' | 'security' | 'rostering',
): Promise<{ revision: number; historyRevision: number; items: HistoryDetailRow[] }> {
  const headers: Record<string, string> = {}
  if (module) headers['X-App-Module'] = module
  return request('/api/data/history-details', { headers })
}

export function saveAppDataRemote(data: AppData): Promise<AppData> {
  const { revision, ...rest } = data
  return request<AppData>('/api/data', {
    method: 'PUT',
    body: JSON.stringify({ ...rest, expectedRevision: revision ?? 0 }),
  })
}

export function saveWorkerWindowPresetsRemote(
  presets: NonNullable<AppData['workerWindowPresets']>,
  expectedRevision?: number,
): Promise<AppData> {
  return request<AppData>('/api/worker-window-presets', {
    method: 'PUT',
    body: JSON.stringify({ presets, expectedRevision }),
  })
}

export function upsertWorkerRemote(worker: Worker): Promise<AppData> {
  const hasId = Boolean(String(worker.id || '').trim())
  if (!hasId) {
    return request<AppData>('/api/workers', {
      method: 'POST',
      body: JSON.stringify(worker),
    })
  }
  return request<AppData>(`/api/workers/${encodeURIComponent(worker.id)}`, {
    method: 'PUT',
    body: JSON.stringify(worker),
  })
}

export function deleteWorkerRemote(id: string): Promise<AppData> {
  return request<AppData>(`/api/workers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function seedAppDataRemote(expectedRevision?: number): Promise<AppData> {
  return request<AppData>('/api/seed', {
    method: 'POST',
    body: JSON.stringify({
      confirm: 'RESET',
      expectedRevision,
    }),
  })
}

/** Compact shift-save payload — avoids shipping the full org dump on every save. */
export type ShiftSaveResult = {
  revision: number
  shift: ShiftSchedule
  updatedShifts?: ShiftSchedule[]
}

export function saveShiftRemote(
  schedule: ShiftSchedule,
  expectedRevision?: number,
): Promise<ShiftSaveResult> {
  return request<ShiftSaveResult>(`/api/shifts/${schedule.id}?compact=1`, {
    method: 'PUT',
    body: JSON.stringify({ ...schedule, expectedRevision }),
  })
}

export function signOffShiftsRemote(
  ids: string[],
  signature: string,
  expectedRevision?: number,
): Promise<{ locked: number; data: AppData }> {
  return request<{ locked: number; data: AppData }>('/api/shifts/sign-off', {
    method: 'POST',
    body: JSON.stringify({ ids, signature, expectedRevision }),
  })
}

export function fetchShiftVersionsRemote(
  shiftId: string,
): Promise<ShiftVersionSummary[]> {
  return request<ShiftVersionSummary[]>(
    `/api/shifts/${encodeURIComponent(shiftId)}/versions`,
  )
}

export function restoreShiftVersionRemote(
  shiftId: string,
  versionId: string,
  expectedRevision?: number,
): Promise<AppData> {
  return request<AppData>(
    `/api/shifts/${encodeURIComponent(shiftId)}/versions/${encodeURIComponent(versionId)}/restore`,
    {
      method: 'POST',
      body: JSON.stringify({ expectedRevision }),
    },
  )
}

export function fetchShiftHandoffs(): Promise<ShiftHandoffNote[]> {
  return request<ShiftHandoffNote[]>('/api/shift-handoffs')
}

export function createShiftHandoffRemote(
  body: Pick<ShiftHandoffNote, 'title' | 'details' | 'date' | 'shiftType'> &
    Partial<Pick<ShiftHandoffNote, 'ownerWorkerId' | 'dueDate'>>,
): Promise<ShiftHandoffNote> {
  return request<ShiftHandoffNote>('/api/shift-handoffs', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function updateShiftHandoffRemote(
  id: string,
  body: Partial<Pick<ShiftHandoffNote, 'title' | 'details' | 'status' | 'date' | 'shiftType' | 'ownerWorkerId' | 'dueDate'>>,
): Promise<ShiftHandoffNote> {
  return request<ShiftHandoffNote>(`/api/shift-handoffs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function deleteShiftHandoffRemote(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/shift-handoffs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function deleteShiftRemote(
  id: string,
  expectedRevision?: number,
): Promise<AppData> {
  const q =
    expectedRevision == null ? '' : `?expectedRevision=${expectedRevision}`
  return request<AppData>(`/api/shifts/${id}${q}`, { method: 'DELETE' })
}

export function selfHealShiftRemote(
  id: string,
  body: Record<string, unknown>,
  expectedRevision?: number,
): Promise<AppData> {
  return request<AppData>(`/api/shifts/${id}/self-heal`, {
    method: 'POST',
    body: JSON.stringify({ ...body, expectedRevision }),
  })
}

export type LoginNextStep =
  | 'login'
  | 'change_password'
  | 'await_email'
  | 'pending_approval'
  | 'rejected'
  | 'suspended'
  | 'no_modules'

export type LoginResponse =
  | (SessionUser & { token: string })
  | {
      next: LoginNextStep | 'verify_email'
      phone?: string
      message?: string
      challengeId?: string
      emailHint?: string
    }

export function checkLoginRemote(
  phone: string,
): Promise<{ next: LoginNextStep; phone: string; message?: string }> {
  return request<{ next: LoginNextStep; phone: string; message?: string }>(
    '/api/login',
    {
      method: 'POST',
      body: JSON.stringify({ phone }),
    },
  )
}

export function loginRemote(
  phone: string,
  password: string,
  opts?: {
    newPassword?: string
    newPasswordConfirm?: string
    rememberMe?: boolean
  },
): Promise<LoginResponse> {
  return request<LoginResponse>('/api/login', {
    method: 'POST',
    body: JSON.stringify({
      phone,
      password,
      rememberMe: opts?.rememberMe === true,
      ...(opts?.newPassword !== undefined
        ? {
            newPassword: opts.newPassword,
            newPasswordConfirm: opts.newPasswordConfirm,
          }
        : {}),
    }),
  }).then((result) =>
    'id' in result
      ? { ...result, token: result.token || 'cookie-session' }
      : result,
  )
}

export async function verifyLoginCodeRemote(
  challengeId: string,
  code: string,
): Promise<SessionUser & { token: string }> {
  const session = await request<SessionUser>('/api/login/verify', {
    method: 'POST',
    body: JSON.stringify({ challengeId, code }),
  })
  return { ...session, token: session.token || 'cookie-session' }
}

export function registerOrganizationRemote(body: {
  organizationName: string
  fullName: string
  phone: string
  email: string
  password: string
  passwordConfirm: string
}): Promise<{
  ok: boolean
  next: 'verify_email'
  registrationId: string
  emailHint: string
  message: string
}> {
  return request('/api/register', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function verifyRegistrationRemote(
  registrationId: string,
  code: string,
): Promise<{ ok: boolean; message: string }> {
  return request('/api/register/verify', {
    method: 'POST',
    body: JSON.stringify({ registrationId, code }),
  })
}

export interface OrganizationSummary {
  id: string
  name: string
  status: 'pending' | 'approved' | 'rejected' | 'suspended' | 'deleted'
  modules: {
    selectors: boolean
    inspectors: boolean
    security: boolean
    rostering: boolean
  }
  createdAt: string
  approvedAt?: string
  rejectedAt?: string
  suspendedAt?: string
  lastLoginAt?: string
  deletedAt?: string
  restoreUntil?: string
  manager: { fullName: string; phone: string; email: string } | null
}

export function fetchOrganizationsRemote(): Promise<OrganizationSummary[]> {
  return request('/api/organizations')
}

export function deleteOrganizationRemote(id: string): Promise<{ ok: boolean }> {
  return request('/api/organizations', {
    method: 'DELETE',
    body: JSON.stringify({ id }),
  })
}

export function extendOrganizationRestoreRemote(
  id: string,
): Promise<OrganizationSummary> {
  return request('/api/organizations/extend-restore', {
    method: 'POST',
    body: JSON.stringify({ id }),
  })
}

export function purgeOrganizationRemote(
  id: string,
  confirmName: string,
  password: string,
): Promise<{ ok: boolean }> {
  return request('/api/organizations/purge', {
    method: 'POST',
    body: JSON.stringify({ id, confirmName, password }),
  })
}

export function fetchHistoryPage(query: {
  limit: number
  offset: number
  from?: string
  to?: string
}): Promise<{ total: number; offset: number; limit: number; items: ShiftSchedule[] }> {
  const params = new URLSearchParams({
    limit: String(query.limit),
    offset: String(query.offset),
  })
  if (query.from) params.set('from', query.from)
  if (query.to) params.set('to', query.to)
  return request(`/api/history?${params.toString()}`)
}

export function restoreOrganizationRemote(id: string): Promise<OrganizationSummary> {
  return request('/api/organizations/restore', {
    method: 'POST',
    body: JSON.stringify({ id }),
  })
}

export function reviewOrganizationRemote(
  id: string,
  patch: {
    status?: 'pending' | 'approved' | 'rejected' | 'suspended'
    modules?: {
      selectors?: boolean
      inspectors?: boolean
      security?: boolean
      rostering?: boolean
    }
    /** Super-admin: set/update org manager MFA email */
    managerEmail?: string
  },
): Promise<OrganizationSummary> {
  return request('/api/organizations', {
    method: 'PATCH',
    body: JSON.stringify({ id, ...patch }),
  })
}

export function changePasswordRemote(body: {
  currentPassword: string
  newPassword: string
  newPasswordConfirm: string
}): Promise<{ ok: boolean }> {
  return request('/api/password', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function updateOwnAvatarRemote(avatarUrl: string | null): Promise<{
  avatarUrl: string | null
}> {
  return request('/api/profile/avatar', {
    method: 'PUT',
    body: JSON.stringify({ avatarUrl: avatarUrl ?? '' }),
  })
}

export function submitBugReportRemote(body: {
  title: string
  details: string
  where?: string
  contactName?: string
  contactPhone?: string
}): Promise<{ ok: boolean; emailed: boolean }> {
  return request('/api/bug-reports', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export interface BugReportSummary {
  id: string
  at: string
  title: string
  details: string
  where: string
  contactName: string
  contactPhone: string
  orgName: string
  handled: boolean
  handledAt: string
}

export function fetchBugReportsRemote(): Promise<BugReportSummary[]> {
  return request('/api/bug-reports')
}

export function setBugReportHandledRemote(
  id: string,
  handled: boolean,
): Promise<BugReportSummary> {
  return request(`/api/bug-reports/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ handled }),
  })
}

export interface SystemMessage {
  id: string
  title: string
  body: string
  at: string
}

export function fetchSystemMessagesRemote(): Promise<SystemMessage[]> {
  return request('/api/system-messages')
}

export function createSystemMessageRemote(body: {
  title: string
  body: string
}): Promise<SystemMessage> {
  return request('/api/system-messages', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function requestPasswordResetRemote(
  phone: string,
): Promise<{ ok: boolean; message: string }> {
  return request('/api/password-reset', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  })
}

export interface OrgPortalContact {
  id: string
  name: string
  role: string
  phone: string
}

export interface OrgProfile {
  name: string
  logo: string
  portalContacts?: OrgPortalContact[]
}

export interface OrgAssignmentSettings {
  modules: {
    selectors: boolean
    inspectors: boolean
    security: boolean
    rostering: boolean
  }
  assignmentModes: {
    selectors: 'rounds' | 'single'
    inspectors: 'rounds' | 'single'
    security: 'rounds' | 'single'
    rostering: 'rounds' | 'single'
  }
  roundMinutes?: {
    selectors: number
    inspectors: number
    security: number
    rostering: number
  }
  staggerRounds?: {
    selectors: boolean
    inspectors: boolean
    security: boolean
    rostering: boolean
  }
  /** Selectors only: exact round-swap hours per shift model. */
  selectorRoundHours?: {
    enabled: boolean
    byShift: Record<string, number[]>
  }
  organization?: OrgProfile
}

export async function refreshSessionRemote(): Promise<SessionUser & { token: string }> {
  const session = await request<SessionUser>('/api/session')
  return { ...session, token: session.token || 'cookie-session' }
}

export function logoutRemote(): Promise<{ ok: boolean }> {
  return request('/api/logout', { method: 'POST' })
}

export function reportShiftPresence(shiftId: string): Promise<{ others: string[] }> {
  return request('/api/shift-presence', {
    method: 'POST',
    body: JSON.stringify({ shiftId }),
  })
}

export type ShiftEditLockHolder = {
  userId: string
  name: string
  shiftId?: string
  at?: string
}

export type ShiftEditLockRequest = {
  date: string
  shiftType: string
  audience?: string
  shiftId?: string
}

export type ShiftEditLockResult = {
  ok: boolean
  holder?: ShiftEditLockHolder | null
  error?: string
  locked?: boolean
}

export function acquireShiftEditLockRemote(
  body: ShiftEditLockRequest,
): Promise<ShiftEditLockResult> {
  return request<ShiftEditLockResult>('/api/shift-edit-locks', {
    method: 'POST',
    body: JSON.stringify({ action: 'acquire', ...body }),
  })
}

export function heartbeatShiftEditLockRemote(
  body: ShiftEditLockRequest,
): Promise<ShiftEditLockResult> {
  return request<ShiftEditLockResult>('/api/shift-edit-locks', {
    method: 'POST',
    body: JSON.stringify({ action: 'heartbeat', ...body }),
  })
}

export function releaseShiftEditLockRemote(
  body: ShiftEditLockRequest,
): Promise<ShiftEditLockResult> {
  return request<ShiftEditLockResult>('/api/shift-edit-locks', {
    method: 'POST',
    body: JSON.stringify({ action: 'release', ...body }),
  })
}

export function readShiftEditLockRemote(
  body: ShiftEditLockRequest,
): Promise<ShiftEditLockResult> {
  return request<ShiftEditLockResult>('/api/shift-edit-locks', {
    method: 'POST',
    body: JSON.stringify({ action: 'status', ...body }),
  })
}

export function fetchOrgSettings(): Promise<OrgAssignmentSettings> {
  return request<OrgAssignmentSettings>('/api/org-settings')
}

export function saveOrgSettings(body: {
  assignmentModes?: {
    selectors: 'rounds' | 'single'
    inspectors: 'rounds' | 'single'
    security: 'rounds' | 'single'
    rostering: 'rounds' | 'single'
  }
  roundMinutes?: {
    selectors: number
    inspectors: number
    security: number
    rostering: number
  }
  staggerRounds?: {
    selectors: boolean
    inspectors: boolean
    security: boolean
    rostering: boolean
  }
  selectorRoundHours?: {
    enabled: boolean
    byShift: Record<string, number[]>
  }
  profile?: OrgProfile
}): Promise<OrgAssignmentSettings> {
  return request<OrgAssignmentSettings>('/api/org-settings', {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function resendManagerTempPasswordRemote(
  workerId: string,
): Promise<{ ok: boolean }> {
  return request('/api/resend-temp-password', {
    method: 'POST',
    body: JSON.stringify({ workerId }),
  })
}

export interface AuditLogEntry {
  id: string
  at: string
  action: string
  actor: { id: string; fullName: string; phone: string } | null
  details: string
  before?: unknown
  after?: unknown
}

export function fetchAuditLogs(limit = 150): Promise<AuditLogEntry[]> {
  return request<AuditLogEntry[]>(`/api/audit?limit=${limit}`)
}

export interface GuestWorker {
  id: string
  fullName: string
  phone: string
  staffKind?: 'inspector' | 'selector' | 'security'
  sourceModule: 'selectors' | 'inspectors' | 'security' | 'rostering'
  certifications: string[]
}

export function fetchGuestWorkersRemote(): Promise<GuestWorker[]> {
  return request<GuestWorker[]>('/api/guest-workers')
}

export type CrossModuleConflictRow = {
  workerId: string
  workerName: string
  otherModule: string
  otherModuleKey?: string
  otherShiftId?: string
  date: string
  shiftType: string
}

export function checkCrossModuleConflictsRemote(body: {
  id?: string
  date: string
  shiftType: string
  presentWorkerIds?: string[]
  assignments?: { workerIds?: string[] }[]
  rounds?: { assignments?: { workerIds?: string[] }[] }[]
}): Promise<{ conflicts: CrossModuleConflictRow[] }> {
  return request('/api/shifts/cross-module-check', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export interface SystemErrorEntry {
  id: string
  at: string
  source: 'server' | 'client' | 'background_job'
  status: number
  method: string
  path: string
  message: string
  stack: string
  actor: { id: string; role: string } | null
  orgId?: string
  module?: string
}

export interface SystemErrorPage {
  total: number
  offset: number
  limit: number
  items: SystemErrorEntry[]
}

export function fetchSystemErrorsRemote(
  limit = 50,
  offset = 0,
): Promise<SystemErrorPage> {
  return request<SystemErrorPage>(
    `/api/admin/errors?limit=${limit}&offset=${offset}`,
  )
}

export function fetchActiveUsersRemote(): Promise<{
  count: number
  activeWithinSeconds: number
  asOf: string
}> {
  return request<{ count: number; activeWithinSeconds: number; asOf: string }>(
    '/api/admin/active-users',
  )
}

export function postClientErrorRemote(error: {
  message: string
  stack?: string
  path: string
}): Promise<{ id: string }> {
  return request('/api/client-errors', {
    method: 'POST',
    body: JSON.stringify(error),
  })
}

export type ClientAuditAction =
  | 'auto_assign'
  | 'manual_assign'
  | 'manual_swap'
  | 'lane_note'
  | 'export_board'

/** Fire-and-forget friendly: returns null on failure instead of throwing by default. */
export async function postAuditEvent(
  action: ClientAuditAction,
  details: string,
  opts?: { throwOnError?: boolean },
): Promise<AuditLogEntry | null> {
  try {
    return await request<AuditLogEntry>('/api/audit', {
      method: 'POST',
      body: JSON.stringify({ action, details }),
    })
  } catch (e) {
    if (opts?.throwOnError) throw e
    console.warn('audit log failed', e)
    return null
  }
}

export interface WorkerOperationEvent {
  id: string
  kind: string
  effectiveAt: string | null
  recordedAt: string
  fromLaneName: string | null
  toLaneName: string | null
}

export interface WorkerHomeResponse {
  me: {
    id: string
    fullName: string
    phone: string
    email: string
    certifications: string[]
    staffKind: 'inspector' | 'selector' | 'security'
    status: string
  }
  module: 'selectors' | 'inspectors' | 'security'
  slot: {
    date: string
    shiftType: string
    windowLabel: string
    startMinutes?: number | null
    endMinutes?: number | null
  }
  shift: {
    id: string
    date: string
    shiftType: string
    audience?: string
    assignmentMode?: string
    signOff?: unknown
    updatedAt?: string
    operationEvents?: WorkerOperationEvent[]
  } | null
  placement: {
    lanes: {
      laneId: string
      laneName: string
      intensity: string
      notes: string
      workerIds: string[]
      mine: boolean
    }[]
    rounds: {
      label: string
      startMinutes: number
      endMinutes: number
      cohort?: string
      assignments: {
        laneId: string
        laneName: string
        intensity: string
        notes: string
        workerIds: string[]
        mine: boolean
      }[]
    }[] | null
  }
  gateManager: { id: string; fullName: string; phone: string } | null
  now?: {
    phase: 'upcoming' | 'active' | 'completed' | 'none' | string
    serverNow: string
    clockMinutes: number
    currentRound: {
      label: string
      startMinutes: number
      endMinutes: number
      cohort?: string | null
      lanes: {
        laneId: string
        laneName: string
        intensity: string
        notes: string
      }[]
      minutesRemaining: number
      endsAt: string
    } | null
    activeLanes: {
      laneId: string
      laneName: string
      intensity: string
      notes: string
    }[]
    minutesToRoundEnd: number | null
    roundEndsAt: string | null
    minutesToShiftStart: number | null
    shiftStartsAt: string | null
    minutesToShiftEnd: number | null
    shiftEndsAt: string | null
    shiftStartMinutes: number
    shiftEndMinutes: number
  }
  status: {
    present: boolean
    lateMinutes: number | null
    earlyMinutes: number | null
    earlyLeaveAt: number | null
    drop: {
      workerId: string
      kind: string
      minutes: number
      reason: string
    } | null
  }
  briefings: {
    id: string
    title: string
    body: string
    order: number
    starred?: boolean
    updatedAt?: string
  }[]
  questions: { id: string; prompt: string; answer: string; order: number }[]
}

export function fetchWorkerHomeRemote(): Promise<WorkerHomeResponse> {
  return request('/api/worker/home')
}

export interface WorkerHistoryResponse {
  fromDate: string
  toDate: string
  days: number
  shifts: {
    id: string
    date: string
    shiftType: string
    shiftStartMinutes?: number
    laneNames: string[]
    placement: WorkerHomeResponse['placement']
    present: boolean
    lateMinutes: number | null
    earlyMinutes: number | null
    earlyLeaveAt: number | null
    plannedEndMinutes: number
    plannedEndNextDay: boolean
    hoursEnded: boolean
    drop: {
      workerId?: string
      kind: string
      minutes: number
      reason: string
    } | null
    signedOff: boolean
    updatedAt?: string
    operationEvents?: WorkerOperationEvent[]
  }[]
  cancellations: {
    shiftId: string
    date: string
    shiftType: string
    kind: string
    minutes: number
    reason: string
    laneIds: string[]
  }[]
  laneStats: {
    laneId: string
    laneName: string
    count: number
    byIntensity: { easy: number; medium: number; hard: number }
  }[]
  intensityStats: { easy: number; medium: number; hard: number }
  laneHistory: {
    date: string
    shiftType: string
    laneId: string
    laneName: string
    intensity: string
  }[]
}

export function fetchWorkerHistoryRemote(): Promise<WorkerHistoryResponse> {
  return request('/api/worker/history')
}

export interface WorkerContactItem {
  id: string
  name: string
  role: string
  phone: string
  phoneDigits: string
  kind:
    | 'gate_manager'
    | 'org_manager'
    | 'shift_manager'
    | 'coworker'
    | 'org_contact'
    | string
}

export function fetchWorkerContactsRemote(): Promise<{
  module: string
  orgName: string
  contacts: WorkerContactItem[]
}> {
  return request('/api/worker/contacts')
}

export interface WorkerNotificationItem {
  id: string
  source: 'manager' | 'system' | 'briefing' | 'assignment' | 'reminder' | string
  kind?: string
  title: string
  body: string
  at: string
  authorName: string
  read: boolean
  targeted?: boolean
}

export function fetchWorkerNotificationsRemote(): Promise<{
  items: WorkerNotificationItem[]
  unread: number
}> {
  return request('/api/worker/notifications')
}

export function markWorkerNotificationReadRemote(
  id: string,
): Promise<{ ok: boolean }> {
  return request(`/api/worker/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    body: '{}',
  })
}

export function markAllWorkerNotificationsReadRemote(): Promise<{
  ok: boolean
}> {
  return request('/api/worker/notifications/read-all', {
    method: 'POST',
    body: '{}',
  })
}

export function createWorkerNoticeRemote(body: {
  title: string
  body: string
}): Promise<WorkerNotificationItem> {
  return request('/api/worker/notices', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function updateWorkerStatusRemote(body: {
  kind: 'arrive'
}): Promise<WorkerHomeResponse> {
  return request('/api/worker/status', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export interface WorkerIncidentItem {
  id: string
  kind: 'fault' | 'event'
  title: string
  description: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  status:
    | 'pending_approval'
    | 'rejected'
    | 'open'
    | 'in_progress'
    | 'resolved'
  laneId?: string
  shiftDate?: string
  shiftType?: string
  handlingNotes?: string
  reportedByWorkerId?: string
  reportedByName?: string
  approvedBy?: string
  approvedAt?: string
  rejectedBy?: string
  rejectedAt?: string
  rejectionReason?: string
  photoDataUrl?: string
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}

export function fetchWorkerIncidentsRemote(): Promise<{
  module: string
  incidents: WorkerIncidentItem[]
  lanes: { id: string; name: string }[]
}> {
  return request('/api/worker/incidents')
}

export type EquipmentType = 'vest' | 'device' | 'key' | 'other'
export type EquipmentStatus = 'pending' | 'approved' | 'fulfilled' | 'rejected'

export interface EquipmentRequestItem {
  id: string
  orgId: string
  module: string
  workerId: string
  workerName: string
  equipmentType: EquipmentType | string
  equipmentLabel: string
  quantity: number
  notes: string
  status: EquipmentStatus | string
  managerNotes: string
  createdAt: string
  updatedAt: string
  updatedBy: string
}

export function fetchWorkerEquipmentRequestsRemote(): Promise<{
  module: string
  types: Record<string, string>
  requests: EquipmentRequestItem[]
}> {
  return request('/api/worker/equipment-requests')
}

export function submitWorkerEquipmentRequestRemote(body: {
  equipmentType: EquipmentType
  quantity?: number
  notes?: string
}): Promise<EquipmentRequestItem> {
  return request('/api/worker/equipment-requests', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function fetchManagerEquipmentRequestsRemote(status?: EquipmentStatus | 'all'): Promise<{
  module: string
  types: Record<string, string>
  statuses: Record<string, string>
  pending: number
  requests: EquipmentRequestItem[]
}> {
  const params = new URLSearchParams()
  if (status && status !== 'all') params.set('status', status)
  const qs = params.toString()
  return request(`/api/equipment-requests${qs ? `?${qs}` : ''}`)
}

export function updateManagerEquipmentRequestRemote(
  id: string,
  body: { status: EquipmentStatus; managerNotes?: string },
): Promise<EquipmentRequestItem> {
  return request(`/api/equipment-requests/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export type WorkerPayEntryKind = 'work' | 'vacation' | 'sick'

export interface WorkerPayRate {
  id: string
  name: string
  basis: 'hourly' | 'monthly'
  amount: number
}

export interface WorkerPayEntry {
  id: string
  date: string
  start: string
  end: string
  kind?: WorkerPayEntryKind
  rateId?: string
}

export interface WorkerPayState {
  basis: 'hourly' | 'monthly' | null
  amount: number
  rates: WorkerPayRate[]
  entries: WorkerPayEntry[]
}

export function fetchWorkerPayRemote(from: string, to: string): Promise<WorkerPayState> {
  const params = new URLSearchParams({ from, to })
  return request(`/api/worker/pay?${params.toString()}`)
}

export function saveWorkerPayRateRemote(body: {
  basis?: 'hourly' | 'monthly'
  amount?: number
  rates?: { id?: string; name: string; basis: 'hourly' | 'monthly'; amount: number }[]
}): Promise<WorkerPayState> {
  return request('/api/worker/pay/rate', {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export function addWorkerPayEntryRemote(body: {
  date: string
  start?: string
  end?: string
  kind?: WorkerPayEntryKind
  rateId?: string
}): Promise<WorkerPayEntry> {
  return request('/api/worker/pay/entries', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function deleteWorkerPayEntryRemote(id: string): Promise<{ ok: boolean }> {
  return request(`/api/worker/pay/entries/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchManagerPayRemote(from: string, to: string): Promise<WorkerPayState> {
  const params = new URLSearchParams({ from, to })
  return request(`/api/manager/pay?${params.toString()}`)
}

export function saveManagerPayRateRemote(body: {
  basis?: 'hourly' | 'monthly'
  amount?: number
  rates?: { id?: string; name: string; basis: 'hourly' | 'monthly'; amount: number }[]
}): Promise<WorkerPayState> {
  return request('/api/manager/pay/rate', {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export function addManagerPayEntryRemote(body: {
  date: string
  start?: string
  end?: string
  kind?: WorkerPayEntryKind
  rateId?: string
}): Promise<WorkerPayEntry> {
  return request('/api/manager/pay/entries', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function deleteManagerPayEntryRemote(id: string): Promise<{ ok: boolean }> {
  return request(`/api/manager/pay/entries/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function submitWorkerFaultRemote(body: {
  title: string
  description: string
  severity?: 'low' | 'medium' | 'high' | 'critical'
  laneId?: string
  photoDataUrl?: string
}): Promise<WorkerIncidentItem> {
  return request('/api/worker/incidents', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function reviewWorkerFaultRemote(
  id: string,
  body: {
    decision: 'approve' | 'reject'
    rejectionReason?: string
  },
): Promise<{ data: AppData; incident: WorkerIncidentItem }> {
  return request(`/api/incidents/${encodeURIComponent(id)}/review`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export type RosterPeriodStatus =
  | 'draft'
  | 'computing'
  | 'ready'
  | 'published'
  | 'archived'

export type RosterDepartment =
  | 'selectors'
  | 'inspectors'
  | 'security'

export interface RosterPeriod {
  id: string
  name: string
  /** Which department this period schedules. */
  department: RosterDepartment
  fromDate: string
  toDate: string
  status: RosterPeriodStatus
  publishedAt?: string | null
  publishedBy?: string | null
  algorithmParams?: Record<string, unknown> | null
  lastReport?: RosterReport | null
  updatedAt?: string
}

export interface RosterAssignment {
  id: string
  periodId: string
  date: string
  shiftModelId: string
  workerId: string
  /** Snapshot name at assignment time (fallback when pool lookup misses). */
  workerName?: string
  certifications?: string[]
  roleId?: string
  source: 'algorithm' | 'manual' | 'locked'
  locked: boolean
  scoreNote?: string
  /** Optional per-assignment hour overrides (HH:MM) for extending/shortening a shift. */
  overrideStartTime?: string
  overrideEndTime?: string
}

export interface RosterCoverageRule {
  id: string
  department: RosterDepartment
  shiftModelId: string
  requiredCount: number
  /** Soft target above requiredCount (optional). */
  preferredCount?: number | null
  /** Exact one-day override. */
  date?: string | null
  /** Inclusive date range (use instead of a single day). */
  dateFrom?: string | null
  dateTo?: string | null
  /** One or more weekdays (0=Sunday … 6=Saturday). */
  weekdays?: number[]
  /** Legacy single weekday — prefer weekdays[]. */
  weekday?: number | null
  note?: string
  /** Optional rest floor for this coverage rule (hours). */
  minRestHours?: number | null
  /** Per-role minimum headcount inside the shift. */
  requiredRoles?: Array<{ name: string; minCount: number }>
  /** Legacy flat role names — prefer requiredRoles. */
  requiredRoleIds?: string[]
}

export interface RosterAlgorithmSettings {
  maxShiftsPerWeek: number
  minRestHours: number
  maxConsecutiveNights: number
  balanceWeight: number
  preferenceWeight: number
  keepLockedDefault: boolean
  checkCrossModuleConflicts: boolean
  allowContiguousOvertime: boolean
  maxDailyHours: number
  constraintsDeadlineWeekday: number | null
  constraintsDeadlineHour: number
  maxBlocksPerWeek: number | null
  maxConsecutiveDays: number
}

export interface RosterVersionMeta {
  id: string
  periodId: string
  reason: string
  note?: string
  createdAt: string
  createdBy?: string
  assignmentCount: number
}

export interface RosterAuditEntry {
  id: string
  at: string
  action: string
  periodId?: string
  actorId?: string
  actorName?: string
  details?: Record<string, unknown>
}

export interface RosterAvailability {
  id: string
  workerId: string
  date: string
  kind: 'off' | 'prefer_off' | 'prefer_on' | 'must_work' | 'vacation'
  shiftModelId?: string | null
  note?: string
}

export interface RosterMyShift {
  id: string
  date: string
  shiftModelId: string
  workerId: string
  periodId?: string
  periodName?: string | null
  department?: RosterDepartment | null
  periodStatus?: string | null
  locked?: boolean
  source?: string
}

export interface RosterRecommendations {
  extraShiftCandidates?: {
    workerId: string
    fullName: string
    currentShifts: number
    slots: { date: string; shiftModelId: string }[]
  }[]
  topBlockingConstraints?: {
    date: string
    shiftModelId: string
    missing: number
    blockedWorkers: number
  }[]
  borrowSuggestions?: {
    workerId: string
    fullName: string
    department: string
    date: string
    shiftModelId: string
  }[]
}

export interface RosterReport {
  required: number
  /** Preferred / max target the algorithm aims for. */
  target?: number
  filled: number
  coveragePct: number
  maxShortagePct?: number
  multiStartRuns?: number
  objectiveScore?: number
  warnings: { type: string; date?: string; shiftModelId?: string; missing?: number }[]
  recommendations?: RosterRecommendations
  workerLoads: { workerId: string; fullName: string; count: number }[]
}

export function fetchRosterPeriodsRemote(): Promise<{
  revision: number
  items: RosterPeriod[]
}> {
  return request('/api/roster/periods')
}

export function upsertRosterPeriodRemote(
  body: Partial<RosterPeriod> & {
    fromDate: string
    toDate: string
    department?: RosterDepartment
  },
): Promise<{ revision: number; period: RosterPeriod }> {
  return request('/api/roster/periods', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function fetchRosterPeriodRemote(id: string): Promise<{
  revision: number
  period: RosterPeriod
  assignments: RosterAssignment[]
}> {
  return request(`/api/roster/periods/${encodeURIComponent(id)}`)
}

export function saveRosterAssignmentsRemote(
  id: string,
  assignments: RosterAssignment[],
): Promise<{
  revision: number
  period: RosterPeriod
  assignments: RosterAssignment[]
}> {
  return request(`/api/roster/periods/${encodeURIComponent(id)}/assignments`, {
    method: 'PUT',
    body: JSON.stringify({ assignments }),
  })
}

export function generateRosterPeriodRemote(
  id: string,
  body?: { keepLocked?: boolean; params?: Record<string, unknown> },
): Promise<{
  revision: number
  period: RosterPeriod
  assignments: RosterAssignment[]
  report: RosterReport
}> {
  return request(`/api/roster/periods/${encodeURIComponent(id)}/generate`, {
    method: 'POST',
    body: JSON.stringify(body || {}),
  })
}

export function publishRosterPeriodRemote(id: string): Promise<{
  revision: number
  period: RosterPeriod
  notified?: number
}> {
  return request(`/api/roster/periods/${encodeURIComponent(id)}/publish`, {
    method: 'POST',
    body: '{}',
  })
}

export function fetchRosterSettingsRemote(): Promise<{
  revision: number
  settings: RosterAlgorithmSettings
}> {
  return request('/api/roster/settings')
}

export function saveRosterSettingsRemote(
  settings: Partial<RosterAlgorithmSettings>,
): Promise<{ revision: number; settings: RosterAlgorithmSettings }> {
  return request('/api/roster/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  })
}

export function fetchRosterVersionsRemote(
  periodId: string,
): Promise<{ revision: number; items: RosterVersionMeta[] }> {
  return request(
    `/api/roster/periods/${encodeURIComponent(periodId)}/versions`,
  )
}

export function restoreRosterVersionRemote(
  periodId: string,
  versionId: string,
): Promise<{
  revision: number
  period: RosterPeriod
  assignments: RosterAssignment[]
  version: RosterVersionMeta
}> {
  return request(
    `/api/roster/periods/${encodeURIComponent(periodId)}/versions/${encodeURIComponent(versionId)}/restore`,
    { method: 'POST', body: '{}' },
  )
}

export function fetchRosterAuditRemote(query?: {
  periodId?: string
  limit?: number
}): Promise<{ revision: number; items: RosterAuditEntry[] }> {
  const params = new URLSearchParams()
  if (query?.periodId) params.set('periodId', query.periodId)
  if (query?.limit != null) params.set('limit', String(query.limit))
  const qs = params.toString()
  return request(`/api/roster/audit${qs ? `?${qs}` : ''}`)
}

/** Download roster CSV (UTF-8 BOM) via authenticated fetch. */
export async function downloadRosterPeriodCsvRemote(
  periodId: string,
  filenameHint?: string,
): Promise<void> {
  const path = `/api/roster/periods/${encodeURIComponent(periodId)}/export.csv`
  const headers = {
    ...authHeaders(path),
  } as Record<string, string>
  const res = await fetch(
    path,
    { credentials: 'same-origin', headers },
  )
  if (!res.ok) {
    let message = `API error ${res.status}`
    try {
      const body = (await res.json()) as { error?: string }
      if (body?.error) message = body.error
    } catch {
      /* ignore */
    }
    throw new ApiError(message, res.status)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${filenameHint || 'roster'}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function fetchRosterCoverageRemote(): Promise<{
  revision: number
  items: RosterCoverageRule[]
}> {
  return request('/api/roster/coverage')
}

export function saveRosterCoverageRemote(
  items: RosterCoverageRule[],
  department: RosterDepartment,
): Promise<{ revision: number; items: RosterCoverageRule[]; department?: RosterDepartment }> {
  return request('/api/roster/coverage', {
    method: 'PUT',
    body: JSON.stringify({ items, department }),
  })
}

export function fetchRosterAvailabilityRemote(query?: {
  from?: string
  to?: string
  workerId?: string
  kind?: RosterAvailability['kind']
}): Promise<{ revision: number; items: RosterAvailability[] }> {
  const params = new URLSearchParams()
  if (query?.from) params.set('from', query.from)
  if (query?.to) params.set('to', query.to)
  if (query?.workerId) params.set('workerId', query.workerId)
  if (query?.kind) params.set('kind', query.kind)
  const qs = params.toString()
  return request(`/api/roster/availability${qs ? `?${qs}` : ''}`)
}

export function upsertRosterAvailabilityRemote(
  body: Partial<RosterAvailability> & {
    workerId: string
    date: string
    kind: RosterAvailability['kind']
  },
): Promise<{ revision: number; item: RosterAvailability }> {
  return request('/api/roster/availability', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function bulkUpsertRosterAvailabilityRemote(body: {
  workerId: string
  kind: RosterAvailability['kind']
  date?: string
  dateFrom?: string
  dateTo?: string
  weekdays?: number[]
  shiftModelId?: string | null
  note?: string
}): Promise<{
  revision: number
  items: RosterAvailability[]
  count: number
}> {
  return request('/api/roster/availability/bulk', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function deleteRosterAvailabilityRemote(
  id: string,
): Promise<{ revision: number; ok: boolean }> {
  return request(`/api/roster/availability/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export interface RosterSwapMessage {
  id: string
  senderId: string
  senderName: string
  text: string
  createdAt: string
}

export interface RosterSwapRequest {
  id: string
  kind?: 'swap' | 'join'
  fromWorkerId: string
  toWorkerId: string | null
  date: string
  shiftModelId?: string | null
  note?: string
  messages?: RosterSwapMessage[]
  status: 'awaiting_peer' | 'pending' | 'approved' | 'rejected' | 'cancelled'
  createdAt?: string
  updatedAt?: string
}

export interface RosterPoolWorker {
  id: string
  fullName: string
  department?: RosterDepartment
  phone?: string
  email?: string
  city?: string
  address?: string
  apartment?: string
  managerNotes?: string
  sourceModule: RosterDepartment
  certifications?: string[]
  status?: string
  isInspector?: boolean
  isManager?: boolean
}

export interface RosterWorkerFile {
  id: string
  fullName: string
  phone: string
  email?: string
  city?: string
  address?: string
  apartment?: string
  managerNotes?: string
  certifications: string[]
  status?: string
  isInspector?: boolean
  isManager?: boolean
  isOrgManager?: boolean
  canLogin?: boolean
  staffKind?: string
  trainingRole?: 'trainee' | 'mentor'
  sourceModule: RosterDepartment
}

export function fetchRosterWorkerRemote(
  id: string,
  department: RosterDepartment,
): Promise<{
  revision: number
  department: RosterDepartment
  worker: RosterWorkerFile
  certificationsCatalog: string[]
}> {
  return request(
    `/api/roster/workers/${encodeURIComponent(id)}?department=${encodeURIComponent(department)}`,
  )
}

export function saveRosterWorkerRemote(
  id: string,
  body: Partial<RosterWorkerFile> & { department: RosterDepartment },
): Promise<{
  revision: number
  department: RosterDepartment
  worker: RosterWorkerFile
  certificationsCatalog: string[]
}> {
  return request(`/api/roster/workers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export function fetchRosterPoolWorkersRemote(
  department?: RosterDepartment,
): Promise<{
  revision: number
  department: RosterDepartment | null
  shiftModels: Array<{
    id: string
    name: string
    startMinutes: number
    endMinutes: number
    order: number
  }>
  /** Certifications / roles catalog from that department's DB. */
  certificationsCatalog: string[]
  /** Per-module certification catalogs (roles for coverage). */
  certificationsByModule: Record<string, string[]>
  /** Built-in manager roles available for coverage requirements. */
  managerRoles: string[]
  items: RosterPoolWorker[]
}> {
  const qs = department
    ? `?department=${encodeURIComponent(department)}`
    : ''
  return request(`/api/roster/workers${qs}`)
}

export interface RosterRole {
  id: string
  department: RosterDepartment
  name: string
  note?: string
  updatedAt?: string
}

export function fetchRosterRolesRemote(
  department?: RosterDepartment,
): Promise<{ revision: number; items: RosterRole[] }> {
  const qs = department
    ? `?department=${encodeURIComponent(department)}`
    : ''
  return request(`/api/roster/roles${qs}`)
}

export function saveRosterRolesRemote(
  items: RosterRole[],
  department: RosterDepartment,
): Promise<{
  revision: number
  items: RosterRole[]
  department?: RosterDepartment
}> {
  return request('/api/roster/roles', {
    method: 'PUT',
    body: JSON.stringify({ items, department }),
  })
}

export function fetchRosterHistoryRemote(
  department?: RosterDepartment,
): Promise<{ revision: number; items: RosterPeriod[] }> {
  const qs = department
    ? `?department=${encodeURIComponent(department)}`
    : ''
  return request(`/api/roster/history${qs}`)
}

export function archiveRosterPeriodRemote(
  id: string,
): Promise<{ revision: number; period: RosterPeriod }> {
  return request(`/api/roster/periods/${encodeURIComponent(id)}/archive`, {
    method: 'POST',
  })
}

export function deleteRosterPeriodRemote(
  id: string,
): Promise<{ revision: number; ok: boolean; id: string }> {
  return request(`/api/roster/periods/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

/** Permanently delete a period of any status (archive danger zone). */
export function purgeRosterPeriodRemote(
  id: string,
): Promise<{ revision: number; ok: boolean; id: string }> {
  return request(`/api/roster/periods/${encodeURIComponent(id)}/purge`, {
    method: 'POST',
    body: '{}',
  })
}

/** Wipe all roster shift periods/assignments (typed confirm: איפוס). */
export function resetRosterShiftsRemote(confirm: string): Promise<{
  revision: number
  ok: boolean
  deleted: {
    periods: number
    assignments: number
    versions: number
    swaps: number
  }
}> {
  return request('/api/roster/reset', {
    method: 'POST',
    body: JSON.stringify({ confirm }),
  })
}

export function fetchRosterSwapsRemote(): Promise<{
  revision: number
  items: RosterSwapRequest[]
}> {
  return request('/api/roster/swaps')
}

export function createRosterSwapRemote(body: {
  fromWorkerId: string
  toWorkerId: string
  date: string
  shiftModelId?: string
  note?: string
}): Promise<{ revision: number; item: RosterSwapRequest }> {
  return request('/api/roster/swaps', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function updateRosterSwapRemote(
  id: string,
  body: { status?: RosterSwapRequest['status']; note?: string },
): Promise<{ revision: number; item: RosterSwapRequest }> {
  return request(`/api/roster/swaps/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

/** Worker portal — published shifts / constraints / vacation / swap requests. */
export function fetchMyRosterShiftsRemote(): Promise<{
  revision: number
  items: RosterMyShift[]
}> {
  return request('/api/worker/roster/shifts')
}

export function fetchMyRosterAvailabilityRemote(): Promise<{
  revision: number
  items: RosterAvailability[]
  constraintsLock?: { locked: boolean; deadlineLabel: string | null }
  maxBlocksPerWeek?: number | null
}> {
  return request('/api/worker/roster/availability')
}

export function bulkUpsertMyRosterAvailabilityRemote(body: {
  kind: RosterAvailability['kind']
  date?: string
  dateFrom?: string
  dateTo?: string
  weekdays?: number[]
  shiftModelId?: string | null
  note?: string
}): Promise<{
  revision: number
  items: RosterAvailability[]
  count: number
}> {
  return request('/api/worker/roster/availability/bulk', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function deleteMyRosterAvailabilityRemote(
  id: string,
): Promise<{ revision: number; ok: boolean }> {
  return request(`/api/worker/roster/availability/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchMyRosterSwapsRemote(): Promise<{
  revision: number
  items: RosterSwapRequest[]
}> {
  return request('/api/worker/roster/swaps')
}

export function createMyRosterSwapRemote(body: {
  kind?: 'swap' | 'join'
  toWorkerId?: string
  date: string
  shiftModelId?: string
  note?: string
}): Promise<{ revision: number; item: RosterSwapRequest }> {
  return request('/api/worker/roster/swaps', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function cancelMyRosterSwapRemote(
  id: string,
): Promise<{ revision: number; item: RosterSwapRequest }> {
  return request(`/api/worker/roster/swaps/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    body: '{}',
  })
}

export function respondMyRosterSwapRemote(
  id: string,
  decision: 'accept' | 'reject',
): Promise<{ revision: number; item: RosterSwapRequest }> {
  return request(`/api/worker/roster/swaps/${encodeURIComponent(id)}/respond`, {
    method: 'POST',
    body: JSON.stringify({ decision }),
  })
}

export function fetchMyRosterPoolWorkersRemote(): Promise<{
  revision: number
  items: RosterPoolWorker[]
  shiftModels?: Array<{
    id: string
    name: string
    startMinutes: number
    endMinutes: number
    order: number
  }>
}> {
  return request('/api/worker/roster/workers')
}

/** Manager self-view of own published shifts. */
export function fetchManagerMyRosterShiftsRemote(): Promise<{
  revision: number
  items: RosterMyShift[]
}> {
  return request('/api/roster/me/shifts')
}

export function addMyRosterSwapMessageRemote(
  id: string,
  text: string,
): Promise<{ revision: number; item: RosterSwapRequest }> {
  return request(`/api/worker/roster/swaps/${encodeURIComponent(id)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  })
}

export function addRosterSwapMessageRemote(
  id: string,
  text: string,
): Promise<{ revision: number; item: RosterSwapRequest }> {
  return request(`/api/roster/swaps/${encodeURIComponent(id)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  })
}

export interface ShuttleWorkerEntry {
  workerId: string
  fullName: string
  phone: string
  city: string
  address: string
  apartment: string
  department: RosterDepartment | 'all'
  shiftModelId: string
}

export interface ShuttleCityGroup {
  city: string
  workers: ShuttleWorkerEntry[]
}

export function fetchRosterShuttlesRemote(params: {
  date: string
  department?: RosterDepartment | 'all'
  shiftModelId?: string
}): Promise<{
  date: string
  department: RosterDepartment | 'all'
  shiftModelId: string | null
  totalWorkers: number
  groups: ShuttleCityGroup[]
}> {
  const sp = new URLSearchParams({ date: params.date })
  if (params.department) sp.set('department', params.department)
  if (params.shiftModelId) sp.set('shiftModelId', params.shiftModelId)
  return request(`/api/roster/shuttles?${sp.toString()}`)
}

export function sendRosterShuttlesEmailRemote(body: {
  to: string
  date: string
  department?: RosterDepartment | 'all'
  shiftModelId?: string
  note?: string
}): Promise<{ ok: boolean; sentTo: string; totalWorkers: number }> {
  return request('/api/roster/shuttles/send', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export type AttendanceStatus = 'pending' | 'present' | 'late' | 'absent' | 'cancelled'

export interface RosterAttendanceRow {
  id: string
  date: string
  department: RosterDepartment
  shiftModelId: string
  workerId: string
  workerName: string
  status: AttendanceStatus
  note: string
  approvedBy: string | null
  approvedAt: string | null
}

export function fetchRosterAttendanceRemote(params: {
  date: string
  department?: RosterDepartment | 'all'
}): Promise<{
  date: string
  department: RosterDepartment | 'all'
  items: RosterAttendanceRow[]
}> {
  const sp = new URLSearchParams({ date: params.date })
  if (params.department) sp.set('department', params.department)
  return request(`/api/roster/attendance?${sp.toString()}`)
}

export function saveRosterAttendanceRemote(body: {
  date: string
  department: RosterDepartment
  shiftModelId: string
  workerId: string
  workerName: string
  status: AttendanceStatus
  note?: string
}): Promise<{ revision: number; item: RosterAttendanceRow }> {
  return request('/api/roster/attendance', {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export interface CancellationsReportResponse {
  total: number
  totalAbsent: number
  totalCancelled: number
  totalLate: number
  byShift: Array<{
    shiftModelId: string
    absent: number
    cancelled: number
    late: number
    total: number
  }>
  byWeekday: Array<{
    weekday: number
    label: string
    absent: number
    cancelled: number
    late: number
    total: number
  }>
  recent: RosterAttendanceRow[]
}

export function fetchRosterCancellationsReportRemote(params?: {
  fromDate?: string
  toDate?: string
  department?: RosterDepartment | 'all'
}): Promise<CancellationsReportResponse> {
  const sp = new URLSearchParams()
  if (params?.fromDate) sp.set('fromDate', params.fromDate)
  if (params?.toDate) sp.set('toDate', params.toDate)
  if (params?.department) sp.set('department', params.department)
  const qs = sp.toString()
  return request(`/api/roster/reports/cancellations${qs ? `?${qs}` : ''}`)
}

export interface AvailabilityHistoryRow {
  workerId: string
  fullName: string
  department: RosterDepartment
  totalBlocks: number
  weekendBlocks: number
  nightBlocks: number
}

export function fetchRosterAvailabilityHistoryRemote(
  month: string,
): Promise<{ month: string; items: AvailabilityHistoryRow[] }> {
  return request(
    `/api/roster/reports/availability-history?month=${encodeURIComponent(month)}`,
  )
}

export interface OrgManagerAccount {
  id: string
  fullName: string
  phone: string
  email: string
  status: string
  isOrgManager: boolean
  managerOnly: boolean
  staffKind: string | null
  modules: {
    selectors: boolean
    inspectors: boolean
    security: boolean
    rostering: boolean
  }
}

export function fetchOrgManagersRemote(): Promise<{
  orgModules: OrgManagerAccount['modules']
  items: OrgManagerAccount[]
}> {
  return request('/api/org/managers')
}

export function createOrgManagerRemote(body: {
  fullName: string
  phone: string
  email: string
  modules: OrgManagerAccount['modules']
}): Promise<{
  orgModules: OrgManagerAccount['modules']
  items: OrgManagerAccount[]
}> {
  return request('/api/org/managers', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function updateOrgManagerModulesRemote(
  id: string,
  modules: OrgManagerAccount['modules'],
): Promise<{
  orgModules: OrgManagerAccount['modules']
  items: OrgManagerAccount[]
}> {
  return request(`/api/org/managers/${encodeURIComponent(id)}/modules`, {
    method: 'PUT',
    body: JSON.stringify({ modules }),
  })
}

export function disableOrgManagerRemote(
  id: string,
): Promise<{
  orgModules: OrgManagerAccount['modules']
  items: OrgManagerAccount[]
}> {
  return request(`/api/org/managers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export interface RosterShiftOverlapWorker {
  workerId: string
  workerName: string
  shiftModelId: string
  shiftModelName: string
  assignedStart: string
  assignedEnd: string
  overlapStart: string
  overlapEnd: string
  overlapMinutes: number
  relation: 'exact' | 'continuing' | 'late_join' | 'partial' | 'extended'
  badge: string
}

export interface RosterHourlyHeadcount {
  hour: string
  count: number
  continuingCount: number
}

export interface RosterShiftOverlapResponse {
  date: string
  department: RosterDepartment
  startTime: string
  endTime: string
  workers: RosterShiftOverlapWorker[]
  hourlyHeadcount: RosterHourlyHeadcount[]
}

export function fetchRosterShiftOverlapRemote(params: {
  date: string
  department: RosterDepartment
  startTime: string
  endTime: string
  shiftModelId?: string
}): Promise<RosterShiftOverlapResponse> {
  const sp = new URLSearchParams({
    date: params.date,
    department: params.department,
    startTime: params.startTime,
    endTime: params.endTime,
  })
  if (params.shiftModelId) sp.set('shiftModelId', params.shiftModelId)
  return request(`/api/roster/shift-overlap?${sp.toString()}`)
}
