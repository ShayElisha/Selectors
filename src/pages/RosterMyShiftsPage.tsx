import { useEffect, useState } from 'react'
import {
  fetchManagerMyRosterShiftsRemote,
  type RosterMyShift,
} from '../api'
import { EmptyState, SectionCard } from '../components/ui'
import { rosterDepartmentLabel } from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

/** Manager view — published roster shifts assigned to the signed-in person. */
export function RosterMyShiftsPage() {
  const [items, setItems] = useState<RosterMyShift[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const data = await fetchManagerMyRosterShiftsRemote()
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
      subtitle="שיבוצים שפורסמו בסידור העבודה עבורכם"
    >
      {loading ? (
        <p className="text-sm text-ink-soft">טוען…</p>
      ) : items.length === 0 ? (
        <EmptyState
          title="אין משמרות מפורסמות"
          text="כשסידור יפורסם ואתם משובצים — המשמרות יופיעו כאן."
        />
      ) : (
        <ul className="divide-y divide-line/60">
          {items.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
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
