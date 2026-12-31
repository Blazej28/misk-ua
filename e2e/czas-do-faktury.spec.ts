import { expect, test } from '@playwright/test'

// BIL-06 w prawdziwej przeglądarce i na prawdziwej bazie: marża z wystawionej faktury z korektą,
// a czas z licznika trafia na fakturę biura dopiero po zatwierdzeniu.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test('rentowność z wystawionych faktur i zatwierdzenie czasu z licznika do faktury', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-biuro-osoba', 'e2e'))
  const login = await page.request.post('/api/auth/login', {
    data: { email: 'biuro@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers: { origin: ORIGIN },
  })
  expect(login.status()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted) await page.request.post('/api/privacy-consent', { data: { version: consent.version } })

  const [y, m] = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }).split('-').map(Number)
  const month = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
  const draft = async () => {
    const r = await page.request.get(
      `/api/office/invoicing/draft?office=e2e-biuro&client=e2e-klient-biura&month=${month}`,
    )
    expect(r.status()).toBe(200)
    return r.json()
  }
  expect(await draft()).toMatchObject({ auto_minutes: 200, approved_minutes: 0, approval_pending: true })

  await page.goto(`/companies/czas-pracy?tab=profit&miesiac=${month}`)
  const row = page.getByRole('row').filter({ hasText: 'Klient biura e2e' })
  // 600 − 100 грн z faktury i korekty, minus 3 h 20 min × 60 грн
  await expect(row).toContainText('KOR/E2E/B1')
  await expect(row).toContainText('500 грн')
  await expect(row).toContainText('300 грн')

  await row.getByRole('button', { name: 'Zatwierdź do faktury' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Czas do faktury')).toHaveValue('3:20')
  await dialog.getByLabel('Czas do faktury').fill('3:00')
  await dialog.getByRole('button', { name: 'Zatwierdź', exact: true }).click()
  await expect(row.getByRole('button', { name: 'do faktury: 3 h' })).toBeVisible()

  const d = await draft()
  expect(d).toMatchObject({ approved_minutes: 180, approval_pending: false })
  expect(d.items).toContainEqual(expect.objectContaining({ origin: 'program_time', quantity: '3' }))

  // Biuro, w którym księgowa jest tylko Właścicielem: „Wystaw fakturę” otwiera fakturę biura, a nie klienta
  await page.goto('/biuro/faktury')
  await page.getByRole('button', { name: 'Виставити рахунок' }).click()
  await expect(page.getByText('do faktury 3 h')).toBeVisible()
  await expect(page.locator('input[value^="Praca biura w programie"]')).toBeVisible()
})
