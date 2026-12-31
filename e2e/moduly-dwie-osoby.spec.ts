import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

// Nowe moduły, gdy dwie osoby klikają naraz albo faktura zostaje anulowana, oraz faktura „nie moja” poza płatnościami.
const headers = { origin: process.env.E2E_BASE_URL ?? 'http://localhost:3000' }
// Dzień w Polsce, jak w aplikacji: w UTC tuż po północy w Warszawie wychodziłby wczorajszy
const day = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })

async function login(request: APIRequestContext, email: string) {
  const r = await request.post('/api/auth/login', {
    data: { email, password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(r.status(), await r.text()).toBe(200)
}
/** Pierwsze wejście na ekran: bez okna powitania i z zapisaną zgodą na politykę prywatności. */
async function accept(page: Page, userId: string) {
  await page.addInitScript(id => localStorage.setItem(`misk-tour-welcome:${id}`, 'e2e'), userId)
  const { accepted, version } = await (await page.request.get('/api/privacy-consent')).json()
  if (!accepted) await page.request.post('/api/privacy-consent', { data: { version }, headers })
}
async function firma(request: APIRequestContext) {
  await login(request, 'wlasciciel@e2e.example.test')
  const company_id = 'e2e-firma'
  const on = await request.put('/api/company-modules', {
    data: {
      companyId: company_id,
      modules: { equipment_rental: true, fuel_cards: true, rentals: true, vehicles: true, passes: true },
    },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  return {
    post: (url: string, data: object = {}) => request.post(url, { data: { company_id, ...data }, headers }),
    patch: (url: string, data: object) => request.patch(url, { data, headers }),
    get: async (url: string) => (await request.get(url)).json(),
  }
}

type Firma = Awaited<ReturnType<typeof firma>>
/** Wystawia fakturę z modułu, tak jak edytor faktury po „Wystaw fakturę”. */
const issue = (
  f: Firma,
  source: string,
  prefill: { calc_from: string; buyer: { name: string }; items: object[]; ids: string[] },
  extra: object = {},
) =>
  f.post('/api/invoicing/invoices', {
    kind: 'VAT',
    issue: true,
    issue_date: day(0),
    sale_date: day(0),
    due_date: day(14),
    payment_method: 'transfer',
    currency: 'UAH',
    calc_from: prefill.calc_from,
    buyer_name: prefill.buyer.name,
    buyer_nip: '41000473',
    buyer_address: 'ul. Próbna 1',
    buyer_postal_code: '00-001',
    buyer_city: 'Warszawa',
    buyer_country: 'PL',
    items: prefill.items,
    module_source: { source, ids: prefill.ids },
    ...extra,
  })

test('wypożyczalnia: ostatnia sztuka tylko dla jednej osoby, wydanie przed terminem sprawdza sprzęt', async ({
  request,
}) => {
  const f = await firma(request)
  const item = await (await f.post('/api/wypozyczalnia/sprzet', { name: `Szlifierka ${Date.now()}`, qty: 1 })).json()
  const lines = [{ item_id: item.id, name: item.name, qty: 1, price: 100, per: 'day', vat_rate: '20' }]
  const book = (from: number, to: number) =>
    f.post('/api/wypozyczalnia', { customer_name: 'Klient', date_from: day(from), date_to: day(to), lines })
  const all = await Promise.all([1, 2, 3, 4].map(() => book(20, 22)))
  expect(all.filter(r => r.ok())).toHaveLength(1)

  const first = await (await book(0, 3)).json()
  const next = await (await book(5, 7)).json()
  expect((await f.patch(`/api/wypozyczalnia/${first.id}`, { action: 'issue' })).ok()).toBe(true)
  const early = await f.patch(`/api/wypozyczalnia/${next.id}`, { action: 'issue' })
  expect(early.status()).toBe(400)
  expect((await early.json()).error).toContain('wolnych sztuk jest 0')

  // Dwie osoby wydłużają naraz dwie różne rezerwacje tego samego sprzętu: terminy nie mogą się nałożyć
  for (const start of [40, 60, 80, 100]) {
    const a = await (await book(start, start + 1)).json()
    const b = await (await book(start + 6, start + 7)).json()
    await Promise.all([
      f.patch(`/api/wypozyczalnia/${a.id}`, { date_to: day(start + 4) }),
      f.patch(`/api/wypozyczalnia/${b.id}`, { date_from: day(start + 3) }),
    ])
    const { rentals } = await f.get('/api/wypozyczalnia?company_id=e2e-firma')
    const saved = (id: string) => rentals.find((r: { id: string }) => r.id === id)
    expect(saved(a.id).date_to < saved(b.id).date_from).toBe(true)
  }
})

test('karty paliwowe: jedno tankowanie to jeden wpis w historii auta', async ({ request }) => {
  const f = await firma(request)
  const stamp = String(Date.now()).slice(-5)
  const { vehicle } = await (await f.post('/api/vehicles', { registration: `WE${stamp}`, make: 'Ford' })).json()
  const row = { tx_date: day(-1), card_number: `R${stamp}`, product: 'ON', kind: 'fuel', liters: 50, amount: 320 }
  expect((await f.post('/api/karty-paliwowe/import', { rows: [row] })).ok()).toBe(true)
  const { transactions } = await f.get(`/api/karty-paliwowe?company_id=e2e-firma&od=${day(-2)}&do=${day(0)}`)
  const tx = transactions.find((t: { card_number: string }) => t.card_number === `R${stamp}`)
  await Promise.all([1, 2, 3, 4, 5].map(() => f.patch(`/api/karty-paliwowe/${tx.id}`, { vehicle_id: vehicle.id })))
  const card = await f.get(`/api/vehicles/${vehicle.id}`)
  const events = (card.events as { kind: string; amount: number }[]).filter(e => e.kind === 'fuel')
  expect(events.map(e => Number(e.amount))).toEqual([320])
})

test('najem: termin z umowy, anulowana faktura zwalnia miesiąc', async ({ request }) => {
  const f = await firma(request)
  const premises = await (await f.post('/api/najem/lokale', { name: `Lokal ${Date.now()}` })).json()
  const tenancy = await (
    await f.post('/api/najem/umowy', {
      premises_id: premises.id,
      tenant_name: `Najemca ${Date.now()}`,
      date_from: '2026-01-01',
      rent: 2000 + (Date.now() % 900),
      due_day: 28,
    })
  ).json()
  const month = day(0).slice(0, 7)
  const settled = await (
    await f.post('/api/najem/miesiac', {
      tenancy_id: tenancy.id,
      month,
      lines: [{ kind: 'rent', name: 'Czynsz', unit: 'mies.', qty: 1, price: tenancy.rent, vat_rate: '20' }],
    })
  ).json()
  const url = `/api/moduly/faktura?company_id=e2e-firma&modul=najem&ids=${settled.id}`
  const prefill = await f.get(url)
  expect(prefill.due_date).toBe(`${month}-28`)

  const invoice = await issue(f, 'najem', prefill)
  expect(invoice.ok(), await invoice.text()).toBe(true)
  expect((await f.get(url)).already_invoiced).toBe(1)
  const { id } = await invoice.json()
  expect((await f.post(`/api/invoicing/invoices/${id}/cancel`)).ok()).toBe(true)
  expect(await f.get(url)).toMatchObject({ already_invoiced: 0, ids: [settled.id] })
})

test('„To nie moja faktura” znika z kalendarza płatności i z magazynu, a po cofnięciu wraca', async ({ request }) => {
  await login(request, 'niemoja@e2e.example.test')
  const payable = async () => {
    const r = await request.get(`/api/kalendarz-panel?company_id=e2e-nm-firma&from=${day(0)}&to=${day(10)}`)
    return (await r.text()).includes('OSZUST/E2E/1')
  }
  const stock = async () => {
    const scan = await request.post('/api/invoicing/warehouse', {
      data: { company_id: 'e2e-nm-firma', action: 'scan' },
      headers,
    })
    expect(scan.ok(), await scan.text()).toBe(true)
    const { items } = await (await request.get('/api/invoicing/warehouse?company_id=e2e-nm-firma')).json()
    const item = (items as { name: string; stock: number }[]).find(i => i.name.includes('Cement portlandzki'))
    return item ? Number(item.stock) : 0
  }
  expect(await payable()).toBe(true)
  expect(await stock()).toBe(10)
  const r = await request.post('/api/ksef/inbox/00000000-0000-4000-8000-0000000000d9/not-mine', {
    data: { action: 'report', reason: 'fraud', note: 'Nie znamy tej firmy' },
    headers,
  })
  expect(r.ok(), await r.text()).toBe(true)
  expect(await payable()).toBe(false)
  expect(await stock()).toBe(0)

  // Pomyłka: „To jednak nasza faktura” przywraca płatność i towar
  const back = await request.post('/api/ksef/inbox/00000000-0000-4000-8000-0000000000d9/not-mine', {
    data: { action: 'withdraw' },
    headers,
  })
  expect(back.ok(), await back.text()).toBe(true)
  expect(await payable()).toBe(true)
  expect(await stock()).toBe(10)

  // Towar policzony po dostawie (na półce 0): odrzucenie faktury nie odejmuje go drugi raz
  const { items } = await (await request.get('/api/invoicing/warehouse?company_id=e2e-nm-firma')).json()
  const item = (items as { id: string; name: string }[]).find(i => i.name.includes('Cement portlandzki'))!
  const count = await request.post('/api/invoicing/warehouse', {
    data: { company_id: 'e2e-nm-firma', action: 'count', item_id: item.id, counted: 0 },
    headers,
  })
  expect(count.ok(), await count.text()).toBe(true)
  const again = await request.post('/api/ksef/inbox/00000000-0000-4000-8000-0000000000d9/not-mine', {
    data: { action: 'report', reason: 'fraud', note: 'Nie znamy tej firmy' },
    headers,
  })
  expect(again.ok(), await again.text()).toBe(true)
  expect(await stock()).toBe(0)
})

test('karnety: wejścia nie giną przy dwóch osobach, zapłacona faktura to zapłacony karnet, anulowana zwalnia', async ({
  request,
}) => {
  const f = await firma(request)
  const type = await (
    await f.post('/api/karnety/rodzaje', {
      name: `Pakiet ${Date.now()}`,
      entries: 3,
      valid_days: 30,
      price: 108,
      vat_rate: '8',
    })
  ).json()
  const pass = await (await f.post('/api/karnety', { type_id: type.id, customer_name: `Klient ${Date.now()}` })).json()
  const uses = await Promise.all([1, 2, 3, 4].map(() => f.patch(`/api/karnety/${pass.id}`, { action: 'use' })))
  expect(uses.filter(r => r.ok())).toHaveLength(3)
  expect((await f.patch(`/api/karnety/${pass.id}`, { action: 'use', qty: 'dwa' })).ok()).toBe(false)

  const mine = async () => {
    const { passes } = await f.get('/api/karnety?company_id=e2e-firma')
    return passes.find((p: { id: string }) => p.id === pass.id)
  }
  const url = `/api/moduly/faktura?company_id=e2e-firma&modul=karnety&ids=${pass.id}`
  const invoice = await issue(f, 'karnety', await f.get(url))
  expect(invoice.ok(), await invoice.text()).toBe(true)
  const { id } = await invoice.json()
  expect(await mine()).toMatchObject({ invoice_id: id, paid_on: null })
  const pay = (paid: boolean) => f.post(`/api/invoicing/invoices/${id}/payment`, { paid })
  expect((await pay(true)).ok()).toBe(true)
  expect((await mine()).paid_on).toBeTruthy()

  expect((await pay(false)).ok()).toBe(true)
  expect((await f.post(`/api/invoicing/invoices/${id}/cancel`)).ok()).toBe(true)
  expect(await f.get(url)).toMatchObject({ already_invoiced: 0, ids: [pass.id] })
})

test('dwie osoby fakturują to samo wypożyczenie: powstaje jedna faktura, druga osoba dostaje wyjaśnienie', async ({
  request,
}) => {
  const f = await firma(request)
  const rental = await (
    await f.post('/api/wypozyczalnia', {
      customer_name: `Klient ${Date.now()}`,
      date_from: day(1),
      date_to: day(3),
      lines: [{ name: 'Rusztowanie', qty: 1, price: 150, per: 'day', vat_rate: '20' }],
    })
  ).json()
  const prefill = await f.get(`/api/moduly/faktura?company_id=e2e-firma&modul=wypozyczenia&ids=${rental.id}`)
  const both = await Promise.all([1, 2, 3].map(() => issue(f, 'wypozyczenia', prefill)))
  expect(both.map(r => r.status()).sort()).toEqual([200, 409, 409])
  // Druga karta otwarta wcześniej: także później nie wystawi drugiej faktury za to samo
  const late = await issue(f, 'wypozyczenia', prefill)
  expect(late.status()).toBe(409)
  expect((await late.json()).error).toContain('jest już faktura')
  // Faktura jest, więc wypożyczenia nie da się anulować
  expect((await f.patch(`/api/wypozyczalnia/${rental.id}`, { action: 'cancel' })).ok()).toBe(false)
})

test('WZ i opłaty za opony: dwie osoby naraz dostają jedną fakturę, anulowana zwalnia', async ({ request }) => {
  const f = await firma(request)
  const on = await request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { wz: true, tire_storage: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  const items = [{ name: 'Towar', quantity: 1, unit: 'szt.', unit_price: 100, vat_rate: '20' }]
  const prefill = { calc_from: 'net', buyer: { name: 'Klient' }, items, ids: [] }

  const wz = await f.post('/api/invoicing/offers', { kind: 'delivery', buyer_name: 'Klient', status: 'sent', items })
  expect(wz.ok(), await wz.text()).toBe(true)
  const created = await f.post('/api/przechowalnia/customers', { name: 'Klient opon', phone: '600100200' })
  expect(created.ok(), await created.text()).toBe(true)
  const customer = await created.json()
  const charge = await f.post('/api/przechowalnia/charges', {
    customer_id: customer.id,
    amount: 200,
    description: 'Przechowanie opon',
  })
  expect(charge.ok(), await charge.text()).toBe(true)

  for (const link of [{ source_doc_ids: [(await wz.json()).id] }, { tire_charge_ids: [(await charge.json()).id] }]) {
    const both = await Promise.all([1, 2, 3, 4].map(() => issue(f, '', prefill, link)))
    expect(both.map(r => r.status()).sort()).toEqual([200, 409, 409, 409])
    const { id } = await both.find(r => r.ok())!.json()
    expect((await f.post(`/api/invoicing/invoices/${id}/cancel`)).ok()).toBe(true)
    expect((await issue(f, '', prefill, link)).status()).toBe(200)
  }
})

test('korekta do zera zwalnia godziny do nowej faktury, a korekta częściowa nie', async ({ request }) => {
  const f = await firma(request)
  const on = await request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { job_time: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  const entry = await (await f.post('/api/czas-zlecen', { worker: 'Jan', hours: 2, bill_rate: 130 })).json()
  const url = `/api/moduly/faktura?company_id=e2e-firma&modul=czas&ids=${entry.id}`
  const invoice = await issue(f, 'czas', { ...(await f.get(url)), buyer: { name: 'Klient' } })
  expect(invoice.ok(), await invoice.text()).toBe(true)
  const { id } = await invoice.json()
  const original = await f.get(`/api/invoicing/invoices/${id}`)
  const line = original.items[0]
  const correct = async (from: number, to: number) => {
    const { id: _id, ...item } = line
    const r = await f.post('/api/invoicing/invoices', {
      ...original.invoice,
      id: undefined,
      request_id: undefined,
      kind: 'KOR',
      issue: true,
      corrected_invoice_id: id,
      correction_type: 'amount',
      correction_reason: 'Zwrot',
      items: [
        { ...item, quantity: from, is_before: true },
        { ...item, quantity: to, is_before: false },
      ],
    })
    expect(r.ok(), await r.text()).toBe(true)
  }
  await correct(2, 1)
  expect((await f.get(url)).already_invoiced).toBe(1)
  await correct(1, 0)
  expect(await f.get(url)).toMatchObject({ already_invoiced: 0, ids: [entry.id] })
})

test('usunięcie zlecenia w chwili dodawania części nie zostawia części zdjętej ze stanu', async ({ request }) => {
  const f = await firma(request)
  const on = await request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { service_orders: true, warehouse: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  const stock = async () => {
    const { items } = await f.get('/api/invoicing/warehouse?company_id=e2e-firma')
    return items.find((i: { name: string }) => i.name === 'Filtr oleju e2e') as { id: string; stock: number }
  }
  const before = await stock()
  for (let round = 0; round < 15; round++) {
    const order = await (await f.post('/api/zlecenia', { item_name: 'Rower', customer_name: 'Klient' })).json()
    const [line] = await Promise.all([
      f.post(`/api/zlecenia/${order.id}/lines`, { kind: 'part', item_id: before.id, qty: 1, unit_price: 10 }),
      new Promise(r => setTimeout(r, round * 3)).then(() => request.delete(`/api/zlecenia/${order.id}`, { headers })),
    ])
    const exists = (await request.get(`/api/zlecenia/${order.id}`)).ok()
    if (exists && line.ok()) {
      const { id } = await line.json()
      expect((await request.delete(`/api/zlecenia/lines/${id}`, { headers })).ok()).toBe(true)
    }
    expect((await stock()).stock).toBe(before.stock)
  }
})

test('zlecenie: dwie osoby zmieniają naraz ilość części, magazyn i zlecenie mają tę samą liczbę', async ({
  request,
}) => {
  const f = await firma(request)
  const on = await request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { service_orders: true, warehouse: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  const stock = async () => {
    const { items } = await f.get('/api/invoicing/warehouse?company_id=e2e-firma')
    return items.find((i: { name: string }) => i.name === 'Filtr oleju e2e') as { id: string; stock: number }
  }
  const order = await (await f.post('/api/zlecenia', { item_name: 'Auto', customer_name: 'Klient' })).json()
  const before = await stock()
  const line = await (
    await f.post(`/api/zlecenia/${order.id}/lines`, { kind: 'part', item_id: before.id, qty: 1, unit_price: 10 })
  ).json()
  for (let round = 0; round < 6; round++) {
    await Promise.all([2, 5, 3, 7].map(qty => f.patch(`/api/zlecenia/lines/${line.id}`, { qty })))
    const { lines } = await f.get(`/api/zlecenia/${order.id}`)
    expect((await stock()).stock).toBe(before.stock - Number(lines[0].qty))
  }
})

test('jedna osoba usuwa godziny, druga wystawia za nie fakturę: nigdy nie ma faktury za usunięty wpis', async ({
  request,
}) => {
  const f = await firma(request)
  const on = await request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { job_time: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  for (let round = 0; round < 6; round++) {
    const entry = await (
      await f.post('/api/czas-zlecen', { worker: 'Jan', hours: 1, job: 'Montaż', bill_rate: 100 + round })
    ).json()
    const prefill = await f.get(`/api/moduly/faktura?company_id=e2e-firma&modul=czas&ids=${entry.id}`)
    const [invoice, removed] = await Promise.all([
      issue(f, 'czas', prefill),
      new Promise(r => setTimeout(r, round * 40)).then(() =>
        request.delete(`/api/czas-zlecen/${entry.id}`, { headers }),
      ),
    ])
    expect([invoice.ok(), removed.ok()].filter(Boolean)).toHaveLength(1)
  }
})

test('koszt godziny pracownika: Fakturzysta i „Tylko podgląd” go nie widzą i nie mogą go zmienić', async ({ page }) => {
  const request = page.request
  const worker = `Marek ${Date.now()}`
  const url = `/api/czas-zlecen?company_id=e2e-firma&od=${day(-1)}&do=${day(1)}`
  const owner = await firma(request)
  const on = await request.put('/api/company-modules', {
    data: { companyId: 'e2e-firma', modules: { job_time: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  const first = await (
    await owner.post('/api/czas-zlecen', { worker, hours: 2, cost_rate: 47.31, bill_rate: 90 })
  ).json()
  expect(first.cost_rate).toBe(47.31)

  await login(request, 'fakturzysta@e2e.example.test')
  const seen = await owner.get(url)
  expect(seen.can_see_costs).toBe(false)
  expect(seen.workers).toContainEqual({ name: worker, cost_rate: null, bill_rate: 90 })
  expect(JSON.stringify(seen)).not.toContain('47.31')
  const edited = await owner.patch(`/api/czas-zlecen/${first.id}`, { worker, hours: 3, cost_rate: '1' })
  expect(await edited.json()).toMatchObject({ hours: 3, cost_rate: null })
  const added = await (await owner.post('/api/czas-zlecen', { worker, hours: 1, cost_rate: '1' })).json()
  expect(added.cost_rate).toBeNull()

  await login(request, 'podglad@e2e.example.test')
  expect(JSON.stringify(await owner.get(url))).not.toContain('47.31')
  await accept(page, 'e2e-podglad')
  await page.goto('/czas-zlecen')
  await expect(page.getByRole('columnheader', { name: 'Do rozliczenia' })).toBeVisible()
  await expect(page.getByLabel('Koszt godziny (грн)')).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Koszt robocizny' })).toHaveCount(0)

  // Właściciel widzi koszt dalej: wpis zmieniony przez Fakturzystę go nie stracił, a nowy ma ostatni koszt osoby
  await login(request, 'wlasciciel@e2e.example.test')
  const { entries } = await owner.get(url)
  const costs = (entries as { id: string; cost_rate: number }[]).filter(e => [first.id, added.id].includes(e.id))
  expect(costs.map(e => e.cost_rate)).toEqual([47.31, 47.31])
  await accept(page, 'e2e-wlasciciel')
  await page.goto('/czas-zlecen')
  await expect(page.getByLabel('Koszt godziny (грн)')).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Koszt robocizny' })).toBeVisible()
})
