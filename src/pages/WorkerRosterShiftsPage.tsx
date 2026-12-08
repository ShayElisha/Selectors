import { useEffect, useState } from 'react'
import { fetchMyRosterShiftsRemote, type RosterMyShift } from '../api'
import { EmptyState, SectionCard } from '../components/ui'
import { useWorkerPortalPaths } from '../lib/workerPortalPaths'
import { rosterDepartmentLabel } from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

export function WorkerRosterShiftsPage() {
  const { portalTitle } = useWorkerPortalPaths()
  const [items, setItems] = useState<RosterMyShift[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const data = await fetchMyRosterShiftsRemote()
        if (!cancelled) setItems(data.items)
      } catch (e) {
        if (!cancelled) {
          notify.error(
            e instanceof Error ? e.message : 'טעינת המשמרות נכשלה',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <SectionCard
      title="המשמרות שלי"
      subtitle={`${portalTitle} · סידורים שפורסמו`}
    >
      {loading ? (
        <p className="text-sm text-ink-soft">טוען…</p>
      ) : items.length === 0 ? (
        <EmptyState
          title="אין משמרות מפורסמות"
          text="כשמנהל יפרסם סידור — המשמרות שלכם יופיעו כאן."
        />
      ) : (
        <ul className="divide-y divide-line/60">
          {items.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <div className="font-medium text-ink">
                  {row.date}
                  <span className="ms-2 text-ink-soft">{row.shiftModelId}</span>
                </div>
                <div className="text-[12px] text-ink-soft">
                  {row.periodName || 'סידור'}
                  {row.department
                    ? ` · ${rosterDepartmentLabel(row.department)}`
                    : ''}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
