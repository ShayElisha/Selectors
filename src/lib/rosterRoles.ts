/** Built-in manager roles selectable in coverage requirements. */
export const ROSTER_MANAGER_ROLES = ['מנהל', 'מנהל משמרת'] as const

export function isRosterManagerRole(value: unknown): boolean {
  const name = String(value || '')
    .trim()
    .toLowerCase()
  if (!name) return false
  return (
    name === 'מנהל' ||
    name === 'מנהל משמרת' ||
    name === 'manager' ||
    name === 'shift manager'
  )
}
