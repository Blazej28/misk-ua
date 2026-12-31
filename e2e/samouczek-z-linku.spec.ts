import { expect, test, type Page } from '@playwright/test'

// Link do wysłania /client?samouczek=1: po zalogowaniu „Pierwsze kroki w MiSK” ruszają same.
const PASSWORD = process.env.E2E_PASSWORD ?? ''
const headers = { origin: process.env.E2E_BASE_URL ?? 'http://localhost:3000' }

async function acceptPolicy(page: Page) {
  const state = await (await page.request.get('/api/privacy-consent')).json()
  if (!state.accepted) await page.request.post('/api/privacy-consent', { data: { version: state.version } })
}
async function apiLogin(page: Page, user: string) {
  const res = await page.request.post('/api/auth/login', {
    data: { email: `${user}@e2e.example.test`, password: PASSWORD },
    headers,
  })
  expect(res.status(), await res.text()).toBe(200)
  await acceptPolicy(page)
}

test('niezalogowana osoba z firmy: logowanie i od razu samouczek, po zamknięciu nie wraca', async ({ page }) => {
  await apiLogin(page, 'wlasciciel')
  await page.context().clearCookies()

  await page.goto('/client?samouczek=1')
  await expect(page).toHaveURL(/\/login\?next=/)
  await page.locator('input[type="email"]').fill('wlasciciel@e2e.example.test')
  await page.locator('input[type="password"]').fill(PASSWORD)
  await page.locator('button[type="submit"]').click()

  await expect(page.getByText('Witaj w MiSK!')).toBeVisible({ timeout: 20_000 })
  await expect(page).toHaveURL(/\/client$/)
  await page.getByRole('button', { name: 'Dalej' }).click()
  await expect(page.getByText(/krok 2 z/i)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText(/krok 2 z/i)).toHaveCount(0)
  await page.reload()
  await expect(page.locator('[data-tour="tour-button"]')).toBeVisible()
  await expect(page.getByText('Witaj w MiSK!')).toHaveCount(0)
})

test('link otwarty w Trybie księgowej: Panel klienta i ten sam samouczek', async ({ page }) => {
  await apiLogin(page, 'ksiegowa')
  await page.goto('/client?samouczek=1')
  await expect(page.getByText('Witaj w MiSK!')).toBeVisible({ timeout: 20_000 })
})
