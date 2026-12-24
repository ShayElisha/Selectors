import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Eye, EyeOff } from 'lucide-react'
import { registerOrganizationRemote, verifyRegistrationRemote } from '../api'
import { AppFooter } from '../components/AppFooter'
import { BrandMark } from '../components/BrandMark'
import { ThemeToggle } from '../components/ThemeToggle'
import { FieldError, FieldLabel } from '../components/ui'
import { notify } from '../lib/notify'
import { PASSWORD_RULES, validatePasswordRules } from '../lib/password'

export function RegisterPage() {
  const navigate = useNavigate()
  const [organizationName, setOrganizationName] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [registration, setRegistration] = useState<{
    id: string
    emailHint: string
  } | null>(null)
  const [code, setCode] = useState('')

  const ruleStates = useMemo(
    () => PASSWORD_RULES.map((rule) => ({ ...rule, ok: rule.test(password) })),
    [password],
  )

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const ruleError = validatePasswordRules(password)
    if (!organizationName.trim() || !fullName.trim() || !phone.trim() || !email.trim()) {
      setError('מלאו את כל השדות')
      return
    }
    if (ruleError) {
      setError(ruleError)
      return
    }
    if (password !== passwordConfirm) {
      setError('אימות הסיסמה אינו תואם')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await registerOrganizationRemote({
        organizationName: organizationName.trim(),
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        password,
        passwordConfirm,
      })
      setRegistration({ id: result.registrationId, emailHint: result.emailHint })
      notify.success('קוד אימות נשלח למייל')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ההרשמה נכשלה'
      setError(message)
      notify.error(message)
    } finally {
      setBusy(false)
    }
  }

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!registration) return
    if (!/^\d{6}$/.test(code.trim())) {
      setError('הזינו קוד בן 6 ספרות')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await verifyRegistrationRemote(registration.id, code.trim())
      setDone(result.message)
      notify.success('הבקשה נשלחה')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'האימות נכשל'
      setError(message)
      notify.error(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center px-4 py-10 sm:px-6 sm:py-12">
      <div className="mb-4 flex w-full max-w-md items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
        >
          <ArrowRight className="size-4" aria-hidden />
          חזרה לדף הבית
        </Link>
        <ThemeToggle />
      </div>
      <div className="ui-panel-solid w-full max-w-md p-5 sm:rounded-[1.25rem] sm:p-8">
        <Link to="/" className="mx-auto mb-4 block w-fit" aria-label="חזרה לדף הבית">
          <BrandMark variant="full" className="h-32" />
        </Link>
        <h1 className="text-center font-display text-[1.85rem] font-bold leading-tight tracking-tight text-ink sm:text-3xl">
          הרשמת ארגון
        </h1>
        <p className="ui-subtitle mt-2 text-center text-xs sm:text-sm">
          המנהל שנרשם כאן הוא מי שנכנס למערכת, אחרי שסופר אדמין מאשר ופותח מודול.
        </p>

        {done ? (
          <div className="mt-6 space-y-4">
            <p className="rounded-xl border border-ok/30 bg-ok-soft px-3 py-3 text-sm text-ok">
              {done}
            </p>
            <button
              type="button"
              className="ui-btn ui-btn-primary w-full"
              onClick={() => navigate('/login')}
            >
              חזרה להתחברות
            </button>
            <Link
              to="/"
              className="block text-center text-sm font-semibold text-brand underline underline-offset-2"
            >
              חזרה לדף הבית
            </Link>
          </div>
        ) : registration ? (
          <form onSubmit={submitCode} className="mt-6 space-y-4" noValidate>
            <p className="rounded-xl border border-brand/30 bg-brand-soft px-3 py-3 text-sm text-ink">
              שלחנו קוד אימות בן 6 ספרות למייל {registration.emailHint}. הזינו
              אותו כדי להשלים את ההרשמה. הקוד תקף ל־30 דקות.
            </p>
            <div>
              <FieldLabel htmlFor="register-code">קוד אימות</FieldLabel>
              <input
                id="register-code"
                className="ui-field text-center tracking-[0.4em]"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
              />
            </div>
            <FieldError message={error} />
            <button type="submit" className="ui-btn ui-btn-primary w-full" disabled={busy}>
              {busy ? 'מאמת…' : 'אימות והשלמת הרשמה'}
            </button>
            <button
              type="button"
              className="w-full text-center text-sm font-semibold text-brand underline underline-offset-2"
              onClick={() => {
                setRegistration(null)
                setCode('')
                setError(null)
              }}
            >
              חזרה לפרטי ההרשמה
            </button>
          </form>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <div>
              <FieldLabel htmlFor="org-name">שם הארגון</FieldLabel>
              <input
                id="org-name"
                className="ui-field"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="manager-name">שם המנהל</FieldLabel>
              <input
                id="manager-name"
                className="ui-field"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="manager-phone">טלפון</FieldLabel>
              <input
                id="manager-phone"
                className="ui-field"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                dir="ltr"
                inputMode="tel"
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="manager-email">מייל</FieldLabel>
              <input
                id="manager-email"
                className="ui-field"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                dir="ltr"
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="manager-password">סיסמה</FieldLabel>
              <div className="relative">
                <input
                  id="manager-password"
                  className="ui-field ps-11"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  dir="ltr"
                  autoComplete="new-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 start-0 flex items-center px-3 text-ink-soft hover:text-brand"
                  aria-label={showPassword ? 'הסתר סיסמה' : 'הצג סיסמה'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <ul className="mt-2 space-y-1">
                {ruleStates.map((rule) => (
                  <li
                    key={rule.id}
                    className={`flex items-center gap-2 text-[12px] ${
                      rule.ok ? 'text-ok' : 'text-ink-soft'
                    }`}
                  >
                    <span
                      className={`inline-flex size-4 items-center justify-center rounded-full ${
                        rule.ok ? 'bg-ok text-white' : 'bg-surface text-transparent'
                      }`}
                      aria-hidden
                    >
                      <Check className="size-2.5 stroke-[3]" />
                    </span>
                    {rule.label}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <FieldLabel htmlFor="manager-password-confirm">אימות סיסמה</FieldLabel>
              <input
                id="manager-password-confirm"
                className="ui-field"
                type={showPassword ? 'text' : 'password'}
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                dir="ltr"
                autoComplete="new-password"
                required
              />
            </div>
            <FieldError message={error} />
            <button type="submit" className="ui-btn ui-btn-primary w-full" disabled={busy}>
              {busy ? 'שולח…' : 'שליחת קוד אימות למייל'}
            </button>
            <Link
              to="/login"
              className="block text-center text-sm font-semibold text-brand underline underline-offset-2"
            >
              יש כבר חשבון? להתחברות
            </Link>
            <Link
              to="/"
              className="block text-center text-sm font-semibold text-brand underline underline-offset-2"
            >
              חזרה לדף הבית
            </Link>
          </form>
        )}
      </div>
      <AppFooter className="mt-10 w-full max-w-md" />
    </div>
  )
}
