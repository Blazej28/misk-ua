import { expect, test } from '@playwright/test'

// Na telefonie (390 px) przewija się najwyżej tabela albo podgląd, nigdy cała strona w bok.
const EKRANY = [
  ['/nimda/aktywnosc', 'Aktywność użytkowników'],
  ['/nimda/bledy', 'Błędy użytkowników'],
  ['/nimda/koszt-wlasny', 'Koszt MiSK'],
  ['/nimda/prowizja-biur', 'Opłata biur'],
] as const

test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })

for (const [url, heading] of EKRANY)
  test(`telefon: ${url} nie przesuwa się w bok`, async ({ page }) => {
    const r = await page.request.post('/api/auth/login', {
      data: { email: 'admin@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
      headers: { origin: process.env.E2E_BASE_URL ?? 'http://localhost:3000' },
    })
    expect(r.status()).toBe(200)
    await page.goto(url)
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible()
    await expect(page.locator('main .animate-spin')).toHaveCount(0)
    // Treść dochodzi po odpowiedzi serwera: szerokość musi się utrzymać, nie tylko mignąć
    await page.waitForTimeout(1500)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(over).toBeLessThanOrEqual(1)
  })
