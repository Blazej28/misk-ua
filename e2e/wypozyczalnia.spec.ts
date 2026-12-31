import { expect, test } from '@playwright/test'

// Wypożyczalnia na prawdziwej bazie: sprzęt, rezerwacja, blokada zajętego sprzętu, wydanie, zwrot i faktura.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test.use({ viewport: { width: 1300, height: 1000 } })

test('wypożyczalnia: od sprzętu do faktury', async ({ page }) => {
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
    data: { companyId: 'e2e-firma', modules: { equipment_rental: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)

  const name = `Zagęszczarka ${Date.now()}`
  await page.goto('/wypozyczalnia')
  await page.getByRole('button', { name: 'Sprzęt', exact: true }).click()
  await page.getByRole('button', { name: 'Dodaj sprzęt' }).click()
  await page.getByLabel('Nazwa', { exact: true }).fill(name)
  await page.getByLabel('Stawka za dzień').fill('120,50')
  await page.getByLabel('Kaucja').fill('500')
  await page.getByRole('button', { name: 'Zapisz sprzęt' }).click()
  await expect(page.getByRole('cell', { name: '1 z 1' }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Wypożyczenia', exact: true }).click()
  await page.getByRole('button', { name: 'Nowe wypożyczenie' }).click()
  await page.getByLabel('Dodaj sprzęt').selectOption({ label: `${name} (wolne: 1 z 1)` })
  await expect(page.getByLabel('Kaucja')).toHaveValue('500')
  await page.getByLabel('Imię i nazwisko albo firma').fill('Jan Budowlany')
  // Dziś i jutro, z dniem zwrotu: 2 dni × 120,50 netto
  await expect(page.getByText('(241,00 грн netto)')).toBeVisible()
  await page.getByRole('button', { name: 'Zapisz rezerwację' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/WY\/\d+\/\d{4}/)

  // Ta sama sztuka w tym samym czasie: serwer odmawia
  const id = page.url().split('/').pop()!
  const { rental } = await (await page.request.get(`/api/wypozyczalnia/${id}`)).json()
  const taken = await page.request.post('/api/wypozyczalnia', {
    data: {
      company_id: 'e2e-firma',
      date_from: rental.date_from,
      date_to: rental.date_to,
      lines: rental.lines,
    },
    headers,
  })
  expect(taken.status()).toBe(400)
  expect(await taken.text()).toContain(rental.number)

  await page.getByRole('button', { name: 'Wydaj sprzęt' }).click()
  await expect(page.getByText('Sprzęt wydany.')).toBeVisible()
  await page.getByLabel(/Kaucja oddana klientowi/).fill('450')
  await page.getByLabel('Stan przy zwrocie').fill('Pęknięta osłona')
  await page.getByRole('button', { name: 'Przyjmij zwrot' }).click()
  await expect(page.getByText('Zatrzymano z kaucji: 50,00 грн.').first()).toBeVisible()
  await expect(page.getByText('Dni do rozliczenia: 1')).toBeVisible()

  await page.getByRole('button', { name: 'Wystaw fakturę' }).click()
  await expect(page).toHaveURL(/invoices\/new\?modul=wypozyczenia/)
  await expect(page.locator(`input[value="Wynajem: ${name}"], textarea:has-text("${name}")`).first()).toBeVisible()
})
