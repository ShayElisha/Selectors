import { beforeEach, describe, expect, it, vi } from 'vitest'

const sendMail = vi.fn(async () => ({ queued: true }))
vi.mock('./mail.js', () => ({ sendMail: (...args) => sendMail(...args) }))

const { notifyOpsAlert, resetAlertThrottleForTests, scrubAlertText } =
  await import('./alerts.js')

describe('ops alerts', () => {
  beforeEach(() => {
    sendMail.mockClear()
    resetAlertThrottleForTests()
    vi.stubEnv('ALERT_EMAIL', 'ops@example.com')
    vi.stubEnv('SUPER_ADMIN_EMAIL', '')
  })

  it('sends an alert email to the configured recipient', async () => {
    const result = await notifyOpsAlert('health', 'בדיקת בריאות נכשלה', [
      'deadJobs=3',
    ])
    expect(result.sent).toBe(true)
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(sendMail.mock.calls[0][0].to).toBe('ops@example.com')
    expect(sendMail.mock.calls[0][0].text).toContain('deadJobs=3')
  })

  it('throttles repeated alerts with the same key', async () => {
    await notifyOpsAlert('health', 'x')
    const second = await notifyOpsAlert('health', 'x')
    expect(second).toEqual({ sent: false, reason: 'throttled' })
    expect(sendMail).toHaveBeenCalledTimes(1)
    const other = await notifyOpsAlert('server-error', 'y')
    expect(other.sent).toBe(true)
  })

  it('scrubs emails and phone numbers from alert lines', () => {
    expect(scrubAlertText('user a@b.co.il phone 050-1234567 failed')).toBe(
      'user [email] phone [phone] failed',
    )
  })

  it('does nothing without a recipient', async () => {
    vi.stubEnv('ALERT_EMAIL', '')
    const result = await notifyOpsAlert('health', 'x')
    expect(result).toEqual({ sent: false, reason: 'no-recipient' })
    expect(sendMail).not.toHaveBeenCalled()
  })
})
