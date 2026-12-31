import { expect, test } from '@playwright/test'

// Potwierdzenia sald na prawdziwej bazie: pismo do dłużnika, zapis odpowiedzi, odpowiedź na prośbę z pieczątką MiSK.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test.use({ viewport: { width: 1400, height: 1000 } })

test('potwierdzenia sald: prośba, rejestr i odpowiedź z pieczątką', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-salda-osoba', 'e2e'))
  const headers = { origin: ORIGIN }
  const login = await page.request.post('/api/auth/login', {
    data: { email: 'salda@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(login.status()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted)
    await page.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })

  await page.goto('/ksiegowosc/potwierdzenia-sald')
  await page.getByLabel('Saldo na dzień').fill('2026-11-30')
  const row = (name: string) => page.getByRole('row').filter({ hasText: name })
  await expect(row('Dąb Meble')).toContainText(/3\s?690,00/)
  // Zapłacony w całości trafia do sald zerowych, dostawca do zobowiązań, osoba bez NIP do sprawdzenia z dokumentami
  await expect(row('Sosna Projekt')).toHaveCount(0)
  await page.getByRole('button', { name: 'Нульове сальдо (1)' }).click()
  await expect(row('Sosna Projekt')).toContainText('warto wysłać')
  await page.getByRole('button', { name: 'Лише наші борги (1)' }).click()
  await expect(row('Hurtownia Klon')).toContainText('615,00')
  await page.getByRole('button', { name: 'Перевірити за документами (1)' }).click()
  await expect(row('Jan Zieliński')).toBeVisible()

  // Prośba do dłużnika: pismo PDF i wpis w rejestrze
  await page.getByRole('button', { name: 'Надіслати (1)' }).click()
  await row('Dąb Meble').getByRole('button', { name: 'Wydrukuj' }).click()
  await expect(row('Dąb Meble')).toContainText('wydrukowane')
  await page.getByRole('tab', { name: 'Rejestr' }).click()
  const href = await row('Dąb Meble').getByRole('link', { name: 'PDF' }).getAttribute('href')
  const pdf = await page.request.get(href!)
  expect(pdf.headers()['content-type']).toContain('application/pdf')
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-')
  await row('Dąb Meble').getByRole('button', { name: 'Zgodne', exact: true }).click()
  await expect(row('Dąb Meble').getByRole('button', { name: 'Cofnij odpowiedź' })).toBeVisible()

  // Prośba od kontrahenta: saldo zerowe się zgadza, inna kwota nie
  await page.getByRole('tab', { name: 'Dostałem prośbę' }).click()
  await page.getByLabel('Kto prosi o potwierdzenie').fill('Sosna')
  await page.getByRole('button', { name: /Sosna Projekt/ }).click()
  await page.getByLabel('Saldo w jego piśmie').selectOption('they_owe')
  await page.getByLabel('Kwota z pisma (грн)').fill('100,00')
  await expect(page.getByTestId('salda-pieczatka')).toContainText('САЛЬДО НЕ ЗБІГАЄТЬСЯ')
  await page.getByLabel('Saldo w jego piśmie').selectOption('zero')
  await expect(page.getByTestId('salda-pieczatka')).toContainText('БОРГІВ НЕМАЄ')
  await page.getByRole('button', { name: 'Potwierdź saldo' }).click()
  await expect(page.getByText(/Odpowiedź OPS\/\d{4}\/001 gotowa/)).toBeVisible()
  await page.getByRole('tab', { name: 'Rejestr' }).click()
  await expect(row('Sosna Projekt')).toContainText('Potwierdzone przez nas')
})
