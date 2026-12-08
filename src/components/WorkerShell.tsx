import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  BookOpen,
  CalendarRange,
  CalendarX2,
  CircleHelp,
  ClipboardList,
  History,
  KeyRound,
  LogOut,
  MoreHorizontal,
  Palmtree,
  Phone,
  UserRound,
  Wallet,
  Package,
} from 'lucide-react'
import { fetchWorkerNotificationsRemote } from '../api'
import {
  MODULE_LABELS,
  MODULE_PORTAL_LABELS,
  type AppModule,
  isAppModule,
  workerPortalPath,
} from '../auth'
import { useApp } from '../context/AppContext'
import { useWorkerPortal } from '../context/WorkerPortalContext'
import { notifyNewWorkerInbox } from '../lib/workerNotify'
import { AppFooter } from './AppFooter'
import { BrandMark } from './BrandMark'
import { ThemeToggle } from './ThemeToggle'
import { UserAvatar } from './UserAvatar'

type NavDef = {
  sub: string
  label: string
  icon: typeof ClipboardList
  end?: boolean
}

const NAV_ITEMS: NavDef[] = [
  { sub: '', label: 'עכשיו', icon: ClipboardList, end: true },
  { sub: 'history', label: 'היסטוריה', icon: History },
  { sub: 'contacts', label: 'אנשי קשר', icon: Phone },
  { sub: 'faults', label: 'תקלות', icon: AlertTriangle },
  { sub: 'equipment', label: 'ציוד', icon: Package },
  { sub: 'briefings', label: 'תדריכים', icon: BookOpen },
  { sub: 'profile', label: 'הפרופיל שלי', icon: UserRound },
]

/** Rostering portal — no position assignment; shifts / constraints / vacation / requests. */
const ROSTER_NAV_ITEMS: NavDef[] = [
  { sub: '', label: 'המשמרות שלי', icon: CalendarRange, end: true },
  { sub: 'constraints', label: 'אילוצים', icon: CalendarX2 },
  { sub: 'vacation', label: 'חופשה', icon: Palmtree },
  { sub: 'requests', label: 'בקשות', icon: ArrowLeftRight },
  { sub: 'profile', label: 'הפרופיל שלי', icon: UserRound },
]

const MOBILE_PRIMARY_COUNT = 3

export function WorkerShell({
  module,
  children,
}: {
  module: AppModule
  children: React.ReactNode
}) {
  const { user, logout } = useApp()
  const { loading, refreshing } = useWorkerPortal()
  const location = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [unread, setUnread] = useState(0)

  const portalTitle = MODULE_PORTAL_LABELS[module]
  const departmentLabel = MODULE_LABELS[module]
  const homePath = workerPortalPath(module)
  const orgHasRostering = Boolean(user?.modules?.rostering)
  const nav = useMemo(() => {
    if (module === 'rostering') {
      return ROSTER_NAV_ITEMS.map((item) => ({
        ...item,
        to: workerPortalPath(module, item.sub),
      }))
    }
    const items = [...NAV_ITEMS]
    if (module === 'inspectors') {
      items.splice(2, 0, { sub: 'pay', label: 'שכר', icon: Wallet })
    }
    // Work-schedule self-service (not position assignment) when rostering is on.
    if (orgHasRostering) {
      items.splice(
        1,
        0,
        { sub: 'shifts', label: 'המשמרות שלי', icon: CalendarRange },
        { sub: 'constraints', label: 'אילוצים', icon: CalendarX2 },
        { sub: 'vacation', label: 'חופשה', icon: Palmtree },
        { sub: 'requests', label: 'בקשות', icon: ArrowLeftRight },
      )
    }
    return items.map((item) => ({
      ...item,
      to: workerPortalPath(module, item.sub),
    }))
  }, [module, orgHasRostering])

  const mobilePrimary = useMemo(() => {
    if (nav.length <= 4) return nav
    return nav.slice(0, MOBILE_PRIMARY_COUNT)
  }, [nav])

  const mobileMore = useMemo(() => {
    if (nav.length <= 4) return []
    return nav.slice(MOBILE_PRIMARY_COUNT)
  }, [nav])

  const moreActive = mobileMore.some((item) =>
    item.end
      ? location.pathname === item.to || location.pathname === `${homePath}/`
      : location.pathname.startsWith(item.to),
  )

  const refreshUnread = useCallback(async () => {
    try {
      const data = await fetchWorkerNotificationsRemote()
      setUnread(data.unread)
      notifyNewWorkerInbox(data.items)
    } catch {
      /* ignore badge errors */
    }
  }, [])

  useEffect(() => {
    void refreshUnread()
    const id = window.setInterval(() => void refreshUnread(), 60_000)
    return () => window.clearInterval(id)
  }, [refreshUnread, location.pathname])

  useEffect(() => {
    setMoreOpen(false)
  }, [location.pathname])

  useEffect(() => {
    document.title = `${portalTitle} · שיבוצון`
    return () => {
      document.title = 'שיבוצון'
    }
  }, [portalTitle])

  const go = (sub: string) => {
    setMenuOpen(false)
    setMoreOpen(false)
    navigate(workerPortalPath(module, sub))
  }

  const isActive = (item: (typeof nav)[number]) =>
    item.end
      ? location.pathname === item.to || location.pathname === `${homePath}/`
      : location.pathname.startsWith(item.to)

  return (
    <div className="relative mx-auto flex min-h-dvh max-w-3xl flex-col px-4 pb-24 pt-4 sm:pb-8 sm:pt-6">
      <header className="mb-5 flex items-center justify-between gap-3 no-print">
        <div className="flex min-w-0 items-center gap-3">
          <BrandMark className="size-10 shrink-0" />
          <div className="min-w-0">
            <p className="truncate font-display text-base font-bold text-ink">
              שיבוצון · {portalTitle}
            </p>
            <div className="mt-0.5 flex min-w-0 items-center gap-2">
              {user ? (
                <UserAvatar
                  name={user.fullName}
                  avatarUrl={user.avatarUrl}
                  size="sm"
                />
              ) : null}
              <p className="truncate text-xs text-ink-soft">
                {user?.fullName}
                {user?.orgName ? ` · ${user.orgName}` : ''}
                {` · מחלקת ${departmentLabel}`}
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Link
            to={workerPortalPath(module, 'notifications')}
            className="relative ui-btn ui-btn-ghost !px-2.5 !py-2"
            aria-label={
              unread > 0 ? `התראות, ${unread} שלא נקראו` : 'התראות'
            }
          >
            <Bell className="size-4" aria-hidden />
            {unread > 0 ? (
              <span className="absolute -top-0.5 -start-0.5 flex min-w-4 items-center justify-center rounded-full bg-hard px-1 text-[10px] font-bold text-white">
                {unread > 9 ? '9+' : unread}
              </span>
            ) : null}
          </Link>
          <ThemeToggle />
          <div className="relative">
            <button
              type="button"
              className="ui-btn ui-btn-ghost !px-2.5 !py-2 text-sm"
              aria-expanded={menuOpen}
              onClick={() => {
                setMoreOpen(false)
                setMenuOpen((v) => !v)
              }}
            >
              תפריט
            </button>
            {menuOpen ? (
              <div
                role="menu"
                className="absolute left-0 z-40 mt-1 w-48 overflow-hidden rounded-xl border border-line/80 bg-card py-1 shadow-[var(--shadow-panel-hover)]"
              >
                {module === 'inspectors' ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink"
                    onClick={() => go('pay')}
                  >
                    <Wallet className="size-4" aria-hidden />
                    שכר
                  </button>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink"
                  onClick={() => go('notifications')}
                >
                  <Bell className="size-4" aria-hidden />
                  התראות
                  {unread > 0 ? ` (${unread})` : ''}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink"
                  onClick={() => go('contacts')}
                >
                  <Phone className="size-4" aria-hidden />
                  אנשי קשר
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink"
                  onClick={() => go('faults')}
                >
                  <AlertTriangle className="size-4" aria-hidden />
                  דיווח תקלה
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink"
                  onClick={() => go('equipment')}
                >
                  <Package className="size-4" aria-hidden />
                  בקשת ציוד
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink"
                  onClick={() => go('help')}
                >
                  <CircleHelp className="size-4" aria-hidden />
                  איך משתמשים
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-ink"
                  onClick={() => go('password')}
                >
                  <KeyRound className="size-4" aria-hidden />
                  החלפת סיסמה
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm text-ink-soft hover:bg-surface hover:text-hard"
                  onClick={() => {
                    setMenuOpen(false)
                    logout()
                  }}
                >
                  <LogOut className="size-4" aria-hidden />
                  יציאה
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {(loading || refreshing) && (
        <>
          <div
            className="mb-4 hidden items-center gap-2.5 rounded-xl border border-line/80 bg-card/90 px-3.5 py-2.5 text-[13px] text-ink-soft shadow-sm backdrop-blur sm:flex no-print"
            role="status"
            aria-live="polite"
          >
            <span
              className="page-loader page-loader--sm shrink-0"
              aria-hidden
            />
            {loading ? 'טוען נתונים מהשרת…' : 'מרענן נתונים ברקע…'}
          </div>
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[color-mix(in_oklab,var(--color-canvas)_72%,transparent)] px-6 backdrop-blur-[2px] sm:hidden no-print"
            role="status"
            aria-live="polite"
            aria-label={loading ? 'טוען נתונים מהשרת' : 'מרענן נתונים ברקע'}
          >
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-line/80 bg-card px-6 py-5 shadow-[var(--shadow-panel-hover)]">
              <span className="page-loader page-loader--sm" aria-hidden />
              <p className="text-sm font-medium text-ink-soft">
                {loading ? 'טוען נתונים מהשרת…' : 'מרענן נתונים ברקע…'}
              </p>
            </div>
          </div>
        </>
      )}

      <nav
        className="mb-5 hidden flex-wrap gap-1 rounded-xl border border-line/70 bg-card/70 p-1 sm:flex no-print"
        aria-label={`ניווט ${portalTitle}`}
      >
        {nav.map((item) => {
          const active = isActive(item)
          const Icon = item.icon
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] transition ${
                active
                  ? 'bg-brand/10 font-semibold text-brand'
                  : 'text-ink-soft hover:bg-surface/70 hover:text-ink'
              }`}
            >
              <Icon className="size-4 opacity-80" aria-hidden />
              {item.label}
            </Link>
          )
        })}
      </nav>

      <main className="min-w-0 flex-1">{children}</main>
      <AppFooter className="mt-10 no-print" />

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line/80 bg-card/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1.5 backdrop-blur-xl sm:hidden no-print"
        aria-label={`ניווט מובייל ${portalTitle}`}
      >
        {moreOpen && mobileMore.length > 0 ? (
          <div className="mx-auto mb-1.5 max-w-lg overflow-hidden rounded-xl border border-line/80 bg-card shadow-[var(--shadow-panel-hover)]">
            {mobileMore.map((item) => {
              const active = isActive(item)
              const Icon = item.icon
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMoreOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 text-sm ${
                    active
                      ? 'bg-brand/10 font-semibold text-brand'
                      : 'text-ink-soft hover:bg-surface hover:text-ink'
                  }`}
                >
                  <Icon className="size-4" aria-hidden />
                  {item.label}
                </Link>
              )
            })}
          </div>
        ) : null}
        <div className="mx-auto flex max-w-lg justify-around">
          {mobilePrimary.map((item) => {
            const active = isActive(item)
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMoreOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-semibold ${
                  active ? 'text-brand' : 'text-ink-soft'
                }`}
              >
                <Icon className="size-[18px]" aria-hidden />
                <span className="truncate">{item.label}</span>
              </Link>
            )
          })}
          {mobileMore.length > 0 ? (
            <button
              type="button"
              aria-expanded={moreOpen}
              aria-label="עוד אפשרויות ניווט"
              onClick={() => {
                setMenuOpen(false)
                setMoreOpen((v) => !v)
              }}
              className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-semibold ${
                moreOpen || moreActive ? 'text-brand' : 'text-ink-soft'
              }`}
            >
              <MoreHorizontal className="size-[18px]" aria-hidden />
              <span className="truncate">עוד</span>
            </button>
          ) : null}
        </div>
      </nav>
    </div>
  )
}

/** Redirect legacy `/worker/*` bookmarks into the department portal. */
export function LegacyWorkerPortalRedirect() {
  const { user } = useApp()
  const location = useLocation()
  const module = isAppModule(user?.module) ? user.module : 'selectors'
  const rest = location.pathname.replace(/^\/worker\/?/, '')
  const target = workerPortalPath(module, rest) + location.search + location.hash
  return <Navigate to={target} replace />
}
