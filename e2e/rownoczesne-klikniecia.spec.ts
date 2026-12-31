import { expect, test, type APIRequestContext } from '@playwright/test'

// Dwie osoby (albo dwie karty) klikają to samo naraz: godziny nie trafiają do zlecenia dwa razy,
// a reklamacja ma jedną kartę naprawy. Do tego lista wiedzy MiSKi w panelu superadmina.
const headers = { origin: process.env.E2E_BASE_URL ?? 'http://localhost:3000' }

async function login(request: APIRequestContext, email: string) {
  const r = await request.post('/api/auth/login', {
    data: { email, password: process.env.E2E_PASSWORD ?? '' },
    headers,
  })
  expect(r.status()).toBe(200)
}

test('równoczesne kliknięcia: godziny na karcie zlecenia i naprawa z reklamacji tylko raz', async ({ request }) => {
  await login(request, 'wlasciciel@e2e.example.test')
  const company_id = 'e2e-firma'
  const on = await request.put('/api/company-modules', {
    data: { companyId: company_id, modules: { service_orders: true, job_time: true, complaints: true } },
    headers,
  })
  expect(on.ok(), await on.text()).toBe(true)
  const post = (url: string, data: object = {}) => request.post(url, { data: { company_id, ...data }, headers })

  const order = await (await post('/api/zlecenia', { item_name: 'Piła równoczesna' })).json()
  const time = await post('/api/czas-zlecen', {
    worker: 'Osoba e2e',
    hours: '2:30',
    job: `z:${order.id}`,
    bill_rate: '100',
  })
  expect(time.status(), await time.text()).toBe(201)
  const moved = await Promise.all([1, 2, 3].map(() => post('/api/czas-zlecen/na-zlecenie', { order_id: order.id })))
  expect(moved.filter(r => r.ok())).toHaveLength(1)
  const { lines } = await (await request.get(`/api/zlecenia/${order.id}`)).json()
  expect(lines.map((l: { qty: number }) => Number(l.qty))).toEqual([2.5])

  const complaint = await (
    await post('/api/reklamacje', { product: 'Wiertarka równoczesna', customer_name: 'Klient e2e', basis: 'consumer' })
  ).json()
  const repairs = await Promise.all([1, 2].map(() => post(`/api/reklamacje/${complaint.id}`)))
  const ids = await Promise.all(repairs.map(async r => (await r.json()).id))
  expect(ids[0]).toBeTruthy()
  expect(ids[1]).toBe(ids[0])
  const { orders } = await (await request.get(`/api/zlecenia?company_id=${company_id}`)).json()
  expect(orders.filter((o: { item_name: string }) => o.item_name === 'Wiertarka równoczesna')).toHaveLength(1)
})

test('lista wiedzy MiSKi w panelu superadmina otwiera się', async ({ request }) => {
  await login(request, 'admin@e2e.example.test')
  const r = await request.get('/api/nimda/si-msk/knowledge')
  expect(r.status(), await r.text()).toBe(200)
})
