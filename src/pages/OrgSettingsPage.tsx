import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { notify } from '../lib/notify'
import { Ltr } from '../components/ui'
import type { AssignmentMode, AssignmentModes } from '../lib/assignmentMode'
import type { OrgPortalContact } from '../api'
import { formatIsraeliMobile, isValidIsraeliMobile } from '../lib/workersHelpers'
import {
  formatSwapEditorRows,
  parseSwapClocksForModel,
  previewRoundLabels,
  suggestSwapsFromDuration,
  type SelectorRoundHoursSettings,
} from '../lib/selectorRoundHours'
import {
  formatMinutes,
  formatShiftModelWindow,
  resolveShiftModels,
  shiftModelAbsoluteEnd,
} from '../lib/shiftModels'

function newContactDraft(): OrgPortalContact {
  return {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    role: '',
    phone: '',
  }
}

const SECTIONS: { id: keyof AssignmentModes; title: string; people: string }[] = [
  { id: 'selectors', title: 'חלקת הסלקטורים', people: 'הסלקטורים' },
  { id: 'inspectors', title: 'חלקת הבודקים', people: 'הבודקים' },
  { id: 'security', title: 'חלקת המאבטחים', people: 'המאבטחים' },
  // Rostering uses its own schedule engine — not lane assignment modes.
]

const CHOICES: { id: AssignmentMode; title: string; text: string }[] = [
  {
    id: 'rounds',
    title: 'שיבוצים בסבבים',
    text: 'המשמרת מתחלקת לסבבים, ובכל סבב האנשים משובצים מחדש לנתיבים.',
  },
  {
    id: 'single',
    title: 'שיבוץ אחד לכל המשמרת',
    text: 'כל אדם משובץ לנתיב אחד, ונשאר בו עד סוף המשמרת.',
  },
]

const ROUND_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 60, label: 'שעה' },
  { minutes: 90, label: 'שעה וחצי' },
  { minutes: 120, label: 'שעתיים' },
  { minutes: 180, label: 'שלוש שעות' },
]

const JUMP_SECTIONS = [
  { id: 'org-profile', label: 'פרטי ארגון' },
  { id: 'portal-contacts', label: 'אנשי קשר' },
  { id: 'assignment-settings', label: 'הגדרות שיבוץ' },
] as const

const CARD_CLASS =
  'rounded-[22px] border border-line/80 bg-card p-4 shadow-[0_8px_24px_rgb(15_42_107/0.08)] sm:p-5'

const SAVE_BTN_CLASS =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-l from-brand-button to-[#0f766e] px-5 text-sm font-extrabold text-white shadow-[0_10px_24px_rgb(11_42_107/0.3)] transition hover:brightness-105 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'

const SECONDARY_BTN_CLASS =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-2xl bg-surface px-4 text-sm font-bold text-brand-deep ring-1 ring-line transition hover:ring-brand/30 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'

async function readLogoFile(file: File): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp']
  if (!allowed.includes(file.type)) {
    throw new Error('הלוגו צריך להיות PNG, JPG או WEBP')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('לא ניתן לקרוא את התמונה'))
      el.src = url
    })
    const size = 256
    const scale = Math.min(1, size / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('לא ניתן לעבד את התמונה')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/jpeg', 0.85)
    if (data.length > 180_000) throw new Error('התמונה גדולה מדי. בחרו לוגו קטן יותר')
    return data
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function OrgSettingsPage() {
  const {
    user,
    data,
    assignmentModes,
    roundMinutes,
    staggerRounds,
    selectorRoundHours,
    saveAssignmentModes,
    saveRoundMinutes,
    saveStaggerRounds,
    saveSelectorRoundHours,
    orgProfile,
    saveOrgProfile,
  } = useApp()
  const selectorModels = useMemo(
    () => resolveShiftModels(data.shiftModels, 'selectors'),
    [data.shiftModels],
  )
  const [hoursDraft, setHoursDraft] = useState<SelectorRoundHoursSettings>(
    selectorRoundHours,
  )
  const [hoursSaving, setHoursSaving] = useState(false)
  const [newSwapByShift, setNewSwapByShift] = useState<Record<string, string>>(
    {},
  )
  const [orgName, setOrgName] = useState(orgProfile.name || user?.orgName || '')
  const [logo, setLogo] = useState(orgProfile.logo)
  const [portalContacts, setPortalContacts] = useState<OrgPortalContact[]>(
    orgProfile.portalContacts || [],
  )
  const [contactsSaving, setContactsSaving] = useState(false)
  const [profileSaving, setProfileSaving] = useState(false)
  const [draft, setDraft] = useState<AssignmentModes>(assignmentModes)
  const [activeJump, setActiveJump] = useState<string>(JUMP_SECTIONS[0].id)
  const [saving, setSaving] = useState(false)
  const savedModes = useRef(assignmentModes)

  useEffect(() => {
    setOrgName(orgProfile.name || user?.orgName || '')
    setLogo(orgProfile.logo)
    setPortalContacts(orgProfile.portalContacts || [])
  }, [orgProfile, user?.orgName])

  useEffect(() => {
    setHoursDraft(selectorRoundHours)
  }, [selectorRoundHours])

  useEffect(() => {
    setDraft((current) => {
      const untouched =
        current.selectors === savedModes.current.selectors &&
        current.inspectors === savedModes.current.inspectors &&
        current.security === savedModes.current.security &&
        current.rostering === savedModes.current.rostering
      savedModes.current = assignmentModes
      return untouched ? assignmentModes : current
    })
  }, [assignmentModes])

  if (!user?.isOrgManager) return <Navigate to="/" replace />

  const visible = SECTIONS.filter((section) => user.modules[section.id])
  const dirty =
    draft.selectors !== assignmentModes.selectors ||
    draft.inspectors !== assignmentModes.inspectors ||
    draft.security !== assignmentModes.security ||
    draft.rostering !== assignmentModes.rostering

  const save = async () => {
    setSaving(true)
    try {
      await saveAssignmentModes(draft)
      notify.success('הגדרות השיבוץ נשמרו')
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'שמירת ההגדרות נכשלה')
    } finally {
      setSaving(false)
    }
  }

  const saveProfile = async () => {
    setProfileSaving(true)
    try {
      await saveOrgProfile({
        name: orgName.trim(),
        logo,
        portalContacts: orgProfile.portalContacts || [],
      })
      notify.success('פרטי הארגון נשמרו')
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'שמירת פרטי הארגון נכשלה')
    } finally {
      setProfileSaving(false)
    }
  }

  const savePortalContacts = async () => {
    const cleaned = portalContacts
      .map((c) => ({
        ...c,
        name: c.name.trim(),
        role: c.role.trim(),
        phone: formatIsraeliMobile(c.phone),
      }))
      .filter((c) => c.name || c.phone || c.role)
    for (const c of cleaned) {
      if (c.name.length < 2) {
        notify.error('לכל איש קשר נדרש שם מלא')
        return
      }
      if (!isValidIsraeliMobile(c.phone)) {
        notify.error(`מספר טלפון לא תקין עבור ${c.name}`)
        return
      }
    }
    setContactsSaving(true)
    try {
      await saveOrgProfile({
        name: orgProfile.name || orgName.trim() || user?.orgName || 'ארגון',
        logo: orgProfile.logo || logo,
        portalContacts: cleaned,
      })
      notify.success('אנשי הקשר נשמרו — יופיעו בפורטל העובדים')
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'שמירת אנשי הקשר נכשלה')
    } finally {
      setContactsSaving(false)
    }
  }

  const jumpTo = (id: string) => {
    setActiveJump(id)
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-l from-[#050d24] via-[#0b2a6b] to-[#0f766e] p-4 text-white shadow-[0_20px_40px_rgb(11_42_107/0.35)] sm:p-5">
        <div aria-hidden className="pointer-events-none absolute -left-14 -top-20 size-52 rounded-full bg-sky-400/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 right-14 size-52 rounded-full bg-teal-300/25 blur-3xl" />
        <div className="relative">
          <p className="text-[12px] font-semibold text-white/85">
            {orgProfile.name || user.orgName || 'הארגון'} · מנהל ארגון
          </p>
          <h2 className="mt-0.5 font-display text-[27px] font-extrabold leading-tight tracking-tight">
            הגדרות
          </h2>
          <p className="mt-0.5 max-w-xl text-[13px] leading-relaxed text-white/90">
            פרטי הארגון, אנשי קשר לפורטל העובדים, והגדרות שיבוץ לכל חלקה.
          </p>
        </div>
      </div>

      <nav aria-label="חלקי ההגדרות" className="flex gap-2 overflow-x-auto pb-1">
        {JUMP_SECTIONS.map((jump) => (
          <button
            key={jump.id}
            type="button"
            aria-current={activeJump === jump.id ? 'true' : undefined}
            onClick={() => jumpTo(jump.id)}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              activeJump === jump.id
                ? 'bg-gradient-to-l from-brand-button to-[#0f766e] text-white shadow-[0_10px_24px_rgb(11_42_107/0.3)]'
                : 'bg-card text-ink-soft shadow-sm ring-1 ring-line hover:text-ink'
            }`}
          >
            {jump.label}
          </button>
        ))}
      </nav>

      <section id="org-profile" className={`${CARD_CLASS} scroll-mt-40 sm:scroll-mt-36`}>
        <h3 className="font-display text-[17px] font-extrabold text-ink">פרטי הארגון</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
          השם והלוגו מופיעים ליד תיאור הארגון בכותרת. סימן שיבוצון נשאר במקומו.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-[20px] border border-line/80 bg-surface">
            {logo ? (
              <img src={logo} alt="" className="size-full object-contain" />
            ) : (
              <span className="px-2 text-center text-[12px] text-ink-soft">אין לוגו</span>
            )}
          </div>
          <label className="block min-w-56 flex-1 text-sm font-semibold text-ink">
            שם הארגון
            <input
              className="ui-field mt-1"
              value={orgName}
              maxLength={80}
              onChange={(e) => setOrgName(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={SAVE_BTN_CLASS}
            disabled={profileSaving || orgName.trim().length < 2}
            onClick={() => void saveProfile()}
          >
            {profileSaving ? 'שומר…' : 'שמירת פרטי הארגון'}
          </button>
          <label className={`${SECONDARY_BTN_CLASS} cursor-pointer`}>
            בחירת לוגו
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                void readLogoFile(file)
                  .then(setLogo)
                  .catch((err) =>
                    notify.error(
                      err instanceof Error ? err.message : 'העלאת הלוגו נכשלה',
                    ),
                  )
              }}
            />
          </label>
          {logo ? (
            <button
              type="button"
              className="inline-flex min-h-11 items-center justify-center rounded-2xl border border-hard/30 bg-card px-4 text-sm font-bold text-hard transition hover:bg-hard-soft/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hard"
              onClick={() => setLogo('')}
            >
              הסרת לוגו
            </button>
          ) : null}
        </div>
      </section>

      <section id="portal-contacts" className={`${CARD_CLASS} scroll-mt-40 sm:scroll-mt-36`}>
        <h3 className="font-display text-[17px] font-extrabold text-ink">
          אנשי קשר לפורטלי העובדים
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
          מספרים אלה מופיעים בפורטל של כל מחלקה (סלקטורים, בודקים ומאבטחים) יחד עם
          עובדי אותה מחלקה — עם כפתור חיוג ו־WhatsApp.
        </p>
        {portalContacts.length === 0 ? (
          <p className="mt-4 rounded-[18px] border border-dashed border-line bg-surface/50 px-4 py-5 text-center text-sm text-ink-soft">
            אין אנשי קשר עדיין. הוסיפו איש קשר כדי שיופיע בפורטל העובדים.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {portalContacts.map((contact, index) => (
              <li
                key={contact.id}
                className="grid gap-2 rounded-[18px] border border-line/70 bg-surface/50 p-3.5 sm:grid-cols-[1fr_1fr_1fr_auto] sm:p-4"
              >
                <label className="block text-[13px] font-semibold text-ink">
                  שם
                  <input
                    className="ui-field mt-1"
                    value={contact.name}
                    maxLength={60}
                    placeholder="לדוגמה: מוקד ביטחון"
                    onChange={(e) =>
                      setPortalContacts((rows) =>
                        rows.map((row, i) =>
                          i === index ? { ...row, name: e.target.value } : row,
                        ),
                      )
                    }
                  />
                </label>
                <label className="block text-[13px] font-semibold text-ink">
                  תפקיד / תיאור
                  <input
                    className="ui-field mt-1"
                    value={contact.role}
                    maxLength={40}
                    placeholder="אופציונלי"
                    onChange={(e) =>
                      setPortalContacts((rows) =>
                        rows.map((row, i) =>
                          i === index ? { ...row, role: e.target.value } : row,
                        ),
                      )
                    }
                  />
                </label>
                <label className="block text-[13px] font-semibold text-ink">
                  טלפון
                  <bdi dir="ltr" className="mt-1 block">
                    <input
                      className="ui-field w-full text-start"
                      value={contact.phone}
                      inputMode="tel"
                      placeholder="050-123-4567"
                      onChange={(e) =>
                        setPortalContacts((rows) =>
                          rows.map((row, i) =>
                            i === index ? { ...row, phone: e.target.value } : row,
                          ),
                        )
                      }
                    />
                  </bdi>
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    className="inline-flex size-11 items-center justify-center rounded-2xl text-hard transition hover:bg-hard-soft/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hard"
                    aria-label={`מחיקת ${contact.name || 'איש קשר'}`}
                    onClick={() =>
                      setPortalContacts((rows) => rows.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={SECONDARY_BTN_CLASS}
            disabled={portalContacts.length >= 20}
            onClick={() => setPortalContacts((rows) => [...rows, newContactDraft()])}
          >
            <Plus className="size-4" aria-hidden />
            הוספת איש קשר
          </button>
          <button
            type="button"
            className={SAVE_BTN_CLASS}
            disabled={contactsSaving}
            onClick={() => void savePortalContacts()}
          >
            {contactsSaving ? 'שומר…' : 'שמירת אנשי קשר'}
          </button>
        </div>
      </section>

      <section id="assignment-settings" className={`${CARD_CLASS} scroll-mt-40 sm:scroll-mt-36`}>
        <h3 className="font-display text-[17px] font-extrabold text-ink">הגדרות שיבוץ</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
          לכל חלקה אפשר לבחור אם האנשים מתחלפים בסבבים או נשארים בנתיב אחד לכל
          המשמרת. ההגדרה חלה על משמרות חדשות. שיבוצים שכבר נשמרו נשארים כמו שהיו.
        </p>
        {visible.length === 0 ? (
          <p className="mt-4 text-sm text-ink-soft">אין חלקות פתוחות בארגון.</p>
        ) : (
          <div className={`mt-5 grid items-start gap-7 ${visible.length > 1 ? 'xl:grid-cols-2' : ''}`}>
            {visible.map((section) => (
              <fieldset key={section.id} className="min-w-0">
                <legend className="font-display text-base font-extrabold text-ink">
                  {section.title}
                </legend>
                <p className="mt-1 text-[13px] text-ink-soft">
                  איך לשבץ את {section.people} במשמרת.
                </p>
                <div className="mt-3 grid gap-2.5">
                  {CHOICES.map((choice) => {
                    const selected = draft[section.id] === choice.id
                    return (
                      <div
                        key={choice.id}
                        className={`rounded-[18px] border p-4 transition ${
                          selected
                            ? 'border-brand/50 bg-brand-soft/60 shadow-[0_8px_24px_rgb(15_42_107/0.08)]'
                            : 'border-line/80 bg-surface/40 hover:border-brand/25'
                        }`}
                      >
                        <label className="flex cursor-pointer gap-3">
                          <input
                            type="radio"
                            className="mt-1 size-4 shrink-0 accent-[var(--color-brand)]"
                            name={`assignment-${section.id}`}
                            checked={selected}
                            onChange={() =>
                              setDraft((current) => ({
                                ...current,
                                [section.id]: choice.id,
                              }))
                            }
                          />
                          <span>
                            <span className="block text-sm font-bold text-ink">
                              {choice.title}
                            </span>
                            <span className="mt-1 block text-[13px] leading-relaxed text-ink-soft">
                              {choice.text}
                            </span>
                          </span>
                        </label>
                        {choice.id === 'rounds' && selected ? (
                          <div className="mt-4 border-t border-brand/15 pt-4">
                            <p className="text-[13px] font-semibold text-ink">אורך סבב</p>
                            <div
                              className="mt-2 flex flex-wrap gap-2"
                              role="group"
                              aria-label={`אורך סבב ל${section.people}`}
                            >
                              {ROUND_OPTIONS.map((option) => {
                                const active = roundMinutes[section.id] === option.minutes
                                return (
                                  <button
                                    key={option.minutes}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() =>
                                      void saveRoundMinutes({
                                        ...roundMinutes,
                                        [section.id]: option.minutes,
                                      })
                                    }
                                    className={`min-h-10 rounded-full px-4 text-[13px] font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                                      active
                                        ? 'bg-gradient-to-l from-brand-button to-[#0f766e] text-white shadow-[0_8px_20px_rgb(11_42_107/0.3)]'
                                        : 'bg-card text-ink-soft ring-1 ring-line hover:text-ink'
                                    }`}
                                  >
                                    {option.label}
                                  </button>
                                )
                              })}
                            </div>
                            {(section.id === 'selectors' || section.id === 'security') ? (
                              <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-2xl border border-line/70 bg-card p-3.5 text-[13px] text-ink">
                                <input
                                  type="checkbox"
                                  className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]"
                                  checked={staggerRounds[section.id]}
                                  onChange={(e) =>
                                    void saveStaggerRounds({
                                      ...staggerRounds,
                                      [section.id]: e.target.checked,
                                    }).catch((err: unknown) =>
                                      notify.error(
                                        err instanceof Error
                                          ? err.message
                                          : 'שמירת הסבבים המדורגים נכשלה',
                                      ),
                                    )
                                  }
                                />
                                <span>
                                  <span className="font-bold">סבבים מדורגים</span>
                                  <span className="mt-0.5 block leading-relaxed text-ink-soft">
                                    חלק מ{section.people} מתחלפים בשעה עגולה וחלק בחצי
                                    שעה, כדי שהשער לא יישאר ריק באמצע ההחלפה. חל על
                                    משמרות חדשות.
                                  </span>
                                </span>
                              </label>
                            ) : null}
                            {section.id === 'selectors' ? (
                              <div className="mt-3 rounded-2xl border border-line/70 bg-card p-3.5 sm:p-4">
                                <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-ink">
                                  <input
                                    type="checkbox"
                                    className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]"
                                    checked={hoursDraft.enabled}
                                    onChange={(e) => {
                                      const enabled = e.target.checked
                                      if (!enabled) {
                                        const next = { ...hoursDraft, enabled: false }
                                        setHoursDraft(next)
                                        setHoursSaving(true)
                                        void saveSelectorRoundHours(next)
                                          .then(() =>
                                            notify.success(
                                              'הוחזר אורך סבב אחיד לסלקטורים',
                                            ),
                                          )
                                          .catch((err: unknown) =>
                                            notify.error(
                                              err instanceof Error
                                                ? err.message
                                                : 'שמירת שעות הסבבים נכשלה',
                                            ),
                                          )
                                          .finally(() => setHoursSaving(false))
                                        return
                                      }
                                      setHoursDraft((current) => {
                                        const byShift = { ...current.byShift }
                                        for (const model of selectorModels) {
                                          if ((byShift[model.id] ?? []).length > 0) continue
                                          byShift[model.id] = suggestSwapsFromDuration(
                                            model.startMinutes,
                                            shiftModelAbsoluteEnd(model),
                                            roundMinutes.selectors,
                                          )
                                        }
                                        return { enabled: true, byShift }
                                      })
                                    }}
                                  />
                                  <span>
                                    <span className="font-bold">
                                      החלפת סבבים לפי שעות מדויקות
                                    </span>
                                    <span className="mt-0.5 block leading-relaxed text-ink-soft">
                                      לכל משמרת מגדירים את שעות ההחלפה במקום אורך סבב
                                      אחיד. תחילת וסיום המשמרת נלקחים מהגדרות המשמרות.
                                      חל על משמרות חדשות ועל שיבוץ מחדש.
                                    </span>
                                  </span>
                                </label>
                                {hoursDraft.enabled ? (
                                  <div className="mt-3 grid gap-3 lg:grid-cols-2">
                                    {selectorModels.map((model) => {
                                      const start = model.startMinutes
                                      const end = shiftModelAbsoluteEnd(model)
                                      const swaps = hoursDraft.byShift[model.id] ?? []
                                      const labels = formatSwapEditorRows(swaps, model)
                                      const preview = previewRoundLabels(start, end, swaps)
                                      return (
                                        <div
                                          key={model.id}
                                          className="rounded-2xl border border-line bg-surface/40 p-3.5"
                                        >
                                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                                            <h4 className="text-sm font-bold text-ink">
                                              {model.name}
                                            </h4>
                                            <p className="text-[12px] text-ink-soft">
                                              {formatShiftModelWindow(model)}
                                            </p>
                                          </div>
                                          <p className="mt-2 text-[12px] text-ink-soft">
                                            התחלה קבועה <Ltr>{formatMinutes(start)}</Ltr>
                                            {' · '}
                                            סיום קבוע{' '}
                                            <Ltr>{formatMinutes(model.endMinutes)}</Ltr>
                                          </p>
                                          <ul className="mt-2 flex flex-wrap gap-1.5">
                                            {swaps.length === 0 ? (
                                              <li className="text-[12px] text-ink-soft">
                                                אין נקודות החלפה — סבב אחד לכל המשמרת
                                              </li>
                                            ) : (
                                              swaps.map((point, index) => {
                                                const clock =
                                                  labels[index] ?? formatMinutes(point)
                                                return (
                                                  <li key={`${model.id}-${point}`}>
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-brand/8 px-2 py-1 text-[12px] font-semibold text-brand ring-1 ring-brand/15">
                                                      <Ltr>{clock}</Ltr>
                                                      <button
                                                        type="button"
                                                        className="inline-flex size-5 items-center justify-center rounded-full hover:bg-hard-soft hover:text-hard"
                                                        aria-label={`הסר החלפה בשעה ${clock}`}
                                                        onClick={() =>
                                                          setHoursDraft((current) => ({
                                                            ...current,
                                                            byShift: {
                                                              ...current.byShift,
                                                              [model.id]: (
                                                                current.byShift[model.id] ??
                                                                []
                                                              ).filter(
                                                                (item) => item !== point,
                                                              ),
                                                            },
                                                          }))
                                                        }
                                                      >
                                                        <Trash2
                                                          className="size-3"
                                                          aria-hidden
                                                        />
                                                      </button>
                                                    </span>
                                                  </li>
                                                )
                                              })
                                            )}
                                          </ul>
                                          <div className="mt-2 flex flex-wrap items-end gap-2">
                                            <label className="text-[12px] text-ink-soft">
                                              שעת החלפה
                                              <input
                                                type="time"
                                                className="ui-field mt-1 !w-auto min-w-[8rem] !py-1.5"
                                                value={newSwapByShift[model.id] ?? ''}
                                                onChange={(e) =>
                                                  setNewSwapByShift((current) => ({
                                                    ...current,
                                                    [model.id]: e.target.value,
                                                  }))
                                                }
                                              />
                                            </label>
                                            <button
                                              type="button"
                                              className="ui-btn ui-btn-secondary !h-9 gap-1.5 !px-3 text-xs"
                                              onClick={() => {
                                                const clock = newSwapByShift[model.id]
                                                if (!clock) return
                                                const parsed = parseSwapClocksForModel(
                                                  [clock],
                                                  model,
                                                )
                                                if (parsed.length === 0) {
                                                  notify.error(
                                                    'שעה לא תקינה',
                                                    'בחרו שעה בתוך חלון המשמרת',
                                                  )
                                                  return
                                                }
                                                setHoursDraft((current) => ({
                                                  ...current,
                                                  byShift: {
                                                    ...current.byShift,
                                                    [model.id]: [
                                                      ...new Set([
                                                        ...(current.byShift[model.id] ??
                                                          []),
                                                        ...parsed,
                                                      ]),
                                                    ].sort((a, b) => a - b),
                                                  },
                                                }))
                                                setNewSwapByShift((current) => ({
                                                  ...current,
                                                  [model.id]: '',
                                                }))
                                              }}
                                            >
                                              <Plus className="size-3.5" aria-hidden />
                                              הוספה
                                            </button>
                                            <button
                                              type="button"
                                              className="ui-btn ui-btn-ghost !h-9 text-xs"
                                              onClick={() =>
                                                setHoursDraft((current) => ({
                                                  ...current,
                                                  byShift: {
                                                    ...current.byShift,
                                                    [model.id]: suggestSwapsFromDuration(
                                                      start,
                                                      end,
                                                      roundMinutes.selectors,
                                                    ),
                                                  },
                                                }))
                                              }
                                            >
                                              לפי אורך סבב
                                            </button>
                                          </div>
                                          {preview.length > 0 ? (
                                            <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">
                                              סבבים:{' '}
                                              {preview.map((label, index) => (
                                                <span key={label}>
                                                  {index > 0 ? ' · ' : null}
                                                  <Ltr>{label}</Ltr>
                                                </span>
                                              ))}
                                            </p>
                                          ) : null}
                                        </div>
                                      )
                                    })}
                                    <div className="flex justify-end lg:col-span-2">
                                      <button
                                        type="button"
                                        disabled={hoursSaving}
                                        className={SAVE_BTN_CLASS}
                                        onClick={() => {
                                          setHoursSaving(true)
                                          void saveSelectorRoundHours(hoursDraft)
                                            .then(() =>
                                              notify.success('שעות החלפת הסבבים נשמרו'),
                                            )
                                            .catch((err: unknown) =>
                                              notify.error(
                                                err instanceof Error
                                                  ? err.message
                                                  : 'שמירת שעות הסבבים נכשלה',
                                              ),
                                            )
                                            .finally(() => setHoursSaving(false))
                                        }}
                                      >
                                        {hoursSaving ? 'שומר…' : 'שמירת שעות סבבים'}
                                      </button>
                                    </div>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </fieldset>
            ))}
            <div className={`flex justify-end ${visible.length > 1 ? 'xl:col-span-2' : ''}`}>
              <button
                type="button"
                disabled={!dirty || saving}
                onClick={() => void save()}
                className={SAVE_BTN_CLASS}
              >
                {saving ? 'שומר…' : 'שמירת הגדרות'}
              </button>
            </div>
          </div>
        )}
      </section>

      <p className="px-1 text-sm text-ink-soft">
        <Link
          to="/algorithm"
          className="font-semibold text-brand underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
        >
          כללי השיבוץ בשפה פשוטה
        </Link>
      </p>
    </div>
  )
}
