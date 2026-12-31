import { expect, test } from '@playwright/test'

// Gwarancje i reklamacje na prawdziwej bazie: zgłoszenie, termin 14 dni, decyzja i data odpowiedzi.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test.use({ viewport: { width: 1200, height: 900 } })

test('reklamacja: od zgłoszenia do odpowiedzi', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-wlasciciel', 'e2e'))
  const headers = { origin: ORIGIN }
  const login = await page.request.post('/api/auth/login', {
    data: { email: 'wlasciciel@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(login.status()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted)
    await page.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })
  const on = await page.request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { complaints: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)

  await page.goto('/reklamacje')
  await page.getByRole('button', { name: 'Nowa reklamacja' }).click()
  await page.getByLabel('Reklamowany towar').fill('Ekspres do kawy')
  await page.getByLabel('Opis wady').fill('Nie grzeje wody')
  await page.getByLabel('Imię i nazwisko albo firma').fill('Anna Testowa')
  await page.getByLabel('Czego żąda klient').selectOption('refund')
  await page.getByRole('button', { name: 'Zapisz reklamację' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/RK\/\d+\/\d{4}/)
  await expect(page.getByText('zostało 14 dni')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Drukuj odpowiedź' })).toBeDisabled()

  await page.getByLabel('Sposób załatwienia').selectOption('refund')
  await page.getByLabel('Kwota zwrotu albo obniżki brutto').fill('499,90')
  // Zmiana statusu zapisuje też wpisaną decyzję
  await page.getByLabel('Status', { exact: true }).selectOption('accepted')
  await expect(page.getByText('Status: Uznana.')).toBeVisible()
  await expect(page.getByLabel('Kwota zwrotu albo obniżki brutto')).toHaveValue('499,9')
  await page.getByRole('button', { name: 'Odpowiedź wysłana dziś' }).click()
  await expect(page.getByText('odpowiedź wysłana', { exact: true })).toBeVisible()
  await page.evaluate(() => (window.print = () => {}))
  await page.getByRole('button', { name: 'Drukuj odpowiedź' }).click()
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByText('Повідомляємо, що ми визнаємо рекламацію.')).toBeVisible()
  await expect(page.getByText('Повернемо сплачену ціну 499,90 грн')).toBeVisible()
})
