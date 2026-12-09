import { useEffect, useMemo, useState } from 'react'
import { Copy, Download, Mail, Printer } from 'lucide-react'
import {
  fetchRosterShuttlesRemote,
  sendRosterShuttlesEmailRemote,
  type RosterDepartment,
  type ShuttleCityGroup,
} from '../api'
import { useApp } from '../context/AppContext'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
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
  const [emailTo, setEmailTo] = useState('')
  const [emailNote, setEmailNote] = useState('')
  const [sending, setSending] = useState(false)

  const shiftModels = useMemo(() => {
    if (department === 'all') {
      return defaultShiftModels('rostering')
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
        .map((r) => r.map((v) => `"${String(v || '').replace(/"/g, '""')}"`).join(','))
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
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שליחת המייל נכשלה')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="רשימת הסעות לפי ערים"
        subtitle="בחרו תאריך ומשמרת (נוכחית או עתידית) — המערכת מקבצת את העובדים לטבלאות לפי עיר לשליחה לחברת ההסעות"
        actions={
          <div className="flex flex-wrap gap-2 no-print">
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={totalWorkers === 0}
              onClick={() => void copyForWhatsapp()}
            >
              <Copy className="size-4" aria-hidden />
              העתקה לשליחה
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={totalWorkers === 0}
              onClick={exportCsv}
            >
              <Download className="size-4" aria-hidden />
              ייצוא CSV
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={totalWorkers === 0}
              onClick={() => window.print()}
            >
              <Printer className="size-4" aria-hidden />
              הדפסה / PDF
            </button>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-3 no-print">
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

        <div className="mt-4 rounded-xl border border-line/70 bg-surface/50 p-3 no-print">
          <div className="mb-2 text-xs font-semibold text-ink">
            שליחה ישירה במייל לחברת ההסעות
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              type="email"
              className="ui-field"
              placeholder="מייל חברת ההסעות (למשל shuttles@company.co.il)"
              value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)}
            />
            <input
              type="text"
              className="ui-field"
              placeholder="הערה לחברה (שעת איסוף / דגשים)"
              value={emailNote}
              onChange={(e) => setEmailNote(e.target.value)}
            />
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              disabled={sending || totalWorkers === 0 || !emailTo.trim()}
              onClick={() => void sendEmail()}
            >
              <Mail className="size-4" aria-hidden />
              {sending ? 'שולח…' : `שלח רשימה (${totalWorkers} נוסעים)`}
            </button>
          </div>
        </div>
      </SectionCard>

      {loading ? (
        <SectionCard title="טוען…">
          <p className="text-sm text-ink-soft">מחשב רשימת הסעות לפי ערים…</p>
        </SectionCard>
      ) : groups.length === 0 ? (
        <SectionCard title="אין נוסעים משובצים">
          <EmptyState
            title="לא נמצאו עובדים משובצים לתאריך זה"
            text="בחרו תאריך או משמרת שבהם קיים סידור עבודה."
          />
        </SectionCard>
      ) : (
        groups.map((group) => (
          <SectionCard
            key={group.city}
            title={`${group.city} (${group.workers.length})`}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-start text-sm">
                <thead>
                  <tr className="border-b border-line/70 text-xs text-ink-soft">
                    <th className="px-3 py-2 text-start">שם עובד</th>
                    <th className="px-3 py-2 text-start">טלפון</th>
                    <th className="px-3 py-2 text-start">כתובת</th>
                    <th className="px-3 py-2 text-start">דירה</th>
                    <th className="px-3 py-2 text-start">מחלקה</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/50">
                  {group.workers.map((w) => (
                    <tr key={`${w.workerId}:${w.shiftModelId}`}>
                      <td className="px-3 py-2 font-medium text-ink">{w.fullName}</td>
                      <td className="px-3 py-2 text-ink-soft">{w.phone || '—'}</td>
                      <td className="px-3 py-2 text-ink-soft">{w.address || '—'}</td>
                      <td className="px-3 py-2 text-ink-soft">{w.apartment || '—'}</td>
                      <td className="px-3 py-2 text-ink-soft">
                        {w.department === 'all'
                          ? '—'
                          : rosterDepartmentLabel(w.department)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        ))
      )}
    </div>
  )
}
