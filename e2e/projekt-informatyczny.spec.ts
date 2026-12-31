import { expect, test } from '@playwright/test'

// Projekt informatyczny na prawdziwej bazie: usługa, koszt miesiąca z tokenami, stała opłata, klucz tylko po „Pokaż”.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

test.use({ viewport: { width: 1300, height: 1000 } })

test('projekt informatyczny: usługi, koszty i klucze', async ({ page }) => {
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
  const created = await page.request.post('/api/projects', {
    data: { company_id: 'e2e-firma', name: `Aplikacja ${Date.now()}`, kind: 'it' },
    headers,
  })
  const body = await created.json()
  expect(created.ok(), JSON.stringify(body)).toBe(true)
  const id = (body.project ?? body).id as string

  await page.goto(`/invoices/projects/${id}`)
  await expect(page.getByRole('heading', { name: 'Usługi i koszty' })).toBeVisible()

  // Tokeny wpisywane ręcznie
  await page.getByRole('button', { name: 'Dodaj usługę' }).click()
  await page.getByLabel('Portal', { exact: true }).selectOption('openai')
  await page.getByLabel('Login albo konto').fill('biuro@example.test')
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click()
  await page.getByRole('button', { name: 'Wpisz koszt' }).click()
  await page.getByLabel('Kwota').fill('120,50')
  await page.getByLabel('Zużycie').fill('1200000')
  await page.getByRole('button', { name: 'Zapisz koszt' }).click()
  await expect(page.getByText('Zapisano koszt').first()).toBeVisible()

  // Domena jako stała kwota: bieżący miesiąc dopisuje się sam
  await page.getByRole('button', { name: 'Dodaj usługę' }).click()
  await page.getByLabel('Portal', { exact: true }).selectOption('other')
  await page.getByLabel('Nazwa', { exact: true }).fill('Domena e2e.pl')
  await page.getByRole('button', { name: 'Stała kwota' }).click()
  await page.getByLabel('Kwota').fill('49,50')
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Domena e2e.pl', exact: true })).toBeVisible()
  await expect(page.getByText('W tym miesiącu').locator('..')).toContainText('170,00')
  await expect(page.getByText('Zużycie w miesiącu').locator('..')).toContainText('tokeny')

  // Klucz: w odpowiedzi listy nie ma wartości, pokazuje ją dopiero „Pokaż”
  const secret = `sekret-${Date.now()}`
  await page.getByRole('button', { name: 'OpenAI', exact: true }).click()
  await page.getByRole('button', { name: 'Dodaj klucz' }).click()
  await page.getByLabel('Nazwa', { exact: true }).fill('Klucz API')
  await page.getByLabel('Klucz albo hasło').fill(secret)
  await page.getByRole('button', { name: 'Zapisz klucz' }).click()
  await expect(page.getByText('Klucz API')).toBeVisible()
  const list = await (await page.request.get(`/api/projects/${id}/services`)).text()
  expect(list).toContain('Klucz API')
  expect(list).not.toContain(secret)
  expect(list).not.toMatch(/value_enc|api_key_enc/)
  await page.getByRole('button', { name: 'Pokaż', exact: true }).click()
  await expect(page.getByText(secret)).toBeVisible()
  if (process.env.E2E_ZRZUT) await page.screenshot({ path: process.env.E2E_ZRZUT, fullPage: true })
})

test('jedna faktura za Vercel rozbita na dwa projekty według kosztów usług', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-wlasciciel', 'e2e'))
  page.on('dialog', d => void d.accept())
  const headers = { origin: ORIGIN }
  const send = async (method: 'post' | 'put', url: string, data: unknown) => {
    const r = await page.request[method](url, { data, headers })
    const body = await r.json()
    expect(r.ok(), `${url}: ${JSON.stringify(body)}`).toBe(true)
    return body
  }
  await send('post', '/api/auth/login', {
    email: 'wlasciciel@e2e.example.test',
    password: process.env.E2E_PASSWORD ?? '',
  })
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted) await send('post', '/api/privacy-consent', { version: consent.version })

  const month = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }).slice(0, 7)
  const tag = Date.now()
  const make = async (name: string, amount: number) => {
    const r = await send('post', '/api/projects', { company_id: 'e2e-firma', name: `${name} ${tag}`, kind: 'it' })
    const id = r.project.id as string
    const s = await send('post', `/api/projects/${id}/services`, {
      provider: 'vercel',
      cost_mode: 'manual',
      config: { account: `zespol-${tag}` },
    })
    await send('put', `/api/projects/${id}/services/${s.service.id}/costs`, { month, amount, currency: 'UAH' })
    return id
  }
  const garek = await make('Garek', 20)
  const glos = await make('Głos', 50)

  await page.goto(`/invoices/projects/${garek}`)
  await page.getByRole('button', { name: 'Połącz z fakturą' }).click()
  const dialog = page.getByRole('dialog')
  // Faktura podpowiedziana po sprzedawcy, kwoty z kosztów, reszta 30 грн
  await expect(dialog.getByLabel('Faktura z Zakupów')).toHaveValue('00000000-0000-4000-8000-0000000000f7')
  await expect(dialog.getByLabel(`Kwota: Garek ${tag}`)).toHaveValue('20')
  await expect(dialog.getByTestId('split-rest')).toContainText('30,00')
  await dialog.getByLabel(`Kwota: Garek ${tag}`).fill('25,50')
  if (process.env.E2E_ZRZUT) await page.screenshot({ path: process.env.E2E_ZRZUT.replace('.png', '-podzial.png') })
  await dialog.getByRole('button', { name: 'Zapisz podział' }).click()
  await expect(page.getByText('Faktura rozbita na projekty').first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'VERCEL/E2E/1' }).first()).toBeVisible()
  await expect(page.getByText('25,50').first()).toBeVisible()

  // Lista projektów: koszt usług od razu widoczny, pod listą przegląd miesięczny
  await page.goto('/invoices/projects')
  await expect(page.getByRole('row', { name: new RegExp(`Głos ${tag}.*50,00.*12 mies`) })).toBeVisible()
  const monthly = page.getByRole('table', { name: 'Koszty miesięczne' })
  await expect(monthly.getByRole('row', { name: new RegExp(`Garek ${tag}.*20,00`) })).toBeVisible()
  await page.getByRole('button', { name: 'Portale' }).click()
  await expect(monthly.getByRole('cell', { name: 'Vercel', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Projekty', exact: true }).last().click()
  if (process.env.E2E_ZRZUT)
    await page.screenshot({ path: process.env.E2E_ZRZUT.replace('.png', '-lista.png'), fullPage: true })

  const costs = async (id: string) => (await (await page.request.get(`/api/projects/${id}`)).json()).costTotals
  expect(await costs(garek)).toMatchObject({ count: 1, net: 25.5, gross: 31.37 })
  expect(await costs(glos)).toMatchObject({ count: 1, net: 50 })
  const lines = await (await page.request.get('/api/ksef/inbox/00000000-0000-4000-8000-0000000000f7/lines')).json()
  const sum = (k: string) =>
    Math.round(lines.lines.reduce((a: number, l: Record<string, number>) => a + Number(l[k]), 0) * 100) / 100
  expect([sum('net_amount'), sum('gross_amount')]).toEqual([100, 123])

  // Z faktury: ten sam podział jest dostępny przy polu „Projekt”
  await page.goto('/ksef/00000000-0000-4000-8000-0000000000f7?from=invoices')
  await page.getByRole('button', { name: 'Rozbij według kosztów usług' }).click()
  await expect(page.getByRole('dialog').getByLabel('Koszty z miesiąca')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Anuluj' }).click()

  await page.goto(`/invoices/projects/${garek}`)
  await page.getByRole('button', { name: 'Vercel', exact: true }).click()
  await page.getByRole('button', { name: 'Odłącz fakturę: VERCEL/E2E/1' }).click()
  await expect(page.getByText('Odłączono fakturę').first()).toBeVisible()
  expect(await costs(glos)).toMatchObject({ count: 0 })
})
