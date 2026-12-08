import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchGuestWorkersRemote, type GuestWorker } from '../api'
import { MODULE_LABELS } from '../auth'
import { useApp } from '../context/AppContext'
import { EmptyState, SectionCard } from '../components/ui'
import { notify } from '../lib/notify'

/**
 * Rostering people directory: local roster staff + workers from other
 * departments (for cross-module shift scheduling).
 */
export function RosterWorkersPage() {
  const { data } = useApp()
  const local = useMemo(
    () =>
      [...data.workers].sort((a, b) =>
        String(a.fullName || '').localeCompare(String(b.fullName || ''), 'he'),
      ),
    [data.workers],
  )
  const [guests, setGuests] = useState<GuestWorker[]>([])

  useEffect(() => {
    void (async () => {
      try {
        setGuests(await fetchGuestWorkersRemote())
      } catch (e) {
        notify.error(
          e instanceof Error ? e.message : 'טעינת עובדי מחלקות נכשלה',
        )
      }
    })()
  }, [])

  const guestsByModule = useMemo(() => {
    const map = new Map<string, GuestWorker[]>()
    for (const g of guests) {
      const key = g.sourceModule || 'other'
      const list = map.get(key) || []
      list.push(g)
      map.set(key, list)
    }
    return [...map.entries()]
  }, [guests])

  return (
    <div className="space-y-4">
      <SectionCard
        title="עובדי סידור עבודה"
        subtitle="אנשי המודול הזה — לניהול מלא עברו לרשימת האנשים"
      >
        <div className="mb-3">
          <Link to="/workers?manage=1" className="ui-btn ui-btn-primary">
            ניהול עובדי הסידור
          </Link>
        </div>
        {local.length === 0 ? (
          <EmptyState
            title="אין עובדים במודול"
            text="הוסיפו עובדים לסידור העבודה דרך ניהול העובדים."
          />
        ) : (
          <ul className="divide-y divide-line/60">
            {local.map((w) => (
              <li key={w.id} className="flex items-center justify-between py-2 text-sm">
                <Link to={`/workers/${w.id}`} className="font-medium text-ink hover:text-brand">
                  {w.fullName}
                </Link>
                <span className="text-[12px] text-ink-soft">
                  {w.status === 'active' ? 'פעיל' : w.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard
        title="עובדים מכל המחלקות"
        subtitle="זמינים לשיבוץ משמרות בסידור — ללא שיבוץ עמדות"
      >
        {guests.length === 0 ? (
          <EmptyState
            title="אין עובדים ממחלקות אחרות"
            text="כאשר סלקטורים / בודקים / מאבטחים פתוחים בארגון, הם יופיעו כאן."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {guestsByModule.map(([mod, list]) => (
              <div key={mod} className="rounded-xl border border-line/70 p-3">
                <h3 className="mb-2 font-bold text-ink">
                  {MODULE_LABELS[mod as keyof typeof MODULE_LABELS] || mod}
                </h3>
                <ul className="space-y-1 text-sm text-ink-soft">
                  {list.map((g) => (
                    <li key={`${mod}:${g.id}`}>
                      {g.fullName}
                      {g.phone ? (
                        <span className="ms-1 text-[11px] opacity-70">
                          · {g.phone}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
