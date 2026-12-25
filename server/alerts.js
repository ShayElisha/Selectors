import { sendMail } from './mail.js'

/**
 * Ops alerting: email the operator when production breaks, throttled per
 * alert key so an error storm cannot flood the mailbox. Lines must never
 * carry personal data or secrets; callers pass counts/paths/status only,
 * and free text is scrubbed here as a second line of defense.
 */

const THROTTLE_MS = 60 * 60 * 1000
const lastSentAt = new Map()

export function alertRecipient() {
  return String(
    process.env.ALERT_EMAIL || process.env.SUPER_ADMIN_EMAIL || '',
  ).trim()
}

export function scrubAlertText(value) {
  return String(value || '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/\b0\d[\d-]{7,}\d\b/g, '[phone]')
    .slice(0, 300)
}

export async function notifyOpsAlert(key, subject, lines = []) {
  const to = alertRecipient()
  if (!to) return { sent: false, reason: 'no-recipient' }
  const now = Date.now()
  if (now - (lastSentAt.get(key) || 0) < THROTTLE_MS) {
    return { sent: false, reason: 'throttled' }
  }
  lastSentAt.set(key, now)
  try {
    await sendMail({
      to,
      subject: `[שיבוצון] ${subject}`,
      text: [
        subject,
        '',
        ...lines.map(scrubAlertText),
        '',
        `זמן: ${new Date(now).toISOString()}`,
        'התראה זו נשלחת לכל היותר פעם בשעה לכל סוג תקלה.',
      ].join('\n'),
    })
    return { sent: true }
  } catch (error) {
    console.error('[alerts] failed to send ops alert:', error?.message || error)
    return { sent: false, reason: 'send-failed' }
  }
}

export function resetAlertThrottleForTests() {
  lastSentAt.clear()
}
