import { expect, test } from '@playwright/test'

// Lista mailingowa: adresy ze źródłem, kolejka, trwała blokada po odmowie i pytanie o zgodę bez reklamy.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test('dodanie adresów, kolejka i odmowa', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-wlasciciel', 'e2e'))
  const headers = { origin: ORIGIN }
  const r = await page.request.post('/api/auth/login', {
    data: { email: 'wlasciciel@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(r.status(), await r.text()).toBe(200)
  const c = await (await page.request.get('/api/privacy-consent')).json()
  if (!c.accepted) await page.request.post('/api/privacy-consent', { data: { version: c.version }, headers })

  // Odmowa zostaje na zawsze, więc każdy przebieg ma własne adresy
  const alfaMail = `biuro${Date.now()}@alfa.example`
  const betaMail = `biuro${Date.now()}@beta.example`

  await page.goto('/poczta')
  await page.getByRole('link', { name: 'Lista mailingowa' }).click()
  await expect(page.getByRole('heading', { name: 'Lista mailingowa' })).toBeVisible()

  await page.getByLabel('Plik z adresami').setInputFiles({
    name: 'agencje.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`Agencja;E-mail;Strona\nAgencja Alfa;${alfaMail};alfa.example\nAgencja Beta;${betaMail};\n`),
  })
  const alfa = page.locator(`[data-email="${alfaMail}"]`)
  const beta = page.locator(`[data-email="${betaMail}"]`)
  await expect(alfa).toContainText('Do wysłania')
  await expect(beta).toContainText('Wpisz, skąd masz adres')

  // Bez źródła adres nie wchodzi do kolejki
  await page.getByRole('button', { name: 'Zaznacz nowe' }).click()
  await page.getByRole('button', { name: 'Dodaj do kolejki (1)' }).click()
  await expect(alfa).toContainText('W kolejce')

  await alfa.getByRole('button', { name: /^Historia/ }).click()
  await page.getByRole('button', { name: 'Zablokuj, nie pisać' }).click()
  await page.getByRole('button', { name: 'Zablokuj na stałe' }).click()
  await expect(alfa).toHaveCount(0)

  // Zaznacz wszystkie → usuń: zablokowany adres zostaje w swojej zakładce
  await page.getByRole('checkbox', { name: 'Zaznacz wszystkie' }).click()
  await expect(page.getByText('Zaznaczone: 1')).toBeVisible()
  await page.getByRole('button', { name: 'Usuń z listy' }).click()
  await page.getByRole('button', { name: 'Usuń', exact: true }).click()
  await expect(beta).toHaveCount(0)

  // Ponowne dodanie nie zdejmuje blokady
  await page.getByLabel('Wklej adresy').fill(alfaMail)
  await page.getByLabel('Skąd masz te adresy?').fill('alfa.example')
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click()
  await expect(page.getByText('Zablokowane, nie wolno do nich pisać: 1')).toBeVisible()
  await expect(alfa).toHaveCount(0)
  await page.getByRole('tab', { name: 'Zablokowane' }).click()
  await expect(alfa).toContainText('Zablokowany ręcznie')

  await page.getByRole('tab', { name: 'Szablony' }).click()
  await expect(page.getByLabel('Treść')).not.toHaveValue(/nadawca|nasza_firma/)
  await page.getByLabel('Treść').fill('Adres mam {{zrodlo}}. Rabat 50%!')
  await expect(page.getByText('Pytanie o zgodę nie może zawierać linku')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Zapisz szablon' })).toBeDisabled()
})
