import { expect, test, type Page } from '@playwright/test'

// Prawy przycisk myszy: wiersz listy = jego menu „⋯” przy kursorze, lewe menu = ukryj / pokaż, reszta ekranu = przyciski
// z nagłówka; w polach i z klawiszem Shift zostaje menu przeglądarki.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const SHOTS = process.env.E2E_ZRZUTY
const TAB = '/invoices/price-list'

test.use({ viewport: { width: 1400, height: 1000 } })

async function enter(page: Page, email: string, id: string, url: string) {
  await page.addInitScript(k => localStorage.setItem(`misk-tour-welcome:${k}`, 'e2e'), id)
  const res = await page.request.post('/api/auth/login', {
    data: { email, password: process.env.E2E_PASSWORD ?? '' },
    headers: { origin: ORIGIN },
  })
  expect(res.status(), await res.text()).toBe(200)
  const state = await (await page.request.get('/api/privacy-consent')).json()
  if (!state.accepted) await page.request.post('/api/privacy-consent', { data: { version: state.version } })
  await page.goto(url)
}
const menu = (page: Page) => page.getByRole('menu').first()
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.waitForTimeout(1500)
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

test('niezapłacone faktury: prawy przycisk otwiera menu faktury przy kursorze', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  await enter(page, 'zaplata@e2e.example.test', 'e2e-zaplata', '/invoices?tab=purchases&unpaid=1')
  const row = page.getByRole('row').filter({ hasText: 'SB/77/2026' })
  await expect(row).toBeVisible()
  const cell = row.getByText('SB/77/2026')
  const box = (await cell.boundingBox())!
  await cell.click({ button: 'right' })
  const m = menu(page)
  await expect(m.getByRole('menuitem', { name: 'Zapłacono częściowo' })).toBeVisible()
  await expect(m.getByRole('menuitem', { name: 'Otwórz w nowej karcie' })).toHaveAttribute('href', /^\//)
  await expect(m.getByRole('menuitem', { name: 'Kopiuj' })).toContainText('SB/77/2026')
  await page.waitForTimeout(300)
  const at = (await m.boundingBox())!
  expect(Math.abs(at.x - (box.x + box.width / 2))).toBeLessThan(12)
  await shot(page, 'faktury')

  // Drugi prawy klik na innej fakturze przenosi menu
  await page.getByRole('row').filter({ hasText: 'BD/501/2026' }).getByText('BD/501/2026').click({ button: 'right' })
  await expect(page.getByRole('menu')).toHaveCount(1)
  await expect(menu(page).getByRole('menuitem', { name: 'Kopiuj' })).toContainText('BD/501/2026')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  // Zwykły klik w „⋯” dalej otwiera menu przy przycisku, bez pozycji prawego przycisku
  const dots = row.getByRole('button', { name: 'Akcje faktury' })
  await dots.click()
  await expect(menu(page).getByRole('menuitem', { name: 'Kopiuj' })).toHaveCount(0)
  await page.waitForTimeout(300)
  const d = (await dots.boundingBox())!
  const n = (await menu(page).boundingBox())!
  expect(Math.abs(n.x + n.width - (d.x + d.width))).toBeLessThan(6)
  await page.keyboard.press('Escape')

  // Karty „Do zapłacenia” nie mają „⋯”: menu z przycisków karty
  await page.goto('/invoices/do-zaplacenia')
  const card = page.getByRole('article', { name: 'Faktura E/2026/99812' })
  await card.getByText('Energia dla Firm S.A.').first().click({ button: 'right' })
  await expect(menu(page).getByRole('menuitem', { name: 'Zapłacono' })).toBeVisible()
  await shot(page, 'do-zaplacenia')
  await menu(page).getByRole('menuitem', { name: 'Zapłacono' }).click()
  await expect(card).toHaveCount(0)
  await page.getByRole('button', { name: 'Відмінити', exact: true }).click()
  await expect(card).toBeVisible()
  expect(errors).toEqual([])
})

test('ekran, pole i Shift: menu ekranu albo menu przeglądarki', async ({ page }) => {
  await enter(page, 'zaplata@e2e.example.test', 'e2e-zaplata', '/invoices/do-zaplacenia')
  const h1 = page.getByRole('heading', { name: 'Do zapłacenia', level: 1 })
  await expect(h1).toBeVisible()
  await expect(page.getByRole('article').first()).toBeVisible()
  await h1.click({ button: 'right' })
  await expect(menu(page).getByRole('menuitem', { name: 'Dodaj faktury' })).toBeVisible()
  await expect(menu(page).getByRole('menuitem', { name: 'Szukaj w programie' })).toBeVisible()
  await shot(page, 'ekran')
  await menu(page).getByRole('menuitem', { name: 'Dodaj faktury' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await h1.click({ button: 'right', modifiers: ['Shift'] })
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('lewe menu: ukryj zakładkę i pokaż ją z powrotem', async ({ page }) => {
  await enter(page, 'wlasciciel@e2e.example.test', 'e2e-wlasciciel', '/client')
  const reset = () =>
    page.request.put('/api/company-modules/moje', {
      data: { companyId: 'e2e-firma', tabs: { [TAB]: false } },
      headers: { origin: ORIGIN },
    })
  expect((await reset()).ok()).toBe(true)
  await page.goto(TAB)
  const link = page.locator(`[data-sidebar="sidebar"] a[href="${TAB}"]`)
  await expect(link).toBeVisible()
  await link.click({ button: 'right' })
  await expect(menu(page).getByRole('menuitem', { name: 'Ukryj w moim menu' })).toBeVisible()
  await shot(page, 'lewe-menu-zakladka')
  await menu(page).getByRole('menuitem', { name: 'Ukryj w moim menu' }).click()
  await expect(page.getByText('Ukryto w Twoim menu')).toBeVisible()
  await expect(link).toHaveCount(0)

  // Grupa menu: „Ukryj w moim menu” z listą i „Pokaż ukryte”
  const group = page.locator('[data-sidebar="menu-button"]', { hasText: 'Sprzedaż' }).first()
  await group.click({ button: 'right' })
  await menu(page).getByRole('menuitem', { name: 'Ukryj w moim menu' }).hover()
  await expect(page.getByRole('menuitem', { name: 'Oferty' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Faktury', exact: true })).toHaveCount(0)
  await shot(page, 'lewe-menu-ukryj')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await group.click({ button: 'right' })
  await menu(page).getByRole('menuitem', { name: 'Pokaż ukryte' }).click()
  await expect(page.getByRole('menuitem', { name: 'Cennik usług i produktów' })).toBeVisible()
  await shot(page, 'lewe-menu-pokaz')
  await page.getByRole('menuitem', { name: 'Cennik usług i produktów' }).click()
  await expect(page.getByText('Pozycja wróciła do menu')).toBeVisible()
  await expect(link).toBeVisible()
})

test('Poczta: podłączenie skrzynki spod prawego przycisku', async ({ page }) => {
  await enter(page, 'wlasciciel@e2e.example.test', 'e2e-wlasciciel', '/poczta')
  const h1 = page.locator('main h1').first()
  await expect(h1).toBeVisible()
  await h1.click({ button: 'right' })
  await expect(menu(page).getByRole('menuitem', { name: /Podłącz skrzynkę|Підключити скриньку/ })).toHaveCount(1)
  await shot(page, 'poczta')
  await menu(page)
    .getByRole('menuitem', { name: /Podłącz skrzynkę|Підключити скриньку/ })
    .click()
  await expect(page.getByRole('dialog')).toBeVisible()
})
