import { expect, test, type Page } from '@playwright/test'

// „Mój program”: własny kolor nie zmienia się innym, a pracownik prosi szefa o moduł, który włącza właściciel.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const headers = { origin: ORIGIN }
const COMPANY = 'e2e-firma'
const MODULE = 'nonconformities'
const LABEL = 'Niezgodności i reklamacje'

async function login(page: Page, email: string, id: string) {
  await page.addInitScript(u => localStorage.setItem(`misk-tour-welcome:${u}`, 'e2e'), id)
  const r = await page.request.post('/api/auth/login', {
    data: { email, password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(r.status(), await r.text()).toBe(200)
  const c = await (await page.request.get('/api/privacy-consent')).json()
  if (!c.accepted) await page.request.post('/api/privacy-consent', { data: { version: c.version }, headers })
}

test('kolor i menu tylko u mnie, prośba pracownika i włączenie przez szefa', async ({ browser }) => {
  const viewport = { width: 1300, height: 1000 }
  const boss = await (await browser.newContext({ viewport })).newPage()
  const worker = await (await browser.newContext({ viewport })).newPage()
  await login(boss, 'wlasciciel@e2e.example.test', 'e2e-wlasciciel')
  await login(worker, 'fakturzysta@e2e.example.test', 'e2e-fakturzysta')
  const modules = async () =>
    (await (await boss.request.get(`/api/company-modules?companyId=${COMPANY}`)).json()).modules as Record<
      string,
      boolean
    >
  const set = async (on: boolean) => {
    const r = await boss.request.put('/api/company-modules', {
      data: { companyId: COMPANY, modules: { [MODULE]: on } },
      headers,
    })
    expect(r.ok(), await r.text()).toBe(true)
  }
  await set(false)

  // 1) Własny kolor pracownika: u niego od razu, u szefa bez zmian
  await worker.goto('/settings')
  await worker
    .getByRole('link', { name: /Ustawienia programu/ })
    .first()
    .click()
  await expect(worker.getByRole('heading', { name: 'Mój program' })).toBeVisible()
  await expect(worker.getByRole('heading', { name: 'Moduły programu' })).toBeHidden()
  await worker.locator('#moj-kolor').getByRole('button', { name: 'Róż', exact: true }).click()
  await expect
    .poll(async () => (await (await worker.request.get(`/api/company-brand?companyId=${COMPANY}`)).json()).mine)
    .toMatch(/^#/)
  const bossBrand = await (await boss.request.get(`/api/company-brand?companyId=${COMPANY}`)).json()
  expect(bossBrand.mine ?? null).toBeNull()
  expect(bossBrand.color).toBe(bossBrand.company)

  // 2) Pracownik ogląda samouczek i prosi szefa; moduł zostaje wyłączony
  const ask = worker.locator('#popros')
  await ask.getByLabel('Szukaj modułu do włączenia').fill('niezgodn')
  // Szukanie pokazuje też „Karty produktów” (opis mówi o niezgodnościach), więc klikamy w wierszu tego modułu
  const row = ask.locator('.divide-y > div').filter({ has: worker.getByText(LABEL, { exact: true }) })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Zobacz, jak działa' }).click()
  await expect(worker.getByRole('dialog').getByText(/Krok/)).toBeVisible()
  await worker.keyboard.press('Escape')
  await row.getByRole('button', { name: 'Poproś szefa' }).click()
  await worker
    .getByRole('dialog')
    .getByLabel(/Do czego Ci się przyda/)
    .fill('Mamy dużo reklamacji')
  await worker.getByRole('button', { name: 'Wyślij prośbę' }).click()
  await expect(row.getByText('Prośba czeka na decyzję szefa')).toBeVisible()
  expect((await modules())[MODULE]).toBe(false)

  // 3) Szef widzi prośbę i włącza
  await boss.goto('/settings/program#prosby')
  const inbox = boss.locator('#prosby')
  await expect(inbox.getByText(LABEL, { exact: true })).toBeVisible()
  await expect(inbox.getByText(/Mamy dużo reklamacji/)).toBeVisible()
  await inbox.getByRole('button', { name: 'Włącz moduł' }).click()
  await expect(inbox).toBeHidden()
  expect((await modules())[MODULE]).toBe(true)

  // 4) Wyłączenie przełącznikiem pyta, komu: „Tylko u mnie” zostawia moduł w firmie
  const box = boss.locator('#moduly')
  await box.getByLabel('Szukaj modułu').fill('niezgodn')
  await box.getByRole('switch', { name: LABEL }).click()
  await boss.getByRole('alertdialog').getByRole('button', { name: 'Tylko u mnie' }).click()
  await expect(box.getByText('Schowany w Twoim menu')).toBeVisible()
  expect((await modules())[MODULE]).toBe(true)
  const hidden = async (p: Page) =>
    (await (await p.request.get(`/api/user/company-access?companyId=${COMPANY}`)).json()).hiddenModules ?? []
  expect(await hidden(boss)).toContain(MODULE)
  expect(await hidden(worker)).not.toContain(MODULE)

  // Porządek dla innych testów
  await boss.request.put('/api/company-modules/moje', {
    data: { companyId: COMPANY, hidden: { [MODULE]: false } },
    headers,
  })
  await worker.request.put('/api/company-brand', {
    data: { companyId: COMPANY, scope: 'moje', color: null },
    headers,
  })
  await boss.context().close()
  await worker.context().close()
})
