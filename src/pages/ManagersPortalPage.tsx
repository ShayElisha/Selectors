import { useEffect, useState } from 'react'
import { ShieldCheck, UserPlus } from 'lucide-react'
import {
  createOrgManagerRemote,
  disableOrgManagerRemote,
  fetchOrgManagersRemote,
  updateOrgManagerModulesRemote,
  type OrgManagerAccount,
} from '../api'
import { EmptyState, FieldLabel, SectionCard } from '../components/ui'
import { notify } from '../lib/notify'

const MODULE_ITEMS: Array<{
  key: keyof OrgManagerAccount['modules']
  label: string
}> = [
  { key: 'selectors', label: 'סלקטורים' },
  { key: 'inspectors', label: 'בודקים' },
  { key: 'security', label: 'מאבטחים' },
  { key: 'rostering', label: 'סידור עבודה' },
]

export function ManagersPortalPage() {
  const [orgModules, setOrgModules] = useState<OrgManagerAccount['modules']>({
    selectors: true,
    inspectors: false,
    security: false,
    rostering: false,
  })
  const [items, setItems] = useState<OrgManagerAccount[]>([])
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [newMods, setNewMods] = useState<OrgManagerAccount['modules']>({
    selectors: true,
    inspectors: false,
    security: false,
    rostering: true,
  })
  const [busy, setBusy] = useState(false)

  const reload = async () => {
    try {
      const res = await fetchOrgManagersRemote()
      setOrgModules(res.orgModules)
      setItems(res.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת מנהלים נכשלה')
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const create = async () => {
    if (!fullName.trim() || !phone.trim() || !email.trim()) {
      notify.error('נא למלא שם מלא, טלפון ומייל')
      return
    }
    setBusy(true)
    try {
      const res = await createOrgManagerRemote({
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        modules: newMods,
      })
      setItems(res.items)
      setFullName('')
      setPhone('')
      setEmail('')
      notify.success('המנהל נוסף ונשלח אליו מייל עם סיסמה זמנית')
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'יצירת מנהל נכשלה')
    } finally {
      setBusy(false)
    }
  }

  const toggleModule = async (
    mgr: OrgManagerAccount,
    key: keyof OrgManagerAccount['modules'],
  ) => {
    if (mgr.isOrgManager) return
    setBusy(true)
    try {
      const next = { ...mgr.modules, [key]: !mgr.modules[key] }
      const res = await updateOrgManagerModulesRemote(mgr.id, next)
      setItems(res.items)
      notify.success(`הרשאות ${mgr.fullName} עודכנו`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'עדכון הרשאות נכשל')
    } finally {
      setBusy(false)
    }
  }

  const disable = async (mgr: OrgManagerAccount) => {
    setBusy(true)
    try {
      const res = await disableOrgManagerRemote(mgr.id)
      setItems(res.items)
      notify.success(`המנהל ${mgr.fullName} הושבת`)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'השבתה נכשלה')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionCard
        title="הוספת מנהל (ללא כרטיס עובד)"
        subtitle="מודול למנהלים שאינם עובדים — מנהל הארגון בוחר לאילו מודולים תהיה להם גישה"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <FieldLabel htmlFor="m-name">שם מלא</FieldLabel>
            <input
              id="m-name"
              className="ui-field"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="m-phone">טלפון</FieldLabel>
            <input
              id="m-phone"
              className="ui-field"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="m-email">מייל</FieldLabel>
            <input
              id="m-email"
              type="email"
              className="ui-field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4">
          <span className="text-xs font-semibold text-ink-soft">גישה למודולים:</span>
          {MODULE_ITEMS.filter((m) => orgModules[m.key]).map((m) => (
            <label key={m.key} className="flex items-center gap-1.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={newMods[m.key]}
                onChange={(e) =>
                  setNewMods((prev) => ({ ...prev, [m.key]: e.target.checked }))
                }
              />
              <span>{m.label}</span>
            </label>
          ))}
        </div>

        <button
          type="button"
          className="ui-btn ui-btn-primary mt-4"
          disabled={busy}
          onClick={() => void create()}
        >
          <UserPlus className="size-4" aria-hidden />
          הוספת מנהל
        </button>
      </SectionCard>

      <SectionCard
        title={`מנהלי הארגון (${items.length})`}
        subtitle="סמנו או בטלו מודולים לכל מנהל — השינוי נכנס לתוקף מיד"
      >
        {items.length === 0 ? (
          <EmptyState title="אין מנהלים" text="הוסיפו מנהל ראשון למעלה." />
        ) : (
          <div className="divide-y divide-line/60">
            {items.map((mgr) => (
              <div
                key={mgr.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <div className="flex items-center gap-2 font-medium text-ink">
                    <ShieldCheck className="size-4 text-brand" aria-hidden />
                    <span>{mgr.fullName}</span>
                    {mgr.isOrgManager ? (
                      <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[11px] text-brand">
                        מנהל ארגון
                      </span>
                    ) : mgr.managerOnly ? (
                      <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-soft">
                        מנהל בלבד
                      </span>
                    ) : null}
                    {mgr.status === 'disabled' ? (
                      <span className="rounded-full bg-hard/15 px-2 py-0.5 text-[11px] text-hard">
                        מושבת
                      </span>
                    ) : null}
                  </div>
                  <div className="text-xs text-ink-soft">
                    {mgr.phone} {mgr.email ? `· ${mgr.email}` : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {MODULE_ITEMS.filter((m) => orgModules[m.key]).map((m) => (
                    <label
                      key={m.key}
                      className="flex items-center gap-1.5 text-xs text-ink"
                    >
                      <input
                        type="checkbox"
                        disabled={busy || mgr.isOrgManager || mgr.status === 'disabled'}
                        checked={mgr.modules[m.key]}
                        onChange={() => void toggleModule(mgr, m.key)}
                      />
                      <span>{m.label}</span>
                    </label>
                  ))}
                  {!mgr.isOrgManager && mgr.status !== 'disabled' ? (
                    <button
                      type="button"
                      className="ui-btn ui-btn-ghost text-xs text-hard"
                      disabled={busy}
                      onClick={() => void disable(mgr)}
                    >
                      השבתה
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
