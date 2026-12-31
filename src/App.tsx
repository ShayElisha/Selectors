import { Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Toaster } from 'sonner'
import {
  Component,
  Suspense,
  lazy,
  useEffect,
  type ErrorInfo,
  type ReactNode,
} from 'react'
import { postClientErrorRemote } from './api'
import { AppProvider, useApp } from './context/AppContext'
import { ThemeProvider, useTheme } from './lib/theme'
import { Shell } from './components/Shell'
import {
  LegacyWorkerPortalRedirect,
  WorkerShell,
} from './components/WorkerShell'
import {
  isAppModule,
  workerPortalHomePath,
  type AppModule,
} from './auth'
import { PageLoader } from './components/PageLoader'
import { WorkerPortalProvider } from './context/WorkerPortalContext'
import { LoginPage } from './pages/LoginPage'
import { LandingPage } from './pages/LandingPage'
import { isAppPath } from './routes'

// Route pages are code-split; only the public landing and login pages ship
// in the initial bundle.
const HomePage = lazy(() =>
  import('./pages/HomePage').then((m) => ({ default: m.HomePage })),
)
const ShiftPage = lazy(() =>
  import('./pages/ShiftPage').then((m) => ({ default: m.ShiftPage })),
)
const WorkersPage = lazy(() =>
  import('./pages/WorkersPage').then((m) => ({ default: m.WorkersPage })),
)
const LanesPage = lazy(() =>
  import('./pages/LanesPage').then((m) => ({ default: m.LanesPage })),
)
const CertsPage = lazy(() =>
  import('./pages/CertsPage').then((m) => ({ default: m.CertsPage })),
)
const HistoryPage = lazy(() =>
  import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })),
)
const TrackingPage = lazy(() =>
  import('./pages/TrackingPage').then((m) => ({ default: m.TrackingPage })),
)
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
)
const AuditPage = lazy(() =>
  import('./pages/AuditPage').then((m) => ({ default: m.AuditPage })),
)
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })),
)
const BriefingsPage = lazy(() =>
  import('./pages/BriefingsPage').then((m) => ({ default: m.BriefingsPage })),
)
const IncidentsPage = lazy(() =>
  import('./pages/IncidentsPage').then((m) => ({ default: m.IncidentsPage })),
)
const ShiftModelsPage = lazy(() =>
  import('./pages/ShiftModelsPage').then((m) => ({ default: m.ShiftModelsPage })),
)
const WorkerWindowsPage = lazy(() =>
  import('./pages/WorkerWindowsPage').then((m) => ({ default: m.WorkerWindowsPage })),
)
const CustomsBrokersPage = lazy(() =>
  import('./pages/CustomsBrokersPage').then((m) => ({ default: m.CustomsBrokersPage })),
)
const OrgSettingsPage = lazy(() =>
  import('./pages/OrgSettingsPage').then((m) => ({ default: m.OrgSettingsPage })),
)
const PrivacyPage = lazy(() =>
  import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })),
)
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
)
const SuperAdminPage = lazy(() =>
  import('./pages/SuperAdminPage').then((m) => ({ default: m.SuperAdminPage })),
)
const AdminErrorsPage = lazy(() =>
  import('./pages/AdminErrorsPage').then((m) => ({ default: m.AdminErrorsPage })),
)
const WorkerProfilePage = lazy(() =>
  import('./pages/WorkerProfilePage').then((m) => ({ default: m.WorkerProfilePage })),
)
const WorkerHomePage = lazy(() =>
  import('./pages/WorkerHomePage').then((m) => ({ default: m.WorkerHomePage })),
)
const WorkerHistoryPage = lazy(() =>
  import('./pages/WorkerHistoryPage').then((m) => ({ default: m.WorkerHistoryPage })),
)
const WorkerBriefingsPage = lazy(() =>
  import('./pages/WorkerBriefingsPage').then((m) => ({ default: m.WorkerBriefingsPage })),
)
const WorkerNotificationsPage = lazy(() =>
  import('./pages/WorkerNotificationsPage').then((m) => ({ default: m.WorkerNotificationsPage })),
)
const WorkerHelpPage = lazy(() =>
  import('./pages/WorkerHelpPage').then((m) => ({ default: m.WorkerHelpPage })),
)
const WorkerContactsPage = lazy(() =>
  import('./pages/WorkerContactsPage').then((m) => ({ default: m.WorkerContactsPage })),
)
const WorkerFaultsPage = lazy(() =>
  import('./pages/WorkerFaultsPage').then((m) => ({ default: m.WorkerFaultsPage })),
)
const WorkerEquipmentPage = lazy(() =>
  import('./pages/WorkerEquipmentPage').then((m) => ({ default: m.WorkerEquipmentPage })),
)
const WorkerPayPage = lazy(() =>
  import('./pages/WorkerPayPage').then((m) => ({ default: m.WorkerPayPage })),
)
const ManagerPayPage = lazy(() =>
  import('./pages/WorkerPayPage').then((m) => ({ default: m.ManagerPayPage })),
)
const EquipmentRequestsPage = lazy(() =>
  import('./pages/EquipmentRequestsPage').then((m) => ({ default: m.EquipmentRequestsPage })),
)
const OpenShiftsPage = lazy(() =>
  import('./pages/OpenShiftsPage').then((m) => ({ default: m.OpenShiftsPage })),
)
const WorkerPortalProfilePage = lazy(() =>
  import('./pages/WorkerPortalProfilePage').then((m) => ({ default: m.WorkerPortalProfilePage })),
)
const ChangePasswordPage = lazy(() =>
  import('./pages/ChangePasswordPage').then((m) => ({ default: m.ChangePasswordPage })),
)
const AlgorithmPage = lazy(() =>
  import('./pages/AlgorithmPage').then((m) => ({ default: m.AlgorithmPage })),
)
const HelpPage = lazy(() =>
  import('./pages/HelpPage').then((m) => ({ default: m.HelpPage })),
)
const ReportPage = lazy(() =>
  import('./pages/ReportPage').then((m) => ({ default: m.ReportPage })),
)
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
)
const CancellationsPage = lazy(() =>
  import('./pages/CancellationsPage').then((m) => ({ default: m.CancellationsPage })),
)
const ShiftHandoffPage = lazy(() =>
  import('./pages/ShiftHandoffPage').then((m) => ({ default: m.ShiftHandoffPage })),
)
const StationMapPage = lazy(() =>
  import('./pages/StationMapPage').then((m) => ({ default: m.StationMapPage })),
)
const RosterHomePage = lazy(() =>
  import('./pages/RosterHomePage').then((m) => ({ default: m.RosterHomePage })),
)
const RosterPeriodsPage = lazy(() =>
  import('./pages/RosterPeriodsPage').then((m) => ({ default: m.RosterPeriodsPage })),
)
const RosterBoardPage = lazy(() =>
  import('./pages/RosterBoardPage').then((m) => ({ default: m.RosterBoardPage })),
)
const RosterCoveragePage = lazy(() =>
  import('./pages/RosterCoveragePage').then((m) => ({ default: m.RosterCoveragePage })),
)
const RosterAvailabilityPage = lazy(() =>
  import('./pages/RosterAvailabilityPage').then((m) => ({ default: m.RosterAvailabilityPage })),
)
const RosterWeekPage = lazy(() =>
  import('./pages/RosterWeekPage').then((m) => ({ default: m.RosterWeekPage })),
)
const RosterSwapsPage = lazy(() =>
  import('./pages/RosterSwapsPage').then((m) => ({ default: m.RosterSwapsPage })),
)
const RosterWorkersPage = lazy(() =>
  import('./pages/RosterWorkersPage').then((m) => ({ default: m.RosterWorkersPage })),
)
const RosterHistoryPage = lazy(() =>
  import('./pages/RosterHistoryPage').then((m) => ({ default: m.RosterHistoryPage })),
)
const RosterRolesPage = lazy(() =>
  import('./pages/RosterRolesPage').then((m) => ({ default: m.RosterRolesPage })),
)
const RosterVacationPage = lazy(() =>
  import('./pages/RosterVacationPage').then((m) => ({ default: m.RosterVacationPage })),
)
const RosterMyShiftsPage = lazy(() =>
  import('./pages/RosterMyShiftsPage').then((m) => ({ default: m.RosterMyShiftsPage })),
)
const RosterSettingsPage = lazy(() =>
  import('./pages/RosterSettingsPage').then((m) => ({ default: m.RosterSettingsPage })),
)
const RosterShuttlesPage = lazy(() =>
  import('./pages/RosterShuttlesPage').then((m) => ({ default: m.RosterShuttlesPage })),
)
const RosterAttendancePage = lazy(() =>
  import('./pages/RosterAttendancePage').then((m) => ({ default: m.RosterAttendancePage })),
)
const RosterReportsPage = lazy(() =>
  import('./pages/RosterReportsPage').then((m) => ({ default: m.RosterReportsPage })),
)
const ManagersPortalPage = lazy(() =>
  import('./pages/ManagersPortalPage').then((m) => ({ default: m.ManagersPortalPage })),
)
const RosterWorkerFilePage = lazy(() =>
  import('./pages/RosterWorkerFilePage').then((m) => ({ default: m.RosterWorkerFilePage })),
)
const WorkerRosterShiftsPage = lazy(() =>
  import('./pages/WorkerRosterShiftsPage').then((m) => ({ default: m.WorkerRosterShiftsPage })),
)
const WorkerRosterConstraintsPage = lazy(() =>
  import('./pages/WorkerRosterConstraintsPage').then((m) => ({ default: m.WorkerRosterConstraintsPage })),
)
const WorkerRosterVacationPage = lazy(() =>
  import('./pages/WorkerRosterVacationPage').then((m) => ({ default: m.WorkerRosterVacationPage })),
)
const WorkerRosterRequestsPage = lazy(() =>
  import('./pages/WorkerRosterRequestsPage').then((m) => ({ default: m.WorkerRosterRequestsPage })),
)

/** Position-assignment surfaces — blocked in the shift-scheduling module. */
const ROSTERING_BLOCKED_PREFIXES = [
  '/shift',
  '/lanes',
  '/certs',
  '/briefings',
  '/incidents',
  '/customs-brokers',
  '/tracking',
  '/analytics',
  '/reports',
  '/audit',
  '/cancellations',
  '/equipment',
  '/handoff',
  '/open-shifts',
  '/station-map',
  '/pay',
  '/worker-windows',
]

function isRosteringBlockedPath(path: string): boolean {
  if (path === '/history-matrix') return true
  return ROSTERING_BLOCKED_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`),
  )
}

function HomeRouter() {
  const { module } = useApp()
  if (module === 'rostering') return <RosterHomePage />
  return <HomePage />
}

function WorkersRouter() {
  const { module } = useApp()
  const [params] = useSearchParams()
  if (module === 'rostering' && params.get('manage') !== '1') {
    return <RosterWorkersPage />
  }
  return <WorkersPage />
}

function HistoryRouter() {
  const { module } = useApp()
  if (module === 'rostering') return <RosterHistoryPage />
  return <HistoryPage />
}

function RosteringRouteGuard({ children }: { children: ReactNode }) {
  const { module } = useApp()
  const location = useLocation()
  const path = location.pathname.replace(/\/+$/, '') || '/'
  if (module === 'rostering' && isRosteringBlockedPath(path)) {
    return <Navigate to="/roster/week" replace />
  }
  return children
}

function LoginRoute() {
  const { user } = useApp()
  // Cookie restore runs in AppProvider after mount. A phone bookmark or
  // home-screen shortcut often points straight at /login, so once restore
  // succeeds this route must leave the login form instead of looking
  // signed out while a valid session exists.
  if (user?.role === 'super_admin') return <Navigate to="/admin" replace />
  if (user?.role === 'worker') {
    return <Navigate to={workerPortalHomePath(user.module)} replace />
  }
  if (user) return <Navigate to="/" replace />
  return <LoginPage />
}

function ProtectedWorkerShell() {
  const { user } = useApp()
  const params = useParams()
  const requested = params.module
  if (!user) return <Navigate to="/login" replace />
  if (user.role === 'super_admin') return <Navigate to="/admin" replace />
  if (user.role !== 'worker') return <Navigate to="/" replace />
  const homeModule: AppModule = isAppModule(user.module)
    ? user.module
    : 'selectors'
  if (!isAppModule(requested) || requested !== homeModule) {
    return <Navigate to={workerPortalHomePath(homeModule)} replace />
  }
  return (
    <WorkerPortalProvider>
      <WorkerShell module={homeModule}>
        <Suspense fallback={<PageLoader skeleton label="טוען עמוד…" />}>
        <Routes>
          <Route
            index
            element={
              homeModule === 'rostering' ? (
                <WorkerRosterShiftsPage />
              ) : (
                <WorkerHomePage />
              )
            }
          />
          <Route path="history" element={<WorkerHistoryPage />} />
          <Route path="contacts" element={<WorkerContactsPage />} />
          <Route path="faults" element={<WorkerFaultsPage />} />
          <Route path="equipment" element={<WorkerEquipmentPage />} />
          <Route path="pay" element={<WorkerPayPage />} />
          <Route path="briefings" element={<WorkerBriefingsPage />} />
          <Route path="notifications" element={<WorkerNotificationsPage />} />
          <Route path="help" element={<WorkerHelpPage />} />
          <Route path="profile" element={<WorkerPortalProfilePage />} />
          <Route path="password" element={<ChangePasswordPage />} />
          <Route path="shifts" element={<WorkerRosterShiftsPage />} />
          <Route path="constraints" element={<WorkerRosterConstraintsPage />} />
          <Route path="vacation" element={<WorkerRosterVacationPage />} />
          <Route path="requests" element={<WorkerRosterRequestsPage />} />
          <Route
            path="*"
            element={<Navigate to={workerPortalHomePath(homeModule)} replace />}
          />
        </Routes>
        </Suspense>
      </WorkerShell>
    </WorkerPortalProvider>
  )
}

function ProtectedShell() {
  const { user, loading, data } = useApp()
  const location = useLocation()
  const path = location.pathname.replace(/\/+$/, '') || '/'
  if (!isAppPath(path)) {
    if (user?.role === 'org_manager') {
      return (
        <Shell>
          <NotFoundPage />
        </Shell>
      )
    }
    return <NotFoundPage standalone />
  }
  if (!user) {
    if (path === '/') return <LandingPage />
    return <Navigate to="/" replace />
  }
  if (user.role === 'super_admin') return <Navigate to="/admin" replace />
  if (user.role === 'worker') {
    return <Navigate to={workerPortalHomePath(user.module)} replace />
  }
  const hasData = data.workers.length > 0 || data.lanes.length > 0
  if (loading && !hasData) {
    return (
      <Shell>
        <PageLoader skeleton label="טוען נתונים…" />
      </Shell>
    )
  }
  return (
    <Shell>
      <RosteringRouteGuard>
        <Suspense fallback={<PageLoader skeleton label="טוען עמוד…" />}>
        <Routes>
          <Route index element={<HomeRouter />} />
          <Route path="shift" element={<ShiftPage />} />
          <Route path="shift/:shiftId" element={<ShiftPage />} />
          <Route path="workers/:workerId" element={<WorkerProfilePage />} />
          <Route path="workers" element={<WorkersRouter />} />
          <Route path="lanes" element={<LanesPage />} />
          <Route path="certs" element={<CertsPage />} />
          <Route path="briefings" element={<BriefingsPage />} />
          <Route path="incidents" element={<IncidentsPage />} />
          <Route path="shift-models" element={<ShiftModelsPage />} />
          <Route path="worker-windows" element={<WorkerWindowsPage />} />
          <Route path="customs-brokers" element={<CustomsBrokersPage />} />
          <Route path="settings" element={<OrgSettingsPage />} />
          <Route path="pay" element={<ManagerPayPage />} />
          <Route path="account/password" element={<ChangePasswordPage />} />
          <Route path="tracking" element={<TrackingPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="audit" element={<AuditPage />} />
          <Route path="history" element={<HistoryRouter />} />
          <Route
            path="history/:shiftId"
            element={<PageLoader skeleton label="פותח שיבוץ…" />}
          />
          <Route path="cancellations" element={<CancellationsPage />} />
          <Route path="equipment" element={<EquipmentRequestsPage />} />
          <Route path="handoff" element={<ShiftHandoffPage />} />
          <Route path="open-shifts" element={<OpenShiftsPage />} />
          <Route path="station-map" element={<StationMapPage />} />
          <Route path="roster/periods" element={<RosterPeriodsPage />} />
          <Route path="roster/periods/:periodId" element={<RosterBoardPage />} />
          <Route path="roster/coverage" element={<RosterCoveragePage />} />
          <Route path="roster/availability" element={<RosterAvailabilityPage />} />
          <Route path="roster/vacation" element={<RosterVacationPage />} />
          <Route path="roster/week" element={<RosterWeekPage />} />
          <Route path="roster/swaps" element={<RosterSwapsPage />} />
          <Route path="roster/my-shifts" element={<RosterMyShiftsPage />} />
          <Route path="roster/history" element={<RosterHistoryPage />} />
          <Route path="roster/roles" element={<RosterRolesPage />} />
          <Route path="roster/settings" element={<RosterSettingsPage />} />
          <Route path="roster/shuttles" element={<RosterShuttlesPage />} />
          <Route path="roster/attendance" element={<RosterAttendancePage />} />
          <Route path="roster/reports" element={<RosterReportsPage />} />
          <Route path="managers" element={<ManagersPortalPage />} />
          <Route
            path="roster/workers/:workerId"
            element={<RosterWorkerFilePage />}
          />
          <Route
            path="history-matrix"
            element={<Navigate to="/history" replace />}
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </RosteringRouteGuard>
    </Shell>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AppProvider>
        <AppToaster />
        <ErrorReporter />
        <ErrorBoundary>
          <Suspense
            fallback={<PageLoader skeleton fullScreen label="טוען עמוד…" />}
          >
          <Routes>
            <Route path="/welcome" element={<LandingPage />} />
            <Route path="/login" element={<LoginRoute />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/admin" element={<SuperAdminPage />} />
            <Route path="/admin/errors" element={<AdminErrorsPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/report" element={<ReportPage />} />
            <Route path="/algorithm" element={<AlgorithmPage />} />
            <Route
              path="/portal/:module/*"
              element={<ProtectedWorkerShell />}
            />
            <Route path="/worker/*" element={<LegacyWorkerPortalRedirect />} />
            <Route path="/*" element={<ProtectedShell />} />
          </Routes>
          </Suspense>
        </ErrorBoundary>
      </AppProvider>
    </ThemeProvider>
  )
}

class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void postClientErrorRemote({
      message: error.message,
      stack: `${error.stack || ''}\n${info.componentStack || ''}`,
      path: window.location.pathname,
    }).catch((reportError) => {
      console.warn('client render error report failed', reportError)
    })
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="grid min-h-dvh place-items-center px-4 text-center">
          <div>
            <h1 className="font-display text-xl font-bold text-ink">אירעה שגיאה בטעינת המסך</h1>
            <button
              type="button"
              className="ui-btn ui-btn-primary mt-4"
              onClick={() => window.location.reload()}
            >
              טעינה מחדש
            </button>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}

function ErrorReporter() {
  useEffect(() => {
    const report = (error: unknown) => {
      const value = error instanceof Error ? error : new Error(String(error))
      void postClientErrorRemote({
        message: value.message,
        stack: value.stack,
        path: window.location.pathname,
      }).catch((reportError) => {
        console.warn('client error report failed', reportError)
      })
    }
    const onError = (event: ErrorEvent) => {
      if (event.error) report(event.error)
      else if (event.message) report(event.message)
    }
    const onRejection = (event: PromiseRejectionEvent) => report(event.reason)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    }
  }, [])

  return null
}

function AppToaster() {
  const { theme } = useTheme()
  return (
    <Toaster
      theme={theme === 'dark' ? 'dark' : 'light'}
      position="top-center"
      dir="rtl"
      richColors
      closeButton
      expand
      gap={10}
      offset={16}
      toastOptions={{
        classNames: {
          toast: 'font-[family-name:var(--font-sans)] text-sm',
          title: 'font-semibold',
          description: 'text-[13px]',
        },
      }}
    />
  )
}
