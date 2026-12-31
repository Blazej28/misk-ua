import { expect, test, type Page } from '@playwright/test'

const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const SHOTS = process.env.E2E_ZRZUTY
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: name.startsWith('strona') })
}

// „Wypróbuj demo”: założenie konta demo z kopią danych (lib/demo/server.ts) na bazie ze wszystkimi strażnikami
// (m.in. migracja 372: pozycji wystawionej faktury nie da się dopisać). Demo biura zakłada kilka firm-klientów,
// demo firmy – jedną. Tylko fikcyjne adresy example.test; w e2e nie ma kluczy e-mail, więc bez kodu z e-maila.

async function startDemo(request: import('@playwright/test').APIRequestContext, kind: string) {
  const email = `demo-${kind}-${Date.now()}@e2e.example.test`
  const res = await request.post('/api/demo/start', {
    data: {
      name: `Demo ${kind} e2e`,
      email,
      phone: '600 100 200',
      password: 'Demo-e2e-haslo-123!',
      kind,
      consent: true,
    },
  })
  const body = await res.json()
  expect(res.status(), JSON.stringify(body)).toBe(200)
  expect(body.success).toBe(true)
  expect(body.companyId).toBeTruthy()
  return body as { companyId: string; accountant: boolean }
}

test('„Wypróbuj demo” dla biura rachunkowego zakłada biuro z firmami-klientami', async ({ page }) => {
  const r = await startDemo(page.request, 'biuro')
  expect(r.accountant).toBe(true)
  const me = await page.request.get('/api/auth/session')
  expect(me.ok()).toBe(true)
})

test('„Wypróbuj demo” dla firmy zakłada firmę z wystawionymi fakturami', async ({ page }) => {
  const r = await startDemo(page.request, 'fop3')
  expect(r.accountant).toBe(false)
  const me = await page.request.get('/api/auth/session')
  expect(me.ok()).toBe(true)
})

test('Demo bez rejestracji: jedno kliknięcie, bez danych, sesja demo od razu', async ({ page }) => {
  const res = await page.request.post('/api/demo/guest', { data: { kind: 'tov' } })
  const body = await res.json()
  expect(res.status(), JSON.stringify(body)).toBe(200)
  expect(body.success).toBe(true)
  expect(body.companyId).toBeTruthy()
  expect(body.accountant).toBe(false)
  const me = await page.request.get('/api/auth/session')
  expect(me.ok()).toBe(true)
  const session = await me.json()
  expect(JSON.stringify(session)).toContain('@demo.misk.work')
})

test('Demo bez rejestracji: kontakt podany bez zgody jest odrzucany', async ({ page }) => {
  const res = await page.request.post('/api/demo/guest', { data: { kind: 'fop3', contact: 'jan@e2e.example.test' } })
  expect(res.status()).toBe(400)
})

/** Zgoda na politykę i samouczek nie mogą zasłaniać demo. */
async function readyDemo(page: Page) {
  const { version } = await (await page.request.get('/api/privacy-consent')).json()
  await page.request.post('/api/privacy-consent', { data: { version }, headers: { origin: ORIGIN } })
  const { user } = await (await page.request.get('/api/auth/session')).json()
  await page.addInitScript(id => localStorage.setItem(`misk-tour-welcome:${id}`, 'e2e'), user.id)
  return user.id as string
}

test('Okienko „Porozmawiajmy o Twojej firmie”: samo po 3 minutach, kontakt trafia do leada', async ({ page }) => {
  const res = await page.request.post('/api/demo/guest', { data: { kind: 'tov' } })
  expect(res.status()).toBe(200)
  const id = await readyDemo(page)
  // 2 min 55 s już za nami, brakuje jednego odmierzenia
  await page.addInitScript(uid => {
    if (!localStorage.getItem(`misk-demo-kontakt:${uid}`))
      localStorage.setItem(`misk-demo-kontakt:${uid}`, JSON.stringify({ seconds: 175, shown: 0 }))
  }, id)
  await page.goto('/client')
  const dialog = page.getByRole('dialog', { name: 'Поговорімо про вашу фірму' })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await shot(page, 'demo-okienko')

  await dialog.getByRole('button', { name: 'Не зараз' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Замовити дзвінок' }).click()
  await dialog.getByLabel('Телефон або e-mail').fill('600 100 200')
  await dialog.getByLabel(/Чим ви займаєтеся/).fill('Ремонтна фірма, 6 осіб')
  await dialog.getByRole('button', { name: 'Зранку, 8–12' }).click()
  await dialog.getByRole('button', { name: 'Прошу зателефонувати' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Позначте згоду на контакт')
  await dialog.getByRole('checkbox').click()
  await shot(page, 'demo-okienko-wypelnione')
  await dialog.getByRole('button', { name: 'Прошу зателефонувати' }).click()
  await expect(page.getByRole('dialog', { name: 'Дякуємо, ваш контакт у нас' })).toBeVisible()

  const info = await (await page.request.get('/api/demo/contact')).json()
  expect(info).toMatchObject({ ask: false, needs: 'Ремонтна фірма, 6 осіб' })
})
