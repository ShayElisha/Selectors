import type { AppModule, OrgModules } from '../auth'
import { MODULE_LABELS } from '../auth'

/** Departments that can have their own shift roster. */
export type RosterDepartment = AppModule

export const ROSTER_DEPARTMENTS: RosterDepartment[] = [
  'selectors',
  'inspectors',
  'security',
  'rostering',
]

export function isRosterDepartment(value: unknown): value is RosterDepartment {
  return (
    value === 'selectors' ||
    value === 'inspectors' ||
    value === 'security' ||
    value === 'rostering'
  )
}

export function normalizeRosterDepartment(
  value: unknown,
  fallback: RosterDepartment = 'rostering',
): RosterDepartment {
  return isRosterDepartment(value) ? value : fallback
}

export function rosterDepartmentLabel(department: string | null | undefined): string {
  if (isRosterDepartment(department)) return MODULE_LABELS[department]
  return 'סידור'
}

/** Departments enabled on the org (rostering always included for local staff). */
export function enabledRosterDepartments(
  modules: OrgModules | null | undefined,
): RosterDepartment[] {
  return ROSTER_DEPARTMENTS.filter((id) => {
    if (id === 'rostering') return true
    return Boolean(modules?.[id])
  })
}
