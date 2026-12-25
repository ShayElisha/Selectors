import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link } from 'react-router-dom'
import {
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Mail,
  MoreHorizontal,
  PauseCircle,
  Plus,
  Power,
  Search,
  Shield,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import { avatarColor } from '../lib/avatarColor'
import { AnchoredMenu } from '../components/AnchoredMenu'
import {
  EmptyState,
  FieldError,
  FieldLabel,
  Ltr,
  SectionCard,
  Skeleton,
} from '../components/ui'
import { pluralizeHe } from '../lib/hebrew'
import { usePageLeaveGuard } from '../lib/useUnsavedChangesGuard'
import {
  RARE_CERT_HOLDER_THRESHOLD,
  certHolderCounts,
  compareWorkers,
  countByStatus,
  filterWorkers,
  findDuplicateWorkers,
  formatIsraeliMobile,
  formsEqual,
  isRareCert,
  isValidEmail,
  lanesOpenedByCert,
  noCertTooltip,
  orderedCertifications,
  personInitials,
  typedNameMatches,
  validateWorkerForm,
  workerShiftHistoryCount,
  type SortDir,
  type StatusTab,
  type WorkerSortKey,
} from '../lib/workersHelpers'
import { notify } from '../lib/notify'
import type { Lane, StaffKind, Worker, WorkerStatus } from '../types'

type TrainingRoleChoice = 'none' | 'trainee' | 'mentor'

const emptyForm = (staffKind: StaffKind = 'selector'): Omit<Worker, 'id'> => ({
  fullName: '',
  phone: '',
  email: '',
  certifications: [],
  status: 'active',
  isInspector: true,
  isManager: false,
  staffKind,
  isOrgManager: false,
  canLogin: false,
  managerNotes: '',
  city: '',
  address: '',
  apartment: '',
  trainingRole: undefined,
})

function trainingRoleChoiceOf(
  role: Worker['trainingRole'] | undefined,
): TrainingRoleChoice {
  return role === 'trainee' || role === 'mentor' ? role : 'none'
}

function trainingRoleFromChoice(
  choice: TrainingRoleChoice,
): Worker['trainingRole'] | undefined {
  return choice === 'none' ? undefined : choice
}

type DialogKind =
  | { type: 'delete'; worker: Worker }
  | { type: 'deactivate'; worker: Worker }
  | { type: 'archive'; worker: Worker }
  | { type: 'activate'; worker: Worker }
  | { type: 'grantAdmin'; name: string; email: string }
  | { type: 'revokeAdmin'; name: string }
  | { type: 'grantLogin'; name: string; email: string }
  | { type: 'revokeLogin'; name: string }
  | { type: 'discard' }
  | { type: 'resendMail' }

function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  confirmDisabled,
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  children: React.ReactNode
  confirmLabel: string
  confirmDisabled?: boolean
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const titleId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    previouslyFocused.current = document.activeElement as HTMLElement | null
    const t = window.setTimeout(() => cancelRef.current?.focus(), 0)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('keydown', onKey)
      previouslyFocused.current?.focus?.()
    }
  }, [open, onCancel])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/40 p-3 sm:items-center sm:p-4 no-print"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow-panel-hover)] animate-fade-up sm:p-5"
      >
        <h3
          id={titleId}
          className="font-display text-base font-bold text-ink sm:text-lg"
        >
          {title}
        </h3>
        <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-ink-soft">
          {children}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="ui-btn ui-btn-secondary min-h-10 px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            ביטול
          </button>
          <button
            ref={confirmRef}
            type="button"
            disabled={confirmDisabled}
            onClick={onConfirm}
            className={`ui-btn min-h-10 px-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-40 ${
              danger
                ? 'border border-hard bg-hard text-white hover:bg-hard/90'
                : 'ui-btn-primary'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

function SegmentedTwo<T extends string>({
  value,
  onChange,
  options,
  label,
  name,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
  name: string
}) {
  const groupId = useId()
  return (
    <fieldset>
      <legend className="mb-1.5 block text-xs font-medium text-ink-soft sm:text-sm">
        {label}
      </legend>
      <div
        role="radiogroup"
        aria-labelledby={groupId}
        className="inline-flex w-full rounded-xl bg-surface p-1 ring-1 ring-line sm:w-auto"
      >
        <span id={groupId} className="sr-only">
          {label}
        </span>
        {options.map((opt) => {
          const on = value === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={on}
              name={name}
              onClick={() => onChange(opt.value)}
              className={`min-h-10 flex-1 rounded-lg px-3 text-[13px] font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:flex-none sm:px-4 ${
                on
                  ? 'bg-card text-ink shadow-sm ring-1 ring-line'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

function WorkerAvatar({ name }: { name: string }) {
  return (
    <span
      className={`flex size-11 shrink-0 items-center justify-center rounded-2xl text-[13px] font-extrabold shadow-sm ring-2 ring-white ${avatarColor(name)}`}
      aria-hidden
    >
      {personInitials(name)}
    </span>
  )
}

function ManagerBadge({ org = false }: { org?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${
        org
          ? 'bg-brand text-white ring-brand'
          : 'bg-accent-soft text-accent ring-accent/20'
      }`}
    >
      <Shield className="size-3" aria-hidden />
      {org ? 'מנהל ארגון' : 'מנהל משמרת'}
    </span>
  )
}

function InspectorBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-bold text-ink-soft ring-1 ring-line">
      <UserRound className="size-3" aria-hidden />
      בודק
    </span>
  )
}

function LoginBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-ok-soft px-1.5 py-0.5 text-[11px] font-bold text-ok ring-1 ring-ok/20">
      <KeyRound className="size-3" aria-hidden />
      התחברות
    </span>
  )
}

function TraineeRoleBadge() {
  return (
    <span className="inline-flex items-center rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-bold text-accent ring-1 ring-accent/25">
      מתלמד
    </span>
  )
}

function MentorRoleBadge() {
  return (
    <span className="inline-flex items-center rounded-md bg-brand-soft px-1.5 py-0.5 text-[11px] font-bold text-brand-deep ring-1 ring-brand/25">
      חונך
    </span>
  )
}

function RoleBadges({ worker }: { worker: Worker }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {worker.isInspector ? <InspectorBadge /> : null}
      {worker.trainingRole === 'trainee' ? <TraineeRoleBadge /> : null}
      {worker.trainingRole === 'mentor' ? <MentorRoleBadge /> : null}
      {worker.isOrgManager ? (
        <ManagerBadge org />
      ) : worker.isManager ? (
        <ManagerBadge />
      ) : worker.canLogin ? (
        <LoginBadge />
      ) : null}
    </span>
  )
}

function InactiveBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-bold text-ink-soft ring-1 ring-line">
      <Ban className="size-3" aria-hidden />
      לא פעיל
    </span>
  )
}

function CertDisplay({
  held,
  catalog,
  lanes,
  holderCounts,
}: {
  held: string[]
  catalog: string[]
  lanes: Lane[]
  holderCounts: Map<string, number>
}) {
  if (held.length === 0) {
    return (
      <span
        className="inline-flex items-center rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-soft ring-1 ring-line"
        title={noCertTooltip(lanes)}
      >
        ללא הסמכה
      </span>
    )
  }
  const ordered = orderedCertifications(catalog, held)
  return (
    <div className="flex flex-wrap gap-1">
      {ordered.map((c, certIndex) => {
        const opened = lanesOpenedByCert(lanes, c)
        const holders = holderCounts.get(c) ?? 0
        const rare = isRareCert(holders)
        const tip = [
          opened > 0 ? `פותח ${opened} נתיבים` : null,
          rare
            ? `נדירה — פחות מ־${RARE_CERT_HOLDER_THRESHOLD} מחזיקים (גמישות שיבוץ מוגבלת)`
            : null,
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <span
            key={c}
            title={tip || undefined}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${
              [
                'bg-brand/10 text-brand ring-brand/20',
                'bg-ok-soft text-ok ring-ok/20',
                'bg-accent-soft text-accent ring-accent/20',
                'bg-warn-soft text-warn ring-warn/25',
              ][certIndex % 4]
            }`}
          >
            {c}
            {rare ? (
              <span className="text-[10px] font-bold text-warn">נדירה</span>
            ) : null}
          </span>
        )
      })}
    </div>
  )
}

function WorkerForm({
  title,
  form,
  setForm,
  catalog,
  workers,
  excludeId,
  dirty,
  saveError,
  mailBusy,
  mailMessage,
  onSave,
  onCancel,
  onResendMail,
  showResend,
  canAppointOrgManager,
}: {
  title: string
  form: Omit<Worker, 'id'>
  setForm: React.Dispatch<React.SetStateAction<Omit<Worker, 'id'>>>
  catalog: string[]
  workers: Worker[]
  excludeId?: string
  dirty: boolean
  saveError: string | null
  mailBusy: boolean
  mailMessage: string | null
  onSave: () => void
  onCancel: () => void
  onResendMail?: () => void
  showResend: boolean
  canAppointOrgManager: boolean
}) {
  const firstRef = useRef<HTMLInputElement>(null)
  const nameId = useId()
  const phoneId = useId()
  const emailId = useId()
  const nameErrId = useId()
  const phoneErrId = useId()
  const emailErrId = useId()

  const [touched, setTouched] = useState(false)
  const errors = validateWorkerForm(form)
  const valid = Object.keys(errors).length === 0
  const dups = findDuplicateWorkers(
    workers,
    { fullName: form.fullName, phone: form.phone, email: form.email },
    excludeId,
  )
  const contactBlocked = dups.samePhone.length > 0 || dups.sameEmail.length > 0
  const showErrors = touched || dirty
  const showNameErr = showErrors && errors.fullName
  const showPhoneErr =
    (showErrors && errors.phone) || (showErrors && dups.samePhone.length > 0)
  const showEmailErr =
    (showErrors && errors.email) || (showErrors && dups.sameEmail.length > 0)
  const phoneDupMessage =
    dups.samePhone.length > 0
      ? `מספר הטלפון כבר בשימוש אצל ${dups.samePhone.map((w) => w.fullName).join(', ')} במודול זה`
      : null
  const emailDupMessage =
    dups.sameEmail.length > 0
      ? `כתובת המייל כבר בשימוש אצל ${dups.sameEmail.map((w) => w.fullName).join(', ')} במודול זה`
      : null

  useEffect(() => {
    const t = window.setTimeout(() => firstRef.current?.focus(), 0)
    return () => window.clearTimeout(t)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancel()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div className="ui-panel animate-fade-up border-brand/20 bg-surface p-4 sm:rounded-2xl">
      <h3 className="ui-title mb-4 text-sm sm:text-base">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={nameId}>
            שם מלא <span className="text-hard">*</span>
          </FieldLabel>
          <input
            ref={firstRef}
            id={nameId}
            className="ui-field bg-card"
            value={form.fullName}
            onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
            aria-invalid={Boolean(showNameErr) || undefined}
            aria-describedby={showNameErr ? nameErrId : undefined}
            required
          />
          <FieldError message={showNameErr ? errors.fullName : null} />
          {showNameErr ? (
            <span id={nameErrId} className="sr-only">
              {errors.fullName}
            </span>
          ) : null}
        </div>
        <div>
          <FieldLabel htmlFor={phoneId}>
            טלפון <span className="text-hard">*</span>
          </FieldLabel>
          <bdi dir="ltr" className="block">
            <input
              id={phoneId}
              className="ui-field w-full bg-card text-start"
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              aria-invalid={Boolean(showPhoneErr) || undefined}
              aria-describedby={showPhoneErr ? phoneErrId : undefined}
              inputMode="tel"
              autoComplete="tel"
              required
            />
          </bdi>
          <FieldError
            message={
              showPhoneErr ? errors.phone || phoneDupMessage : null
            }
          />
        </div>
        <div className="sm:col-span-2">
          <FieldLabel htmlFor={emailId}>
            מייל
            {form.isManager || form.canLogin ? (
              <>
                {' '}
                <span className="text-hard">*</span>
              </>
            ) : null}
          </FieldLabel>
          <bdi dir="ltr" className="block">
            <input
              id={emailId}
              className="ui-field w-full bg-card text-start"
              type="email"
              value={form.email || ''}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              aria-invalid={Boolean(showEmailErr) || undefined}
              aria-describedby={showEmailErr ? emailErrId : undefined}
              placeholder="name@example.com"
              autoComplete="email"
              required={Boolean(form.isManager || form.canLogin)}
            />
          </bdi>
          <FieldError
            message={
              showEmailErr ? errors.email || emailDupMessage : null
            }
          />
          {form.isManager || form.canLogin ? (
            <p className="mt-1.5 flex items-start gap-1.5 text-[13px] text-ink-soft">
              <Mail className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
              נדרש מייל. סיסמה זמנית תישלח לכתובת שתזין
            </p>
          ) : null}
        </div>

        <div>
          <FieldLabel htmlFor="worker-city">עיר</FieldLabel>
          <input
            id="worker-city"
            className="ui-field bg-card"
            value={form.city || ''}
            onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
            placeholder="למשל אשדוד"
            autoComplete="address-level2"
          />
        </div>
        <div>
          <FieldLabel htmlFor="worker-apartment">דירה / כניסה / קומה</FieldLabel>
          <input
            id="worker-apartment"
            className="ui-field bg-card"
            value={form.apartment || ''}
            onChange={(e) =>
              setForm((f) => ({ ...f, apartment: e.target.value }))
            }
            placeholder="אופציונלי"
          />
        </div>
        <div className="sm:col-span-2">
          <FieldLabel htmlFor="worker-address">כתובת (רחוב ומספר)</FieldLabel>
          <input
            id="worker-address"
            className="ui-field bg-card"
            value={form.address || ''}
            onChange={(e) =>
              setForm((f) => ({ ...f, address: e.target.value }))
            }
            placeholder="רחוב ומספר בית"
            autoComplete="street-address"
          />
        </div>

        <div className="sm:col-span-2">
          <FieldLabel htmlFor="worker-manager-notes">הערות מקצועיות למנהלים</FieldLabel>
          <textarea
            id="worker-manager-notes"
            className="ui-field min-h-24 w-full resize-y bg-card"
            maxLength={2000}
            value={form.managerNotes || ''}
            onChange={(e) => setForm((f) => ({ ...f, managerNotes: e.target.value }))}
            placeholder="הערות מקצועיות שרלוונטיות לניהול ושיבוץ העובד"
          />
          <p className="mt-1 text-xs text-ink-soft">ההערות זמינות למנהלים בפרופיל העובד.</p>
        </div>

        <SegmentedTwo
          label="סטטוס"
          name="worker-status"
          value={form.status}
          onChange={(status: WorkerStatus) =>
            setForm((f) => ({ ...f, status }))
          }
          options={[
            { value: 'active', label: 'פעיל' },
            { value: 'inactive', label: 'לא פעיל' },
            { value: 'archived', label: 'ארכיון' },
          ]}
        />

        <div className="sm:col-span-2">
          <SegmentedTwo
            label="תפקיד הכשרה"
            name="training-role"
            value={trainingRoleChoiceOf(form.trainingRole)}
            onChange={(choice) =>
              setForm((f) => {
                const next = { ...f }
                const role = trainingRoleFromChoice(choice)
                if (role) next.trainingRole = role
                else delete next.trainingRole
                return next
              })
            }
            options={[
              { value: 'none', label: 'ללא' },
              { value: 'trainee', label: 'מתלמד' },
              { value: 'mentor', label: 'חונך מוסמך' },
            ]}
          />
          <p className="mt-1.5 text-[11px] text-ink-soft">
            מתלמד חייב לשבת באותה עמדה עם חונך מוסמך.
          </p>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-ink-soft sm:text-sm">
            שיוך
          </p>
          <p className="mb-2 text-[11px] text-ink-soft">
            בודק / סלקטור / מאבטח רואים רק את המודול שלהם. מנהל ארגון רואה ועובר
            בין כל המודולים הפתוחים בארגון (סלקטורים, בודקים ומאבטחים).
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="שיוך עובד">
            {(
              [
                { id: 'inspector' as const, label: 'בודק' },
                { id: 'selector' as const, label: 'סלקטור' },
                { id: 'security' as const, label: 'מאבטח' },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold ring-1 transition ${
                  form.staffKind === opt.id
                    ? 'bg-brand-soft text-brand-deep ring-brand/30'
                    : 'bg-card text-ink-soft ring-line hover:bg-surface'
                }`}
              >
                <input
                  type="radio"
                  name="staff-kind"
                  className="size-4 accent-[var(--color-brand)]"
                  checked={form.staffKind === opt.id}
                  onChange={() => setForm((f) => ({ ...f, staffKind: opt.id }))}
                />
                {opt.label}
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="הרשאות">
            <label
              className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold ring-1 transition ${
                form.isManager
                  ? 'bg-accent-soft text-accent ring-accent/30'
                  : 'bg-card text-ink-soft ring-line hover:bg-surface'
              }`}
            >
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-accent)]"
                checked={form.isManager || Boolean(form.isOrgManager)}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    isManager: e.target.checked,
                    isOrgManager: e.target.checked ? f.isOrgManager : false,
                    canLogin: e.target.checked ? false : f.canLogin,
                  }))
                }
              />
              מנהל
            </label>
            <label
              className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold ring-1 transition ${
                !canAppointOrgManager ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
              } ${
                form.isOrgManager
                  ? 'bg-brand text-white ring-brand'
                  : 'bg-card text-ink-soft ring-line'
              }`}
            >
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-brand)]"
                checked={Boolean(form.isOrgManager)}
                disabled={!canAppointOrgManager}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    isOrgManager: e.target.checked,
                    isManager: e.target.checked ? true : f.isManager,
                    canLogin: e.target.checked ? false : f.canLogin,
                  }))
                }
              />
              מנהל ארגון
            </label>
            {!form.isManager && !form.isOrgManager ? (
              <label
                className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold ring-1 transition ${
                  form.canLogin
                    ? 'bg-ok-soft text-ok ring-ok/30'
                    : 'bg-card text-ink-soft ring-line hover:bg-surface'
                }`}
              >
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-ok)]"
                  checked={Boolean(form.canLogin)}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      canLogin: e.target.checked,
                    }))
                  }
                />
                גישת התחברות (פורטל עובד)
              </label>
            ) : null}
          </div>
          {!form.isManager && !form.isOrgManager ? (
            <p className="mt-2 text-[11px] text-ink-soft">
              עם גישת התחברות העובד נכנס באותו אופן כמו מנהל (טלפון + סיסמה +
              אימות מייל). בשמירה ראשונה נשלחת סיסמה זמנית למייל; אחר כך אפשר
              לשלוח מחדש מהכפתור למטה.
            </p>
          ) : null}
          {!canAppointOrgManager ? (
            <p className="mt-2 text-[11px] text-ink-soft">
              רק מנהל ארגון יכול להוסיף מנהלי ארגון נוספים.
            </p>
          ) : null}
          <FieldError message={showErrors && errors.role ? errors.role : null} />
        </div>

        <div className="sm:col-span-2">
          <p className="mb-2 text-xs font-medium text-ink-soft sm:text-sm">
            הסמכות
          </p>
          <div className="flex flex-wrap gap-2">
            {catalog.map((c) => {
              const on = form.certifications.includes(c)
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      certifications: on
                        ? f.certifications.filter((x) => x !== c)
                        : [...f.certifications, c],
                    }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault()
                      ;(e.currentTarget as HTMLButtonElement).click()
                    }
                  }}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                    on
                      ? 'bg-brand text-white shadow-sm'
                      : 'bg-card text-ink-soft ring-1 ring-line hover:text-ink'
                  }`}
                >
                  {on ? <Check className="size-3.5" aria-hidden /> : null}
                  {c}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {contactBlocked ? (
        <p
          className="mt-3 rounded-lg bg-hard/10 px-3 py-2 text-[13px] font-medium text-hard ring-1 ring-hard/20"
          role="alert"
        >
          לא ניתן לשמור: טלפון ומייל חייבים להיות ייחודיים במודול זה ובין כל
          המודולים (סלקטורים, בודקים, מאבטחים).
        </p>
      ) : dups.sameName.length > 0 ? (
        <p
          className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn ring-1 ring-warn/20"
          role="status"
        >
          אזהרה: קיים עובד עם אותו שם — ניתן לשמור בכל זאת.
        </p>
      ) : null}

      {saveError ? (
        <p className="mt-3 text-[13px] font-medium text-hard" role="alert">
          {saveError}
        </p>
      ) : null}
      {mailMessage ? (
        <p className="mt-2 text-[13px] text-ink-soft" role="status">
          {mailMessage}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!dirty || !valid || contactBlocked}
          onClick={() => {
            setTouched(true)
            if (!dirty || !valid || contactBlocked) return
            onSave()
          }}
          className="ui-btn ui-btn-primary disabled:opacity-40"
        >
          שמירה
        </button>
        {showResend && onResendMail ? (
          <button
            type="button"
            onClick={onResendMail}
            disabled={mailBusy}
            className="ui-btn ui-btn-ghost"
          >
            <Mail className="size-3.5" aria-hidden />
            {mailBusy ? 'שולח…' : 'שליחת סיסמה זמנית למייל'}
          </button>
        ) : null}
        <button type="button" onClick={onCancel} className="ui-btn ui-btn-ghost">
          ביטול
        </button>
      </div>
    </div>
  )
}

function RowMenu({
  worker,
  onEdit,
  onDeactivate,
  onActivate,
  onArchive,
  onDelete,
}: {
  worker: Worker
  onEdit: () => void
  onDeactivate: () => void
  onActivate: () => void
  onArchive: () => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btnRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative no-print" ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`פעולות עבור ${worker.fullName}`}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex size-10 items-center justify-center rounded-lg text-ink-soft hover:bg-surface hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <MoreHorizontal className="size-5" aria-hidden />
      </button>
      <AnchoredMenu open={open} anchorRef={btnRef} width={176}>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
            onClick={() => {
              setOpen(false)
              onEdit()
            }}
          >
            <UserRound className="size-3.5" aria-hidden />
            עריכה
          </button>
          {worker.status === 'active' ? (
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
              onClick={() => {
                setOpen(false)
                onDeactivate()
              }}
            >
              <PauseCircle className="size-3.5" aria-hidden />
              השבתה
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
              onClick={() => {
                setOpen(false)
                onActivate()
              }}
            >
              <Power className="size-3.5" aria-hidden />
              הפעלה
            </button>
          )}
          {worker.status !== 'archived' ? (
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold text-ink hover:bg-surface"
              onClick={() => {
                setOpen(false)
                onArchive()
              }}
            >
              <Ban className="size-3.5" aria-hidden />
              העברה לארכיון
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className="ui-btn-danger-ghost flex w-full items-center gap-2 px-3 py-2.5 text-start text-[13px] font-semibold"
            onClick={() => {
              setOpen(false)
              onDelete()
            }}
          >
            <Trash2 className="size-3.5" aria-hidden />
            מחיקה
          </button>
      </AnchoredMenu>
    </div>
  )
}

function SortHeader({
  label,
  colKey,
  sortKey,
  sortDir,
  onSort,
  className = '',
}: {
  label: string
  colKey: WorkerSortKey
  sortKey: WorkerSortKey | null
  sortDir: SortDir
  onSort: (k: WorkerSortKey) => void
  className?: string
}) {
  const active = sortKey === colKey
  const ariaSort = active
    ? sortDir === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none'
  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={`px-2 py-2 text-start text-[12px] font-semibold text-ink-soft ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(colKey)}
        className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {label}
        {active ? (
          sortDir === 'asc' ? (
            <ChevronUp className="size-3.5" aria-hidden />
          ) : (
            <ChevronDown className="size-3.5" aria-hidden />
          )
        ) : null}
      </button>
    </th>
  )
}

export function WorkersPage() {
  const {
    data,
    loading,
    error,
    addWorker,
    updateWorker,
    deleteWorker,
    resendManagerTempPassword,
    user,
    module,
  } = useApp()
  const canAppointOrgManager = Boolean(user?.isOrgManager)
  const defaultKind: StaffKind =
    module === 'inspectors'
      ? 'inspector'
      : module === 'security'
        ? 'security'
        : 'selector'

  const [editingId, setEditingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState(emptyForm())
  const [baseline, setBaseline] = useState(emptyForm())
  const [query, setQuery] = useState('')
  const [statusTab, setStatusTab] = useState<StatusTab>('active')
  const [roleFilter, setRoleFilter] = useState<'all' | 'manager' | 'inspector'>(
    'all',
  )
  const [certFilters, setCertFilters] = useState<string[]>([])
  const [sortKey, setSortKey] = useState<WorkerSortKey | null>(null)
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const [dialog, setDialog] = useState<DialogKind | null>(null)
  const [deleteTyped, setDeleteTyped] = useState('')
  const [pendingSave, setPendingSave] = useState<Omit<Worker, 'id'> | null>(
    null,
  )
  const [mailBusy, setMailBusy] = useState(false)
  const [mailMessage, setMailMessage] = useState<string | null>(null)
  const [formSaveError, setFormSaveError] = useState<string | null>(null)
  const [pendingNav, setPendingNav] = useState<(() => void) | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  const dirty = !formsEqual(form, baseline)
  const editingWorker = editingId
    ? data.workers.find((w) => w.id === editingId) ?? null
    : null

  const statusCounts = useMemo(
    () => countByStatus(data.workers),
    [data.workers],
  )
  const holderCounts = useMemo(
    () => certHolderCounts(data.workers, data.certificationsCatalog),
    [data.workers, data.certificationsCatalog],
  )

  const filtered = useMemo(() => {
    const list = filterWorkers(data.workers, {
      query,
      statusTab,
      role: roleFilter,
      certs: certFilters,
    })
    if (!sortKey) return list
    return [...list].sort((a, b) => compareWorkers(a, b, sortKey, sortDir))
  }, [
    data.workers,
    query,
    statusTab,
    roleFilter,
    certFilters,
    sortKey,
    sortDir,
  ])

  const showToast = useCallback((msg: string) => {
    notify.success(msg)
  }, [])

  const closeForm = useCallback(() => {
    setCreating(false)
    setEditingId(null)
    setForm(emptyForm())
    setBaseline(emptyForm())
    setMailMessage(null)
    setFormSaveError(null)
    window.setTimeout(() => returnFocusRef.current?.focus?.(), 0)
  }, [])

  const requestCloseOrNav = useCallback(
    (next: () => void) => {
      if (dirty && (creating || editingId)) {
        setPendingNav(() => next)
        setDialog({ type: 'discard' })
        return
      }
      next()
    },
    [dirty, creating, editingId],
  )

  const openCreate = () => {
    requestCloseOrNav(() => {
      returnFocusRef.current = document.activeElement as HTMLElement
      setEditingId(null)
      const blank = emptyForm(defaultKind)
      setForm(blank)
      setBaseline(blank)
      setMailMessage(null)
      setFormSaveError(null)
      setCreating(true)
    })
  }

  const openEdit = (w: Worker, trigger?: HTMLElement | null) => {
    requestCloseOrNav(() => {
      returnFocusRef.current =
        trigger ?? (document.activeElement as HTMLElement)
      setCreating(false)
      const next: Omit<Worker, 'id'> = {
        fullName: w.fullName,
        phone: w.phone,
        email: w.email || '',
        certifications: [...w.certifications],
        status: w.status,
        isInspector: Boolean(w.isInspector) || !w.isManager,
        isManager: Boolean(w.isManager) || Boolean(w.isOrgManager),
        staffKind:
          w.staffKind === 'inspector' ||
          w.staffKind === 'selector' ||
          w.staffKind === 'security'
            ? w.staffKind
            : defaultKind,
        isOrgManager: Boolean(w.isOrgManager),
        canLogin: Boolean(w.canLogin) && !w.isManager && !w.isOrgManager,
        managerNotes: w.managerNotes || '',
        city: w.city || '',
        address: w.address || '',
        apartment: w.apartment || '',
        trainingRole: undefined,
      }
      if (w.trainingRole === 'trainee' || w.trainingRole === 'mentor') {
        next.trainingRole = w.trainingRole
      } else {
        delete next.trainingRole
      }
      setForm(next)
      setBaseline({ ...next })
      setMailMessage(null)
      setFormSaveError(null)
      setEditingId(w.id)
    })
  }

  usePageLeaveGuard(Boolean(dirty && (creating || editingId)))

  const commitSave = (payload: Omit<Worker, 'id'>) => {
    const normalized: Omit<Worker, 'id'> = {
      ...payload,
      fullName: payload.fullName.trim(),
      phone: formatIsraeliMobile(payload.phone),
      email: payload.email?.trim() || '',
      city: payload.city?.trim() || '',
      address: payload.address?.trim() || '',
      apartment: payload.apartment?.trim() || '',
    }
    if (
      payload.trainingRole !== 'trainee' &&
      payload.trainingRole !== 'mentor'
    ) {
      delete normalized.trainingRole
    }
    try {
      if (editingWorker) {
        const next: Worker = { ...editingWorker, ...normalized }
        if (!normalized.trainingRole) delete next.trainingRole
        updateWorker(next)
        showToast('הבודק עודכן')
      } else {
        addWorker(normalized)
        showToast('הבודק נוסף')
      }
      setBaseline(normalized)
      setForm(normalized)
      closeForm()
    } catch (e) {
      setFormSaveError(e instanceof Error ? e.message : 'שמירה נכשלה')
    }
  }

  const trySave = () => {
    const errors = validateWorkerForm(form)
    if (Object.keys(errors).length > 0) return
    const dups = findDuplicateWorkers(
      data.workers,
      { fullName: form.fullName, phone: form.phone, email: form.email },
      editingWorker?.id,
    )
    if (dups.samePhone.length > 0 || dups.sameEmail.length > 0) {
      setFormSaveError(
        dups.samePhone.length > 0
          ? 'מספר הטלפון כבר בשימוש במודול זה — לא ניתן לשמור כפילות'
          : 'כתובת המייל כבר בשימוש במודול זה — לא ניתן לשמור כפילות',
      )
      return
    }

    const granting =
      form.isManager && (!editingWorker || !editingWorker.isManager)
    const revoking =
      Boolean(editingWorker?.isManager) && !form.isManager
    const grantingLogin =
      !form.isManager &&
      Boolean(form.canLogin) &&
      (!editingWorker || !editingWorker.canLogin)
    const revokingLogin =
      !form.isManager &&
      Boolean(editingWorker?.canLogin) &&
      !form.canLogin

    if (granting) {
      setPendingSave(form)
      setDialog({
        type: 'grantAdmin',
        name: form.fullName.trim(),
        email: (form.email || '').trim(),
      })
      return
    }
    if (revoking) {
      setPendingSave(form)
      setDialog({ type: 'revokeAdmin', name: form.fullName.trim() })
      return
    }
    if (grantingLogin) {
      setPendingSave(form)
      setDialog({
        type: 'grantLogin',
        name: form.fullName.trim(),
        email: (form.email || '').trim(),
      })
      return
    }
    if (revokingLogin) {
      setPendingSave(form)
      setDialog({ type: 'revokeLogin', name: form.fullName.trim() })
      return
    }
    commitSave(form)
  }

  const sendTempPassword = async () => {
    if (!editingWorker?.id) return
    const hasLogin =
      Boolean(editingWorker.isManager) ||
      Boolean(editingWorker.canLogin) ||
      Boolean(form.isManager) ||
      Boolean(form.canLogin)
    if (!hasLogin) {
      setFormSaveError(
        'שמרו קודם גישת התחברות (מנהל או פורטל עובד) עם מייל, ואז שלחו סיסמה',
      )
      return
    }
    const savedHasLogin =
      Boolean(editingWorker.isManager) || Boolean(editingWorker.canLogin)
    if (!savedHasLogin || dirty) {
      setMailMessage(
        'שמרו קודם את גישת ההתחברות והמייל, ואז שלחו סיסמה זמנית',
      )
      notify.warning(
        'שמרו קודם את גישת ההתחברות והמייל, ואז שלחו סיסמה זמנית',
      )
      return
    }
    if (!isValidEmail(editingWorker.email || '')) {
      setFormSaveError('שמרו מייל תקין לפני שליחת סיסמה')
      return
    }
    setDialog({ type: 'resendMail' })
  }

  const confirmResendMail = async () => {
    if (!editingWorker?.id) return
    setDialog(null)
    setMailBusy(true)
    setMailMessage(null)
    try {
      await resendManagerTempPassword(editingWorker.id)
      setMailMessage('סיסמה זמנית נשלחה למייל')
      notify.success('סיסמה זמנית נשלחה למייל')
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'שליחת המייל נכשלה'
      setMailMessage(msg)
      notify.error(msg)
    } finally {
      setMailBusy(false)
    }
  }

  const onSort = (key: WorkerSortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const clearFilters = () => {
    setQuery('')
    setCertFilters([])
    setRoleFilter('all')
    setStatusTab('all')
  }

  const hasFilters =
    query.trim() !== '' ||
    certFilters.length > 0 ||
    roleFilter !== 'all' ||
    statusTab !== 'active'

  const formPanel =
    creating || editingWorker ? (
      <WorkerForm
        title={creating ? 'בודק חדש' : 'עריכת בודק'}
        form={form}
        setForm={setForm}
        catalog={data.certificationsCatalog}
        workers={data.workers}
        excludeId={editingWorker?.id}
        dirty={dirty}
        saveError={formSaveError || (error && dirty ? error : null)}
        mailBusy={mailBusy}
        mailMessage={mailMessage}
        onSave={trySave}
        onCancel={() =>
          requestCloseOrNav(() => {
            closeForm()
          })
        }
        onResendMail={() => void sendTempPassword()}
        showResend={Boolean(
          editingWorker &&
            (editingWorker.isManager ||
              editingWorker.canLogin ||
              form.isManager ||
              form.canLogin),
        )}
        canAppointOrgManager={canAppointOrgManager}
      />
    ) : null

  const historyCountForDelete =
    dialog?.type === 'delete'
      ? workerShiftHistoryCount(data.history, dialog.worker.id)
      : 0

  if (loading && data.workers.length === 0) {
    return (
      <SectionCard title="מאגר בודקים" subtitle="ניהול בודקים, הסמכות והרשאות">
        <div className="space-y-2" aria-busy aria-label="טוען בודקים">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      </SectionCard>
    )
  }

  return (
    <div className="workers-print-root space-y-4">
      <section className="print-shift-root">
        <div className="relative mb-4 overflow-hidden rounded-[26px] bg-gradient-to-l from-[#050d24] via-[#0b2a6b] to-[#0f766e] p-4 text-white shadow-[0_20px_40px_rgb(11_42_107/0.35)] no-print sm:p-5">
          <div aria-hidden className="pointer-events-none absolute -left-14 -top-20 size-52 rounded-full bg-sky-400/25 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-24 right-14 size-52 rounded-full bg-teal-300/25 blur-3xl" />
          <div className="relative flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-semibold text-white/85">ניהול בודקים, הסמכות והרשאות</p>
              <h2 className="mt-0.5 font-display text-[27px] font-extrabold leading-tight tracking-tight">מאגר בודקים</h2>
              <p className="mt-0.5 text-[13px] text-white/90 tabular-nums">
                {statusCounts.active} פעילים מתוך {data.workers.length}
              </p>
            </div>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-white px-4 py-3 text-sm font-extrabold text-brand-deep shadow-[0_12px_24px_rgb(0_0_0/0.22)] transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Plus className="size-4" aria-hidden />
              הוספת בודק
            </button>
          </div>
          <div className="relative mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5">
              <p className="font-display text-[22px] font-extrabold leading-none tabular-nums">{statusCounts.active}</p>
              <p className="mt-1 text-[11.5px] text-white/90">● פעילים</p>
            </div>
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5">
              <p className="font-display text-[22px] font-extrabold leading-none tabular-nums">{statusCounts.inactive}</p>
              <p className="mt-1 text-[11.5px] text-white/90">לא פעילים</p>
            </div>
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5">
              <p className="font-display text-[22px] font-extrabold leading-none tabular-nums">{statusCounts.archived}</p>
              <p className="mt-1 text-[11.5px] text-white/90">בארכיון</p>
            </div>
          </div>
          <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-white/25" aria-hidden>
            <div
              className="h-full rounded-full bg-gradient-to-l from-sky-400 to-emerald-400 transition-[width] duration-300"
              style={{ width: `${data.workers.length > 0 ? Math.round((statusCounts.active / data.workers.length) * 100) : 0}%` }}
            />
          </div>
          {data.workers.length > 0 ? (
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="חיפוש לפי שם או טלפון"
                className="w-full rounded-2xl border-0 bg-white/[0.97] py-3 pe-4 ps-10 text-sm text-ink shadow-[0_12px_24px_rgb(0_0_0/0.16)] outline-none placeholder:text-ink-soft focus:ring-2 focus:ring-white/70"
                aria-label="חיפוש בודקים"
              />
            </div>
          ) : null}
        </div>
        {error && !creating && !editingId ? (
          <p className="mb-3 text-[13px] font-medium text-hard" role="alert">
            {error}
          </p>
        ) : null}

        {creating ? <div className="mb-4 no-print">{formPanel}</div> : null}

        {data.workers.length === 0 && !creating ? (
          <EmptyState
            title="עדיין אין בודקים במאגר"
            text="הוסיפו בודקים כדי להתחיל בשיבוץ."
            action={
              <button
                type="button"
                onClick={openCreate}
                className="ui-btn ui-btn-primary"
              >
                <Plus className="size-3.5" aria-hidden />
                הוספת בודק
              </button>
            }
          />
        ) : null}

        {data.workers.length > 0 ? (
          <>
            <div className="mb-3 flex flex-col gap-3 no-print">
              <div
                role="tablist"
                aria-label="סינון לפי סטטוס"
                className="flex flex-wrap gap-1.5"
              >
                {(
                  [
                    {
                      id: 'active' as const,
                      label: `פעילים · ${statusCounts.active}`,
                    },
                    {
                      id: 'inactive' as const,
                      label: `לא פעילים · ${statusCounts.inactive}`,
                    },
                    {
                      id: 'archived' as const,
                      label: `ארכיון · ${statusCounts.archived}`,
                    },
                    {
                      id: 'all' as const,
                      label: `הכול · ${data.workers.length}`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={statusTab === tab.id}
                    onClick={() => setStatusTab(tab.id)}
                    className={`min-h-10 rounded-full px-3.5 text-[13px] font-bold tabular-nums transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                      statusTab === tab.id
                        ? 'bg-gradient-to-l from-brand-button to-[#0891b2] text-white shadow-[0_9px_19px_rgb(29_78_216/0.32)]'
                        : 'bg-card text-ink-soft ring-1 ring-line hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-medium text-ink-soft">
                  הסמכות
                  <span
                    className="ms-1 font-normal"
                    title="בחירת מספר הסמכות מציגה בודקים שמחזיקים בכולן"
                  >
                    (ו־AND)
                  </span>
                  :
                </span>
                {data.certificationsCatalog.map((c) => {
                  const n = holderCounts.get(c) ?? 0
                  const on = certFilters.includes(c)
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={on}
                      title="מסננים מצטברים: חייבים להחזיק בכל ההסמכות שנבחרו"
                      onClick={() =>
                        setCertFilters((prev) =>
                          on ? prev.filter((x) => x !== c) : [...prev, c],
                        )
                      }
                      className={`inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-[12.5px] font-bold tabular-nums transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                        on
                          ? 'bg-gradient-to-l from-brand-button to-[#0891b2] text-white shadow-[0_8px_18px_rgb(29_78_216/0.3)]'
                          : 'bg-card text-ink-soft ring-1 ring-line hover:text-ink'
                      }`}
                    >
                      {on ? <Check className="size-3" aria-hidden /> : null}
                      {c} · {n}
                    </button>
                  )
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12px] font-medium text-ink-soft">
                  תפקיד:
                </span>
                {(
                  [
                    { id: 'all' as const, label: 'הכל' },
                    { id: 'inspector' as const, label: 'בודק' },
                    { id: 'manager' as const, label: 'מנהל' },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={roleFilter === r.id}
                    onClick={() => setRoleFilter(r.id)}
                    className={`min-h-9 rounded-full px-3 text-[12.5px] font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                      roleFilter === r.id
                        ? 'bg-gradient-to-l from-brand-button to-[#0891b2] text-white shadow-[0_8px_18px_rgb(29_78_216/0.3)]'
                        : 'bg-card text-ink-soft ring-1 ring-line hover:text-ink'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <p className="text-[13px] text-ink-soft tabular-nums">
                {filtered.length} מתוך{' '}
                {pluralizeHe(data.workers.length, {
                  one: 'בודק אחד',
                  two: 'שני בודקים',
                  many: 'בודקים',
                })}
              </p>
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                title="אין תוצאות לסינון"
                text="נסו לשנות חיפוש או לנקות מסננים."
                action={
                  hasFilters ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="ui-btn ui-btn-secondary"
                    >
                      <X className="size-3.5" aria-hidden />
                      ניקוי סינון
                    </button>
                  ) : null
                }
              />
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[720px] border-collapse text-[13px]">
                    <thead>
                      <tr className="border-b border-line">
                        <SortHeader
                          label="בודק"
                          colKey="name"
                          sortKey={sortKey}
                          sortDir={sortDir}
                          onSort={onSort}
                        />
                        <SortHeader
                          label="טלפון"
                          colKey="phone"
                          sortKey={sortKey}
                          sortDir={sortDir}
                          onSort={onSort}
                          className="workers-print-col"
                        />
                        <SortHeader
                          label="מייל"
                          colKey="email"
                          sortKey={sortKey}
                          sortDir={sortDir}
                          onSort={onSort}
                          className="no-print"
                        />
                        <th
                          scope="col"
                          className="px-2 py-2 text-start text-[12px] font-semibold text-ink-soft workers-print-col"
                        >
                          הסמכות
                        </th>
                        <SortHeader
                          label="תפקיד"
                          colKey="role"
                          sortKey={sortKey}
                          sortDir={sortDir}
                          onSort={onSort}
                          className="no-print"
                        />
                        <th
                          scope="col"
                          className="px-2 py-2 text-start text-[12px] font-semibold text-ink-soft no-print"
                        >
                          <span className="sr-only">פעולות</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((w) => {
                        const isEditing = editingId === w.id
                        if (isEditing) {
                          return (
                            <tr key={w.id}>
                              <td colSpan={6} className="p-2 no-print">
                                {formPanel}
                              </td>
                            </tr>
                          )
                        }
                        const phone = formatIsraeliMobile(w.phone)
                        const inactive = w.status !== 'active'
                        return (
                          <tr
                            key={w.id}
                            className={`h-14 border-b border-line/70 ${
                              inactive ? 'opacity-60' : ''
                            }`}
                          >
                            <td className="px-2 py-1.5">
                              <div className="flex items-center gap-2">
                                <WorkerAvatar name={w.fullName} />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Link
                                      to={`/workers/${encodeURIComponent(w.id)}`}
                                      className="truncate font-semibold text-ink underline-offset-2 hover:text-brand hover:underline"
                                    >
                                      {w.fullName}
                                    </Link>
                                    {w.trainingRole === 'trainee' ? (
                                      <TraineeRoleBadge />
                                    ) : null}
                                    {inactive ? <InactiveBadge /> : null}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-2 py-1.5 workers-print-col">
                              <Ltr className="text-ink-soft">{phone}</Ltr>
                            </td>
                            <td className="max-w-[11rem] px-2 py-1.5 no-print">
                              {w.email ? (
                                <a
                                  href={`mailto:${w.email}`}
                                  title={w.email}
                                  className="block truncate text-brand underline-offset-2 hover:underline"
                                  dir="ltr"
                                >
                                  <bdi>{w.email}</bdi>
                                </a>
                              ) : (
                                <span className="text-ink-soft">—</span>
                              )}
                            </td>
                            <td className="px-2 py-1.5 workers-print-col">
                              <CertDisplay
                                held={w.certifications}
                                catalog={data.certificationsCatalog}
                                lanes={data.lanes}
                                holderCounts={holderCounts}
                              />
                            </td>
                            <td className="px-2 py-1.5 no-print">
                              <RoleBadges worker={w} />
                            </td>
                            <td className="px-2 py-1.5 text-end no-print">
                              <RowMenu
                                worker={w}
                                onEdit={() => openEdit(w)}
                                onDeactivate={() =>
                                  setDialog({ type: 'deactivate', worker: w })
                                }
                                onArchive={() =>
                                  setDialog({ type: 'archive', worker: w })
                                }
                                onActivate={() =>
                                  setDialog({ type: 'activate', worker: w })
                                }
                                onDelete={() => {
                                  setDeleteTyped('')
                                  setDialog({ type: 'delete', worker: w })
                                }}
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile cards */}
                <ul className="space-y-2 md:hidden">
                  {filtered.map((w) => {
                    const isEditing = editingId === w.id
                    if (isEditing) {
                      return (
                        <li key={w.id} className="no-print">
                          {formPanel}
                        </li>
                      )
                    }
                    const phone = formatIsraeliMobile(w.phone)
                    const inactive = w.status !== 'active'
                    return (
                      <li
                        key={w.id}
                        className={`rounded-[24px] border p-3.5 shadow-[0_12px_30px_rgb(15_23_42/0.07)] transition-shadow hover:shadow-[0_16px_36px_rgb(15_23_42/0.11)] ${
                          w.isOrgManager
                            ? 'border-brand/30 bg-gradient-to-b from-brand/[0.06] to-card'
                            : inactive
                              ? 'border-line/80 bg-surface/60'
                              : 'border-line/80 bg-card'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-3">
                            <WorkerAvatar name={w.fullName} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Link
                                  to={`/workers/${encodeURIComponent(w.id)}`}
                                  className="text-[16px] font-bold text-ink underline-offset-2 hover:text-brand hover:underline"
                                >
                                  {w.fullName}
                                </Link>
                                <RoleBadges worker={w} />
                                {inactive ? <InactiveBadge /> : null}
                              </div>
                              <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[12.5px]">
                                <a
                                  href={`tel:${phone.replace(/\D/g, '')}`}
                                  className="font-semibold text-brand"
                                >
                                  <Ltr>{phone}</Ltr>
                                </a>
                                {w.email ? (
                                  <>
                                    <span className="text-ink-soft" aria-hidden>·</span>
                                    <a
                                      href={`mailto:${w.email}`}
                                      title={w.email}
                                      className="min-w-0 truncate text-ink-soft"
                                      dir="ltr"
                                    >
                                      <bdi>{w.email}</bdi>
                                    </a>
                                  </>
                                ) : null}
                              </p>
                              <div className="mt-2">
                                <CertDisplay
                                  held={w.certifications}
                                  catalog={data.certificationsCatalog}
                                  lanes={data.lanes}
                                  holderCounts={holderCounts}
                                />
                              </div>
                            </div>
                          </div>
                          <RowMenu
                            worker={w}
                            onEdit={() => openEdit(w)}
                            onDeactivate={() =>
                              setDialog({ type: 'deactivate', worker: w })
                            }
                            onArchive={() =>
                              setDialog({ type: 'archive', worker: w })
                            }
                            onActivate={() =>
                              setDialog({ type: 'activate', worker: w })
                            }
                            onDelete={() => {
                              setDeleteTyped('')
                              setDialog({ type: 'delete', worker: w })
                            }}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </>
        ) : null}
      </section>

      <ConfirmDialog
        open={dialog?.type === 'delete'}
        title="מחיקת בודק"
        confirmLabel="מחיקה"
        danger
        confirmDisabled={
          dialog?.type === 'delete'
            ? historyCountForDelete > 0 &&
              !typedNameMatches(deleteTyped, dialog.worker.fullName)
            : false
        }
        onCancel={() => {
          setDialog(null)
          setDeleteTyped('')
        }}
        onConfirm={() => {
          if (dialog?.type !== 'delete') return
          deleteWorker(dialog.worker.id)
          if (editingId === dialog.worker.id) closeForm()
          setDialog(null)
          setDeleteTyped('')
          showToast('הבודק נמחק מהמאגר')
        }}
      >
        {dialog?.type === 'delete' ? (
          <>
            <p>
              למחוק את <strong>{dialog.worker.fullName}</strong> מהמאגר?
            </p>
            <p>
              זו מחיקה סופית מהמאגר בלבד. רשומות משמרות שמורות נשארות במערכת —
              בשמות ייתכן שיופיע מזהה במקום השם.
            </p>
            {historyCountForDelete > 0 ? (
              <>
                <p>
                  לבודק זה יש{' '}
                  <span className="tabular-nums font-semibold text-ink">
                    {historyCountForDelete}
                  </span>{' '}
                  משמרות בהיסטוריה. להמשך הקלידו את השם המלא:
                </p>
                <label className="mt-1 block text-[13px] font-medium text-ink">
                  הקלידו «{dialog.worker.fullName}»
                  <input
                    className="ui-field mt-1.5 bg-card"
                    value={deleteTyped}
                    onChange={(e) => setDeleteTyped(e.target.value)}
                    autoComplete="off"
                  />
                </label>
              </>
            ) : (
              <p>לא נמצאו משמרות שמורות עבור בודק זה.</p>
            )}
          </>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'deactivate'}
        title="השבתת בודק"
        confirmLabel="השבתה"
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          if (dialog?.type !== 'deactivate') return
          updateWorker({ ...dialog.worker, status: 'inactive' })
          setDialog(null)
          showToast('הבודק הושבת')
        }}
      >
        {dialog?.type === 'deactivate' ? (
          <>
            <p>
              להשבית את <strong>{dialog.worker.fullName}</strong>?
            </p>
            <p>
              הבודק יישמר בהיסטוריה ולא ישובץ במשמרות חדשות.
            </p>
          </>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'archive'}
        title="העברה לארכיון"
        confirmLabel="ארכיון"
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          if (dialog?.type !== 'archive') return
          updateWorker({ ...dialog.worker, status: 'archived' })
          setDialog(null)
          showToast('העובד הועבר לארכיון. ההיסטוריה נשמרת.')
        }}
      >
        {dialog?.type === 'archive' ? (
          <p>
            להעביר את <strong>{dialog.worker.fullName}</strong> לארכיון? הוא לא
            יופיע בשיבוץ החדש, ומשמרות ישנות יישארו על שמו.
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'activate'}
        title="הפעלת בודק"
        confirmLabel="הפעלה"
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          if (dialog?.type !== 'activate') return
          updateWorker({ ...dialog.worker, status: 'active' })
          setDialog(null)
          showToast('הבודק הופעל')
        }}
      >
        {dialog?.type === 'activate' ? (
          <p>
            להפעיל מחדש את <strong>{dialog.worker.fullName}</strong>? יוכל
            שוב להופיע בשיבוץ.
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'grantAdmin'}
        title="הענקת הרשאת מנהל"
        confirmLabel="הענקת הרשאה"
        onCancel={() => {
          setDialog(null)
          setPendingSave(null)
        }}
        onConfirm={() => {
          if (!pendingSave) return
          const payload = pendingSave
          setDialog(null)
          setPendingSave(null)
          commitSave(payload)
        }}
      >
        {dialog?.type === 'grantAdmin' ? (
          <p>
            להעניק הרשאת מנהל ל־<strong>{dialog.name}</strong>? תישלח סיסמה
            זמנית אל <Ltr>{dialog.email}</Ltr>.
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'revokeAdmin'}
        title="הסרת הרשאת מנהל"
        confirmLabel="הסרת הרשאה"
        danger
        onCancel={() => {
          setDialog(null)
          setPendingSave(null)
        }}
        onConfirm={() => {
          if (!pendingSave) return
          const payload = pendingSave
          setDialog(null)
          setPendingSave(null)
          commitSave(payload)
        }}
      >
        {dialog?.type === 'revokeAdmin' ? (
          <p>
            להסיר הרשאת מנהל מ־<strong>{dialog.name}</strong>? הגישה למערכת
            תיחסם.
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'grantLogin'}
        title="הענקת גישת התחברות"
        confirmLabel="הענקת גישה"
        onCancel={() => {
          setDialog(null)
          setPendingSave(null)
        }}
        onConfirm={() => {
          if (!pendingSave) return
          const payload = pendingSave
          setDialog(null)
          setPendingSave(null)
          commitSave(payload)
        }}
      >
        {dialog?.type === 'grantLogin' ? (
          <p>
            להעניק ל־<strong>{dialog.name}</strong> גישה לפורטל המחלקה
            (סלקטורים / בודקים / מאבטחים לפי סוג העובד)?
            תישלח סיסמה זמנית אל <Ltr>{dialog.email}</Ltr>. ההתחברות זהה
            להתחברות מנהלים (טלפון, סיסמה ואימות מייל).
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'revokeLogin'}
        title="הסרת גישת התחברות"
        confirmLabel="הסרת גישה"
        danger
        onCancel={() => {
          setDialog(null)
          setPendingSave(null)
        }}
        onConfirm={() => {
          if (!pendingSave) return
          const payload = pendingSave
          setDialog(null)
          setPendingSave(null)
          commitSave(payload)
        }}
      >
        {dialog?.type === 'revokeLogin' ? (
          <p>
            להסיר מ־<strong>{dialog.name}</strong> את הגישה לפורטל המחלקה?
            לא יוכלו להתחבר יותר.
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'discard'}
        title="שינויים שלא נשמרו"
        confirmLabel="יציאה ללא שמירה"
        danger
        onCancel={() => {
          setDialog(null)
          setPendingNav(null)
        }}
        onConfirm={() => {
          const next = pendingNav
          setDialog(null)
          setPendingNav(null)
          setCreating(false)
          setEditingId(null)
          setForm(emptyForm())
          setBaseline(emptyForm())
          setMailMessage(null)
          setFormSaveError(null)
          next?.()
        }}
      >
        <p>יש שינויים שלא נשמרו. לצאת בלי לשמור?</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'resendMail'}
        title="שליחת סיסמה זמנית"
        confirmLabel="שליחה"
        onCancel={() => setDialog(null)}
        onConfirm={() => void confirmResendMail()}
      >
        <p>
          לשלוח סיסמה זמנית חדשה למייל? הסיסמה הקודמת תבוטל.
        </p>
      </ConfirmDialog>
    </div>
  )
}
