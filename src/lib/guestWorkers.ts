import { useEffect, useState } from 'react'
import { fetchGuestWorkersRemote, type GuestWorker } from '../api'
import { loadSession } from '../auth'
import type { ShiftSchedule, Worker } from '../types'

type GuestNameSource = {
  guestWorkerIds?: string[]
  guestWorkers?: { id: string; fullName: string }[]
}

let guestCache: GuestWorker[] | null = null
let guestCacheModule = ''
let guestPromise: Promise<GuestWorker[]> | null = null
let guestPromiseModule = ''
const guestListeners = new Set<(rows: GuestWorker[]) => void>()

function guestModuleKey(): string {
  return loadSession()?.module ?? ''
}

function cachedGuestsForCurrentModule(): GuestWorker[] {
  return guestCache && guestCacheModule === guestModuleKey() ? guestCache : []
}

export function guestWorkerAsWorker(g: GuestWorker): Worker {
  return {
    id: g.id,
    fullName: g.fullName,
    phone: g.phone,
    certifications: g.certifications ?? [],
    status: 'active',
    isInspector: true,
    isManager: false,
    ...(g.staffKind ? { staffKind: g.staffKind } : {}),
  }
}

/** Local roster plus borrowed guests (by id, no duplicates). */
export function mergeShiftRoster(workers: Worker[], guests: Worker[]): Worker[] {
  const byId = new Map(workers.map((w) => [w.id, w]))
  for (const guest of guests) {
    if (!byId.has(guest.id)) byId.set(guest.id, guest)
  }
  return [...byId.values()]
}

export function loadGuestWorkers(): Promise<GuestWorker[]> {
  const moduleKey = guestModuleKey()
  if (guestCache && guestCacheModule === moduleKey) {
    return Promise.resolve(guestCache)
  }
  if (guestPromise && guestPromiseModule === moduleKey) return guestPromise
  guestPromiseModule = moduleKey
  const request = fetchGuestWorkersRemote()
    .then((rows) => {
      if (guestModuleKey() !== moduleKey) return rows
      guestCache = rows
      guestCacheModule = moduleKey
      for (const listener of guestListeners) listener(rows)
      return rows
    })
    .catch((error) => {
      if (guestPromise === request) guestPromise = null
      throw error
    })
    .finally(() => {
      if (guestPromise === request) guestPromise = null
    })
  guestPromise = request
  return request
}

export function useGuestWorkers(): GuestWorker[] {
  const moduleKey = guestModuleKey()
  const [guests, setGuests] = useState<GuestWorker[]>(cachedGuestsForCurrentModule)
  useEffect(() => {
    let alive = true
    const onRows = (rows: GuestWorker[]) => {
      if (alive && guestModuleKey() === moduleKey) setGuests(rows)
    }
    setGuests(cachedGuestsForCurrentModule())
    guestListeners.add(onRows)
    void loadGuestWorkers()
      .then(onRows)
      .catch(() => undefined)
    return () => {
      alive = false
      guestListeners.delete(onRows)
    }
  }, [moduleKey])
  return guests
}

export function guestDisplayName(
  id: string,
  shift?: GuestNameSource | null,
  guests: { id: string; fullName: string }[] = cachedGuestsForCurrentModule(),
): string | undefined {
  const saved = shift?.guestWorkers?.find((guest) => guest.id === id)?.fullName?.trim()
  if (saved) return saved
  const live = guests.find((guest) => guest.id === id)?.fullName?.trim()
  return live || undefined
}

export function resolvePersonName(
  id: string,
  localName: string | undefined,
  shift?: GuestNameSource | null,
  guests?: { id: string; fullName: string }[],
): string {
  if (localName?.trim()) return localName
  return guestDisplayName(id, shift, guests) || id
}

export function isGuestPerson(
  id: string,
  shift?: GuestNameSource | null,
  localIds?: Set<string>,
  guests: { id: string }[] = cachedGuestsForCurrentModule(),
): boolean {
  if (shift?.guestWorkerIds?.includes(id)) return true
  if (shift?.guestWorkers?.some((guest) => guest.id === id)) return true
  if (localIds?.has(id)) return false
  return guests.some((guest) => guest.id === id) && Boolean(localIds && !localIds.has(id))
}

export function workersWithGuests(
  local: Worker[],
  shift: GuestNameSource | null | undefined,
  guests: GuestWorker[],
): Worker[] {
  const snapshots = (shift?.guestWorkers ?? []).map((guest) =>
    guestWorkerAsWorker({
      id: guest.id,
      fullName: guest.fullName,
      phone: '',
      sourceModule: 'selectors',
      certifications: [],
    }),
  )
  const live = guests
    .filter((guest) => (shift?.guestWorkerIds ?? []).includes(guest.id))
    .map(guestWorkerAsWorker)
  return mergeShiftRoster(mergeShiftRoster(local, snapshots), live)
}

export function shiftNameLookup(
  local: Worker[],
  shift: ShiftSchedule | GuestNameSource | null | undefined,
  guests: GuestWorker[],
): Map<string, Worker> {
  return new Map(workersWithGuests(local, shift, guests).map((worker) => [worker.id, worker]))
}
