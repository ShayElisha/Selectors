import { useEffect, useState } from 'react'
import { Lock, ShieldCheck, UserPlus, UserX } from 'lucide-react'
import {
  createOrgManagerRemote,
  disableOrgManagerRemote,
  fetchOrgManagersRemote,
  updateOrgManagerModulesRemote,
  type OrgManagerAccount,
} from '../api'
import {
  AvatarInitials,
  Badge,
  CompactEmpty,
  ConfirmActionButton,
  ModalDialog,
  PageHeader,
  SkeletonList,
  ToggleChip,
} from '../components/DesignSystem'
import { FieldLabel, Ltr, SectionCard } from '../components/ui'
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
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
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
    setLoading(true)
    try {
      const res = await fetchOrgManagersRemote()
      setOrgModules(res.orgModules)
      setItems(res.items)
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'טעינת מנהלים נכשלה')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
  }, [])

  const enabledModules = MODULE_ITEMS.filter((m) => orgModules[m.key])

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
      setCreateOpen(false)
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
    <div className="space-y-6">
      <PageHeader
        title="ניהול מנהלים"
        description="הוספת מנהלים ללא כרטיס עובד וניהול הרשאות גישה למודולי הארגון"
        badge={<Badge tone="brand">{items.length} מנהלים</Badge>}
        actions={
          <button
            type="button"
            className="ui-btn ui-btn-primary gap-1.5"
            onClick={() => setCreateOpen(true)}
          >
            <UserPlus className="size-4" aria-hidden />
            הוספת מנהל
          </button>
        }
      />

      <SectionCard
        title="מנהלי הארגון"
        subtitle="לחיצה על כל מודול מפעילה או מכבה את הגישה מיד"
      >
        {loading ? (
          <SkeletonList rows={4} />
        ) : items.length === 0 ? (
          <CompactEmpty
            icon={ShieldCheck}
            title="אין מנהלים רשומים"
            hint="הוסיפו מנהל ראשון והגדירו לו גישה למודולים הרלוונטיים."
            action={
              <button
                type="button"
                className="ui-btn ui-btn-sm ui-btn-primary gap-1.5"
                onClick={() => setCreateOpen(true)}
              >
                <UserPlus className="size-3.5" aria-hidden />
                הוספת מנהל
              </button>
            }
          />
        ) : (
          <div className="-mx-4 overflow-x-auto sm:-mx-6">
            <table className="ui-table w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className="ps-4 sm:ps-6">מנהל</th>
                  <th>גישה למודולים</th>
                  <th className="pe-4 text-end sm:pe-6">פעולות</th>
                </tr>
              </thead>
              <tbody>
                {items.map((mgr) => {
                  const isLocked = mgr.isOrgManager
                  const isDisabled = mgr.status === 'disabled'
                  return (
                    <tr
                      key={mgr.id}
                      className={isDisabled ? 'opacity-65' : undefined}
                    >
                      <td className="ps-4 sm:ps-6">
                        <div className="flex items-center gap-3">
                          <AvatarInitials name={mgr.fullName} size="md" />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-ink">
                                {mgr.fullName}
                              </span>
                              {isLocked ? (
                                <Badge
                                  tone="brand"
                                  icon={Lock}
                                  title="למנהל ארגון יש גישה מלאה לכל המודולים ולא ניתן להשביתו מכאן"
                                >
                                  מנהל ארגון
                                </Badge>
                              ) : mgr.managerOnly ? (
                                <Badge tone="neutral">מנהל בלבד</Badge>
                              ) : null}
                              {isDisabled ? <Badge tone="hard">מושבת</Badge> : null}
                            </div>
                            <p className="mt-0.5 text-xs text-ink-soft">
                              <Ltr>{mgr.phone}</Ltr>
                              {mgr.email ? ` · ${mgr.email}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {enabledModules.map((m) => (
                            <ToggleChip
                              key={m.key}
                              size="sm"
                              label={m.label}
                              checked={mgr.modules[m.key]}
                              disabled={busy || isLocked || isDisabled}
                              onChange={() => void toggleModule(mgr, m.key)}
                            />
                          ))}
                        </div>
                      </td>

                      <td className="pe-4 text-end sm:pe-6">
                        {isLocked ? (
                          <span
                            className="inline-flex items-center gap-1 text-xs font-medium text-ink-soft"
                            title="מנהל ארגון נעול לעריכת הרשאות והשבתה"
                          >
                            <Lock className="size-3.5" aria-hidden />
                            נעול
                          </span>
                        ) : !isDisabled ? (
                          <ConfirmActionButton
                            label="השבתה"
                            confirmLabel="אישור השבתה"
                            icon={UserX}
                            disabled={busy}
                            onConfirm={() => disable(mgr)}
                          />
                        ) : (
                          <span className="text-xs text-ink-soft">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <ModalDialog
        open={createOpen}
        onClose={() => !busy && setCreateOpen(false)}
        title="הוספת מנהל חדש"
        description="מנהל ללא כרטיס עובד — תישלח אליו סיסמה זמנית במייל."
        footer={
          <>
            <button
              type="button"
              className="ui-btn ui-btn-ghost"
              disabled={busy}
              onClick={() => setCreateOpen(false)}
            >
              ביטול
            </button>
            <button
              type="button"
              className="ui-btn ui-btn-primary gap-1.5"
              disabled={busy}
              onClick={() => void create()}
            >
              <UserPlus className="size-4" aria-hidden />
              {busy ? 'מוסיף…' : 'הוספת מנהל'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <FieldLabel htmlFor="m-name">שם מלא</FieldLabel>
            <input
              id="m-name"
              className="ui-field"
              placeholder="למשל ישראל ישראלי"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <FieldLabel htmlFor="m-phone">טלפון</FieldLabel>
              <input
                id="m-phone"
                className="ui-field"
                placeholder="050-0000000"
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
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-2">
            <span className="block text-[13px] font-medium text-ink">
              גישה למודולים
            </span>
            <div className="flex flex-wrap gap-2">
              {enabledModules.map((m) => (
                <ToggleChip
                  key={m.key}
                  label={m.label}
                  checked={newMods[m.key]}
                  onChange={(next) =>
                    setNewMods((prev) => ({ ...prev, [m.key]: next }))
                  }
                />
              ))}
            </div>
          </div>
        </div>
      </ModalDialog>
    </div>
  )
}
