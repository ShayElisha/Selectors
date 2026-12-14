import { Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Toaster } from 'sonner'
import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react'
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
import { HomePage } from './pages/HomePage'
import { ShiftPage } from './pages/ShiftPage'
import { WorkersPage } from './pages/WorkersPage'
import { LanesPage } from './pages/LanesPage'
import { CertsPage } from './pages/CertsPage'
import { HistoryPage } from './pages/HistoryPage'
import { TrackingPage } from './pages/TrackingPage'
import { AnalyticsPage } from './pages/AnalyticsPage'
import { AuditPage } from './pages/AuditPage'
import { ReportsPage } from './pages/ReportsPage'
import { BriefingsPage } from './pages/BriefingsPage'
import { IncidentsPage } from './pages/IncidentsPage'
import { ShiftModelsPage } from './pages/ShiftModelsPage'
import { WorkerWindowsPage } from './pages/WorkerWindowsPage'
import { CustomsBrokersPage } from './pages/CustomsBrokersPage'
import { OrgSettingsPage } from './pages/OrgSettingsPage'
import { LoginPage } from './pages/LoginPage'
import { LandingPage } from './pages/LandingPage'
import { PrivacyPage } from './pages/PrivacyPage'
import { RegisterPage } from './pages/RegisterPage'
import { SuperAdminPage } from './pages/SuperAdminPage'
import { AdminErrorsPage } from './pages/AdminErrorsPage'
import { WorkerProfilePage } from './pages/WorkerProfilePage'
import { WorkerHomePage } from './pages/WorkerHomePage'
import { WorkerHistoryPage } from './pages/WorkerHistoryPage'
import { WorkerBriefingsPage } from './pages/WorkerBriefingsPage'
import { WorkerNotificationsPage } from './pages/WorkerNotificationsPage'
import { WorkerHelpPage } from './pages/WorkerHelpPage'
import { WorkerContactsPage } from './pages/WorkerContactsPage'
import { WorkerFaultsPage } from './pages/WorkerFaultsPage'
import { WorkerEquipmentPage } from './pages/WorkerEquipmentPage'
import { WorkerPayPage, ManagerPayPage } from './pages/WorkerPayPage'
import { EquipmentRequestsPage } from './pages/EquipmentRequestsPage'
import { OpenShiftsPage } from './pages/OpenShiftsPage'
import { WorkerPortalProfilePage } from './pages/WorkerPortalProfilePage'
import { ChangePasswordPage } from './pages/ChangePasswordPage'
import { AlgorithmPage } from './pages/AlgorithmPage'
import { HelpPage } from './pages/HelpPage'
import { ReportPage } from './pages/ReportPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { CancellationsPage } from './pages/CancellationsPage'
import { ShiftHandoffPage } from './pages/ShiftHandoffPage'
import { StationMapPage } from './pages/StationMapPage'
import { RosterHomePage } from './pages/RosterHomePage'
import { RosterPeriodsPage } from './pages/RosterPeriodsPage'
import { RosterBoardPage } from './pages/RosterBoardPage'
import { RosterCoveragePage } from './pages/RosterCoveragePage'
import { RosterAvailabilityPage } from './pages/RosterAvailabilityPage'
import { RosterWeekPage } from './pages/RosterWeekPage'
import { RosterSwapsPage } from './pages/RosterSwapsPage'
import { RosterWorkersPage } from './pages/RosterWorkersPage'
import { RosterHistoryPage } from './pages/RosterHistoryPage'
import { RosterRolesPage } from './pages/RosterRolesPage'
import { RosterVacationPage } from './pages/RosterVacationPage'
import { RosterMyShiftsPage } from './pages/RosterMyShiftsPage'
import { RosterSettingsPage } from './pages/RosterSettingsPage'
import { RosterShuttlesPage } from './pages/RosterShuttlesPage'
import { RosterAttendancePage } from './pages/RosterAttendancePage'
import { RosterReportsPage } from './pages/RosterReportsPage'
import { ManagersPortalPage } from './pages/ManagersPortalPage'
import { RosterWorkerFilePage } from './pages/RosterWorkerFilePage'
import { WorkerRosterShiftsPage } from './pages/WorkerRosterShiftsPage'
import { WorkerRosterConstraintsPage } from './pages/WorkerRosterConstraintsPage'
import { WorkerRosterVacationPage } from './pages/WorkerRosterVacationPage'
import { WorkerRosterRequestsPage } from './pages/WorkerRosterRequestsPage'
import { isAppPath } from './routes'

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
          <Routes>
            <Route path="/welcome" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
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
