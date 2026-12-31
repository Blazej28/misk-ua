/**
 * Майданчики продажу в Україні: Prom.ua (API-токен з кабінету) і Rozetka (Seller API, логін і пароль продавця).
 * Замовлення переводяться у спільний формат ShopOrderInput. Поля читаються обережно, бо відповіді API
 * можуть відрізнятися між версіями (ціни інколи рядком «1 234,50 грн»).
 */
import type { ShopOrderInput, ShopOrderLine } from './types'

const PROM_API = 'https://my.prom.ua/api/v1'
const ROZETKA_API = 'https://api-seller.rozetka.com.ua'

type J = Record<string, unknown>
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  return s ? s : null
}

/** «1 234,50 грн» / "1234.50" / 1234.5 → 1234.5 */
export function uaAmount(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0
  const s = str(v)
  if (!s) return 0
  const cleaned = s.replace(/[^\d,.\-]/g, '')
  const normalized =
    cleaned.includes(',') && !cleaned.includes('.') ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '')
  const n = Number.parseFloat(normalized)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/** Дата замовлення в часовому поясі версії (YYYY-MM-DD). */
export function uaLocalDate(iso: string | null, timeZone: string): string {
  const d = iso ? new Date(iso.includes('T') || iso.includes('Z') ? iso : iso.replace(' ', 'T')) : new Date()
  if (Number.isNaN(d.getTime())) return (iso ?? '').slice(0, 10)
  return new Intl.DateTimeFormat('sv-SE', { timeZone }).format(d)
}

const fullName = (...parts: unknown[]) => parts.map(str).filter(Boolean).join(' ') || null

/** ЄДРПОУ (8 цифр) або РНОКПП / ІПН (10 цифр) з тексту. */
const taxId = (v: unknown): string | null => {
  const s = str(v)?.replace(/\D/g, '') ?? ''
  return s.length === 8 || s.length === 10 || s.length === 12 ? s : null
}

// ---------- Prom.ua ----------

export function mapPromOrder(o: J, timeZone: string): ShopOrderInput | null {
  const id = str(o.id)
  if (!id) return null
  const lines: ShopOrderLine[] = arr(o.products).map(p => {
    const x = obj(p)
    const qty = uaAmount(x.quantity) || 1
    const unit =
      uaAmount(x.price) || (uaAmount(x.total_price) ? Math.round((uaAmount(x.total_price) / qty) * 100) / 100 : 0)
    return {
      offerId: str(x.id),
      sku: str(x.sku) ?? str(x.external_id),
      name: str(x.name) ?? str(x.name_multilang && obj(x.name_multilang).uk) ?? '—',
      qty,
      unitGross: unit,
      currency: 'UAH',
    }
  })
  const delivery = uaAmount(o.delivery_cost)
  const total =
    uaAmount(o.full_price) || uaAmount(o.price) || lines.reduce((s, l) => s + l.qty * l.unitGross, 0) + delivery
  const legal = obj(o.legal_entity)
  const company = str(legal.name) ?? str(o.client_company)
  const pay = obj(o.payment_option)
  const status = str(o.status) ?? 'pending'
  const paymentData = obj(o.payment_data)
  return {
    externalId: id,
    orderDate: uaLocalDate(str(o.date_created), timeZone),
    status,
    buyerLogin: str(o.email) ?? str(o.phone),
    buyerName: fullName(o.client_first_name, o.client_second_name, o.client_last_name),
    buyerEmail: str(o.email),
    buyerCompany: company,
    buyerNip: taxId(legal.edrpou ?? legal.tax_id ?? o.client_edrpou),
    buyerAddress: str(o.delivery_address),
    buyerPostalCode: null,
    buyerCity: null,
    buyerCountry: 'UA',
    invoiceRequired: !!company,
    paymentId: str(paymentData.id) ?? null,
    paymentProvider: str(pay.name),
    paymentType: str(paymentData.type) ?? str(pay.id),
    paidAmount: str(paymentData.status) === 'paid' ? total : null,
    total: Math.round(total * 100) / 100,
    deliveryCost: delivery,
    currency: 'UAH',
    marketplace: 'prom',
    lines,
  }
}

async function promGet(token: string, path: string, params: Record<string, string>): Promise<J> {
  const url = `${PROM_API}${path}?${new URLSearchParams(params).toString()}`
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-LANGUAGE': 'uk' },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    if (res.status === 429) {
      await new Promise(r => setTimeout(r, 1500 * (attempt + 1)))
      continue
    }
    if (res.status === 401 || res.status === 403) throw new Error('PROM_AUTH')
    if (!res.ok) throw new Error(`Prom.ua: HTTP ${res.status}`)
    return obj(await res.json())
  }
  throw new Error('Prom.ua: HTTP 429')
}

/** Перевірка токена (одна сторінка замовлень). */
export async function promCheck(token: string): Promise<void> {
  await promGet(token, '/orders/list', { limit: '1' })
}

/** Замовлення від дати (сторінки по 100, last_id = найменший id попередньої сторінки). */
export async function fetchPromOrders(token: string, from: Date, maxPages = 100): Promise<J[]> {
  const out: J[] = []
  const dateFrom = from.toISOString().slice(0, 19)
  let lastId: string | null = null
  for (let page = 0; page < maxPages; page++) {
    const params: Record<string, string> = { date_from: dateFrom, limit: '100' }
    if (lastId) params.last_id = lastId
    const data = await promGet(token, '/orders/list', params)
    const orders = arr(data.orders).map(obj)
    out.push(...orders)
    if (orders.length < 100) break
    const ids = orders.map(o => Number(o.id)).filter(n => Number.isFinite(n))
    if (!ids.length) break
    lastId = String(Math.min(...ids))
  }
  return out
}

// ---------- Rozetka ----------

export function mapRozetkaOrder(o: J, timeZone: string): ShopOrderInput | null {
  const id = str(o.id)
  if (!id) return null
  const lines: ShopOrderLine[] = arr(o.purchases).map(p => {
    const x = obj(p)
    const item = obj(x.item)
    const qty = uaAmount(x.quantity) || 1
    const cost = uaAmount(x.cost_with_discount) || uaAmount(x.cost)
    const unit = cost ? Math.round((cost / qty) * 100) / 100 : uaAmount(x.price_with_discount) || uaAmount(x.price)
    return {
      offerId: str(x.item_id) ?? str(item.id),
      sku: str(item.article) ?? str(item.price_offer_id) ?? str(x.item_id),
      name: str(x.item_name) ?? str(item.name_ua) ?? str(item.name) ?? '—',
      qty,
      unitGross: unit,
      currency: 'UAH',
    }
  })
  const delivery = obj(o.delivery)
  const deliveryCost = uaAmount(delivery.cost)
  const total =
    uaAmount(o.amount_with_discount) ||
    uaAmount(o.cost_with_discount) ||
    uaAmount(o.amount) ||
    uaAmount(o.cost) ||
    lines.reduce((s, l) => s + l.qty * l.unitGross, 0)
  const user = obj(o.user_title)
  const recipient = obj(o.recipient_title)
  const payment = obj(o.payment)
  const statusPayment = obj(o.status_payment)
  return {
    externalId: id,
    orderDate: uaLocalDate(str(o.created), timeZone),
    status: str(o.status) ?? 'new',
    buyerLogin: str(o.user_phone),
    buyerName: str(user.full_name) ?? fullName(user.first_name, user.last_name) ?? str(recipient.full_name),
    buyerEmail: str(o.user_email) ?? null,
    buyerCompany: null,
    buyerNip: null,
    buyerAddress: str(delivery.place_street) ?? null,
    buyerPostalCode: null,
    buyerCity:
      str(delivery.city && obj(delivery.city).name_ua) ?? str(delivery.city && obj(delivery.city).name) ?? null,
    buyerCountry: 'UA',
    invoiceRequired: false,
    paymentId: str(payment.payment_id) ?? null,
    paymentProvider: str(payment.payment_method_name) ?? str(o.payment_type_name) ?? str(o.payment_type),
    paymentType: str(o.payment_type),
    paidAmount: str(statusPayment.status) === 'paid' || o.is_paid === true ? total : null,
    total: Math.round(total * 100) / 100,
    deliveryCost,
    currency: 'UAH',
    marketplace: 'rozetka',
    lines,
  }
}

/** Вхід продавця: POST /sites { username, password: base64 } → access_token (діє близько доби). */
export async function rozetkaLogin(username: string, password: string): Promise<string> {
  const res = await fetch(`${ROZETKA_API}/sites`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Content-Language': 'uk' },
    body: JSON.stringify({ username, password: Buffer.from(password, 'utf8').toString('base64') }),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  const data = obj(await res.json().catch(() => ({})))
  const token = str(obj(data.content).access_token)
  if (!res.ok || data.success === false || !token) throw new Error('ROZETKA_AUTH')
  return token
}

/** Замовлення від дати (сторінки по 20, з позиціями, доставкою й оплатою). */
export async function fetchRozetkaOrders(token: string, from: Date, maxPages = 200): Promise<J[]> {
  const out: J[] = []
  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({
      created_from: from.toISOString().slice(0, 10),
      page: String(page),
      expand: 'purchases,delivery,user,payment,status_payment',
    })
    const res = await fetch(`${ROZETKA_API}/orders/search?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Language': 'uk' },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    if (res.status === 401) throw new Error('ROZETKA_AUTH')
    if (!res.ok) throw new Error(`Rozetka: HTTP ${res.status}`)
    const data = obj(await res.json())
    const content = obj(data.content)
    const orders = arr(content.orders).map(obj)
    out.push(...orders)
    const meta = obj(content._meta)
    const pageCount = Number(meta.pageCount ?? 0)
    if (!orders.length || (pageCount && page >= pageCount)) break
  }
  return out
}
