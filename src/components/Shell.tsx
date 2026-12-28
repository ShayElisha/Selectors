import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ClipboardList,
  History,
  Home,
  LayoutGrid,
  Users,
  BadgeCheck,
  LogOut,
  Table2,
  ScrollText,
  MoreHorizontal,
  X,
  BarChart3,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Circle,
  Settings2,
  BookOpen,
  Clock,
  Timer,
  Briefcase,
  SlidersHorizontal,
  KeyRound,
  Scale,
  CalendarX2,
  ClipboardPenLine,
  Box,
  Lock,
  Siren,
  CircleHelp,
  Wallet,
  Camera,
  Package,
  FileSpreadsheet,
  CalendarRange,
  ArrowLeftRight,
  Palmtree,
} from 'lucide-react'
import { ManagerBell } from './ManagerBell'
import { audienceForModule, MODULE_LABELS } from '../auth'
import type { ShiftType, View } from '../types'
import { useApp } from '../context/AppContext'
import { notify, toast } from '../lib/notify'
import {
  shouldOfferErrorRetry,
  userErrorTitle,
} from '../lib/userError'
import {
  findShiftForSlot,
} from '../constants'
import { currentShiftModel, resolveShiftModels } from '../lib/shiftModels'
import { AppFooter } from './AppFooter'
import { BrandMark } from './BrandMark'
import { ThemeToggle } from './ThemeToggle'
import { UserAvatar } from './UserAvatar'
import { readAvatarFile } from '../lib/avatarImage'

type NavItem = { id: View; label: string; icon: typeof Home }

const DAILY: NavItem[] = [
  { id: 'home', label: 'ראשי', icon: Home },
  { id: 'shift', label: 'שיבוץ', icon: ClipboardList },
]

const OPERATIONS: NavItem[] = [
  { id: 'incidents', label: 'אירועים ותקלות', icon: Siren },
  { id: 'stationMap', label: 'מפת עמדות', icon: Box },
  { id: 'briefings', label: 'תדריכים', icon: BookOpen },
  { id: 'tracking', label: 'מעקב נתיבים', icon: Table2 },
  { id: 'cancellations', label: 'ביטולים וחוסרים', icon: CalendarX2 },
  { id: 'equipment', label: 'בקשות ציוד', icon: Package },
  { id: 'handoff', label: 'מסירת משמרת', icon: ClipboardPenLine },
  { id: 'openShifts', label: 'נעילת משמרות', icon: Lock },
]

const REPORTS: NavItem[] = [
  { id: 'reports', label: 'מרכז דוחות', icon: FileSpreadsheet },
  { id: 'analytics', label: 'סטטיסטיקות ואנליזה', icon: BarChart3 },
  { id: 'history', label: 'היסטוריה', icon: History },
  { id: 'pay', label: 'שכר', icon: Wallet },
  { id: 'audit', label: 'יומן', icon: ScrollText },
  { id: 'customsBrokers', label: 'עמילי מכס', icon: Briefcase },
]

const MANAGE: NavItem[] = [
  { id: 'workers', label: 'בודקים', icon: Users },
  { id: 'lanes', label: 'נתיבים', icon: LayoutGrid },
  { id: 'certs', label: 'הסמכות', icon: BadgeCheck },
  { id: 'shiftModels', label: 'משמרות', icon: Clock },
  { id: 'workerWindows', label: 'שעות אישיות', icon: Timer },
]

/** Shift-scheduling module only — no position/lane assignment surfaces. */
const ROSTER_DAILY: NavItem[] = [
  { id: 'home', label: 'ראשי', icon: Home },
  { id: 'rosterMyShifts', label: 'המשמרות שלי', icon: CalendarRange },
  { id: 'rosterWeek', label: 'לוח שבועי', icon: CalendarRange },
  { id: 'rosterSwaps', label: 'בקשות', icon: ArrowLeftRight },
  { id: 'rosterHistory', label: 'ארכיון', icon: History },
]

const ROSTER_MANAGE: NavItem[] = [
  { id: 'workers', label: 'עובדים', icon: Users },
  { id: 'shiftModels', label: 'משמרות', icon: Clock },
  { id: 'rosterPeriods', label: 'תקופות סידור', icon: CalendarRange },
  { id: 'rosterCoverage', label: 'דרישות משמרת', icon: LayoutGrid },
  { id: 'rosterRoles', label: 'הסמכות', icon: BadgeCheck },
  { id: 'rosterAvailability', label: 'אילוצים', icon: CalendarX2 },
  { id: 'rosterVacation', label: 'חופשה', icon: Palmtree },
  { id: 'rosterAttendance', label: 'נוכחות', icon: ClipboardPenLine },
  { id: 'rosterShuttles', label: 'הסעות', icon: Briefcase },
  { id: 'rosterReports', label: 'דוחות סידור', icon: BarChart3 },
  { id: 'rosterSettings', label: 'הגדרות אלגוריתם', icon: SlidersHorizontal },
]

/** Personal worker-like & cross-module roster pages exposed in manager modules. */
const MANAGER_PERSONAL: NavItem[] = [
  { id: 'rosterMyShifts', label: 'המשמרות שלי', icon: CalendarRange },
  { id: 'rosterWeek', label: 'משמרות שבועיות', icon: Table2 },
  { id: 'rosterAvailability', label: 'חסימות ואילוצים', icon: CalendarX2 },
  { id: 'rosterVacation', label: 'הגשת חופשות', icon: Palmtree },
  { id: 'rosterSwaps', label: 'בקשות והחלפות', icon: ArrowLeftRight },
  { id: 'rosterAttendance', label: 'נוכחות מחלקות', icon: ClipboardPenLine },
]

const MANAGERS_NAV: NavItem = {
  id: 'managers',
  label: 'ניהול מנהלים',
  icon: KeyRound,
}

const SETTINGS_NAV: NavItem = {
  id: 'settings',
  label: 'הגדרות שיבוץ',
  icon: SlidersHorizontal,
}

const MOBILE_PRIMARY: View[] = ['home', 'shift', 'workers', 'history']
const ROSTER_MOBILE_PRIMARY: View[] = [
  'home',
  'rosterMyShifts',
  'rosterAvailability',
  'rosterSwaps',
]
const MOBILE_MORE: View[] = [
  'incidents',
  'briefings',
  'lanes',
  'certs',
  'shiftModels',
  'workerWindows',
  'tracking',
  'reports',
  'analytics',
  'pay',
  'audit',
  'customsBrokers',
  'cancellations',
  'equipment',
  'handoff',
  'openShifts',
  'stationMap',
]

const ALL_NAV = [...DAILY, ...OPERATIONS, ...REPORTS, ...MANAGE]
const ROSTER_ALL_NAV = [...ROSTER_DAILY, ...ROSTER_MANAGE]

function syncLabel(
  loading: boolean,
  refreshing: boolean,
  syncing: boolean,
): string {
  if (loading) return 'טוען…'
  if (refreshing) return 'מעדכן…'
  if (syncing) return 'שומר…'
  return 'מסונכרן'
}

function NavButton({
  item,
  active,
  onClick,
}: {
  item: NavItem
  active: boolean
  onClick: () => void
}) {
  const Icon = item.icon
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`relative inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] transition-all duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
        active
          ? 'bg-brand-soft font-bold text-brand ring-1 ring-brand/20 shadow-[var(--shadow-sm)]'
          : 'font-medium text-ink-soft hover:bg-surface/80 hover:text-ink'
      }`}
    >
      {active ? (
        <span className="size-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
      ) : null}
      <Icon
        className={`size-[18px] shrink-0 ${active ? 'text-brand' : 'opacity-75'}`}
        strokeWidth={active ? 2.2 : 1.8}
        aria-hidden
      />
      <span className="whitespace-nowrap">{item.label}</span>
    </button>
  )
}

function NavMenu({
  label,
  icon: Icon,
  items,
  active,
  activeView,
  onNavigate,
}: {
  label: string
  icon: typeof Home
  items: NavItem[]
  active: boolean
  activeView: View
  onNavigate: (id: View) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const timer = window.setTimeout(() => {
      document.addEventListener('mousedown', onPointer)
      document.addEventListener('touchstart', onPointer)
    }, 0)
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-medium transition-all duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${active ? 'bg-brand/10 text-brand' : open ? 'bg-surface text-ink shadow-sm ring-1 ring-line/80' : 'text-ink-soft hover:bg-surface/70 hover:text-ink'}`}
      >
        <Icon className="size-[17px] opacity-80" aria-hidden />
        {label}
        <ChevronDown className={`size-3.5 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open ? (
        <div role="menu" className="absolute start-0 top-full z-[200] mt-1 max-h-[70vh] min-w-[13rem] overflow-y-auto rounded-xl border border-line bg-card py-1 shadow-[var(--shadow-panel-hover)]">
          {items.map((item) => {
            const ItemIcon = item.icon
            const selected = activeView === item.id
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick={() => { onNavigate(item.id); setOpen(false) }}
                className={`flex w-full items-center gap-2 px-3.5 py-2.5 text-start text-sm font-medium transition ${selected ? 'bg-brand/8 text-brand' : 'text-ink hover:bg-surface'}`}
              >
                <ItemIcon className="size-4 shrink-0" aria-hidden />
                {item.label}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function Shell({ children }: { children: React.ReactNode }) {
  const {
    view,
    setView,
    startShift,
    loadShiftFromHistory,
    draft,
    data,
    loading,
    syncing,
    refreshing,
    error,
    refreshFromServer,
    user,
    logout,
    updateOwnAvatar,
    module,
    setModule,
    orgProfile,
  } = useApp()
  const [moreOpen, setMoreOpen] = useState(false)
  const [moreSection, setMoreSection] = useState<
    'root' | 'operations' | 'reports' | 'manage' | 'personal' | 'settings'
  >('root')
  const [profileOpen, setProfileOpen] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const [profileMenuPos, setProfileMenuPos] = useState<{
    top: number
    left: number
    width: number
  } | null>(null)
  const profileRef = useRef<HTMLDivElement>(null)
  const profileBtnRef = useRef<HTMLButtonElement>(null)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const lastErrorToast = useRef<string | null>(null)
  const navigate = useNavigate()
  const location = useLocation()
  const path = location.pathname.replace(/\/+$/, '') || '/'
  const itemActive = (id: View) => view === id && (id !== 'home' || path === '/')

  useEffect(() => {
    if (!error) {
      lastErrorToast.current = null
      return
    }
    if (lastErrorToast.current === error) return
    lastErrorToast.current = error
    const title = userErrorTitle(error)
    const description = error === title ? undefined : error
    toast.error(title, {
      description,
      duration: 8000,
      ...(shouldOfferErrorRetry(error)
        ? {
            action: {
              label: 'נסה שוב',
              onClick: () => {
                void refreshFromServer()
              },
            },
          }
        : {}),
    })
  }, [error, refreshFromServer])

  const go = (id: View) => {
    setMoreOpen(false)
    setProfileOpen(false)
    if (module === 'rostering' && id === 'shift') {
      setView('rosterWeek')
      return
    }
    if (id === 'shift' && !draft) {
      const models = resolveShiftModels(data.shiftModels, module)
      const ctx = currentShiftModel(models)
      const existing = findShiftForSlot(
        data.history,
        ctx.date,
        ctx.model.id as ShiftType,
        undefined,
        audienceForModule(module),
      )
      if (existing) {
        loadShiftFromHistory(existing.id)
      } else {
        startShift()
      }
      return
    }
    setView(id)
  }

  const isManagersModule = view === 'managers'
  const isRostering = !isManagersModule && module === 'rostering'
  const dailyNav = isManagersModule
    ? [MANAGERS_NAV]
    : isRostering
      ? ROSTER_DAILY
      : DAILY
  const manageNav = useMemo(() => {
    if (isManagersModule) {
      return user?.isOrgManager ? [SETTINGS_NAV] : []
    }
    if (isRostering) {
      return user?.isOrgManager ? [...ROSTER_MANAGE, MANAGERS_NAV] : ROSTER_MANAGE
    }
    const peopleLabel = MODULE_LABELS[module]
    const items = MANAGE.map((item) =>
      item.id === 'workers' ? { ...item, label: peopleLabel } : item,
    )
    return user?.isOrgManager ? [...items, SETTINGS_NAV, MANAGERS_NAV] : items
  }, [isManagersModule, isRostering, module, user?.isOrgManager])
  const reportNav = REPORTS.filter((item) => {
    if (isManagersModule || isRostering) return false
    if (item.id === 'customsBrokers' || item.id === 'pay') return module === 'inspectors'
    return true
  })
  const moreViews = useMemo(
    () => {
      if (isRostering) {
        return [
          ...ROSTER_DAILY.map((item) => item.id),
          ...ROSTER_MANAGE.map((item) => item.id),
        ]
      }
      return [
        ...MOBILE_MORE.filter(
          (id) =>
            (id !== 'customsBrokers' && id !== 'pay') || module === 'inspectors',
        ),
        ...(user?.isOrgManager ? (['settings'] as View[]) : []),
      ]
    },
    [isRostering, module, user?.isOrgManager],
  )
  const moreActive = useMemo(() => moreViews.includes(view), [moreViews, view])
  const moreOperations = useMemo(
    () =>
      isRostering
        ? []
        : OPERATIONS.filter((item) => moreViews.includes(item.id)),
    [isRostering, moreViews],
  )
  const moreReports = useMemo(
    () => reportNav.filter((item) => moreViews.includes(item.id)),
    [moreViews, reportNav],
  )
  const moreManage = useMemo(
    () =>
      isRostering
        ? ROSTER_MANAGE.filter((item) => moreViews.includes(item.id))
        : MANAGE.filter(
            (item) => item.id !== 'workers' && moreViews.includes(item.id),
          ),
    [isRostering, moreViews],
  )
  const moreSettings = useMemo(() => {
    if (isRostering) return [] as NavItem[]
    const items: NavItem[] = []
    if (user?.isOrgManager) items.push(SETTINGS_NAV)
    return items
  }, [isRostering, user?.isOrgManager])
  const canUsePersonalRoster =
    !isManagersModule && !isRostering && Boolean(user?.isOrgManager || user?.modules?.rostering)
  const morePersonal = useMemo(
    () => (canUsePersonalRoster ? MANAGER_PERSONAL : []),
    [canUsePersonalRoster],
  )
  const moreCategories = useMemo(
    () =>
      [
        {
          id: 'operations' as const,
          label: 'תפעול',
          hint: 'אירועים, מפות ומסירה',
          icon: Siren,
          items: moreOperations,
        },
        {
          id: 'reports' as const,
          label: 'דוחות',
          hint: 'סטטיסטיקה, שכר ויומן',
          icon: FileSpreadsheet,
          items: moreReports,
        },
        {
          id: 'manage' as const,
          label: 'ניהול',
          hint: isRostering
            ? 'עובדים, משמרות, שעות והחלפות'
            : 'נתיבים, הסמכות, משמרות ושעות',
          icon: LayoutGrid,
          items: moreManage,
        },
        {
          id: 'personal' as const,
          label: 'אישי',
          hint: 'המשמרות שלי, חסימות וחופשות',
          icon: CalendarRange,
          items: morePersonal,
        },
        {
          id: 'settings' as const,
          label: 'הגדרות',
          hint: 'הגדרות שיבוץ ועזרה',
          icon: SlidersHorizontal,
          items: moreSettings,
        },
      ].filter((category) => category.items.length > 0),
    [isRostering, moreOperations, moreReports, moreManage, morePersonal, moreSettings],
  )
  const activeMoreCategory = moreCategories.find((category) =>
    category.items.some((item) => item.id === view),
  )
  const operationsActive = OPERATIONS.some((item) => item.id === view)
  const reportsActive = reportNav.some((item) => item.id === view)
  const manageActive = manageNav.some((item) => item.id === view)
  const personalActive = MANAGER_PERSONAL.some((item) => item.id === view)

  useEffect(() => {
    if (!moreOpen) setMoreSection('root')
  }, [moreOpen])
  const statusText = syncLabel(loading, refreshing, syncing)
  const online = !loading && !refreshing && !syncing

  useLayoutEffect(() => {
    if (!profileOpen || !profileBtnRef.current) {
      setProfileMenuPos(null)
      return
    }
    const place = () => {
      const r = profileBtnRef.current!.getBoundingClientRect()
      const margin = 12
      const width = Math.min(280, window.innerWidth - margin * 2)
      let left = r.right - width
      if (left < margin) left = margin
      if (left + width > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - margin - width)
      }
      const menuHeight = 280
      let top = r.bottom + 6
      if (top + menuHeight > window.innerHeight - margin) {
        top = Math.max(margin, r.top - menuHeight - 6)
      }
      setProfileMenuPos({ top, left, width })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [profileOpen])

  useEffect(() => {
    if (!profileOpen) return
    const onPointer = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node
      if (profileOpen) {
        const inBtn = profileRef.current?.contains(t)
        const inMenu = profileMenuRef.current?.contains(t)
        if (!inBtn && !inMenu) setProfileOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileOpen(false)
      }
    }
    // Defer so the opening click does not immediately close the menu
    const timer = window.setTimeout(() => {
      document.addEventListener('mousedown', onPointer)
      document.addEventListener('touchstart', onPointer)
    }, 0)
    document.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('touchstart', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [profileOpen])

  return (
    <div className="flex min-h-dvh w-full min-w-0 flex-col overflow-x-clip">
      <header className="sticky top-0 z-40 w-full px-2 pt-2 no-print sm:px-6 sm:pt-4">
        <div className="relative flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-2 overflow-hidden rounded-[20px] hero-gradient px-3 py-2.5 sm:gap-x-3 sm:gap-y-3 sm:rounded-[26px] sm:px-5 sm:py-3.5 text-white shadow-[0_14px_34px_rgba(11,42,107,0.30)]">
          <div className="pointer-events-none absolute -left-12 -top-16 size-44 rounded-full hero-glow-a blur-2xl" aria-hidden />
          <div className="pointer-events-none absolute -bottom-20 right-1/4 size-40 rounded-full hero-glow-b blur-2xl" aria-hidden />
        <div className="contents">
          <div className="contents">
            <div className="relative order-1 flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
              <BrandMark className="size-8 shrink-0 sm:size-11" />
              <div className="min-w-0">
                <span className="block truncate font-display text-lg font-extrabold leading-tight tracking-tight text-white sm:text-2xl">
                  שיבוצון
                </span>
                <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] leading-tight text-white/85 sm:text-[13px]">
                  <span className="whitespace-nowrap sm:hidden">
                    {isManagersModule
                      ? 'מנהלים'
                      : module === 'rostering'
                        ? 'סידור'
                        : MODULE_LABELS[module]}
                    {(orgProfile.name || user?.orgName)
                      ? ` · ${orgProfile.name || user?.orgName}`
                      : ''}
                  </span>
                  <span className="hidden min-w-0 truncate sm:inline">
                    {isManagersModule
                      ? 'ניהול מנהלים והרשאות מודולים'
                      : module === 'rostering'
                        ? `סידור משמרות לכל המחלקות`
                        : `ניהול ושיבוץ עמדות ${MODULE_LABELS[module]}`}
                    {(orgProfile.name || user?.orgName)
                      ? ` · ${orgProfile.name || user?.orgName}`
                      : ''}
                  </span>
                  {orgProfile.logo ? (
                    <img
                      src={orgProfile.logo}
                      alt={orgProfile.name || 'לוגו הארגון'}
                      className="size-5 shrink-0 rounded-md bg-white/90 object-contain p-0.5 sm:size-6"
                    />
                  ) : null}
                </p>
              </div>
            </div>
            {user?.role === 'org_manager' &&
              (user.modules.selectors ||
                user.modules.inspectors ||
                user.modules.security ||
                user.modules.rostering) && (
                <div
                  className="relative order-3 flex w-full flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-1.5 sm:overflow-visible sm:pb-0"
                  role="group"
                  aria-label={
                    user.isOrgManager
                      ? 'מעבר בין כל מודולי הארגון'
                      : 'בחירת מודול'
                  }
                >
                  {(
                    [
                      ['selectors', 'סלקטורים'],
                      ['inspectors', 'בודקים'],
                      ['security', 'מאבטחים'],
                      ['rostering', 'סידור'],
                    ] as const
                  )
                    .filter(([id]) => user.modules[id])
                    .map(([id, label]) => {
                      const active = view !== 'managers' && module === id
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setModule(id)
                            if (view === 'managers') {
                              setView('home')
                            }
                          }}
                          className={`shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-xs font-bold sm:px-3.5 sm:py-1.5 sm:text-[13px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                            active
                              ? 'bg-white hero-ink shadow-sm'
                              : 'border border-white/25 bg-white/10 text-white hover:bg-white/20'
                          }`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  {user.isOrgManager ? (
                    <button
                      type="button"
                      aria-pressed={view === 'managers'}
                      onClick={() => setView('managers')}
                      className={`shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-xs font-bold sm:px-3.5 sm:py-1.5 sm:text-[13px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                        view === 'managers'
                          ? 'bg-white hero-ink shadow-sm'
                          : 'border border-white/25 bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      מנהלים
                    </button>
                  ) : null}
                </div>
              )}
          </div>
        </div>

        <div
          className="relative order-2 ms-auto inline-flex shrink-0 items-center justify-end gap-1 sm:gap-2"
          aria-label="סטטוס וחשבון"
        >
          <div
            className="hidden h-8 items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 text-[11px] text-white/85 lg:inline-flex"
            title={loading ? 'טוען נתונים…' : refreshing ? 'מרענן נתונים ברקע…' : statusText}
          >
            <Circle
              className={`size-2 fill-current ${
                loading || refreshing
                  ? 'animate-pulse text-sky-300'
                  : online
                    ? 'text-emerald-300'
                    : 'animate-pulse text-amber-300'
              }`}
              aria-hidden
            />
            <span className="font-medium">
              {loading ? 'טוען…' : refreshing ? 'מרענן…' : statusText}
            </span>
          </div>

          <ManagerBell onDark />
          <ThemeToggle className="shrink-0" onDark />

          {user && (
            <div className="relative" ref={profileRef}>
              <button
                ref={profileBtnRef}
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                aria-label="תפריט משתמש"
                className="group inline-flex h-9 items-center gap-1 rounded-full border border-white/25 bg-white/10 py-0 pe-1.5 ps-1 sm:h-10 sm:gap-1.5 sm:pe-2.5 text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <UserAvatar
                  name={user.fullName}
                  avatarUrl={user.avatarUrl}
                  size="sm"
                />
                <span className="hidden max-w-[9rem] truncate text-[13px] font-bold text-white sm:block">
                  {user.fullName}
                </span>
                <ChevronDown
                  className={`size-3.5 shrink-0 text-white/80 transition group-hover:text-white ${
                    profileOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden
                />
              </button>

              {profileOpen &&
                profileMenuPos &&
                createPortal(
                  <div
                    ref={profileMenuRef}
                    role="menu"
                    className="fixed z-[60] overflow-hidden rounded-xl border border-line/80 bg-card py-1 shadow-[var(--shadow-panel-hover)] animate-fade-up"
                    style={{
                      top: profileMenuPos.top,
                      left: profileMenuPos.left,
                      width: profileMenuPos.width,
                    }}
                  >
                    <div className="border-b border-line/70 px-3.5 py-3">
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          name={user.fullName}
                          avatarUrl={user.avatarUrl}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">
                            {user.fullName}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">
                            {user.orgName || 'מנהל'} ·{' '}
                            {MODULE_LABELS[module]}
                          </p>
                        </div>
                      </div>
                      {user.role !== 'super_admin' ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <input
                            ref={avatarInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="sr-only"
                            aria-label="בחירת תמונת פרופיל"
                            onChange={(e) => {
                              const file = e.target.files?.[0]
                              e.target.value = ''
                              if (!file) return
                              setAvatarBusy(true)
                              void readAvatarFile(file)
                                .then((dataUrl) => updateOwnAvatar(dataUrl))
                                .then(() =>
                                  notify.success('תמונת הפרופיל עודכנה'),
                                )
                                .catch((err) =>
                                  notify.error(
                                    err instanceof Error
                                      ? err.message
                                      : 'עדכון התמונה נכשל',
                                  ),
                                )
                                .finally(() => setAvatarBusy(false))
                            }}
                          />
                          <button
                            type="button"
                            role="menuitem"
                            disabled={avatarBusy}
                            onClick={() => avatarInputRef.current?.click()}
                            className="ui-btn ui-btn-secondary !py-1.5 text-xs disabled:opacity-50"
                          >
                            <Camera className="size-3.5" aria-hidden />
                            {avatarBusy
                              ? 'מעדכן…'
                              : user.avatarUrl
                                ? 'החלפת תמונה'
                                : 'הוספת תמונה'}
                          </button>
                          {user.avatarUrl ? (
                            <button
                              type="button"
                              role="menuitem"
                              disabled={avatarBusy}
                              onClick={() => {
                                setAvatarBusy(true)
                                void updateOwnAvatar(null)
                                  .then(() =>
                                    notify.success('תמונת הפרופיל הוסרה'),
                                  )
                                  .catch((err) =>
                                    notify.error(
                                      err instanceof Error
                                        ? err.message
                                        : 'הסרת התמונה נכשלה',
                                    ),
                                  )
                                  .finally(() => setAvatarBusy(false))
                              }}
                              className="ui-btn ui-btn-ghost !py-1.5 text-xs disabled:opacity-50"
                            >
                              הסרה
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false)
                        navigate('/help')
                      }}
                      className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-ink-soft transition hover:bg-surface hover:text-ink"
                    >
                      <CircleHelp className="size-4 shrink-0" aria-hidden />
                      עזרה ומדריך
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false)
                        navigate('/algorithm')
                      }}
                      className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-ink-soft transition hover:bg-surface hover:text-ink"
                    >
                      <Scale className="size-4 shrink-0" aria-hidden />
                      כללי השיבוץ
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false)
                        navigate('/account/password')
                      }}
                      className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-ink-soft transition hover:bg-surface hover:text-ink"
                    >
                      <KeyRound className="size-4 shrink-0" aria-hidden />
                      החלפת סיסמה
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false)
                        logout()
                      }}
                      className="flex w-full items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-ink-soft transition hover:bg-surface hover:text-hard"
                    >
                      <LogOut className="size-4 shrink-0" aria-hidden />
                      יציאה מהמערכת
                    </button>
                  </div>,
                  document.body,
                )}
            </div>
          )}
        </div>
        </div>
      </header>

      <div className="flex w-full min-w-0 flex-1 flex-col px-3 pb-28 pt-4 sm:px-6 lg:pb-10">
      <nav
        className="relative z-30 mb-6 hidden rounded-xl border border-line/80 bg-card/85 p-1 shadow-[var(--shadow-sm)] backdrop-blur-md lg:block no-print"
        aria-label="ניווט ראשי"
      >
        <div className="flex flex-nowrap items-center gap-0.5">
          {dailyNav.map((item) => (
            <NavButton
              key={item.id}
              item={item}
              active={itemActive(item.id)}
              onClick={() => go(item.id)}
            />
          ))}
          {!isRostering ? (
            <NavMenu
              label="תפעול"
              icon={BookOpen}
              items={OPERATIONS}
              active={operationsActive}
              activeView={view}
              onNavigate={go}
            />
          ) : null}
          {!isRostering && reportNav.length > 0 ? (
            <NavMenu
              label="דוחות ויומן"
              icon={BarChart3}
              items={reportNav}
              active={reportsActive}
              activeView={view}
              onNavigate={go}
            />
          ) : null}
          <span className="mx-1 h-5 w-px shrink-0 bg-line/80" aria-hidden />
          <NavMenu
            label="ניהול"
            icon={Settings2}
            items={manageNav}
            active={manageActive}
            activeView={view}
            onNavigate={go}
          />
          {canUsePersonalRoster ? (
            <NavMenu
              label="אישי"
              icon={CalendarRange}
              items={MANAGER_PERSONAL}
              active={personalActive}
              activeView={view}
              onNavigate={go}
            />
          ) : null}
          <span className="mx-1 h-5 w-px shrink-0 bg-line/80" aria-hidden />
          <button
            type="button"
            onClick={() => navigate('/help')}
            className="relative inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] text-ink-soft transition-all duration-200 hover:bg-surface/70 hover:text-ink"
          >
            <CircleHelp className="size-[17px] shrink-0 opacity-80" aria-hidden />
            <span className="whitespace-nowrap">עזרה</span>
          </button>
        </div>
      </nav>

      <main key={`${module}:${view}`} className="min-w-0 flex-1 space-y-6 ui-page-enter">
        {children}
      </main>

      <AppFooter className="mb-2 mt-8 sm:mt-10 lg:mb-0 no-print" />
      </div>

      {moreOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden no-print"
          role="dialog"
          aria-modal="true"
          aria-label="תפריט נוסף"
        >
          <button
            type="button"
            className="absolute inset-0 bg-ink/35 backdrop-blur-[2px]"
            aria-label="סגור"
            onClick={() => setMoreOpen(false)}
          />
          <div className="hero-gradient absolute inset-x-0 bottom-0 max-h-[85dvh] animate-fade-up overflow-y-auto rounded-t-[26px] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-white">
            <div
              className="hero-glow-a pointer-events-none absolute -top-16 start-8 size-40 rounded-full blur-3xl"
              aria-hidden
            />
            <div
              className="hero-glow-b pointer-events-none absolute -bottom-20 end-4 size-44 rounded-full blur-3xl"
              aria-hidden
            />
            <div className="relative mb-3 flex items-start justify-between gap-2">
              {moreSection === 'root' ? (
                <div className="min-w-0">
                  <h2 className="text-xl font-extrabold leading-tight text-white">עוד</h2>
                  <p className="mt-0.5 text-[13px] font-medium text-white/80">
                    כל הכלים של {isRostering ? 'סידור עבודה' : MODULE_LABELS[module]},
                    מסודרים לפי נושא
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setMoreSection('root')}
                  className="inline-flex min-h-10 items-center gap-1 rounded-xl px-1.5 text-base font-extrabold text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label="חזרה לקטגוריות"
                >
                  <ChevronRight className="size-4 text-white/80" aria-hidden />
                  {moreCategories.find((category) => category.id === moreSection)
                    ?.label ?? 'עוד'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="inline-flex shrink-0 items-center justify-center rounded-xl p-2 text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                aria-label="סגור"
              >
                <X className="size-4" />
              </button>
            </div>

            {moreSection === 'root' ? (
              <div className="relative grid grid-cols-2 gap-2.5">
                {moreCategories.map((category) => {
                  const Icon = category.icon
                  const active = activeMoreCategory?.id === category.id
                  const isSettings = category.id === 'settings'
                  const count = isSettings
                    ? category.items.length + 1
                    : category.items.length
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => setMoreSection(category.id)}
                      className={`flex text-start transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                        isSettings
                          ? 'hero-ink col-span-2 min-h-14 flex-row items-center gap-3 rounded-2xl bg-white px-3.5 py-3 shadow-[0_10px_24px_rgb(0_0_0/0.18)]'
                          : `min-h-[5.5rem] flex-col items-start justify-between gap-3 rounded-2xl border px-3.5 py-3 backdrop-blur-md ${
                              active
                                ? 'border-white bg-white text-[var(--hero-ink)]'
                                : 'border-white/25 bg-white/10 text-white hover:bg-white/15'
                            }`
                      }`}
                    >
                      <span
                        className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl ${
                          isSettings
                            ? 'bg-[var(--hero-ink)]/10 text-[var(--hero-ink)]'
                            : active
                              ? 'bg-[var(--hero-ink)]/10 text-[var(--hero-ink)]'
                              : 'bg-white/15 text-white ring-1 ring-white/25'
                        }`}
                      >
                        <Icon className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-bold leading-tight">
                          {category.label}
                        </span>
                        <span
                          className={`mt-0.5 block text-[11px] font-medium leading-snug ${
                            isSettings || active ? 'opacity-70' : 'text-white/80'
                          }`}
                        >
                          {category.hint} · {count} פריטים
                        </span>
                      </span>
                      {isSettings ? (
                        <ChevronLeft className="size-4 shrink-0 opacity-60" aria-hidden />
                      ) : null}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="relative grid gap-2">
                {(
                  moreCategories.find((category) => category.id === moreSection)
                    ?.items ?? []
                ).map((item) => {
                  const Icon = item.icon
                  const active = itemActive(item.id)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => go(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-12 items-center gap-3 rounded-2xl border px-3.5 py-3 text-sm font-semibold backdrop-blur-md transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                        active
                          ? 'border-white bg-white text-[var(--hero-ink)]'
                          : 'border-white/25 bg-white/10 text-white hover:bg-white/15'
                      }`}
                    >
                      <Icon className="size-[18px] shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 text-start">{item.label}</span>
                      <ChevronLeft
                        className={`size-4 shrink-0 ${active ? 'opacity-60' : 'text-white/60'}`}
                        aria-hidden
                      />
                    </button>
                  )
                })}
                {moreSection === 'settings' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false)
                      navigate('/help')
                    }}
                    className="flex min-h-12 items-center gap-3 rounded-2xl border border-white/25 bg-white/10 px-3.5 py-3 text-sm font-semibold text-white backdrop-blur-md transition hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <CircleHelp className="size-[18px] shrink-0" aria-hidden />
                    <span className="min-w-0 flex-1 text-start">עזרה</span>
                    <ChevronLeft className="size-4 shrink-0 text-white/60" aria-hidden />
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </div>
      )}

      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line/80 bg-card/90 px-1 pb-[env(safe-area-inset-bottom)] pt-1.5 shadow-[0_-8px_24px_rgb(15_28_46/0.05)] backdrop-blur-xl lg:hidden no-print"
        aria-label="ניווט מובייל"
      >
        <div className="flex w-full justify-around">
          {(isRostering ? ROSTER_ALL_NAV : ALL_NAV)
            .filter((n) =>
              (isRostering ? ROSTER_MOBILE_PRIMARY : MOBILE_PRIMARY).includes(
                n.id,
              ),
            )
            .map((item) => {
            const Icon = item.icon
            const active = itemActive(item.id)
            // Workers label follows the active module (סלקטורים/בודקים/מאבטחים)
            // so bottom nav does not hardcode "בודקים" over the shift title.
            const label =
              item.id === 'workers'
                ? isRostering
                  ? 'עובדים'
                  : MODULE_LABELS[module]
                : item.label
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => go(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[11px] font-semibold tracking-wide transition ${
                  active
                    ? 'bg-brand/10 text-brand'
                    : 'text-ink-soft hover:bg-surface/70 hover:text-ink'
                }`}
              >
                <Icon
                  className={`size-[18px] ${active ? 'stroke-[2.25]' : ''}`}
                  aria-hidden
                />
                <span className="truncate">{label}</span>
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-label="עוד תפריטים"
            className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[11px] font-semibold tracking-wide transition ${
              moreActive || moreOpen ? 'text-brand' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <MoreHorizontal
              className={`size-[18px] ${moreActive || moreOpen ? 'stroke-[2.25]' : ''}`}
              aria-hidden
            />
            <span>עוד</span>
          </button>
        </div>
      </nav>
    </div>
  )
}
