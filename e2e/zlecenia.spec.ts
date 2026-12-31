import { expect, test } from '@playwright/test'

// Zlecenia serwisowe na prawdziwej bazie: przyjęcie, robocizna, zgoda klienta z linku i pozycje na fakturze.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

// Węższe okno: panel kalendarza (od 1280 px) nie zasłania przycisków
test.use({ viewport: { width: 1200, height: 900 } })

test('zlecenie serwisowe: od przyjęcia do faktury, ze zgodą klienta z linku', async ({ page, browser }) => {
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
    data: { companyId: 'e2e-firma', modules: { service_orders: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)

  await page.goto('/zlecenia')
  await page.getByRole('button', { name: 'Przyjmij do naprawy' }).click()
  await page.getByLabel('Marka i model').fill('Skoda Octavia')
  await page.getByLabel('Numer rejestracyjny').fill('WX12345')
  await page.getByLabel('Usterka zgłoszona przez klienta').fill('Piszczą hamulce')
  await page.getByLabel('Imię i nazwisko albo firma').fill('Jan Testowy')
  await page.getByRole('button', { name: 'Zapisz zlecenie' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/ZS\/\d+\/\d{4}/)

  await page.getByLabel('Nazwa', { exact: true }).fill('Wymiana klocków')
  await page.getByLabel('Ilość (godz.)').fill('1,5')
  await page.getByLabel('Cena brutto', { exact: true }).fill('200')
  await page.getByRole('button', { name: 'Dodaj pozycję' }).click()
  await expect(page.getByText('Razem netto')).toContainText('300,00')
  await page.getByLabel('Status', { exact: true }).selectOption('waiting_approval')
  await expect(page.getByText('Link pyta klienta o zgodę')).toBeVisible()

  // Klient bez konta: widzi status i kwotę, zgadza się
  const id = page.url().split('/').pop()!
  const { order } = await (await page.request.get(`/api/zlecenia/${id}`)).json()
  const client = await (await browser.newContext({ baseURL: ORIGIN })).newPage()
  await client.goto(`/z/${order.public_token}`)
  await expect(client.getByText('Czekamy na Twoją zgodę')).toBeVisible()
  await expect(client.getByText('Jan Testowy')).toHaveCount(0)
  await client.getByRole('button', { name: 'Zgadzam się na koszt' }).click()
  await expect(client.getByText('Zgoda zapisana')).toBeVisible()

  await page.reload()
  await expect(page.getByText('Klient zgodził się na')).toBeVisible()
  await page.getByRole('button', { name: 'Wystaw fakturę' }).click()
  await page.waitForURL(/\/invoices\/new\?modul=zlecenia/)
  await expect(page.locator('input[value="Wymiana klocków"], textarea:text("Wymiana klocków")').first()).toBeVisible()
  await expect(page.locator('textarea').filter({ hasText: 'Skoda Octavia' })).toBeVisible()
})
