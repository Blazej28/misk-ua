import { expect, test } from '@playwright/test'

// Jedna zakładka znika z menu bez wyłączania modułu i wraca przyciskiem „Przywróć”; ekran działa cały czas.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const HREF = '/invoices/price-list'
const LABEL = 'Cennik usług i produktów'

test.use({ viewport: { width: 1300, height: 1000 } })

for (const s of [
  { name: 'moje menu', id: '#moje-zakladki', sw: 'w moim menu', url: '/api/company-modules/moje', field: 'hiddenTabs' },
  { name: 'cała firma', id: '#zakladki', sw: 'w menu firmy', url: '/api/company-modules', field: 'companyHiddenTabs' },
])
  test(`ukrycie i przywrócenie zakładki: ${s.name}`, async ({ page }) => {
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
    const reset = await page.request.put(s.url, { data: { companyId: 'e2e-firma', tabs: { [HREF]: false } }, headers })
    expect(reset.ok(), await reset.text()).toBe(true)
    const hidden = async () =>
      (await (await page.request.get('/api/user/company-access?companyId=e2e-firma')).json())[s.field] as string[]

    await page.goto('/settings/program')
    const box = page.locator(s.id)
    await box.getByLabel('Szukaj zakładki').fill('cennik')
    const sw = box.getByRole('switch', { name: `${LABEL} ${s.sw}` })
    await expect(sw).toBeChecked()
    await sw.click()
    await expect(box.getByRole('button', { name: `Przywróć: ${LABEL}` })).toBeEnabled()
    expect(await hidden()).toContain(HREF)

    // Ekran działa pod linkiem mimo ukrycia
    await page.goto(HREF)
    await expect(page).toHaveURL(new RegExp(HREF))
    await expect(page.getByText('jest wyłączony')).toBeHidden()

    await page.goto('/settings/program')
    await box.getByRole('button', { name: `Przywróć: ${LABEL}` }).click()
    await expect(box.getByRole('button', { name: `Przywróć: ${LABEL}` })).toBeHidden()
    await expect.poll(hidden).not.toContain(HREF)
  })
