import { expect, test, type Page } from '@playwright/test'

// Nowy układ (flaga workspace_v2): menu firmy i biura, dolny pasek na telefonie, powrót do klasycznego i awaryjny wyłącznik.
const PASSWORD = process.env.E2E_PASSWORD ?? ''
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const headers = { origin: ORIGIN }

async function login(page: Page, user: string) {
  await page.addInitScript(id => localStorage.setItem(`misk-tour-welcome:${id}`, 'e2e'), `e2e-${user}`)
  const res = await page.request.post('/api/auth/login', {
    data: { email: `${user}@e2e.example.test`, password: PASSWORD },
    headers,
  })
  expect(res.status(), await res.text()).toBe(200)
  const state = await (await page.request.get('/api/privacy-consent')).json()
  if (!state.accepted) await page.request.post('/api/privacy-consent', { data: { version: state.version } })
}
const setLayout = async (page: Page, enabled: boolean) => {
  const res = await page.request.post('/api/user/features', { data: { flag: 'workspace_v2', enabled }, headers })
  expect(res.status(), await res.text()).toBe(200)
}
const menuTitles = (page: Page, menu: string) =>
  page.locator(`[data-ws-menu="${menu}"] > [data-ws-section] > [data-sidebar="menu-button"]`)

const errors: string[] = []
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', e => errors.push(String(e)))
})
test.afterEach(() => expect(errors, 'błędy JavaScript na stronie').toEqual([]))

test('firma: przełączenie z klasycznego na nowy układ i z powrotem na tej samej stronie', async ({ page }) => {
  await login(page, 'wlasciciel')
  await setLayout(page, false)
  // „Agencja pracy” ma własny dział w menu, gdy firma ma ten moduł
  const modules = await page.request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { hr: true, work_agency: true } },
    headers,
  })
  expect(modules.status(), await modules.text()).toBe(200)
  await page.goto('/client/documents')
  await expect(page.locator('[data-nav-group="invoices"]')).toBeVisible()
  await expect(page.locator('[data-ws-menu]')).toHaveCount(0)

  await page.getByTitle('Właściciel e2e', { exact: true }).click()
  await page.getByRole('menuitem', { name: 'Nowy układ' }).click()
  await expect(menuTitles(page, 'firm')).toHaveText([
    'Dziś',
    'Dokumenty',
    'Sprzedaż',
    'Koszty',
    'Pieniądze',
    'Operacje',
    'Więcej',
  ])
  await expect(page).toHaveURL(/\/client\/documents/)
  await expect(page.locator('[data-ws-section="ws-docs"] a[aria-current="page"]')).toBeVisible()

  // Rozwinięcie działu klawiaturą i przejście do ekranu
  await page.getByRole('button', { name: 'Sprzedaż: pokaż listę' }).press('Enter')
  await page.locator('[data-ws-section="ws-sales"]').getByRole('link', { name: 'Oferty' }).click()
  await expect(page).toHaveURL(/\/invoices\/offers/)

  await page.goto('/settings')
  await page.getByRole('button', { name: 'Klasyczny układ' }).click()
  await expect(page.locator('[data-nav-group="invoices"]')).toBeVisible()
  await expect(page.locator('[data-ws-menu]')).toHaveCount(0)
})

test('biuro: osobno sprawy wszystkich klientów i wybrany klient', async ({ page }) => {
  await login(page, 'ksiegowa')
  await setLayout(page, true)
  await page.goto('/companies/statusy')
  await expect(menuTitles(page, 'office')).toHaveText([
    'Dziś',
    'Klienci',
    'Dokumenty i wyjątki',
    'Terminy',
    'Komunikacja',
    'Biuro',
  ])
  const client = page.locator('[data-ws-menu="client"]')
  await expect(client.getByText('Zefir e2e')).toBeVisible()
  await expect(client.locator('[data-ws-section="bank"]')).toHaveCount(0)
  await client.getByRole('button', { name: 'Wybrany klient' }).click()
  await client.locator('[data-ws-section="bank"] > a').click()
  await expect(page).toHaveURL(/\/invoices\/bank/)
  await setLayout(page, false)
})

test('telefon: „+ Skanuj” otwiera dodawanie dokumentu jednym dotknięciem', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await login(page, 'wlasciciel')
  await setLayout(page, true)
  await page.goto('/client')
  const bar = page.getByRole('navigation', { name: 'Nawigacja' })
  await expect(bar.getByRole('link')).toHaveText(['Dziś', 'Dokumenty', '+ Skanuj', 'Pieniądze'])
  await bar.getByRole('link', { name: '+ Skanuj' }).click()
  await expect(page).toHaveURL(/\/client\/documents/)
  await expect(page.locator('#fileInput')).toBeAttached()
  // Bez przewijania w bok
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await setLayout(page, false)
})

test('awaryjny wyłącznik: wszyscy wracają do klasycznego układu, wybór osoby zostaje zapisany', async ({ page }) => {
  await login(page, 'wlasciciel')
  await setLayout(page, true)
  const admin = await page.context().browser()!.newContext({ baseURL: ORIGIN })
  const adminPage = await admin.newPage()
  await login(adminPage, 'admin')
  // Prawdziwy ekran superadmina, tak jak przy awarii
  const mode = async (label: string) => {
    await adminPage.goto('/nimda/nowy-uklad')
    const radio = adminPage.getByRole('radiogroup').first().getByRole('radio', { name: label })
    await radio.click()
    await expect(radio).toBeChecked()
  }
  try {
    await mode('Wyłączone u wszystkich')
    await page.goto('/client')
    await expect(page.locator('[data-nav-group="invoices"]')).toBeVisible()
    await expect(page.locator('[data-ws-menu]')).toHaveCount(0)
    const denied = await page.request.post('/api/user/features', {
      data: { flag: 'workspace_v2', enabled: true },
      headers,
    })
    expect(denied.status()).toBe(403)
  } finally {
    await mode('Dla chętnych')
  }
  await page.goto('/client')
  await expect(page.locator('[data-ws-menu="firm"]')).toBeVisible()
  await setLayout(page, false)
  await admin.close()
})

test('firma „Dziś”: sprawy do decyzji bez przewijania, liczby zgodne z listami', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page, 'dzis')
  await setLayout(page, true)
  await page.goto('/client')
  const today = page.locator('[data-today="firm"]')
  await expect(today.getByText('9 прострочених рахунків постачальників')).toBeVisible()
  await expect(today.getByText('wszystkie źródła')).toBeVisible()
  const third = today.locator('section[aria-labelledby="decyzje"] li').nth(2)
  const box = await third.boundingBox()
  expect(box!.y + box!.height, 'trzy sprawy nad linią 650 px').toBeLessThanOrEqual(650)
  await today.getByRole('link', { name: 'Otwórz faktury' }).click()
  await expect(page).toHaveURL(/tab=purchases.*po_terminie=1/)
  await expect(page.getByText(/KOSZT\/\d/).locator('visible=true')).toHaveCount(9)
  await page.goBack()

  // Awaria źródła: nazwane, bez „Nic nie czeka” i bez zera
  await page.route('**/api/client/purchases-due*', r => r.fulfill({ status: 500, json: { error: 'x' } }))
  await page.route('**/api/invoicing/invoices?*', r => r.abort())
  await page.goto('/client')
  await expect(today.getByText(/Nie udało się potwierdzić: /)).toContainText('рахунки постачальників, борги клієнтів')
  await expect(today.getByText('Nic nie czeka')).toHaveCount(0)
  await expect(today.getByRole('link', { name: /Klienci po terminie/ })).toContainText('Nie udało się potwierdzić')
  await setLayout(page, false)
})

test('klasyczny Panel klienta: ramka z podatkiem od księgowej na górze, znika po „Zapłacone”', async ({ page }) => {
  await login(page, 'dzis')
  await setLayout(page, false)
  await page.goto('/client')
  const banner = page.locator('[data-tax-due-banner]')
  await expect(banner).toContainText(/Podatki do zapłaty: [12]00,00/)
  await expect(banner).toContainText('po terminie')
  await banner.getByRole('link', { name: 'Zobacz i zapłać' }).click()
  const card = page.locator('#do-zaplaty')
  await card.getByRole('button', { name: 'Zapłacone', exact: true }).click()
  await expect(banner).toHaveCount(0)
  await card.getByRole('button', { name: 'Cofnij' }).click()
  await expect(banner).toBeVisible()
})

test('firma „Dziś”: po zmianie firmy nie widać poprzedniej, „Wróć do” przywraca ją jednym kliknięciem', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page, 'dzis')
  await setLayout(page, true)
  await page.goto('/client')
  const today = page.locator('[data-today="firm"]')
  const first = (await today.locator('header p').first().textContent())!
  const other = first === 'Gamma e2e' ? 'Klient e2e 02' : 'Gamma e2e'
  await page.locator('[data-tour="company-switcher"]').first().click()
  await page.getByRole('menuitem', { name: new RegExp(other) }).click()
  await expect(today.locator('header p').first()).toHaveText(other)
  await page.getByRole('button', { name: `Wróć do: ${first}` }).click()
  await expect(today.locator('header p').first()).toHaveText(first)
  await setLayout(page, false)
})

test('biuro „Dziś”: jedna kolejka klientów, strony, filtry w adresie i powrót do tego samego miejsca', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page, 'kolejka')
  await setLayout(page, true)
  await page.goto('/')
  const today = page.locator('[data-today="office"]')
  await expect(today.getByText('Wszyscy klienci (30)')).toBeVisible()
  const queue = today.locator('[data-queue-total]')
  // 30 klientów z niezapłaconym podatkiem, jedna lista braków, jedna paczka 9 faktur z KSeF
  await expect(queue).toHaveAttribute('data-queue-total', '32')
  await expect(queue.getByRole('listitem')).toHaveCount(25)
  const box = await queue.getByRole('listitem').first().boundingBox()
  expect(box!.y + box!.height, 'pierwsza sprawa nad linią 650 px').toBeLessThanOrEqual(650)
  await queue.getByRole('button', { name: 'Następne' }).click()
  await expect(page).toHaveURL(/strona=2/)
  await expect(queue.getByRole('listitem')).toHaveCount(7)

  await today.getByRole('button', { name: /Pilne/ }).click()
  await expect(queue).toHaveAttribute('data-queue-total', '5')
  await queue.getByRole('link', { name: 'Klient e2e 03' }).click()
  await expect(page).toHaveURL(/\/companies\/e2e-dzis-3/)
  await page.goBack()
  await expect(page).toHaveURL(/termin=pilne/)
  await expect(queue).toHaveAttribute('data-queue-total', '5')

  await today.getByRole('link', { name: /Faktury z KSeF/ }).click()
  await expect(page.getByText(/których nikt jeszcze nie przejrzał: 9/)).toBeVisible()
  await setLayout(page, false)
})

for (const width of [360, 390, 768, 1024, 1440, 1920])
  test(`„Dziś” firmy i biura mieści się na ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    for (const [user, path, kind] of [
      ['dzis', '/client', 'firm'],
      ['kolejka', '/', 'office'],
    ]) {
      // Otwarta strona sprawdza sesję w tle; spóźniona odpowiedź 401 bez ciasteczka skasowałaby sesję z nowego logowania
      await page.goto('/icons/misk-a-32.png')
      await page.context().clearCookies()
      await login(page, user)
      await setLayout(page, true)
      await page.goto(path)
      await expect(page.locator(`[data-today="${kind}"] li`).first()).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), kind).toBeLessThanOrEqual(0)
      await setLayout(page, false)
    }
  })

test('samouczki w nowym układzie: podświetlają nowe miejsca i mówią o nowym menu', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page, 'dzis')
  await setLayout(page, true)
  const start = async (tourId: string) => {
    await page.goto('/client')
    await page.evaluate(id => sessionStorage.setItem('misk-tour-run', JSON.stringify({ tourId: id, index: 0 })), tourId)
    await page.reload()
  }
  const card = page.locator('[data-tour-ui]')
  const hole = page.locator('[data-tour-hole]')
  const next = card.getByRole('button', { name: 'Dalej' })

  // Karta jedzie za podświetleniem (płynne przewijanie + animacja): klik w jadącą kartę trafiał obok „Dalej”
  const cardAtRest = () =>
    expect
      .poll(async () => {
        const before = JSON.stringify(await card.boundingBox())
        await page.waitForTimeout(250)
        return before === JSON.stringify(await card.boundingBox())
      })
      .toBe(true)

  await start('pierwsze-kroki')
  await expect(card).toContainText('Witaj w MiSK!')
  for (const title of [
    'Dziś – sprawy do decyzji',
    'Pieniądze i podatki w skrócie',
    'Ułóż pulpit po swojemu',
    'Konfiguracja konta',
    'Menu boczne',
  ]) {
    await cardAtRest()
    await next.click()
    await expect(card).toContainText(title)
    await expect(hole, title).toBeVisible()
  }
  await expect(card).toContainText('„Operacje”')

  // Dział rozwija się sam, a ramka jest na pozycji z listy, nie na nazwie działu
  await start('pieniadze')
  await expect(hole).toBeVisible()
  const item = page
    .locator('[data-ws-section="ws-money"] [data-sidebar="menu-sub-button"]')
    .filter({ hasText: 'Rachunki firmy' })
  await expect
    .poll(async () => {
      const [a, b] = [await hole.boundingBox(), await item.boundingBox()]
      return a && b ? Math.abs(a.y + a.height / 2 - (b.y + b.height / 2)) : 999
    })
    .toBeLessThan(4)
  await setLayout(page, false)
})

test('przełącznik firm: logo na górnym pasku, na liście nazwa i NIP, obca osoba logo nie pobierze', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await login(page, 'dzis')
  await page.goto('/client')
  const switcher = page.locator('[data-tour="company-switcher"]').first()
  await switcher.click()
  const rows = page.getByRole('menuitem', { name: /NIP: / })
  await expect(rows).toHaveCount(2)
  await expect(rows.locator('[data-company-logo]')).toHaveCount(0)
  await page.keyboard.press('Escape')

  const logo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const headers = { origin: new URL(page.url()).origin }
  const put = (value: string | null) =>
    page.request.put('/api/invoicing/settings/logo', { headers, data: { company_id: 'e2e-dzis-1', logo: value } })
  expect((await put(logo)).ok()).toBe(true)
  try {
    await page.reload()
    await expect(switcher.locator('[data-company-logo="image"]')).toHaveCount(1)
    expect((await page.request.get('/api/companies/logos/e2e-dzis-1')).headers()['content-type']).toBe('image/webp')
    // Osoba spoza firmy nie dostanie miniatury ani wpisu na liście
    await page.goto('/icons/misk-a-32.png')
    await page.context().clearCookies()
    expect((await page.request.get('/api/companies/logos/e2e-dzis-1')).status()).toBe(401)
    await login(page, 'dwiefirmy')
    expect((await page.request.get('/api/companies/logos/e2e-dzis-1')).status()).toBe(404)
    expect((await (await page.request.get('/api/companies/logos')).json()).logos).not.toHaveProperty('e2e-dzis-1')
  } finally {
    await page.goto('/icons/misk-a-32.png')
    await page.context().clearCookies()
    await login(page, 'dzis')
    await put(null)
  }
})

test('logo firmy w menu z podpisem „Panel klienta”: klik otwiera panel, bez logo zostaje sam napis', async ({
  page,
}) => {
  await login(page, 'wlasciciel')
  await setLayout(page, false)
  const sidebar = page.locator('.dashboard-sidebar')

  await page.goto('/client/documents')
  await expect(sidebar.getByRole('link', { name: 'Panel klienta' })).toHaveText('Panel klienta')
  await expect(sidebar.locator('[data-panel-logo]')).toHaveCount(0)

  await page.route('**/api/companies/logos', route => route.fulfill({ json: { logos: { 'e2e-firma': '1' } } }))
  await page.route('**/api/companies/logos/*', route =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80"><rect width="240" height="80" fill="#0a7d5a"/></svg>',
    }),
  )
  for (const v2 of [false, true]) {
    await setLayout(page, v2)
    await page.goto('/client/documents')
    const logo = sidebar.locator('[data-panel-logo]')
    await expect(logo.locator('img')).toBeVisible()
    await expect(logo.getByText('Panel klienta', { exact: true })).toBeVisible()
    expect((await logo.boundingBox())!.height).toBeLessThan(44)
    await logo.click()
    await expect(page).toHaveURL(/\/client$/)
  }
  await setLayout(page, false)
})

test('logo firmy w menu u osoby z dwoma trybami: logo otwiera panel, strzałki obok zmieniają tryb', async ({
  page,
}) => {
  await page.route('**/api/companies/logos', route => route.fulfill({ json: { logos: { 'e2e-firma': '1' } } }))
  await page.route('**/api/companies/logos/*', route =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80"><rect width="240" height="80" fill="#0a7d5a"/></svg>',
    }),
  )
  await login(page, 'ksiegowa')
  await setLayout(page, false)
  const sidebar = page.locator('.dashboard-sidebar')

  // Tryb księgowej: zostaje napis „Panel księgowej”
  await page.goto('/')
  await expect(sidebar.locator('[data-panel-logo]')).toHaveCount(0)
  await sidebar.getByRole('button', { name: 'Panel księgowej. Przełącz tryb' }).click()
  await page.getByRole('menuitem', { name: /Panel klienta/ }).click()
  await expect(page).toHaveURL(/\/client$/)

  await sidebar.getByRole('button', { name: 'Przełącz tryb', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: /Panel księgowej/ })).toBeVisible()
  await page.keyboard.press('Escape')
  // Przejście z menu, nie przeładowanie: konto księgowe po przeładowaniu startuje w Panelu księgowej
  await sidebar.getByRole('link', { name: 'Wiadomości' }).click()
  await expect(page).toHaveURL(/\/messages/)
  await sidebar.locator('[data-panel-logo]').click()
  await expect(page).toHaveURL(/\/client$/)

  await sidebar.getByRole('button', { name: 'Przełącz tryb', exact: true }).click()
  await page.getByRole('menuitem', { name: /Panel księgowej/ }).click()
  await expect(sidebar.getByRole('button', { name: 'Panel księgowej. Przełącz tryb' })).toBeVisible()
})
