import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowRight, Mail, MapPin, Phone, Save } from 'lucide-react'
import {
  fetchRosterWorkerRemote,
  saveRosterWorkerRemote,
  type RosterWorkerFile,
} from '../api'
import { FieldLabel, Ltr, SectionCard } from '../components/ui'
import {
  normalizeRosterDepartment,
  rosterDepartmentLabel,
  type RosterDepartment,
} from '../lib/rosterDepartments'
import { formatIsraeliMobile } from '../lib/workersHelpers'
import { notify } from '../lib/notify'

type FormState = {
  fullName: string
  phone: string
  email: string
  city: string
  address: string
  apartment: string
  managerNotes: string
}

function toForm(worker: RosterWorkerFile): FormState {
  return {
    fullName: worker.fullName || '',
    phone: worker.phone || '',
    email: worker.email || '',
    city: worker.city || '',
    address: worker.address || '',
    apartment: worker.apartment || '',
    managerNotes: worker.managerNotes || '',
  }
}

export function RosterWorkerFilePage() {
  const { workerId = '' } = useParams()
  const [params] = useSearchParams()
  const department = normalizeRosterDepartment(params.get('department'))
  const id = decodeURIComponent(workerId)

  const [worker, setWorker] = useState<RosterWorkerFile | null>(null)
  const [form, setForm] = useState<FormState | null>(null)
  const [catalog, setCatalog] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const reload = async () => {
    if (!id) return
    setLoading(true)
    try {
      const data = await fetchRosterWorkerRemote(id, department)
      setWorker(data.worker)
      setForm(toForm(data.worker))
      setCatalog(data.certificationsCatalog || [])
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת תיק העובד נכשלה')
      setWorker(null)
      setForm(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [id, department])

  const dirty = useMemo(() => {
    if (!worker || !form) return false
    const baseline = toForm(worker)
    return (
      form.fullName !== baseline.fullName ||
      form.phone !== baseline.phone ||
      form.email !== baseline.email ||
      form.city !== baseline.city ||
      form.address !== baseline.address ||
      form.apartment !== baseline.apartment ||
      form.managerNotes !== baseline.managerNotes
    )
  }, [form, worker])

  const save = async () => {
    if (!form || !id) return
    if (!form.fullName.trim()) {
      notify.error('נא למלא שם מלא')
      return
    }
    setBusy(true)
    try {
      const saved = await saveRosterWorkerRemote(id, {
        department: department as RosterDepartment,
        fullName: form.fullName.trim(),
        phone: formatIsraeliMobile(form.phone),
        email: form.email.trim(),
        city: form.city.trim(),
        address: form.address.trim(),
        apartment: form.apartment.trim(),
        managerNotes: form.managerNotes.trim(),
      })
      setWorker(saved.worker)
      setForm(toForm(saved.worker))
      setCatalog(saved.certificationsCatalog || [])
      notify.success('תיק העובד נשמר')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'שמירה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <SectionCard title="תיק עובד">
        <p className="text-sm text-ink-soft">טוען…</p>
      </SectionCard>
    )
  }

  if (!worker || !form) {
    return (
      <SectionCard title="תיק עובד" subtitle="העובד לא נמצא במחלקה שנבחרה">
        <Link to="/workers" className="ui-btn ui-btn-primary">
          חזרה לרשימה
        </Link>
      </SectionCard>
    )
  }

  return (
    <div className="space-y-4">
      <Link
        to="/workers"
        className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-brand hover:text-brand-deep"
      >
        <ArrowRight className="size-4" aria-hidden />
        חזרה לרשימת העובדים
      </Link>

      <SectionCard
        title={worker.fullName}
        subtitle={`${rosterDepartmentLabel(department)} · תיק עובד לסידור`}
        actions={
          <button
            type="button"
            className="ui-btn ui-btn-primary gap-1.5"
            disabled={busy || !dirty}
            onClick={() => void save()}
          >
            <Save className="size-4" aria-hidden />
            שמירה
          </button>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="rw-name">שם מלא</FieldLabel>
            <input
              id="rw-name"
              className="ui-field"
              value={form.fullName}
              onChange={(e) =>
                setForm((prev) =>
                  prev ? { ...prev, fullName: e.target.value } : prev,
                )
              }
            />
          </div>
          <div>
            <FieldLabel htmlFor="rw-phone">טלפון</FieldLabel>
            <bdi dir="ltr" className="block">
              <input
                id="rw-phone"
                className="ui-field w-full text-start"
                value={form.phone}
                onChange={(e) =>
                  setForm((prev) =>
                    prev ? { ...prev, phone: e.target.value } : prev,
                  )
                }
                inputMode="tel"
              />
            </bdi>
          </div>
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="rw-email">מייל</FieldLabel>
            <bdi dir="ltr" className="block">
              <input
                id="rw-email"
                type="email"
                className="ui-field w-full text-start"
                value={form.email}
                onChange={(e) =>
                  setForm((prev) =>
                    prev ? { ...prev, email: e.target.value } : prev,
                  )
                }
              />
            </bdi>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="כתובת ומגורים"
        subtitle="לשימוש לוגיסטי בסידור (עיר, רחוב, דירה)"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor="rw-city">עיר</FieldLabel>
            <input
              id="rw-city"
              className="ui-field"
              value={form.city}
              onChange={(e) =>
                setForm((prev) =>
                  prev ? { ...prev, city: e.target.value } : prev,
                )
              }
              placeholder="למשל אשדוד"
            />
          </div>
          <div>
            <FieldLabel htmlFor="rw-apt">דירה / כניסה / קומה</FieldLabel>
            <input
              id="rw-apt"
              className="ui-field"
              value={form.apartment}
              onChange={(e) =>
                setForm((prev) =>
                  prev ? { ...prev, apartment: e.target.value } : prev,
                )
              }
              placeholder="אופציונלי"
            />
          </div>
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="rw-address">כתובת (רחוב ומספר)</FieldLabel>
            <input
              id="rw-address"
              className="ui-field"
              value={form.address}
              onChange={(e) =>
                setForm((prev) =>
                  prev ? { ...prev, address: e.target.value } : prev,
                )
              }
              placeholder="רחוב ומספר בית"
            />
          </div>
        </div>
        {(form.city || form.address) && (
          <p className="mt-3 inline-flex items-start gap-1.5 text-[13px] text-ink-soft">
            <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {[form.address, form.apartment, form.city]
              .filter(Boolean)
              .join(', ')}
          </p>
        )}
      </SectionCard>

      <SectionCard title="הערות למנהלים">
        <textarea
          className="ui-field min-h-24 w-full resize-y"
          maxLength={2000}
          value={form.managerNotes}
          onChange={(e) =>
            setForm((prev) =>
              prev ? { ...prev, managerNotes: e.target.value } : prev,
            )
          }
          placeholder="הערות מקצועיות / לוגיסטיקה / העדפות"
        />
      </SectionCard>

      <SectionCard title="פרטים נוספים" subtitle="לקריאה בלבד מכאן">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-soft">מחלקה</dt>
            <dd className="font-semibold text-ink">
              {rosterDepartmentLabel(department)}
            </dd>
          </div>
          <div>
            <dt className="text-ink-soft">סטטוס</dt>
            <dd className="font-semibold text-ink">
              {worker.status === 'inactive'
                ? 'לא פעיל'
                : worker.status === 'archived'
                  ? 'ארכיון'
                  : 'פעיל'}
            </dd>
          </div>
          <div>
            <dt className="text-ink-soft">טלפון (שמור)</dt>
            <dd>
              {worker.phone ? (
                <a
                  href={`tel:${formatIsraeliMobile(worker.phone).replace(/\D/g, '')}`}
                  className="inline-flex items-center gap-1.5 font-semibold text-brand"
                >
                  <Phone className="size-3.5" aria-hidden />
                  <Ltr>{formatIsraeliMobile(worker.phone)}</Ltr>
                </a>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div>
            <dt className="text-ink-soft">מייל (שמור)</dt>
            <dd>
              {worker.email ? (
                <a
                  href={`mailto:${worker.email}`}
                  className="inline-flex items-center gap-1.5 font-semibold text-brand"
                >
                  <Mail className="size-3.5" aria-hidden />
                  <span dir="ltr">{worker.email}</span>
                </a>
              ) : (
                '—'
              )}
            </dd>
          </div>
        </dl>
        <div className="mt-4">
          <p className="mb-2 text-sm font-semibold text-ink">הסמכות</p>
          {worker.certifications.length === 0 ? (
            <p className="text-sm text-ink-soft">אין הסמכות רשומות</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {worker.certifications.map((cert) => (
                <span
                  key={cert}
                  className="rounded-md border border-line/60 bg-surface px-2 py-1 text-[12px] text-ink"
                >
                  {cert}
                </span>
              ))}
            </div>
          )}
          {catalog.length > 0 ? (
            <p className="mt-2 text-[11px] text-ink-soft">
              קטלוג המחלקה: {catalog.join(' · ')}
            </p>
          ) : null}
        </div>
        <p className="mt-4 text-[12px] text-ink-soft">
          הרשאות כניסה / תפקיד מנהל מנוהלים במסך העובדים של המחלקה עצמה.
        </p>
      </SectionCard>
    </div>
  )
}
