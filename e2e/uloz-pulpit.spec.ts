import { expect, test } from '@playwright/test'

// „Ułóż pulpit”: zwinięcie, ukrycie i kolejność kart zapisują się na koncie (inna przeglądarka widzi to samo).
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const headers = { origin: ORIGIN }

test('karty pulpitu: zwiń, ukryj, przesuń i przywróć układ domyślny', async ({ page, browser }) => {
  const enter = async (p: typeof page) => {
    await p.addInitScript(() => localStorage.setItem('misk-tour-welcome:e2e-powiazane', 'e2e'))
    const login = await p.request.post('/api/auth/login', {
      data: { email: 'powiazane@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
      headers,
    })
    expect(login.status()).toBe(200)
    const consent = await (await p.request.get('/api/privacy-consent')).json()
    if (!consent.accepted) await p.request.post('/api/privacy-consent', { data: { version: consent.version }, headers })
    await p.goto('/client')
  }
  const saved = () => page.waitForResponse(r => r.url().includes('/api/user/pulpit') && r.request().method() === 'PUT')
  await enter(page)
  try {
    const setup = page.locator('[data-widget="konfiguracja"]')
    let put = saved()
    await setup.getByRole('button', { name: 'Zwiń: Konfiguracja konta' }).click()
    expect((await put).ok()).toBe(true)
    await expect(setup.getByRole('button', { name: 'Konfiguracja konta', exact: true })).toBeVisible()
    await expect(page.locator('[data-tour="setup-progress"]')).toBeHidden()

    await page.getByRole('button', { name: 'Ułóż pulpit' }).click()
    const dialog = page.getByRole('dialog')
    put = saved()
    await dialog.getByRole('switch', { name: 'Pokaż: Historia rozliczeń' }).click()
    expect((await put).ok()).toBe(true)
    // Przeciągnięcie za uchwyt na samą górę listy
    const row = dialog.locator('li[data-id="konfiguracja"]')
    const grip = (await row.locator('span').first().boundingBox())!
    const top = (await dialog.locator('li').first().boundingBox())!
    put = saved()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + 10, top.y + 2, { steps: 12 })
    await page.mouse.up()
    expect((await put).ok()).toBe(true)
    await expect(dialog.locator('li').first()).toHaveAttribute('data-id', 'konfiguracja')
    await dialog.getByRole('button', { name: 'Gotowe' }).click()
    await expect(page.locator('[data-widget="rozliczenia"]')).toHaveCount(0)

    const other = await browser.newContext({ baseURL: ORIGIN })
    const phone = await other.newPage()
    await enter(phone)
    await expect(phone.locator('[data-widget]').first()).toHaveAttribute('data-widget', 'konfiguracja')
    await expect(phone.locator('[data-widget="rozliczenia"]')).toHaveCount(0)
    await other.close()

    await page.getByRole('button', { name: 'Ułóż pulpit' }).click()
    put = saved()
    await dialog.getByRole('button', { name: 'Przywróć domyślny' }).click()
    expect((await put).ok()).toBe(true)
    await dialog.getByRole('button', { name: 'Gotowe' }).click()
    await expect(page.locator('[data-widget="rozliczenia"]')).toBeVisible()
  } finally {
    await page.request.put('/api/user/pulpit', { data: { layout: {} }, headers })
  }
})
