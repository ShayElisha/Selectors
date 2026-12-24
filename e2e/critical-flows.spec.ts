import { expect, test, type Page } from '@playwright/test'

/**
 * Critical-flow E2E with the API mocked at the network layer. These cover
 * the user-visible journeys that unit tests cannot: registration with email
 * verification, and login with MFA. Server behavior itself is covered by
 * the vitest suite.
 */

const sessionUser = {
  id: 'manager-1',
  fullName: 'מנהל בדיקה',
  phone: '0501234567',
  role: 'org_manager',
  orgId: 'org-1',
  orgName: 'ארגון בדיקה',
  modules: { selectors: true, inspectors: true, security: false, rostering: false },
  module: 'inspectors',
  isOrgManager: true,
  staffKind: 'inspector',
  rememberMe: true,
}

const emptyData = {
  workers: [],
  lanes: [],
  history: [],
  certificationsCatalog: [],
  briefingSections: [],
  questionBank: [],
  incidents: [],
  customsBrokers: [],
  shiftModels: [],
  workerWindowPresets: [],
  revision: 1,
  historyRevision: 1,
}

async function mockAnonymous(page: Page) {
  await page.route('**/api/session', (route) =>
    route.fulfill({ status: 401, json: { error: 'נדרשת התחברות' } }),
  )
}

test('landing page leads to login', async ({ page }) => {
  await mockAnonymous(page)
  await page.goto('/')
  await expect(page.getByText('שיבוצון').first()).toBeVisible()
  await page.goto('/login')
  await expect(page.getByLabel('מספר טלפון')).toBeVisible()
  await expect(page.getByLabel('סיסמה', { exact: true })).toBeVisible()
})

test('organization registration requires the emailed code', async ({ page }) => {
  await mockAnonymous(page)
  await page.route('**/api/register', (route) =>
    route.fulfill({
      status: 201,
      json: {
        ok: true,
        next: 'verify_email',
        registrationId: 'reg-1',
        emailHint: 'm***r@example.com',
        message: 'שלחנו קוד אימות למייל.',
      },
    }),
  )
  await page.route('**/api/register/verify', async (route) => {
    const body = route.request().postDataJSON() as { code?: string }
    if (body.code !== '123456') {
      await route.fulfill({
        status: 401,
        json: { error: 'קוד האימות שגוי או שפג תוקפו' },
      })
      return
    }
    await route.fulfill({
      status: 201,
      json: { ok: true, message: 'הבקשה נשלחה. אפשר להיכנס אחרי אישור.' },
    })
  })

  await page.goto('/register')
  await page.getByLabel('שם הארגון').fill('ארגון בדיקה')
  await page.getByLabel('שם המנהל').fill('מנהל בדיקה')
  await page.getByLabel('טלפון').fill('0501234567')
  await page.getByLabel('מייל').fill('manager@example.com')
  await page.getByLabel('סיסמה', { exact: true }).fill('Passw0rd!')
  await page.getByLabel('אימות סיסמה').fill('Passw0rd!')
  await page.getByRole('button', { name: 'שליחת קוד אימות למייל' }).click()

  await expect(page.getByLabel('קוד אימות')).toBeVisible()
  await page.getByLabel('קוד אימות').fill('000000')
  await page.getByRole('button', { name: 'אימות והשלמת הרשמה' }).click()
  await expect(page.getByRole('alert')).toContainText('קוד האימות שגוי')

  await page.getByLabel('קוד אימות').fill('123456')
  await page.getByRole('button', { name: 'אימות והשלמת הרשמה' }).click()
  await expect(page.getByText('הבקשה נשלחה').first()).toBeVisible()
})

test('login completes only after MFA code', async ({ page }) => {
  await mockAnonymous(page)
  await page.route('**/api/login', (route) =>
    route.fulfill({
      json: {
        next: 'verify_email',
        challengeId: 'challenge-1',
        emailHint: 'm***r@example.com',
      },
    }),
  )
  await page.route('**/api/login/verify', async (route) => {
    const body = route.request().postDataJSON() as { code?: string }
    if (body.code !== '123456') {
      await route.fulfill({
        status: 401,
        json: { error: 'קוד אימות שגוי או שפג תוקפו' },
      })
      return
    }
    await route.fulfill({ json: sessionUser })
  })
  await page.route('**/api/data**', (route) =>
    route.fulfill({ json: emptyData }),
  )
  await page.route('**/api/**', (route) => {
    const url = route.request().url()
    if (
      url.includes('/api/login') ||
      url.includes('/api/session') ||
      url.includes('/api/data')
    ) {
      return route.fallback()
    }
    return route.fulfill({ json: {} })
  })

  await page.goto('/login')
  await page.getByLabel('מספר טלפון').fill('0501234567')
  await page.getByLabel('סיסמה', { exact: true }).fill('Passw0rd!')
  await page.getByRole('button', { name: 'התחברות', exact: true }).click()

  await expect(page.getByText('m***r@example.com')).toBeVisible()
  const codeInput = page.locator('input[autocomplete="one-time-code"]')
  await codeInput.fill('000000')
  await page.getByRole('button', { name: 'אימות והתחברות' }).click()
  await expect(page.getByRole('alert')).toContainText('הקוד שגוי')

  await codeInput.fill('123456')
  await page.getByRole('button', { name: 'אימות והתחברות' }).click()
  await expect(page).not.toHaveURL(/\/login$/)
})
