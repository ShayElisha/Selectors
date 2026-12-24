import { useEffect, useMemo, useState } from 'react'
import {
  Bus,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Mail,
  MapPin,
  Printer,
  Send,
} from 'lucide-react'
import {
  fetchRosterShuttlesRemote,
  sendRosterShuttlesEmailRemote,
  type RosterDepartment,
  type ShuttleCityGroup,
} from '../api'
import { useApp } from '../context/AppContext'
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  PageHeader,
  SkeletonList,
} from '../components/DesignSystem'
import { FieldLabel, Ltr, SectionCard } from '../components/ui'
import { defaultShiftModels, resolveShiftModels } from '../lib/shiftModels'
import {
  enabledRosterDepartments,
  rosterDepartmentLabel,
} from '../lib/rosterDepartments'
import { notify } from '../lib/notify'

export function RosterShuttlesPage() {
  const { data, module, user } = useApp()
  const departments = useMemo(
    () => enabledRosterDepartments(user?.modules),
    [user?.modules],
  )
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [department, setDepartment] = useState<RosterDepartment | 'all'>(() =>
    module !== 'rostering' ? module : 'all',
  )
  const [shiftModelId, setShiftModelId] = useState('')
  const [groups, setGroups] = useState<ShuttleCityGroup[]>([])
  const [totalWorkers, setTotalWorkers] = useState(0)
  const [loading, setLoading] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const [emailTo, setEmailTo] = useState('')
  const [emailNote, setEmailNote] = useState('')
  const [sending, setSending] = useState(false)
  const [collapsedCities, setCollapsedCities] = useState<Record<string, boolean>>({})

  const shiftModels = useMemo(() => {
    if (department === 'all') {
      return resolveShiftModels(data.shiftModels, 'rostering')
    }
    return department === module
      ? resolveShiftModels(data.shiftModels, module)
      : defaultShiftModels(department)
  }, [department, module, data.shiftModels])

  const load = async () => {
    if (!date) return
    setLoading(true)
    try {
      const res = await fetchRosterShuttlesRemote({
        date,
        department,
        shiftModelId: shiftModelId || undefined,
      })
      setGroups(res.groups)
      setTotalWorkers(res.totalWorkers)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת רשימת הסעות נכשלה')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [date, department, shiftModelId])

  const buildPlainText = () => {
    const lines = [
      `רשימת הסעות — ${date}${shiftModelId ? ` (${shiftModels.find((m) => m.id === shiftModelId)?.name || shiftModelId})` : ''}`,
      `סה״כ נוסעים: ${totalWorkers}`,
      '',
    ]
    for (const g of groups) {
      lines.push(`📍 ${g.city} (${g.workers.length})`)
      for (const w of g.workers) {
        lines.push(
          `• ${w.fullName} | ${w.phone || 'ללא טלפון'} | ${w.address || 'ללא כתובת'}${w.apartment ? ` דירה ${w.apartment}` : ''}`,
        )
      }
      lines.push('')
    }
    return lines.join('\n')
  }

  const copyForWhatsapp = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainText())
      notify.success('רשימת ההסעות הועתקה — ניתן להדביק ב־WhatsApp או במייל')
    } catch {
      notify.error('העתקה נכשלה')
    }
  }

  const exportCsv = () => {
    const header = ['עיר', 'שם מלא', 'טלפון', 'כתובת', 'דירה', 'מחלקה', 'משמרת']
    const rows = groups.flatMap((g) =>
      g.workers.map((w) => [
        g.city,
        w.fullName,
        w.phone,
        w.address,
        w.apartment,
        w.department === 'all' ? '' : rosterDepartmentLabel(w.department),
        w.shiftModelId,
      ]),
    )
    const csv =
      '\uFEFF' +
      [header, ...rows]
        .map((r) =>
          r
            .map((v) => {
              const raw = String(v || '')
              // Neutralize spreadsheet formula injection from user text.
              const text = /^([\t\r]|\s*[=+\-@])/.test(raw) ? `'${raw}` : raw
              return `"${text.replace(/"/g, '""')}"`
            })
            .join(','),
        )
        .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `shuttles-${date}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const sendEmail = async () => {
    if (!emailTo.trim()) {
      notify.error('נא להזין כתובת מייל של חברת ההסעות')
      return
    }
    setSending(true)
    try {
      await sendRosterShuttlesEmailRemote({
        to: emailTo.trim(),
        date,
        department,
        shiftModelId: shiftModelId || undefined,
        note: emailNote.trim() || undefined,
      })
      notify.success(`רשימת ההסעות נשלחה אל ${emailTo.trim()}`)
      setEmailNote('')
      setEmailOpen(false)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שליחת המייל נכשלה')
    } finally {
      setSending(false)
    }
  }

  const toggleCity = (city: string) =>
    setCollapsedCities((prev) => ({ ...prev, [city]: !prev[city] }))

  const sendDisabledReason =
    totalWorkers === 0
      ? 'אין נוסעים ברשימה לתאריך שנבחר'
      : !emailTo.trim()
        ? 'יש להזין כתובת מייל יעד'
        : undefined

  return (
    <div className="space-y-6">
      <PageHeader
        title="רשימת הסעות לפי ערים"
        description="קיבוץ אוטומטי של עובדים משובצים לפי עיר וכתובת לשליחה לחברת ההסעות"
        badge={
          <Badge tone={totalWorkers > 0 ? 'brand' : 'neutral'} icon={Bus}>
            {totalWorkers} נוסעים
          </Badge>
        }
        actions={
          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-card p-1 shadow-[var(--shadow-sm)] no-print">
            <button
              type="button"
              className="ui-btn ui-btn-sm ui-btn-ghost gap-1.5"
              disabled={totalWorkers === 0}
              onClick={() => void copyForWhatsapp()}
            >
              <Copy className="size-3.5" aria-hidden />
              העתקה
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-sm ui-btn-ghost gap-1.5"
              disabled={totalWorkers === 0}
              onClick={exportCsv}
            >
              <Download className="size-3.5" aria-hidden />
              CSV
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-sm ui-btn-ghost gap-1.5"
              disabled={totalWorkers === 0}
              onClick={() => window.print()}
            >
              <Printer className="size-3.5" aria-hidden />
              PDF / הדפסה
            </button>
            <button
              type="button"
              className={`ui-btn ui-btn-sm gap-1.5 ${
                emailOpen ? 'ui-btn-primary' : 'ui-btn-secondary'
              }`}
              onClick={() => setEmailOpen((v) => !v)}
            >
              <Mail className="size-3.5" aria-hidden />
              שליחה במייל
            </button>
          </div>
        }
      />

      <SectionCard
        title="סינון רשימה"
        subtitle="בחרו תאריך, מחלקה ומשמרת"
        className="no-print"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <FieldLabel htmlFor="sh-date">תאריך</FieldLabel>
            <input
              id="sh-date"
              type="date"
              className="ui-field"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="sh-dept">מחלקה</FieldLabel>
            <select
              id="sh-dept"
              className="ui-field"
              value={department}
              onChange={(e) =>
                setDepartment(e.target.value as RosterDepartment | 'all')
              }
            >
              <option value="all">כל המחלקות</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {rosterDepartmentLabel(d)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor="sh-shift">משמרת</FieldLabel>
            <select
              id="sh-shift"
              className="ui-field"
              value={shiftModelId}
              onChange={(e) => setShiftModelId(e.target.value)}
            >
              <option value="">כל המשמרות ביום</option>
              {shiftModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {emailOpen ? (
          <div className="mt-4 rounded-xl border border-line bg-surface/50 p-4 ui-page-enter">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Mail className="size-4 text-brand" aria-hidden />
                שליחה ישירה במייל לחברת ההסעות
              </div>
              {totalWorkers === 0 ? (
                <Badge tone="warn">0 נוסעים — השליחה חסומה</Badge>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div>
                <FieldLabel htmlFor="sh-mail-to">מייל יעד</FieldLabel>
                <input
                  id="sh-mail-to"
                  type="email"
                  className="ui-field"
                  placeholder="shuttles@company.co.il"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="sh-mail-note">הערה לחברה</FieldLabel>
                <input
                  id="sh-mail-note"
                  type="text"
                  className="ui-field"
                  placeholder="שעת איסוף / דגשים"
                  value={emailNote}
                  onChange={(e) => setEmailNote(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="ui-btn ui-btn-primary gap-1.5"
                title={sendDisabledReason}
                disabled={sending || totalWorkers === 0 || !emailTo.trim()}
                onClick={() => void sendEmail()}
              >
                <Send className="size-3.5" aria-hidden />
                {sending ? 'שולח…' : 'שליחה במייל'}
              </button>
            </div>
          </div>
        ) : null}
      </SectionCard>

      {loading ? (
        <SectionCard title="טוען רשימת הסעות…">
          <SkeletonList rows={4} />
        </SectionCard>
      ) : groups.length === 0 ? (
        <SectionCard title={`נוסעים לתאריך ${date}`}>
          <CompactEmpty
            icon={Bus}
            title="אין עובדים משובצים להסעות בתאריך זה"
            hint="שנו תאריך, מחלקה או משמרת — או ודאו שהסידור פורסם לתקופה."
          />
        </SectionCard>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => {
            const collapsed = Boolean(collapsedCities[group.city])
            return (
              <section
                key={group.city}
                className="overflow-hidden rounded-2xl border border-line bg-card shadow-[var(--shadow-panel)]"
              >
                <button
                  type="button"
                  onClick={() => toggleCity(group.city)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-4 text-start transition hover:bg-surface/50"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-brand-soft text-brand">
                      <MapPin className="size-4" aria-hidden />
                    </span>
                    <span className="font-display text-base font-bold text-ink">
                      {group.city}
                    </span>
                    <Badge tone="brand">{group.workers.length} נוסעים</Badge>
                  </div>
                  {collapsed ? (
                    <ChevronDown className="size-4 text-ink-soft no-print" aria-hidden />
                  ) : (
                    <ChevronUp className="size-4 text-ink-soft no-print" aria-hidden />
                  )}
                </button>
                {!collapsed ? (
                  <div className="overflow-x-auto border-t border-line">
                    <table className="ui-table w-full min-w-[540px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <th className="ps-5">עובד</th>
                          <th>טלפון</th>
                          <th>כתובת</th>
                          <th className="pe-5">מחלקה · משמרת</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.workers.map((w) => (
                          <tr key={`${w.workerId}-${w.shiftModelId}`}>
                            <td className="ps-5">
                              <div className="flex items-center gap-2.5">
                                <AvatarInitials name={w.fullName} size="sm" />
                                <span className="font-semibold text-ink">
                                  {w.fullName}
                                </span>
                              </div>
                            </td>
                            <td className="text-ink-soft">
                              <Ltr>{w.phone || '—'}</Ltr>
                            </td>
                            <td className="text-ink">
                              {w.address || 'ללא כתובת'}
                              {w.apartment ? ` · דירה ${w.apartment}` : ''}
                            </td>
                            <td className="pe-5 text-xs text-ink-soft">
                              {w.department !== 'all'
                                ? rosterDepartmentLabel(w.department)
                                : ''}{' '}
                              · {w.shiftModelId}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
