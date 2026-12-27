import { useCallback, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Download,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Wrench,
  X,
} from 'lucide-react'
import { SHIFT_TYPE_LABELS } from '../constants'
import { useApp } from '../context/AppContext'
import { downloadIncidentsCsv } from '../lib/incidentsExport'
import type {
  IncidentKind,
  IncidentRecord,
  IncidentSeverity,
  IncidentStatus,
  ShiftType,
} from '../types'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'

const SEVERITIES: { id: IncidentSeverity; label: string; color: string }[] = [
  { id: 'critical', label: 'קריטית', color: 'bg-hard-soft text-hard' },
  { id: 'high', label: 'גבוהה', color: 'bg-warn-soft text-warn' },
  { id: 'medium', label: 'בינונית', color: 'bg-accent-soft text-accent' },
  { id: 'low', label: 'נמוכה', color: 'bg-surface text-ink-soft' },
]

const STATUSES: { id: IncidentStatus; label: string }[] = [
  { id: 'pending_approval', label: 'ממתין לאישור' },
  { id: 'open', label: 'פתוח' },
  { id: 'in_progress', label: 'בטיפול' },
  { id: 'resolved', label: 'טופל' },
  { id: 'rejected', label: 'נדחה' },
]

const EDITOR_STATUSES: { id: IncidentStatus; label: string }[] = [
  { id: 'open', label: 'פתוח' },
  { id: 'in_progress', label: 'בטיפול' },
  { id: 'resolved', label: 'טופל' },
]

const SHIFT_TYPES: ShiftType[] = [
  'morning',
  'afternoonA',
  'afternoonB',
  'afternoon',
  'night',
]

type IncidentDraft = Pick<
  IncidentRecord,
  'kind' | 'title' | 'description' | 'severity' | 'status'
> & {
  laneId: string
  shiftDate: string
  shiftType: ShiftType | ''
  handlingNotes: string
}

const EMPTY_DRAFT: IncidentDraft = {
  kind: 'event',
  title: '',
  description: '',
  severity: 'medium',
  status: 'open',
  laneId: '',
  shiftDate: '',
  shiftType: '',
  handlingNotes: '',
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })
}

function statusLabel(status: IncidentStatus): string {
  return STATUSES.find((item) => item.id === status)?.label ?? status
}

export function IncidentsPage() {
  const { data, upsertIncident, reviewWorkerFault, deleteIncident } = useApp()
  const incidents = data.incidents ?? []
  const [activeKind, setActiveKind] = useState<IncidentKind>('event')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | IncidentStatus>('all')
  const [severityFilter, setSeverityFilter] = useState<'all' | IncidentSeverity>(
    'all',
  )
  const [editor, setEditor] = useState<IncidentDraft | null>(null)
  const [editingId, setEditingId] = useState<string | undefined>()

  const pendingApprovals = useMemo(
    () =>
      incidents
        .filter(
          (item) => item.kind === 'fault' && item.status === 'pending_approval',
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [incidents],
  )

  const matchesSearch = useCallback(
    (item: IncidentRecord) => {
      const text =
        `${item.title} ${item.description} ${item.handlingNotes ?? ''} ${item.createdBy} ${item.reportedByName ?? ''} ${item.laneId ?? ''}`.toLocaleLowerCase(
          'he',
        )
      const laneName = item.laneId
        ? (data.lanes.find((lane) => lane.id === item.laneId)?.name ?? '')
        : ''
      return `${text} ${laneName}`.includes(
        query.trim().toLocaleLowerCase('he'),
      )
    },
    [data.lanes, query],
  )

  const visible = useMemo(
    () =>
      incidents
        .filter((item) => item.kind === activeKind)
        .filter((item) =>
          activeKind === 'fault' ? item.status !== 'pending_approval' : true,
        )
        .filter((item) =>
          activeKind === 'fault' ? item.status !== 'resolved' : true,
        )
        .filter((item) => statusFilter === 'all' || item.status === statusFilter)
        .filter(
          (item) => severityFilter === 'all' || item.severity === severityFilter,
        )
        .filter(matchesSearch)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [
      incidents,
      activeKind,
      statusFilter,
      severityFilter,
      matchesSearch,
    ],
  )

  /** Closed faults live in their own table + export (not mixed into the open journal). */
  const resolvedFaults = useMemo(
    () =>
      activeKind !== 'fault'
        ? []
        : incidents
            .filter((item) => item.kind === 'fault' && item.status === 'resolved')
            .filter(
              (item) =>
                severityFilter === 'all' || item.severity === severityFilter,
            )
            .filter(matchesSearch)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [incidents, activeKind, severityFilter, matchesSearch],
  )

  const showResolvedFaults =
    activeKind === 'fault' &&
    (statusFilter === 'all' || statusFilter === 'resolved')

  const openEditor = (item?: IncidentRecord, kindOverride?: IncidentKind) => {
    setEditingId(item?.id)
    setEditor(
      item
        ? {
            kind: item.kind ?? 'event',
            title: item.title,
            description: item.description,
            severity: item.severity,
            status:
              item.status === 'pending_approval' || item.status === 'rejected'
                ? 'open'
                : item.status,
            laneId: item.laneId ?? '',
            shiftDate: item.shiftDate ?? '',
            shiftType: item.shiftType ?? '',
            handlingNotes: item.handlingNotes ?? '',
          }
        : { ...EMPTY_DRAFT, kind: kindOverride ?? activeKind },
    )
  }

  const save = () => {
    if (!editor?.title.trim() || !editor.description.trim()) return
    upsertIncident({
      id: editingId,
      kind: editor.kind,
      title: editor.title,
      description: editor.description,
      severity: editor.severity,
      status: editor.status,
      handlingNotes: editor.handlingNotes,
      ...(editor.laneId ? { laneId: editor.laneId } : {}),
      ...(editor.shiftDate ? { shiftDate: editor.shiftDate } : {}),
      ...(editor.shiftType ? { shiftType: editor.shiftType } : {}),
    })
    setEditor(null)
    setEditingId(undefined)
  }

  const kindIncidents = incidents.filter((item) => item.kind === activeKind)
  const kindLabel = activeKind === 'fault' ? 'תקלה' : 'אירוע'
  const faults = incidents.filter((item) => item.kind === 'fault')
  const openFaults = faults.filter(
    (item) => item.status === 'open' || item.status === 'in_progress',
  ).length
  const criticalFaults = faults.filter(
    (item) =>
      item.severity === 'critical' &&
      item.status !== 'resolved' &&
      item.status !== 'rejected' &&
      item.status !== 'pending_approval',
  ).length
  const resolvedFaultCount = faults.filter(
    (item) => item.status === 'resolved',
  ).length
  const faultProgress = faults.length
    ? Math.round((resolvedFaultCount / faults.length) * 100)
    : 0

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-l from-[#050d24] via-[#0b2a6b] to-[#0f766e] p-4 text-white shadow-[0_20px_40px_rgb(11_42_107/0.35)] sm:p-5">
        <div aria-hidden className="pointer-events-none absolute -left-14 -top-20 size-52 rounded-full bg-sky-400/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 right-14 size-52 rounded-full bg-teal-300/25 blur-3xl" />
        <div className="relative">
          <p className="text-[12px] font-semibold text-white/85">
            תיעוד אירועים תפעוליים, תקלות ציוד והטיפול בהם לאורך זמן. דיווחי עובדים נפתחים רק אחרי אישור מנהל.
          </p>
          <h2 className="mt-0.5 font-display text-[27px] font-extrabold leading-tight tracking-tight">
            יומן אירועים ותקלות
          </h2>
          <p className="mt-0.5 text-[13px] text-white/90 tabular-nums">
            {openFaults} תקלות פתוחות
            {criticalFaults ? ` · ${criticalFaults} קריטיות דורשות טיפול` : ''}
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-white/20 bg-white/[0.13] px-3 py-2.5 text-center">
              <p className="font-display text-[24px] font-extrabold leading-none tabular-nums">{faults.length}</p>
              <p className="mt-1 text-[11.5px] text-white/90">כל התקלות</p>
            </div>
            <div className="rounded-2xl border border-amber-300/40 bg-amber-400/15 px-3 py-2.5 text-center">
              <p className="font-display text-[24px] font-extrabold leading-none text-amber-300 tabular-nums">{openFaults}</p>
              <p className="mt-1 text-[11.5px] text-white/90">פתוחות</p>
            </div>
            <div className="rounded-2xl border border-red-300/40 bg-red-400/15 px-3 py-2.5 text-center">
              <p className="font-display text-[24px] font-extrabold leading-none text-red-300 tabular-nums">{criticalFaults}</p>
              <p className="mt-1 text-[11.5px] text-white/90">קריטיות</p>
            </div>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-valuenow={faultProgress} aria-valuemin={0} aria-valuemax={100} aria-label="התקדמות טיפול בתקלות">
            <div className="h-full rounded-full bg-gradient-to-l from-amber-300 to-emerald-400 transition-all" style={{ width: `${faultProgress}%` }} />
          </div>
          <p className="mt-1.5 text-[12px] text-white/85 tabular-nums">
            טופלו {resolvedFaultCount} מתוך {faults.length}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-white px-4 py-3 text-sm font-extrabold text-brand-deep shadow-[0_12px_24px_rgb(0_0_0/0.22)] transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              onClick={() => { setActiveKind('fault'); openEditor(undefined, 'fault') }}
            >
              <Plus className="size-4" aria-hidden /> דיווח תקלה
            </button>
            <button
              type="button"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-white/35 bg-white/[0.14] px-4 py-3 text-sm font-extrabold text-white transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              onClick={() => { setActiveKind('event'); openEditor(undefined, 'event') }}
            >
              <Plus className="size-4" aria-hidden /> דיווח אירוע
            </button>
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/35 bg-white/[0.14] px-4 py-3 text-sm font-bold text-white transition hover:bg-white/20 disabled:opacity-50"
              onClick={() =>
                downloadIncidentsCsv(visible, data.lanes, {
                  filenamePrefix: activeKind === 'fault' ? 'faults-open' : 'events-log',
                })
              }
              disabled={!visible.length}
            >
              <Download className="size-4" aria-hidden /> ייצוא ({visible.length})
            </button>
            {activeKind === 'fault' ? (
              <button
                type="button"
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/35 bg-white/[0.14] px-4 py-3 text-sm font-bold text-white transition hover:bg-white/20 disabled:opacity-50"
                onClick={() =>
                  downloadIncidentsCsv(resolvedFaults, data.lanes, {
                    filenamePrefix: 'faults-resolved',
                  })
                }
                disabled={!resolvedFaults.length}
              >
                <Download className="size-4" aria-hidden /> ייצוא שטופלו ({resolvedFaults.length})
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div
        className="flex gap-2"
        role="tablist"
        aria-label="סוג היומן"
      >
        {(
          [
            { id: 'fault' as const, label: 'יומן תקלות', icon: AlertTriangle },
            { id: 'event' as const, label: 'יומן אירועים', icon: ClipboardList },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon
          const count = incidents.filter((item) => item.kind === tab.id).length
          const pending =
            tab.id === 'fault'
              ? incidents.filter(
                  (item) =>
                    item.kind === 'fault' && item.status === 'pending_approval',
                ).length
              : 0
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeKind === tab.id}
              onClick={() => setActiveKind(tab.id)}
              className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full px-3 text-sm font-bold tabular-nums transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${activeKind === tab.id ? 'bg-gradient-to-l from-brand-button to-[#0f766e] text-white shadow-[0_10px_24px_rgb(11_42_107/0.3)]' : 'bg-card text-ink-soft shadow-sm ring-1 ring-line hover:text-ink'}`}
            >
              <Icon className="size-4" aria-hidden />
              {tab.label} · {count}
              {pending > 0 ? (
                <span className="rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] font-bold text-warn">
                  {pending} לאישור
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      {pendingApprovals.length > 0 ? (
        <SectionCard
          title="ממתינים לאישור מנהל"
          subtitle={`${pendingApprovals.length} דיווחי תקלה מפורטל העובדים — האישור פותח אותם ביומן.`}
        >
          <div className="space-y-3">
            {pendingApprovals.map((item) => {
              const lane = data.lanes.find(
                (candidate) => candidate.id === item.laneId,
              )
              const severity = SEVERITIES.find(
                (entry) => entry.id === item.severity,
              )!
              return (
                <article
                  key={item.id}
                  className="rounded-[22px] border border-warn/30 border-s-[5px] border-s-warn bg-warn-soft/30 p-4 shadow-[0_8px_24px_rgb(15_42_107/0.08)]"
                >
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${severity.color}`}
                    >
                      {severity.label}
                    </span>
                    <span className="rounded-full bg-card px-2.5 py-1 text-xs font-medium text-warn ring-1 ring-warn/30">
                      ממתין לאישור
                    </span>
                    {lane ? (
                      <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
                        <Wrench className="size-3.5" />
                        {lane.name}
                      </span>
                    ) : null}
                  </div>
                  <h3 className="text-base font-bold text-ink">{item.title}</h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-ink-soft">
                    {item.description}
                  </p>
                  {item.photoDataUrl ? (
                    <IncidentFaultPhoto src={item.photoDataUrl} />
                  ) : null}
                  <p className="mt-2 text-[12px] text-ink-soft">
                    דווח על ידי {item.reportedByName || item.createdBy} ·{' '}
                    {formatDate(item.createdAt)}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="ui-btn ui-btn-primary !py-2 text-xs"
                      onClick={() => {
                        void reviewWorkerFault(item.id, 'approve').catch(
                          (err) => {
                            window.alert(
                              err instanceof Error
                                ? err.message
                                : 'אישור הדיווח נכשל',
                            )
                          },
                        )
                      }}
                    >
                      <Check className="size-3.5" aria-hidden />
                      אישור ופתיחת תקלה
                    </button>
                    <button
                      type="button"
                      className="ui-btn ui-btn-secondary !py-2 text-xs"
                      onClick={() => {
                        const reason = window.prompt(
                          'סיבת הדחייה (אופציונלי):',
                        )
                        if (reason === null) return
                        void reviewWorkerFault(item.id, 'reject', reason).catch(
                          (err) => {
                            window.alert(
                              err instanceof Error
                                ? err.message
                                : 'דחיית הדיווח נכשלה',
                            )
                          },
                        )
                      }}
                    >
                      <X className="size-3.5" aria-hidden />
                      דחייה
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        </SectionCard>
      ) : null}

      {editor ? (
        <SectionCard
          title={
            editingId
              ? 'עריכת דיווח'
              : `דיווח ${editor.kind === 'fault' ? 'תקלה' : 'אירוע'} חדש`
          }
          subtitle="תעדו מה קרה, היכן, ומה נעשה כדי לטפל בכך."
          actions={
            <button
              className="ui-btn ui-btn-ghost"
              type="button"
              onClick={() => setEditor(null)}
              aria-label="סגירה"
            >
              <X className="size-4" />
            </button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="סוג הדיווח">
              <select
                className="ui-field"
                value={editor.kind}
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    kind: e.target.value as IncidentKind,
                  })
                }
              >
                <option value="event">אירוע</option>
                <option value="fault">תקלה</option>
              </select>
            </Field>
            <Field label="כותרת *">
              <input
                className="ui-field"
                value={editor.title}
                onChange={(e) =>
                  setEditor({ ...editor, title: e.target.value })
                }
                placeholder="למשל: תקלה בשער צפוני"
              />
            </Field>
            <Field label="עמדה קשורה">
              <select
                className="ui-field"
                value={editor.laneId}
                onChange={(e) =>
                  setEditor({ ...editor, laneId: e.target.value })
                }
              >
                <option value="">ללא עמדה מסוימת</option>
                {data.lanes
                  .filter((lane) => lane.id !== 'gate-manager')
                  .map((lane) => (
                    <option key={lane.id} value={lane.id}>
                      {lane.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="תיאור האירוע *" className="sm:col-span-2">
              <textarea
                className="ui-field min-h-24 resize-y"
                value={editor.description}
                onChange={(e) =>
                  setEditor({ ...editor, description: e.target.value })
                }
                placeholder="מה קרה? מי או מה הושפע?"
              />
            </Field>
            <Field label="חומרה">
              <select
                className="ui-field"
                value={editor.severity}
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    severity: e.target.value as IncidentSeverity,
                  })
                }
              >
                {SEVERITIES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="סטטוס טיפול">
              <select
                className="ui-field"
                value={editor.status}
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    status: e.target.value as IncidentStatus,
                  })
                }
              >
                {EDITOR_STATUSES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="תאריך המשמרת">
              <input
                className="ui-field"
                type="date"
                value={editor.shiftDate}
                onChange={(e) =>
                  setEditor({ ...editor, shiftDate: e.target.value })
                }
              />
            </Field>
            <Field label="סוג משמרת">
              <select
                className="ui-field"
                value={editor.shiftType}
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    shiftType: e.target.value as ShiftType | '',
                  })
                }
              >
                <option value="">לא צוין</option>
                {SHIFT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {SHIFT_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="הטיפול שבוצע / מה נותר לעשות" className="sm:col-span-2">
              <textarea
                className="ui-field min-h-20 resize-y"
                value={editor.handlingNotes}
                onChange={(e) =>
                  setEditor({ ...editor, handlingNotes: e.target.value })
                }
                placeholder="פעולות שבוצעו, אחראי להמשך, ומה עדיין פתוח"
              />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="ui-btn ui-btn-secondary"
              onClick={() => setEditor(null)}
            >
              ביטול
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-primary"
              onClick={save}
              disabled={!editor.title.trim() || !editor.description.trim()}
            >
              שמירת דיווח
            </button>
          </div>
        </SectionCard>
      ) : null}

      {statusFilter !== 'resolved' ? (
        <SectionCard
          title={
            activeKind === 'fault'
              ? 'תקלות פתוחות ובטיפול'
              : 'יומן אירועים'
          }
          subtitle={`${visible.length} דיווחים${
            activeKind === 'fault'
              ? ` · ${resolvedFaults.length} שטופלו בטבלה נפרדת`
              : ''
          }`}
          actions={
            activeKind === 'fault' ? (
              <button
                type="button"
                className="ui-btn ui-btn-secondary !py-1.5 text-xs"
                onClick={() =>
                  downloadIncidentsCsv(visible, data.lanes, {
                    filenamePrefix: 'faults-open',
                  })
                }
                disabled={!visible.length}
              >
                <Download className="size-3.5" aria-hidden /> ייצוא פתוחות
              </button>
            ) : undefined
          }
        >
          <IncidentFilters
            query={query}
            onQuery={setQuery}
            statusFilter={statusFilter}
            onStatus={setStatusFilter}
            severityFilter={severityFilter}
            onSeverity={setSeverityFilter}
            statusOptions={
              activeKind === 'fault'
                ? STATUSES.filter(
                    (item) =>
                      item.id !== 'pending_approval' && item.id !== 'resolved',
                  )
                : STATUSES.filter((item) => item.id !== 'pending_approval')
            }
          />
          {visible.length === 0 ? (
            <EmptyState
              title={
                kindIncidents.length
                  ? 'לא נמצאו דיווחים'
                  : activeKind === 'fault'
                    ? 'אין תקלות פתוחות'
                    : 'עדיין אין אירועים ביומן'
              }
              text={
                kindIncidents.length
                  ? 'נסו לשנות את החיפוש או את הסינון.'
                  : activeKind === 'fault'
                    ? 'דווחו על תקלה או אשרו דיווח מעובד כדי לתעד את חומרתה והטיפול בה.'
                    : 'דווחו על אירוע תפעולי כדי שמנהלים יוכלו לתעד אותו ולעקוב אחריו.'
              }
              action={
                !kindIncidents.length ? (
                  <button
                    className="ui-btn ui-btn-primary"
                    type="button"
                    onClick={() => openEditor()}
                  >
                    <Plus className="size-4" /> דיווח {kindLabel}
                  </button>
                ) : undefined
              }
            />
          ) : (
            <IncidentList
              items={visible}
              lanes={data.lanes}
              onEdit={openEditor}
              onDelete={deleteIncident}
            />
          )}
        </SectionCard>
      ) : null}

      {showResolvedFaults ? (
        <SectionCard
          title="תקלות שטופלו"
          subtitle={`${resolvedFaults.length} תקלות סגורות — ארכיון נפרד מהיומן הפעיל`}
          actions={
            <button
              type="button"
              className="ui-btn ui-btn-secondary !py-1.5 text-xs"
              onClick={() =>
                downloadIncidentsCsv(resolvedFaults, data.lanes, {
                  filenamePrefix: 'faults-resolved',
                })
              }
              disabled={!resolvedFaults.length}
            >
              <Download className="size-3.5" aria-hidden /> ייצוא שטופלו (
              {resolvedFaults.length})
            </button>
          }
        >
          {statusFilter === 'resolved' ? (
            <IncidentFilters
              query={query}
              onQuery={setQuery}
              statusFilter={statusFilter}
              onStatus={setStatusFilter}
              severityFilter={severityFilter}
              onSeverity={setSeverityFilter}
              statusOptions={STATUSES.filter(
                (item) =>
                  item.id === 'resolved' ||
                  item.id === 'open' ||
                  item.id === 'in_progress' ||
                  item.id === 'rejected',
              )}
            />
          ) : null}
          {resolvedFaults.length === 0 ? (
            <EmptyState
              title="אין תקלות שטופלו"
              text="כשתקלה תסומן כ«טופל», היא תופיע כאן עם ייצוא נפרד."
            />
          ) : (
            <div className="overflow-x-auto rounded-[22px] border border-line">
              <table className="w-full min-w-[40rem] border-collapse text-start text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-brand/[0.045]">
                    <th className="px-3 py-2.5 text-[11px] font-semibold text-ink-soft">
                      כותרת
                    </th>
                    <th className="px-3 py-2.5 text-[11px] font-semibold text-ink-soft">
                      חומרה
                    </th>
                    <th className="px-3 py-2.5 text-[11px] font-semibold text-ink-soft">
                      עמדה
                    </th>
                    <th className="px-3 py-2.5 text-[11px] font-semibold text-ink-soft">
                      טיפול
                    </th>
                    <th className="px-3 py-2.5 text-[11px] font-semibold text-ink-soft">
                      עודכן
                    </th>
                    <th className="px-3 py-2.5 text-[11px] font-semibold text-ink-soft">
                      פעולות
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {resolvedFaults.map((item, index) => {
                    const lane = data.lanes.find(
                      (candidate) => candidate.id === item.laneId,
                    )
                    const severity = SEVERITIES.find(
                      (entry) => entry.id === item.severity,
                    )!
                    return (
                      <tr
                        key={item.id}
                        className={`border-b border-line/50 last:border-b-0 ${
                          index % 2 === 1 ? 'bg-surface/50' : 'bg-card'
                        }`}
                      >
                        <td className="px-3 py-2.5 align-middle">
                          <p className="font-semibold text-ink">{item.title}</p>
                          <p className="mt-0.5 line-clamp-2 text-[12px] text-ink-soft">
                            {item.description}
                          </p>
                          {item.photoDataUrl ? (
                            <IncidentFaultPhoto src={item.photoDataUrl} compact />
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${severity.color}`}
                          >
                            {severity.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 align-middle text-ink-soft">
                          {lane?.name ?? '—'}
                        </td>
                        <td className="max-w-[14rem] px-3 py-2.5 align-middle text-ink-soft">
                          <p className="line-clamp-2">
                            {item.handlingNotes?.trim() || '—'}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 align-middle text-[12px] text-ink-soft whitespace-nowrap">
                          {formatDate(item.updatedAt)}
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <div className="flex gap-1">
                            <button
                              type="button"
                              className="ui-btn ui-btn-ghost !px-2"
                              onClick={() => openEditor(item)}
                              aria-label={`עריכת ${item.title}`}
                            >
                              <Pencil className="size-4" />
                            </button>
                            <button
                              type="button"
                              className="ui-btn ui-btn-ghost !px-2 text-hard"
                              onClick={() => {
                                if (window.confirm('למחוק את הדיווח מהיומן?'))
                                  deleteIncident(item.id)
                              }}
                              aria-label={`מחיקת ${item.title}`}
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      ) : null}
    </div>
  )
}

function IncidentFilters({
  query,
  onQuery,
  statusFilter,
  onStatus,
  severityFilter,
  onSeverity,
  statusOptions,
}: {
  query: string
  onQuery: (value: string) => void
  statusFilter: 'all' | IncidentStatus
  onStatus: (value: 'all' | IncidentStatus) => void
  severityFilter: 'all' | IncidentSeverity
  onSeverity: (value: 'all' | IncidentSeverity) => void
  statusOptions: { id: IncidentStatus; label: string }[]
}) {
  const chip = (active: boolean) =>
    `inline-flex min-h-9 items-center rounded-full px-3.5 text-[13px] font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
      active
        ? 'bg-gradient-to-l from-brand-button to-[#0f766e] text-white shadow-[0_8px_20px_rgb(11_42_107/0.28)]'
        : 'bg-surface text-ink-soft ring-1 ring-line hover:text-ink'
    }`
  return (
    <div className="mb-4 space-y-2.5">
      <label className="relative block">
        <Search
          className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft"
          aria-hidden
        />
        <input
          className="ui-field !rounded-full pe-10"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="חיפוש לפי כותרת, תיאור או עמדה"
          aria-label="חיפוש אירועים"
        />
      </label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="סינון לפי סטטוס">
        <button type="button" className={chip(statusFilter === 'all')} onClick={() => onStatus('all')}>
          הכול
        </button>
        {statusOptions.map((item) => (
          <button
            key={item.id}
            type="button"
            className={chip(statusFilter === item.id)}
            onClick={() => onStatus(item.id)}
          >
            {item.label}
          </button>
        ))}
        {!statusOptions.some((item) => item.id === 'resolved') ? (
          <button
            type="button"
            className={chip(statusFilter === 'resolved')}
            onClick={() => onStatus('resolved')}
          >
            טופל (ארכיון)
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="סינון לפי חומרה">
        <button type="button" className={chip(severityFilter === 'all')} onClick={() => onSeverity('all')}>
          כל החומרות
        </button>
        {SEVERITIES.map((item) => (
          <button
            key={item.id}
            type="button"
            className={chip(severityFilter === item.id)}
            onClick={() => onSeverity(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function IncidentList({
  items,
  lanes,
  onEdit,
  onDelete,
}: {
  items: IncidentRecord[]
  lanes: { id: string; name: string }[]
  onEdit: (item: IncidentRecord) => void
  onDelete: (id: string) => void
}) {
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const lane = lanes.find((candidate) => candidate.id === item.laneId)
        const severity = SEVERITIES.find((entry) => entry.id === item.severity)!
        return (
          <article
            key={item.id}
            className={`rounded-[22px] border border-line/80 border-s-[5px] bg-card p-4 shadow-[0_8px_24px_rgb(15_42_107/0.08)] ${
              item.status === 'resolved'
                ? 'border-s-emerald-500 opacity-80'
                : item.severity === 'critical'
                  ? 'border-s-red-600 bg-gradient-to-b from-hard-soft/50 to-card'
                  : item.severity === 'high' || item.severity === 'medium'
                    ? 'border-s-amber-500'
                    : 'border-s-line'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${severity.color}`}
                  >
                    {severity.label}
                  </span>
                  <span className="rounded-full bg-card px-2.5 py-1 text-xs font-medium text-ink-soft ring-1 ring-line">
                    {statusLabel(item.status)}
                  </span>
                  {lane ? (
                    <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
                      <Wrench className="size-3.5" />
                      {lane.name}
                    </span>
                  ) : null}
                  {item.shiftDate ? (
                    <span className="text-xs text-ink-soft">
                      {item.shiftDate}
                      {item.shiftType
                        ? ` · ${SHIFT_TYPE_LABELS[item.shiftType]}`
                        : ''}
                    </span>
                  ) : null}
                </div>
                <h3 className="text-base font-bold text-ink">{item.title}</h3>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-ink-soft">
                  {item.description}
                </p>
                {item.photoDataUrl ? (
                  <IncidentFaultPhoto src={item.photoDataUrl} />
                ) : null}
                {item.reportedByName ? (
                  <p className="mt-1 text-xs text-ink-soft">
                    דווח מפורטל עובדים על ידי {item.reportedByName}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost !px-2"
                  onClick={() => onEdit(item)}
                  aria-label={`עריכת ${item.title}`}
                >
                  <Pencil className="size-4" />
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn-ghost !px-2 text-hard"
                  onClick={() => {
                    if (window.confirm('למחוק את הדיווח מהיומן?'))
                      onDelete(item.id)
                  }}
                  aria-label={`מחיקת ${item.title}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
            {item.handlingNotes ? (
              <div className="mt-3 rounded-lg border border-line/60 bg-card px-3 py-2.5">
                <p className="mb-1 text-xs font-semibold text-ink">
                  <ShieldAlert className="me-1 inline size-3.5" />
                  טיפול והמשך
                </p>
                <p className="whitespace-pre-wrap text-sm leading-6 text-ink-soft">
                  {item.handlingNotes}
                </p>
              </div>
            ) : null}
            {item.rejectionReason ? (
              <p className="mt-2 text-sm text-hard">
                סיבת דחייה: {item.rejectionReason}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line/60 pt-2.5 text-[11px] text-ink-soft">
              <span>
                נפתח: {item.createdBy} · {formatDate(item.createdAt)}
              </span>
              {item.updatedAt !== item.createdAt ? (
                <span>
                  עודכן: {item.updatedBy} · {formatDate(item.updatedAt)}
                </span>
              ) : null}
            </div>
          </article>
        )
      })}
    </div>
  )
}


function Field({
  label,
  className = '',
  children,
}: {
  label: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={className}>
      <FieldLabel>{label}</FieldLabel>
      {children}
    </div>
  )
}

function IncidentFaultPhoto({
  src,
  compact = false,
}: {
  src: string
  compact?: boolean
}) {
  return (
    <a
      href={src}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2 inline-block"
    >
      <img
        src={src}
        alt="תמונה מצורפת לדיווח תקלה"
        className={
          compact
            ? 'mt-1 max-h-16 max-w-[6rem] rounded-md border border-line/80 object-cover'
            : 'max-h-40 max-w-full rounded-lg border border-line/80 object-cover'
        }
      />
    </a>
  )
}
