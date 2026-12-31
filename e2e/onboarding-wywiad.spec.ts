import { expect, test, type Page } from '@playwright/test'

// Krok „O Twojej firmie”: wyraźny postęp i „czy mogę iść dalej”, mikrofon nagrywa do drugiego kliknięcia.
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const SHOTS = process.env.E2E_ZRZUTY

const OPIS =
  'Jestem firmą budowlaną, prowadzę jednoosobową działalność i zatrudniam 11 pracowników. Świadczymy usługi głównie dla kilku większych firm na terenie Polski i Niemiec.'
const row = (covered: string[], extra: object = {}) => ({
  status: 'in_progress',
  required: true,
  company_confirmed_at: '2026-12-28T08:00:00Z',
  conversation: [
    { role: 'user', text: OPIS },
    { role: 'ai', text: 'Opisz proszę krok po kroku jedno ostatnie zlecenie: jak klient się do Ciebie zgłosił?' },
  ],
  suggested_modules: null,
  interview: { coverage: Object.fromEntries(covered.map(k => [k, true])), topic: 'activities' },
  ...extra,
})

async function enter(page: Page, state: object, addons: string[] = []) {
  // Sztuczne rozpoznawanie mowy: test sam podaje słowa i kończy sesję tak, jak przeglądarka po ciszy
  await page.addInitScript(() => {
    localStorage.setItem('misk-tour-welcome:e2e-wlasciciel', 'e2e')
    const w = window as unknown as Record<string, unknown>
    w.__mowa = { starty: 0 }
    const m = w.__mowa as { starty: number; r?: Record<string, (e?: unknown) => void> }
    w.SpeechRecognition = class {
      start() {
        m.starty++
        m.r = this as never
      }
      stop() {
        ;(this as never as { onend: () => void }).onend()
      }
      abort() {}
    }
  })
  const res = await page.request.post('/api/auth/login', {
    data: { email: 'wlasciciel@e2e.example.test', password: process.env.E2E_PASSWORD ?? '' },
    headers: { origin: ORIGIN },
  })
  expect(res.status(), await res.text()).toBe(200)
  const consent = await (await page.request.get('/api/privacy-consent')).json()
  if (!consent.accepted) await page.request.post('/api/privacy-consent', { data: { version: consent.version } })
  await page.route('**/api/onboarding?*', r =>
    r.fulfill({ json: { ready: true, blocked: false, canComplete: true, row: state, company: null, addons } }),
  )
  await page.goto('/onboarding')
  await expect(page.getByRole('list', { name: 'Kroki onboardingu' })).toBeVisible()
}
const say = (page: Page, text: string) =>
  page.evaluate(t => {
    const m = (window as never as { __mowa: { r: { onresult: (e: unknown) => void } } }).__mowa
    const result = Object.assign([{ transcript: t }], { isFinal: true })
    m.r.onresult({ resultIndex: 0, results: [result] })
  }, text)
const silence = (page: Page) =>
  page.evaluate(() => (window as never as { __mowa: { r: { onend: () => void } } }).__mowa.r.onend())
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
}

test('O Twojej firmie: brakuje tematów – ekran mówi, żeby zostać, i czego brakuje', async ({ page }) => {
  await enter(page, row(['people']))
  await expect(page.getByText('MiSKa zna już 1 z 6 tematów')).toBeVisible()
  await expect(page.getByText('Zostań jeszcze na tym kroku')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dalej: zobacz swój panel' })).toBeDisabled()
  await shot(page, 'brakuje')
})

test('O Twojej firmie: wymagane tematy opisane – można iść dalej', async ({ page }) => {
  await enter(page, row(['people', 'activities', 'problems', 'customers']))
  await expect(page.getByText('Możesz już przejść dalej')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dalej: zobacz swój panel' })).toBeEnabled()
  await shot(page, 'mozna-dalej')
})

test('O Twojej firmie: pierwszy opis z podpowiedziami tematów', async ({ page }) => {
  await enter(page, row([], { conversation: [], interview: null }))
  await expect(page.getByText('Napisz o tych sprawach:')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Надіслати опис' })).toBeDisabled()
  await shot(page, 'start')
})

test('mikrofon nie wyłącza się po ciszy i nie kasuje poprawek z klawiatury', async ({ page }) => {
  await enter(page, row(['people']))
  const field = page.getByRole('textbox', { name: 'Twoja odpowiedź' })
  await page.getByRole('button', { name: 'Mów, a program zapisze' }).click()
  // Wynik, koniec sesji (po ciszy) i wynik następnej sesji, zanim pole zdąży się odświeżyć: słowa nie mogą zginąć
  await page.evaluate(() => {
    type Rec = { onresult: (e: unknown) => void; onend: () => void }
    const m = (window as never as { __mowa: { r: Rec } }).__mowa
    const result = (t: string) => ({
      resultIndex: 0,
      results: [Object.assign([{ transcript: t }], { isFinal: true })],
    })
    m.r.onresult(result('ćwiczenie wypłat'))
    m.r.onend()
    m.r.onresult(result('raz w miesiącu'))
  })
  const stop = page.getByRole('button', { name: 'Zakończ nagrywanie' })
  await expect(stop).toBeVisible()
  await shot(page, 'nagrywa')
  await expect(field).toHaveValue('ćwiczenie wypłat raz w miesiącu')
  await field.fill('liczenie wypłat raz w miesiącu')
  await silence(page)
  await say(page, 'w Excelu')
  await expect(field).toHaveValue('liczenie wypłat raz w miesiącu w Excelu')
  await stop.click()
  await expect(page.getByRole('button', { name: 'Mów, a program zapisze' })).toBeVisible()
  await expect(field).toHaveValue('liczenie wypłat raz w miesiącu w Excelu')
})
