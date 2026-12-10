import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, MapPin, Search, Users } from 'lucide-react'
import {
  fetchRosterPoolWorkersRemote,
  type RosterPoolWorker,
} from '../api'
import { useApp } from '../context/AppContext'
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  PageHeader,
  SegmentedControl,
  SkeletonList,
  ToggleChip,
} from '../components/DesignSystem'
import { Ltr, SectionCard } from '../components/ui'
import {
  enabledRosterDepartments,
  rosterDepartmentLabel,
  type RosterDepartment,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

/**
 * Workers pulled live from each department Mongo DB — including their certifications.
 */
export function RosterWorkersPage() {
  const { user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [filter, setFilter] = useState<'all' | RosterDepartment>('all')
  const [query, setQuery] = useState('')
  const [onlyMissingAddress, setOnlyMissingAddress] = useState(false)
  const [items, setItems] = useState<RosterPoolWorker[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      try {
        const data = await fetchRosterPoolWorkersRemote(
          filter === 'all' ? undefined : filter,
        )
        if (cancelled) return
        setItems(data.items)
      } catch (e) {
        if (!cancelled) {
          notify.error(
            e instanceof Error ? e.message : 'טעינת עובדים ממסדי המחלקות נכשלה',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [filter])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((w) => {
      if (onlyMissingAddress && (w.city || w.address)) return false
      if (!q) return true
      return (
        w.fullName.toLowerCase().includes(q) ||
        (w.phone || '').includes(q) ||
        (w.city || '').toLowerCase().includes(q) ||
        (w.certifications || []).some((c) => c.toLowerCase().includes(q))
      )
    })
  }, [items, query, onlyMissingAddress])

  const missingAddressCount = useMemo(
    () => items.filter((w) => !w.city && !w.address).length,
    [items],
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title="עובדים מכל המחלקות"
        description="מאגר עובדים חי ממסדי המחלקות — לחיצה על עובד פותחת את התיק לעדכון כתובת, עיר והערות"
        badge={
          <Badge tone="brand" icon={Users}>
            {filtered.length} עובדים
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/roster/roles"
              className="ui-btn ui-btn-sm ui-btn-secondary gap-1.5"
            >
              הסמכות ותפקידים
              <ArrowLeft className="size-3.5" aria-hidden />
            </Link>
            <Link
              to="/workers?manage=1"
              className="ui-btn ui-btn-sm ui-btn-secondary gap-1.5"
            >
              ניהול עובדי הסידור
              <ArrowLeft className="size-3.5" aria-hidden />
            </Link>
          </div>
        }
      />

      <SectionCard
        title="מאגר עובדים"
        subtitle="סינון לפי מחלקה, חיפוש חופשי או עובדים שחסרה להם כתובת להסעות"
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SegmentedControl
            size="sm"
            ariaLabel="סינון לפי מחלקה"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'כל המחלקות', count: items.length },
              ...departments.map((id) => ({
                value: id,
                label: rosterDepartmentLabel(id),
              })),
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[210px] flex-1 sm:flex-initial">
              <Search
                className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-soft"
                aria-hidden
              />
              <input
                type="search"
                className="ui-field !min-h-[36px] ps-8 text-xs"
                placeholder="חיפוש שם, טלפון, עיר או הסמכה…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {missingAddressCount > 0 ? (
              <ToggleChip
                size="sm"
                label={`חסרה כתובת (${missingAddressCount})`}
                checked={onlyMissingAddress}
                onChange={setOnlyMissingAddress}
              />
            ) : null}
          </div>
        </div>

        {loading ? (
          <SkeletonList rows={6} />
        ) : filtered.length === 0 ? (
          <CompactEmpty
            icon={Users}
            title="לא נמצאו עובדים תואמים"
            hint="נסו לשנות מחלקה או לנקות את שדה החיפוש."
          />
        ) : (
          <div className="-mx-4 overflow-x-auto sm:-mx-6">
            <table className="ui-table w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className="ps-4 sm:ps-6">עובד</th>
                  <th>מחלקה</th>
                  <th>כתובת / עיר</th>
                  <th>הסמכות</th>
                  <th className="w-10 pe-4 sm:pe-6" aria-label="פתיחת תיק" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((w) => {
                  const mod = w.sourceModule || 'selectors'
                  const location = [w.city, w.address].filter(Boolean).join(' · ')
                  const href = `/roster/workers/${encodeURIComponent(w.id)}?department=${encodeURIComponent(mod)}`
                  return (
                    <tr key={`${mod}:${w.id}`}>
                      <td className="ps-4 sm:ps-6">
                        <Link
                          to={href}
                          className="flex items-center gap-3 group"
                        >
                          <AvatarInitials name={w.fullName} size="sm" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-semibold text-ink group-hover:text-brand">
                              <span className="truncate">{w.fullName}</span>
                              {!location ? (
                                <span
                                  className="inline-block size-2 shrink-0 rounded-full bg-warn"
                                  title="אין כתובת — פתחו תיק להוספה"
                                  aria-label="חסרה כתובת"
                                />
                              ) : null}
                            </div>
                            {w.phone ? (
                              <div className="text-xs text-ink-soft">
                                <Ltr>{w.phone}</Ltr>
                              </div>
                            ) : null}
                          </div>
                        </Link>
                      </td>
                      <td>
                        <Badge tone="neutral">
                          {rosterDepartmentLabel(mod)}
                        </Badge>
                      </td>
                      <td>
                        {location ? (
                          <span className="inline-flex items-center gap-1 text-xs text-ink">
                            <MapPin className="size-3.5 shrink-0 text-ink-soft" aria-hidden />
                            <span className="max-w-[200px] truncate">{location}</span>
                          </span>
                        ) : (
                          <span
                            className="text-xs text-ink-soft"
                            title="אין כתובת — פתחו תיק להוספה"
                          >
                            —
                          </span>
                        )}
                      </td>
                      <td>
                        {(w.certifications || []).length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {(w.certifications || []).slice(0, 3).map((cert) => (
                              <span
                                key={cert}
                                className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-soft"
                              >
                                {cert}
                              </span>
                            ))}
                            {(w.certifications || []).length > 3 ? (
                              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">
                                +{(w.certifications || []).length - 3}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-ink-soft">—</span>
                        )}
                      </td>
                      <td className="pe-4 text-end sm:pe-6">
                        <Link
                          to={href}
                          aria-label={`פתיחת תיק ${w.fullName}`}
                          className="inline-flex size-8 items-center justify-center rounded-lg text-ink-soft transition hover:bg-surface hover:text-brand"
                        >
                          <ChevronLeft className="size-4" aria-hidden />
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
