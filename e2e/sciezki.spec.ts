import { expect, test, type Page } from '@playwright/test'
import { IS_UA } from '../lib/country'

// Pięć głównych ścieżek właściciela firmy: logowanie, faktura sprzedaży, zakupy, bank, lista płac.
// Dane: e2e/seed.mjs (fikcyjna firma „Zefir e2e”). Strona nie może się wywrócić ani zgłosić błędu JS.

const EMAIL = 'wlasciciel@e2e.example.test'
const PASSWORD = process.env.E2E_PASSWORD ?? ''
const COMPANY = 'e2e-firma'
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

const errors: string[] = []

/**
 * Firma e2e jest „nowa” (założona przed chwilą), więc po wejściu na Panel klienta pokazuje się okno
 * „Показати вам програму крок за кроком?”. Inne testy je wyłączają (jak po kliknięciu „Później”);
 * samo okno i samouczek sprawdza test „samouczek krok po kroku”.
 */
async function login(page: Page, email = EMAIL, { tourWelcome = false } = {}) {
  if (!tourWelcome)
    await page.addInitScript(() => {
      for (const id of ['e2e-wlasciciel', 'e2e-nowy', 'e2e-osoba', 'e2e-ksiegowa', 'e2e-admin', 'e2e-dwiefirmy'])
        localStorage.setItem(`misk-tour-welcome:${id}`, 'e2e')
    })
  // Logowanie przez API (to samo, które woła formularz): sam formularz sprawdzają testy „logowanie hasłem…” i „błędne hasło…”,
  // a ładowanie strony logowania i panelu przed każdym testem zajmowało prawie połowę czasu e2e.
  const res = await page.request.post('/api/auth/login', {
    data: { email, password: PASSWORD },
    headers: { origin: ORIGIN },
  })
  expect(res.status(), await res.text()).toBe(200)
}

/** Zgoda na politykę prywatności przez API (ścieżkę w oknie sprawdza test logowania). */
async function acceptPrivacy(page: Page) {
  const state = await (await page.request.get('/api/privacy-consent')).json()
  if (state.accepted) return
  const res = await page.request.post('/api/privacy-consent', { data: { version: state.version } })
  expect(res.status(), await res.text()).toBeLessThan(300)
}

/** Ekran otwiera się bez błędu serwera, bez ekranu błędu Next.js i bez wyjątku w przeglądarce. */
async function opens(page: Page, path: string, text: RegExp) {
  const res = await page.goto(path)
  expect(res?.status() ?? 0, `${path}: status`).toBeLessThan(500)
  await expect(page.getByText(text).locator('visible=true').first()).toBeVisible()
  await expect(page.getByText(/Application error|Something went wrong|Wystąpił nieoczekiwany błąd/)).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', e => errors.push(String(e)))
})
test.afterEach(() => {
  expect(errors, 'błędy JavaScript na stronie').toEqual([])
})

test('logowanie hasłem prowadzi do panelu', async ({ page }) => {
  expect(PASSWORD, 'brak E2E_PASSWORD').not.toBe('')
  // Własny użytkownik testu: okno zgody pojawia się przy pierwszym logowaniu niezależnie od kolejności testów
  await page.goto('/login')
  await page.getByLabel('Adres e-mail').fill('nowy@e2e.example.test')
  await page.getByLabel('Hasło', { exact: true }).fill(PASSWORD)
  await page.locator('button[type="submit"]').click()
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 })
  const me = await page.request.get('/api/auth/session')
  expect(me.ok()).toBe(true)
  // Pierwsze logowanie: okno zgody na politykę prywatności (seed czyści wcześniejszą zgodę).
  const dialog = page.getByRole('alertdialog', { name: 'Ochrona Twoich danych' })
  await expect(dialog).toBeVisible({ timeout: 20_000 })
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button', { name: 'Akceptuję' }).click()
  await expect(dialog).toBeHidden()
})

test('błędne hasło nie wpuszcza', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Adres e-mail').fill(EMAIL)
  await page.getByLabel('Hasło', { exact: true }).fill('Zle-haslo-e2e-123!')
  await page.locator('button[type="submit"]').click()
  await expect(page.getByText(/Nieprawidłowy e-mail lub hasło/)).toBeVisible()
  await expect(page).toHaveURL(/\/login/)
})

test('faktura sprzedaży: zapis i widok na liście', async ({ page }) => {
  await login(page)
  await acceptPrivacy(page)
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
  const res = await page.request.post('/api/invoicing/invoices', {
    headers: { origin: ORIGIN },
    data: {
      company_id: COMPANY,
      issue_date: today,
      sale_date: today,
      currency: 'UAH',
      buyer_id_type: 'NONE',
      buyer_name: 'Klient e2e',
      items: [{ name: 'Usługa e2e', quantity: 2, unit_price: 150, vat_rate: '20' }],
    },
  })
  expect(res.status(), await res.text()).toBeLessThan(300)
  await opens(page, '/invoices/sales', /Klient e2e/)
})

test('korekta do zera faktury pobranej z KSeF', async ({ page }) => {
  test.skip(IS_UA, 'moduł tylko PL')
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/invoices/sales', /FV\/E2E\/25/)
  // Klawiaturą: na wąskim ekranie rozwinięty Kalendarz i dymek MiSKi zasłaniają menu „⋯” na końcu wiersza
  await page
    .getByRole('row', { name: /FV\/E2E\/25/ })
    .getByRole('button', { name: 'Akcje faktury' })
    .press('Enter')
  await page.getByRole('menuitem', { name: 'Wystaw korektę' }).press('Enter')
  await expect(page.getByText('Korygowana faktura FV/E2E/25')).toBeVisible()
  await page.getByRole('radio', { name: /Do zera/ }).click()
  await expect(page.getByLabel('Przyczyna korekty')).toHaveValue('Faktura wystawiona pomyłkowo')
  const saved = page.waitForResponse(
    r => r.url().endsWith('/api/invoicing/invoices') && r.request().method() === 'POST',
  )
  await page.getByRole('button', { name: /^Wystaw korektę$/ }).click()
  const res = await saved
  expect(res.status(), await res.text()).toBe(200)
  const { invoice } = await (await page.request.get(`/api/invoicing/invoices/${(await res.json()).id}`)).json()
  expect(invoice).toMatchObject({
    status: 'issued',
    kind: 'KOR',
    corrected_number: 'FV/E2E/25',
    corrected_ksef_number: '41000101-20261125-7F8A13000002-70',
  })
  expect([invoice.net_total, invoice.vat_total, invoice.gross_total].map(Number)).toEqual([-3.41, -0.79, -4.2])

  // Faktura i korekta połączone odnośnikami; razem dają 0, więc nie ma nic do zapłaty
  await opens(page, '/invoices/sales', /FV\/E2E\/25/)
  const fv = page.getByRole('row').filter({ hasText: 'skorygowana do zera' })
  const kor = page.getByRole('row').filter({ hasText: 'rozliczona z fakturą' })
  await expect(fv.getByRole('link', { name: invoice.number })).toHaveAttribute('href', /\/invoices\/sales\//)
  await kor.getByRole('link', { name: 'FV/E2E/25' }).press('Enter')
  await expect(page).toHaveURL(/\/ksef\/00000000-0000-4000-8000-0000000000f1/)
  await expect(page.getByText('Skorygowana do zera, nic do zapłaty')).toBeVisible()
  await expect(page.getByRole('link', { name: invoice.number })).toBeVisible()
})

test('kontrahenci: lista z tokenem użytkownika pokazuje tylko własną firmę', async ({ page }) => {
  await login(page)
  await acceptPrivacy(page)
  const res = await page.request.get(`/api/invoicing/contractors?company_id=${COMPANY}`)
  expect(res.status(), await res.text()).toBe(200)
  const names = ((await res.json()).contractors as { name: string }[]).map(c => c.name)
  expect(names).toContain('Kontrahent e2e')
  expect(names).not.toContain('Cudzy kontrahent e2e')
  const other = await page.request.get('/api/invoicing/contractors?company_id=e2e-inna-firma')
  expect(other.status()).toBe(403)
})

test('edytor faktury: nowa faktura i zapis szkicu', async ({ page }) => {
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/invoices/new', /Nowa faktura/)
  await expect(page.getByRole('button', { name: 'Wystaw fakturę' })).toBeVisible()
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
  const res = await page.request.post('/api/invoicing/invoices', {
    headers: { origin: ORIGIN },
    data: {
      company_id: COMPANY,
      issue_date: today,
      sale_date: today,
      currency: 'UAH',
      buyer_id_type: 'NONE',
      buyer_name: 'Szkic e2e',
      items: [{ name: 'Towar e2e', quantity: 1, unit_price: 99, vat_rate: '20' }],
    },
  })
  expect(res.status(), await res.text()).toBeLessThan(300)
  const { id } = await res.json()
  await opens(page, `/invoices/sales/${id}/edit`, /Zapisz szkic/)
  const buyer = page.locator('input[value="Szkic e2e"]')
  await expect(buyer).toBeVisible()
  await buyer.fill('Szkic e2e poprawiony')
  await page.getByRole('button', { name: 'Zapisz szkic' }).click()
  await expect(page.getByText('Zapisano szkic')).toBeVisible()
})

test('zmiana firmy zamyka projekt poprzedniej firmy, a obca osoba go nie otworzy', async ({ page }) => {
  const project = '/invoices/projects/00000000-0000-4000-8000-0000000000a1'
  await login(page, 'dwiefirmy@e2e.example.test')
  await acceptPrivacy(page)
  const switcher = page.locator('[data-tour="company-switcher"]')
  await opens(page, project, /Budowa Alfa e2e/)
  await expect(switcher).toContainText('Alfa e2e')
  await switcher.press('Enter')
  await page.getByRole('menuitem', { name: /Beta e2e/ }).click()
  await expect(page).toHaveURL(/\/invoices\?tab=projects/)
  await expect(switcher).toContainText('Beta e2e')
  await expect(page.getByText('Budowa Alfa e2e')).toHaveCount(0)
  // Otwarcie z linku, gdy wybrana jest inna firma: nagłówek przełącza się na firmę projektu
  await opens(page, project, /Budowa Alfa e2e/)
  await expect(switcher).toContainText('Alfa e2e')
  // Osoba spoza firmy: serwer odmawia
  // Otwarta strona sprawdza sesję w tle; spóźniona odpowiedź 401 bez ciasteczka skasowałaby sesję z nowego logowania
  await page.goto('/icons/misk-a-32.png')
  await page.context().clearCookies()
  await login(page)
  expect((await page.request.get('/api/projects/00000000-0000-4000-8000-0000000000a1')).status()).toBe(403)
})

test('zakupy otwierają się', async ({ page }) => {
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/invoices?tab=purchases', /Faktury zakupowe/)
  await opens(page, '/invoices/cost', /Dodaj fakturę kosztową/)
})

test('rachunki firmy otwierają się', async ({ page }) => {
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/invoices/bank', /Rachunki firmy|Rachunek/)
})

test('listy płac otwierają się', async ({ page }) => {
  test.skip(IS_UA, 'moduł tylko PL')
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/hr/payroll', /Listy płac|Płace/)
})

test('moje dokumenty: lista, podgląd i dodawanie', async ({ page }) => {
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/client/documents', /Moje dokumenty/)
  await page.getByText('umowa-najmu-e2e.pdf').first().click()
  await expect(page.getByRole('dialog')).toContainText('umowa-najmu-e2e.pdf')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Dodaj dokument' }).click()
  await expect(page.getByRole('dialog', { name: 'Dodaj dokument' })).toBeVisible()
})

test('kreator „Załóż ze mną firmę” otwiera pierwszy krok', async ({ page }) => {
  test.skip(IS_UA, 'moduł tylko PL')
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/zaloz-firme', /Załóż ze mną firmę/)
  await expect(page.getByText('Opowiedz o swoim pomyśle')).toBeVisible()
})

test('prywatne: konto prywatne i zakładki zeznania', async ({ page }) => {
  test.skip(IS_UA, 'moduł tylko PL')
  await login(page, 'osoba@e2e.example.test')
  await acceptPrivacy(page)
  await page.goto('/prywatne')
  const create = page.getByRole('button', { name: 'Załóż konto prywatne' })
  const tabs = page.getByRole('button', { name: 'Historia zeznań' })
  await expect(create.or(tabs).first()).toBeVisible({ timeout: 20_000 })
  if (await create.isVisible()) {
    await create.click()
    await page.getByRole('button', { name: 'Załóż konto', exact: true }).click()
    await expect(tabs).toBeVisible({ timeout: 20_000 })
  }
  for (const tab of ['Dokumenty i UPO', 'Historia zeznań', 'e-Urząd Skarbowy', 'Moje zeznanie']) {
    await page.getByRole('button', { name: tab }).click()
    await expect(page.getByText(/Application error|Wystąpił nieoczekiwany błąd/)).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: 'Zapisz wersję roboczą' })).toBeVisible()
})

test('poczta otwiera się i pozwala podłączyć skrzynkę', async ({ page }) => {
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/poczta', /Poczta/)
  // Firma ma od razu „Adres MiSK firmy”; własną skrzynkę podłącza się z menu wyboru skrzynki
  await page
    .getByRole('main')
    .getByRole('button', { name: /Адреса MiSK фірми/ })
    .click()
  await page.getByRole('menuitem', { name: /Podłącz skrzynkę|Підключити скриньку/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('ZUS klientów (księgowa): lista i okna zgłoszeń, IWA, stanu rozliczeń', async ({ page }) => {
  test.skip(IS_UA, 'moduł tylko PL')
  await login(page, 'ksiegowa@e2e.example.test')
  await acceptPrivacy(page)
  await opens(page, '/companies/zus', /ZUS klientów/)
  await expect(page.getByRole('main').getByText('Zefir e2e sp. z o.o.', { exact: true }).last()).toBeVisible()
  for (const [button, title] of [
    // Dopisek pojawia się, gdy inny test zatrudni w tej firmie osobę do zgłoszenia
    [/^Zgłoszenia ZUA \/ ZWUA(\s*\d+ do wysłania)?$/, /ZUA/],
    ['ZUS IWA (roczna)', /IWA/],
    ['Wgraj stan rozliczeń', /Stan rozliczeń|stan rozliczeń/],
  ] as const) {
    await page.getByRole('button', { name: button, exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText(title)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})

test('pulpit klienta: kafelki miesiąca i lista faktur', async ({ page }) => {
  await login(page)
  await acceptPrivacy(page)
  await opens(page, '/client', /Zefir e2e/)
  await page.getByRole('button', { name: 'Poprzedni miesiąc' }).first().click()
  await page.getByRole('button', { name: 'Następny miesiąc' }).first().click()
  for (const tile of [/^Sprzedaż/, /^Zakupy/]) {
    const button = page.getByRole('button', { name: tile }).first()
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
  }
})

test('samouczek krok po kroku: propozycja dla nowej firmy, kroki i zamknięcie', async ({ page }) => {
  await login(page, EMAIL, { tourWelcome: true })
  await acceptPrivacy(page)
  await opens(page, '/client', /Zefir e2e/)
  const welcome = page.getByRole('dialog', { name: 'Показати вам програму крок за кроком?' })
  await expect(welcome).toBeVisible({ timeout: 15_000 })
  await welcome.getByRole('button', { name: 'Показати програму' }).click()
  const card = page.locator('[data-tour-ui][role="dialog"]')
  await expect(card).toContainText('krok 1 z')
  // MiSKa stoi obok karty; głos wyłącza się i włącza w karcie
  await expect(page.locator('[data-tour-guide="postac"]')).toBeVisible()
  await card.getByRole('button', { name: 'Wyłącz głos MiSKi' }).click()
  await expect(card.getByRole('button', { name: 'Włącz głos MiSKi' })).toBeVisible()
  await card.getByRole('button', { name: 'Dalej' }).click()
  await expect(card).toContainText('krok 2 z')
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  // Lista samouczków pod czapką w górnym pasku
  await page.getByRole('button', { name: 'Samouczki krok po kroku' }).click()
  await expect(page.getByRole('dialog')).toContainText('Wystaw pierwszą fakturę')
})

test('panel superadmina: zakładki i okna', async ({ page }) => {
  // MISK_SUPERADMIN_2FA=off w środowisku testowym – bez 2FA konto ma pełną rolę super_admin.
  await login(page, 'admin@e2e.example.test')
  await acceptPrivacy(page)
  await opens(page, '/nimda', /Panel Super Admina/)
  for (const tab of [
    'Użytkownicy',
    'Księgowe',
    'Ustawienia',
    'Kody referencyjne',
    'Routing powiadomień',
    'Wszystkie firmy',
  ]) {
    await page.getByRole('tab', { name: new RegExp(tab) }).click()
    await expect(page.getByRole('tab', { name: new RegExp(tab) })).toHaveAttribute('aria-selected', 'true')
  }
  const row = page.getByRole('row', { name: /Zefir e2e/ })
  await row.getByRole('button').last().click()
  await page.getByRole('menuitem', { name: 'Zarządzaj użytkownikami' }).click()
  await expect(page.getByRole('dialog')).toContainText('Zefir e2e')
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: /Użytkownicy/ }).click()
  await page.getByRole('button', { name: 'Dodaj użytkownika' }).click()
  await expect(page.getByRole('dialog')).toContainText('Utwórz nowego użytkownika')
})

test('testowa firma superadmina: jedno kliknięcie, wszystkie moduły, bez powodu wejścia i wpisu w dzienniku', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await login(page, 'admin@e2e.example.test')
  await acceptPrivacy(page)
  // Wejścia do firm (kind 'wejscie'); samo włączenie testowej firmy zostaje w dzienniku zmian superadmina
  const entries = async () => {
    const j = await (await page.request.get('/api/nimda/dziennik-superadmina')).json()
    return (j.entries as { kind: string }[]).filter(e => e.kind === 'wejscie').length
  }
  const before = await entries()

  // „Tryb użytkownika” z Panelu superadmina bez wybranej własnej firmy: od razu testowa firma
  await opens(page, '/nimda', /Panel Super Admina/)
  await page.getByRole('button', { name: /Tryb: Panel superadmina/ }).click()
  await page.getByRole('menuitem', { name: /Tryb użytkownika/ }).click()
  await page.waitForURL(/\/client/, { timeout: 60_000 })
  await expect(page.getByText(/^Демо: |^Demo: /)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Wejście do firmy jako obsługa MiSK')).toHaveCount(0)

  // Wszystkie moduły włączone (w zwykłym demo część jest wyłączona)
  const me = await (await page.request.get('/api/auth/session')).json()
  const list = await page.request.get(`/api/company?userId=${me.user.id}`)
  const companies = (await list.json()).companies as { id: string }[]
  expect(companies).toHaveLength(1)
  const mods = await (await page.request.get(`/api/company-modules?companyId=${companies[0].id}`)).json()
  expect(Object.keys(mods.modules).length).toBeGreaterThan(20)
  expect(
    Object.entries(mods.modules)
      .filter(([, on]) => !on)
      .map(([m]) => m),
  ).toEqual([
    // moduły wyłączone w wersji UA (lib/country/ua/pl-only.ts)
    'work_agency',
    'legalization',
  ])

  // Superadmin nie widzi okna zgody także w testowej firmie
  await expect(page.getByText('Ochrona Twoich danych')).toHaveCount(0)
  // Zachęta do konta prywatnego (otwiera się po 1,5 s) nie zasłania przycisków w testowej firmie
  await page.waitForTimeout(3_000)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Повернутися до панелі адміністратора' }).click()
  await page.waitForURL(/\/nimda/, { timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Testowa firma' })).toBeVisible({ timeout: 30_000 })
  expect(await entries()).toBe(before)
})

test('moje finanse: rachunek zapłacony z wyciągu, wydatki z konta, budżet, przychód i samouczek z linku', async ({
  page,
}) => {
  test.skip(IS_UA, 'moduł tylko PL')
  await login(page, 'osoba@e2e.example.test')
  await acceptPrivacy(page)
  const headers = { origin: ORIGIN }
  await page.request.post('/api/konto-prywatne', {
    headers,
    data: { action: 'create', first_name: 'Anna', last_name: 'Prywatna' },
  })
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })
  const api = '/api/konto-prywatne/wydatki'
  // Dwa rachunki do zapłaty (różne kwoty przy każdym uruchomieniu): jeden będzie widać na wyciągu
  const zl = 100 + Math.floor(Math.random() * 800)
  const nr = `${Date.now()}`
  for (const [seller, amount] of [
    [`Orange ${nr}`, `${zl},11`],
    [`Gazownia ${nr}`, `${zl},22`],
  ]) {
    const add = await page.request.post(api, {
      headers,
      data: { action: 'manual', doc_date: day, amount, seller, category: 'dom' },
    })
    const { expense } = await add.json()
    const paid = await page.request.patch(api, {
      headers,
      data: { id: expense.id, payment_status: 'do_zaplaty', due_date: day },
    })
    expect(paid.ok()).toBeTruthy()
  }
  // Link do wysłania uruchamia samouczek
  await page.goto('/prywatne?samouczek=1')
  const card = page.locator('[data-tour-ui][role="dialog"]')
  await expect(card).toContainText('To jest Twoje konto prywatne', { timeout: 20_000 })
  await card.getByRole('button', { name: 'Dalej' }).click()
  await expect(card).toContainText('Twój adres na rachunki')
  await card.getByRole('button', { name: 'Zamknij', exact: true }).click()
  await expect(card).toHaveCount(0)

  const bills = page.locator('[data-tour="personal-bills"]')
  await expect(bills).toContainText(`Orange ${nr}`)
  await expect(bills).toContainText(`Gazownia ${nr}`)
  // Wyciąg CSV: zapłata za telefon i zakupy
  await page.locator('[data-tour="personal-bank"] input[type="file"]').setInputFiles({
    name: `wyciag-${nr}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from(
      `Data operacji;Kwota;Waluta;Nadawca / Odbiorca;Tytuł\n${day};-${zl},11;PLN;Orange ${nr};Telefon\n${day};-${zl},33;PLN;Biedronka ${nr};Zakupy kartą\n`,
    ),
  })
  await expect(bills).not.toContainText(`Orange ${nr}`, { timeout: 20_000 })
  await expect(bills).toContainText(`Gazownia ${nr}`)
  // Zakup z karty do wydatków
  await page.getByRole('checkbox', { name: `Zaznacz: Biedronka ${nr}` }).check()
  await page.getByRole('button', { name: 'Dodaj do wydatków (1)' }).click()
  await expect(page.locator('[data-tour="personal-expenses"]')).toContainText(`Biedronka ${nr}`)
  // Budżet i przychód
  const budget = page.locator('[data-tour="personal-budget"]')
  await budget.getByRole('button', { name: /Zaplanuj budżet|Zmień budżet/ }).click()
  await page
    .getByRole('dialog')
    .getByLabel(/Zakupy spożywcze/)
    .fill('50')
  await page.getByRole('button', { name: 'Zapisz budżet' }).click()
  await expect(budget).toContainText('Ponad plan')
  await budget.getByRole('button', { name: 'Dodaj przychód' }).click()
  await page.getByLabel('Kwota na rękę (грн)').fill('9000')
  await page.getByRole('button', { name: 'Zapisz przychód' }).click()
  await expect(budget).toContainText('Przychody:')
  await bills
    .getByRole('listitem')
    .filter({ hasText: `Gazownia ${nr}` })
    .getByRole('button', { name: 'Zapłacone' })
    .click()
  await expect(bills).not.toContainText(`Gazownia ${nr}`)
})
