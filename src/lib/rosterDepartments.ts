import type { AppModule, OrgModules } from '../auth'
import { MODULE_LABELS } from '../auth'

/**
 * Departments that receive a published work roster.
 * The rostering module itself is not a schedulable department.
 */
export type RosterDepartment = Exclude<AppModule, 'rostering'>

export const ROSTER_DEPARTMENTS: RosterDepartment[] = [
  'selectors',
  'inspectors',
  'security',
]

export function isRosterDepartment(value: unknown): value is RosterDepartment {
  return (
    value === 'selectors' ||
    value === 'inspectors' ||
    value === 'security'
  )
}

export function normalizeRosterDepartment(
  value: unknown,
  fallback: RosterDepartment = 'selectors',
): RosterDepartment {
  return isRosterDepartment(value) ? value : fallback
}

export function rosterDepartmentLabel(department: string | null | undefined): string {
  if (isRosterDepartment(department)) return MODULE_LABELS[department]
  return 'מחלקה'
}

/** Enabled operational departments (never includes the rostering module itself). */
export function enabledRosterDepartments(
  modules: OrgModules | null | undefined,
): RosterDepartment[] {
  return ROSTER_DEPARTMENTS.filter((id) => Boolean(modules?.[id]))
}
