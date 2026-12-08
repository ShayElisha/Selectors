const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** True when the value looks like a UUID (v1–v5). */
export function isUuid(value: string | null | undefined): boolean {
  const s = String(value || '').trim()
  if (!s) return false
  return UUID_RE.test(s)
}

export type WorkerNameLookup = {
  fullName?: string | null
  workerName?: string | null
}

/**
 * Resolve a display name for a roster assignment.
 * Prefers live pool/catalog lookup, then snapshot `workerName`, never returns a raw UUID as the label.
 */
export function resolveWorkerName(
  workerId: string,
  lookup?: WorkerNameLookup | null,
): { displayName: string; unresolved: boolean; rawId: string } {
  const rawId = String(workerId || '').trim()
  const live = String(lookup?.fullName || '').trim()
  if (live && !isUuid(live)) {
    return { displayName: live, unresolved: false, rawId }
  }
  const snapshot = String(lookup?.workerName || '').trim()
  if (snapshot && !isUuid(snapshot)) {
    return { displayName: snapshot, unresolved: false, rawId }
  }
  return {
    displayName: 'עובד לא מזוהה',
    unresolved: true,
    rawId: rawId || snapshot || live || '—',
  }
}
