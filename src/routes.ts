import type { View } from './types'

export const VIEW_PATH: Record<View, string> = {
  home: '/',
  shift: '/shift',
  workers: '/workers',
  lanes: '/lanes',
  certs: '/certs',
  tracking: '/tracking',
  analytics: '/analytics',
  audit: '/audit',
  history: '/history',
  briefings: '/briefings',
  incidents: '/incidents',
  shiftModels: '/shift-models',
  workerWindows: '/worker-windows',
  customsBrokers: '/customs-brokers',
  settings: '/settings',
  cancellations: '/cancellations',
  handoff: '/handoff',
  openShifts: '/open-shifts',
  stationMap: '/station-map',
  pay: '/pay',
  equipment: '/equipment',
  reports: '/reports',
  rosterPeriods: '/roster/periods',
  rosterCoverage: '/roster/coverage',
  rosterAvailability: '/roster/availability',
  rosterVacation: '/roster/vacation',
  rosterWeek: '/roster/week',
  rosterSwaps: '/roster/swaps',
  rosterMyShifts: '/roster/my-shifts',
  rosterHistory: '/roster/history',
  rosterRoles: '/roster/roles',
  rosterSettings: '/roster/settings',
  rosterShuttles: '/roster/shuttles',
  rosterAttendance: '/roster/attendance',
  rosterReports: '/roster/reports',
  managers: '/managers',
}

export function isAppPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/history-matrix') return true
  if (path === '/algorithm' || path === '/account/password') return true
  if (
    path.startsWith('/shift/') ||
    path.startsWith('/history/') ||
    path.startsWith('/workers/') ||
    path.startsWith('/roster/')
  ) {
    return true
  }
  return (Object.values(VIEW_PATH) as string[]).includes(path)
}

export function viewFromPath(pathname: string): View {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/') return 'home'
  if (path === '/shift' || path.startsWith('/shift/')) return 'shift'
  if (path === '/workers' || path.startsWith('/workers/')) return 'workers'
  if (path === '/lanes') return 'lanes'
  if (path === '/certs') return 'certs'
  if (path === '/tracking') return 'tracking'
  if (path === '/analytics') return 'analytics'
  if (path === '/audit') return 'audit'
  if (path === '/briefings') return 'briefings'
  if (path === '/incidents') return 'incidents'
  if (path === '/shift-models') return 'shiftModels'
  if (path === '/worker-windows') return 'workerWindows'
  if (path === '/customs-brokers') return 'customsBrokers'
  if (path === '/settings') return 'settings'
  if (path === '/cancellations') return 'cancellations'
  if (path === '/handoff') return 'handoff'
  if (path === '/open-shifts') return 'openShifts'
  if (path === '/station-map') return 'stationMap'
  if (path === '/pay') return 'pay'
  if (path === '/equipment') return 'equipment'
  if (path === '/reports') return 'reports'
  if (path === '/roster/periods' || path.startsWith('/roster/periods/')) {
    return 'rosterPeriods'
  }
  if (path === '/roster/coverage') return 'rosterCoverage'
  if (path === '/roster/availability') return 'rosterAvailability'
  if (path === '/roster/vacation') return 'rosterVacation'
  if (path === '/roster/week') return 'rosterWeek'
  if (path === '/roster/swaps') return 'rosterSwaps'
  if (path === '/roster/my-shifts') return 'rosterMyShifts'
  if (path === '/roster/history') return 'rosterHistory'
  if (path === '/roster/roles') return 'rosterRoles'
  if (path === '/roster/settings') return 'rosterSettings'
  if (path === '/roster/shuttles') return 'rosterShuttles'
  if (path === '/roster/attendance') return 'rosterAttendance'
  if (path === '/roster/reports') return 'rosterReports'
  if (path === '/managers') return 'managers'
  if (path === '/history-matrix') return 'history'
  if (path === '/history' || path.startsWith('/history/')) return 'history'
  return 'home'
}

export function pathForView(view: View): string {
  return VIEW_PATH[view] ?? '/'
}
