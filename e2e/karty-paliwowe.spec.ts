import { expect, test } from '@playwright/test'

// Karty paliwowe na prawdziwej bazie: import zestawienia, tankowania w historii auta, powtórka i cofnięcie.
// Nowe auto i karta w każdym przebiegu: powtórka testu nie trafia na dane z poprzedniego
const RUN = String(Date.now()).slice(-5)
const PLATE = `KP${RUN}`
const CARD = `700${RUN}`
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const CSV = `Data transakcji;Godzina;Nr karty;Nr rejestracyjny;Nazwa stacji;Nazwa produktu;Ilość;Wartość netto;Wartość brutto;Przebieg
01.12.2026;08:15;${CARD};KP ${RUN};Warszawa;ON Ekodiesel;50,00;243,90;300,00;100000
08.12.2026;17:02;${CARD};KP ${RUN};Radom;ON Ekodiesel;40,00;211,38;260,00;100500
08.12.2026;17:05;${CARD};KP ${RUN};Radom;Myjnia;;24,39;30,00;
Razem;;;;;;90,00;479,67;590,00;
`

test.use({ viewport: { width: 1300, height: 900 } })

test('karty paliwowe: import, historia auta, powtórka, cofnięcie', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-wlasciciel', 'e2e'))
  page.on('dialog', d => void d.accept())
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
    data: { companyId: 'e2e-firma', modules: { fuel_cards: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  const made = await page.request.post('/api/vehicles', {
    data: { company_id: 'e2e-firma', registration: PLATE, make: 'Skoda', model: 'Octavia' },
    headers,
  })
  expect(made.ok(), await made.text()).toBe(true)
  const body = await made.json()
  const id = body.vehicle?.id ?? body.id
  const fills = async () => {
    const r = await (await page.request.get(`/api/vehicles/${id}`)).json()
    return (r.events as { kind: string }[]).length
  }
  const before = await fills()

  await page.goto('/karty-paliwowe')
  const upload = async () => {
    await page
      .getByLabel('Wgraj zestawienie transakcji')
      .setInputFiles({ name: 'orlen.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) })
    await expect(page.getByText(/Transakcji: 3\./)).toBeVisible()
    await page.getByRole('button', { name: 'Zapisz transakcje' }).click()
  }
  await upload()
  await expect(page.getByText('Dodano transakcji: 3.')).toBeVisible()
  await expect(page.getByText('8 l/100 km')).toBeVisible()
  await expect(page.getByLabel(`Auto karty ${CARD}`)).toHaveValue(id)
  expect(await fills()).toBe(before + 3)

  await upload()
  await expect(page.getByText('Pominięto wgrane wcześniej: 3.')).toBeVisible()
  expect(await fills()).toBe(before + 3)

  await page.getByRole('button', { name: 'Cofnij', exact: true }).click()
  await expect(page.getByText('Cofnięto import: usunięto 3 transakcji.')).toBeVisible()
  expect(await fills()).toBe(before)
})
