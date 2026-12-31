import {
  fetchPromOrders,
  fetchRozetkaOrders,
  mapPromOrder,
  mapRozetkaOrder,
  promCheck,
  rozetkaLogin,
} from './marketplaces-ua'
/**
 * Sprzedaż internetowa – zapis i łączenie w bazie:
 *   połączenia (Prom.ua, Rozetka, PayPal API) → pobieranie zamówień i operacji → zamówienie ↔ faktura
 *   → wpłata kupującego na fakturę → zbiorcza wypłata operatora ↔ przelew na wyciągu.
 * Tylko serwer (service role); dostęp sprawdzają trasy /api/ecommerce/*.
 */

import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { autoPick, openInvoices, round2 } from '@/lib/bank/matching'
import { recalcPayments, refColumn, targetDue, type InvoiceSource } from '@/lib/invoicing/payments'
import { buildInvoice, issueInvoice, saveItems, type InvoiceInput } from '@/lib/invoicing/invoice-service'
import { fetchPaypalOps } from './paypal-api'
import { seal, unseal } from './secret'
import {
  groupPayouts,
  itemsMatchTotal,
  orderInvoiceItems,
  pickInvoiceForOrder,
  type InvoiceLite,
  type OpLite,
} from './settlement-core'
import type { SettlementOpInput, ShopOrderInput } from './types'
import { SHOP_TEXTS as T, SHOP_COUNTRY } from './texts'
import { allRows } from '@/lib/supabase/fetch-all'

export const SHOP_NO_TABLE = T.noTable

export interface ShopSettings {
  /** Stawka VAT pozycji faktur z zamówień */
  vat_rate: string
  /** Do których zamówień MiSK proponuje fakturę: tylko z prośbą o fakturę albo do wszystkich */
  invoice_for: 'required' | 'all'
}
export const DEFAULT_SETTINGS: ShopSettings = { vat_rate: SHOP_COUNTRY.defaultVat, invoice_for: 'all' }

const DAY = 86_400_000
const ymd = (d: Date) => d.toISOString().slice(0, 10)

// Połączenia

export interface ShopConnection {
  id: string
  company_id: string
  platform: string
  account_name: string | null
  external_account_id: string | null
  sandbox: boolean
  settings: ShopSettings
  sync_from: string | null
  last_sync_at: string | null
  last_error: string | null
  /** Pobrano część danych – Allegro nie udostępnia jednego zasobu (komunikat w last_error) */
  partial: boolean
  has_token: boolean
  created_at: string
}

const CONN_COLS =
  'id, company_id, platform, account_name, external_account_id, sandbox, settings, sync_from, last_sync_at, last_error, access_token_enc, client_secret_enc, created_at'

function toConn(r: Record<string, unknown>): ShopConnection {
  return {
    id: r.id as string,
    company_id: r.company_id as string,
    platform: r.platform as string,
    account_name: (r.account_name as string | null) ?? null,
    external_account_id: (r.external_account_id as string | null) ?? null,
    sandbox: !!r.sandbox,
    settings: { ...DEFAULT_SETTINGS, ...((r.settings as Partial<ShopSettings>) ?? {}) },
    sync_from: (r.sync_from as string | null) ?? null,
    last_sync_at: (r.last_sync_at as string | null) ?? null,
    last_error: (r.last_error as string | null) ?? null,
    partial: typeof r.last_error === 'string' && r.last_error.includes(T.resHint),
    has_token: !!(r.access_token_enc || r.client_secret_enc),
    created_at: r.created_at as string,
  }
}

export async function listConnections(companyId: string): Promise<ShopConnection[]> {
  const { data, error } = await createServiceRoleClient()
    .from('shop_connections')
    .select(CONN_COLS)
    .eq('company_id', companyId)
    .order('created_at')
  if (error) throw error
  return (data ?? []).map(toConn)
}

export async function getConnection(companyId: string, id: string): Promise<ShopConnection | null> {
  const { data } = await createServiceRoleClient()
    .from('shop_connections')
    .select(CONN_COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data ? toConn(data) : null
}

/** Prom.ua (API-токен) або Rozetka (логін і пароль продавця): дані перевіряються одразу, зберігаються зашифровано. */
export async function saveMarketplaceConnection(
  companyId: string,
  userId: string,
  platform: 'prom' | 'rozetka',
  login: string,
  secret: string,
) {
  if (platform === 'prom') {
    try {
      await promCheck(secret)
    } catch {
      throw new Error(T.promToken)
    }
  } else {
    try {
      await rozetkaLogin(login, secret)
    } catch {
      throw new Error(T.rozetkaLogin)
    }
  }
  const supabase = createServiceRoleClient()
  const account = platform === 'prom' ? `Prom.ua ${secret.slice(0, 4)}…` : `Rozetka ${login}`
  const extId = platform === 'prom' ? secret.slice(0, 12) : login
  const row = {
    company_id: companyId,
    platform,
    account_name: account,
    external_account_id: extId,
    client_id: platform === 'rozetka' ? login : null,
    client_secret_enc: seal(secret),
    last_error: null,
    created_by: userId,
    updated_at: new Date().toISOString(),
  }
  const { data: existing } = await supabase
    .from('shop_connections')
    .select('id')
    .eq('company_id', companyId)
    .eq('platform', platform)
    .eq('external_account_id', extId)
    .maybeSingle()
  if (existing) {
    const { error } = await supabase.from('shop_connections').update(row).eq('id', existing.id)
    if (error) throw error
    return existing.id as string
  }
  const { data, error } = await supabase
    .from('shop_connections')
    .insert({ ...row, sync_from: ymd(new Date(Date.now() - 90 * DAY)) })
    .select('id')
    .single()
  if (error) throw error
  return data.id as string
}

export async function savePaypalConnection(companyId: string, userId: string, clientId: string, secret: string) {
  const supabase = createServiceRoleClient()
  const row = {
    company_id: companyId,
    platform: 'paypal',
    account_name: `PayPal ${clientId.slice(0, 6)}…`,
    external_account_id: clientId,
    client_id: clientId,
    client_secret_enc: seal(secret),
    last_error: null,
    created_by: userId,
    updated_at: new Date().toISOString(),
  }
  const { data: existing } = await supabase
    .from('shop_connections')
    .select('id')
    .eq('company_id', companyId)
    .eq('platform', 'paypal')
    .eq('external_account_id', clientId)
    .maybeSingle()
  if (existing) {
    const { error } = await supabase.from('shop_connections').update(row).eq('id', existing.id)
    if (error) throw error
    return existing.id as string
  }
  const { data, error } = await supabase
    .from('shop_connections')
    .insert({ ...row, sync_from: ymd(new Date(Date.now() - 90 * DAY)) })
    .select('id')
    .single()
  if (error) throw error
  return data.id as string
}

export async function updateConnection(
  companyId: string,
  id: string,
  patch: { settings?: Partial<ShopSettings>; sync_from?: string | null },
) {
  const conn = await getConnection(companyId, id)
  if (!conn) throw new Error(T.connNotFound)
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (patch.settings) {
    const s = { ...conn.settings, ...patch.settings }
    if (!SHOP_COUNTRY.vatRates.includes(s.vat_rate)) s.vat_rate = SHOP_COUNTRY.defaultVat
    if (s.invoice_for !== 'required' && s.invoice_for !== 'all') s.invoice_for = 'all'
    row.settings = s
  }
  if (patch.sync_from !== undefined) {
    row.sync_from = patch.sync_from
    // nowa data „Pobieraj od” – następne pobranie zaczyna od niej (bez dubli: zapis po numerze zamówienia / operacji)
    row.last_sync_at = null
  }
  const { error } = await createServiceRoleClient()
    .from('shop_connections')
    .update(row)
    .eq('id', id)
    .eq('company_id', companyId)
  if (error) throw error
}

export async function deleteConnection(companyId: string, id: string) {
  // Zamówienia i operacje zostają (historia, faktury, wpłaty) – usuwamy tylko połączenie i klucze
  const { error } = await createServiceRoleClient()
    .from('shop_connections')
    .delete()
    .eq('id', id)
    .eq('company_id', companyId)
  if (error) throw error
}

// Zapis zamówień i operacji

export async function upsertOrders(
  companyId: string,
  connectionId: string | null,
  platform: string,
  orders: ShopOrderInput[],
) {
  const supabase = createServiceRoleClient()
  let saved = 0
  for (let i = 0; i < orders.length; i += 300) {
    const chunk = orders.slice(i, i + 300).map(o => ({
      company_id: companyId,
      connection_id: connectionId,
      platform,
      external_id: o.externalId,
      order_date: o.orderDate,
      status: o.status,
      buyer_login: o.buyerLogin,
      buyer_name: o.buyerName,
      buyer_email: o.buyerEmail,
      buyer_company: o.buyerCompany,
      buyer_nip: o.buyerNip,
      buyer_address: o.buyerAddress,
      buyer_postal_code: o.buyerPostalCode,
      buyer_city: o.buyerCity,
      buyer_country: o.buyerCountry,
      invoice_required: o.invoiceRequired,
      payment_id: o.paymentId,
      payment_provider: o.paymentProvider,
      payment_type: o.paymentType,
      paid_amount: o.paidAmount,
      total: o.total,
      delivery_cost: o.deliveryCost,
      currency: o.currency,
      marketplace: o.marketplace,
      lines: o.lines,
      updated_at: new Date().toISOString(),
    }))
    // Powiązana faktura (invoice_*) i „pomiń” nie są nadpisywane – nie ma ich w wierszu
    const { data, error } = await supabase
      .from('shop_orders')
      .upsert(chunk, { onConflict: 'company_id,platform,external_id' })
      .select('id')
    if (error) throw error
    saved += data?.length ?? 0
  }
  return saved
}

export async function insertOps(companyId: string, connectionId: string | null, ops: SettlementOpInput[]) {
  const supabase = createServiceRoleClient()
  let inserted = 0
  for (let i = 0; i < ops.length; i += 500) {
    const chunk = ops.slice(i, i + 500).map(o => ({
      company_id: companyId,
      connection_id: connectionId,
      provider: o.provider,
      dedupe_key: o.dedupeKey,
      kind: o.kind,
      op_type: o.opType,
      occurred_at: o.occurredAt,
      op_date: o.opDate,
      amount: o.amount,
      currency: o.currency,
      fee: o.fee,
      external_id: o.externalId,
      payment_id: o.paymentId,
      order_external_id: o.orderExternalId,
      payout_id: o.payoutId,
      wallet: o.wallet,
      participant: o.participant,
      description: o.description,
    }))
    const { data, error } = await supabase
      .from('shop_settlement_ops')
      .upsert(chunk, { onConflict: 'company_id,dedupe_key', ignoreDuplicates: true })
      .select('id')
    if (error) throw error
    inserted += data?.length ?? 0
  }
  return inserted
}

// Pobieranie

export interface SyncResult {
  orders: number
  ops: number
  linked: PostResult
}

/** Pobiera dane jednego połączenia od ostatniego pobrania (2 dni zakładki) albo od „Pobieraj od”. */
export async function syncConnection(companyId: string, connId: string): Promise<SyncResult> {
  const supabase = createServiceRoleClient()
  const conn = await getConnection(companyId, connId)
  if (!conn) throw new Error(T.connNotFound)
  const now = new Date()
  const floor = new Date(now.getTime() - 365 * DAY)
  let from = conn.last_sync_at
    ? new Date(Date.parse(conn.last_sync_at) - 2 * DAY)
    : conn.sync_from
      ? new Date(`${conn.sync_from}T00:00:00Z`)
      : new Date(now.getTime() - 90 * DAY)
  if (from < floor) from = floor
  let orders = 0
  let ops = 0
  try {
    if (conn.platform === 'prom' || conn.platform === 'rozetka') {
      // Prom.ua / Rozetka: лише замовлення (оплати надходять з LiqPay, WayForPay або на рахунок)
      const { data: c } = await supabase
        .from('shop_connections')
        .select('client_id, client_secret_enc')
        .eq('id', connId)
        .maybeSingle()
      if (!c?.client_secret_enc) throw new Error(T.reconnect)
      const secret = unseal(c.client_secret_enc as string)
      let mapped: ShopOrderInput[]
      if (conn.platform === 'prom') {
        const raw = await fetchPromOrders(secret, from).catch(e => {
          throw new Error((e as Error).message === 'PROM_AUTH' ? T.promToken : (e as Error).message)
        })
        mapped = raw.map(o => mapPromOrder(o, SHOP_COUNTRY.timeZone)).filter((o): o is ShopOrderInput => !!o)
      } else {
        const token = await rozetkaLogin((c.client_id as string | null) ?? '', secret).catch(() => {
          throw new Error(T.rozetkaLogin)
        })
        const raw = await fetchRozetkaOrders(token, from)
        mapped = raw.map(o => mapRozetkaOrder(o, SHOP_COUNTRY.timeZone)).filter((o): o is ShopOrderInput => !!o)
      }
      orders = await upsertOrders(companyId, connId, conn.platform, mapped)
    } else if (conn.platform === 'paypal') {
      const { data: c } = await supabase
        .from('shop_connections')
        .select('client_id, client_secret_enc, sandbox')
        .eq('id', connId)
        .maybeSingle()
      if (!c?.client_id || !c.client_secret_enc) throw new Error(T.paypalKeys)
      const list = await fetchPaypalOps(
        c.client_id as string,
        unseal(c.client_secret_enc as string),
        from,
        now,
        !!c.sandbox,
      )
      ops = await insertOps(companyId, connId, list)
    }
  } catch (e) {
    await supabase
      .from('shop_connections')
      .update({ last_error: (e as Error).message.slice(0, 500), updated_at: new Date().toISOString() })
      .eq('id', connId)
    throw e
  }
  await supabase.from('shop_connections').update({ last_sync_at: now.toISOString(), last_error: null }).eq('id', connId)
  const linked = await postProcess(companyId, null)
  return { orders, ops, linked }
}

/** Pobranie dla wszystkich połączeń (cron). */
/** Wszystkie połączenia sklepów do kolejki zadań, w kolejności ostatniej próby (jak w syncAll). */
export async function dueShopConnections(): Promise<{ id: string; company_id: string }[]> {
  const supabase = createServiceRoleClient()
  return fetchAll<{ id: string; company_id: string }>((from, to) =>
    supabase
      .from('shop_connections')
      .select('id, company_id, companies!inner(deleted_at)')
      .is('companies.deleted_at', null)
      .order('updated_at', { ascending: true, nullsFirst: true })
      .order('id')
      .range(from, to),
  )
}

/** Jedna próba synchronizacji sklepu: najpierw znacznik próby, żeby padający sklep szedł na koniec (AR2-N05). */
export async function syncShop(companyId: string, connectionId: string) {
  const { error } = await createServiceRoleClient()
    .from('shop_connections')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', connectionId)
  if (error) throw new Error(error.message)
  await syncConnection(companyId, connectionId)
}

/** Droga bez kolejki zadań (baza przed migracją 538). */
export async function syncAll(deadline: number) {
  const supabase = createServiceRoleClient()
  // Kolejność według ostatniej próby (updated_at), nie ostatniego sukcesu: sklep, który za każdym razem pada albo nie
  // mieści się w czasie, idzie na koniec i nie zabiera miejsca pozostałym (AR2-N05)
  const { data, error } = await supabase
    .from('shop_connections')
    .select('id, company_id, companies!inner(deleted_at)')
    .is('companies.deleted_at', null) // firmy usunięte (miękko) nie synchronizują sklepu
    .order('updated_at', { ascending: true, nullsFirst: true })
    .limit(200)
  if (error) throw new Error(error.message)
  const list = data ?? []
  const results: { id: string; ok: boolean; error?: string }[] = []
  for (const c of list) {
    if (Date.now() > deadline) break
    try {
      await syncShop(c.company_id as string, c.id as string)
      results.push({ id: c.id as string, ok: true })
    } catch (e) {
      results.push({ id: c.id as string, ok: false, error: (e as Error).message })
    }
  }
  return results
}

// Łączenie

export interface PostResult {
  opsToOrders: number
  ordersToInvoices: number
  payments: number
  payoutGroups: number
  payoutsOnStatement: number
}

/** Wszystkie kroki łączenia po pobraniu albo wgraniu pliku. */
export async function postProcess(companyId: string, userId: string | null): Promise<PostResult> {
  const opsToOrders = await linkOpsToOrders(companyId)
  const ordersToInvoices = await matchOrdersToInvoices(companyId)
  const payments = await applyPayments(companyId, userId)
  const payoutGroups = await assignPayouts(companyId)
  const payoutsOnStatement = (await linkPayoutsToBank(companyId)).size
  return { opsToOrders, ordersToInvoices, payments, payoutGroups, payoutsOnStatement }
}

/** Operacja płatnicza → zamówienie (ten sam identyfikator płatności); opłata Allegro → zamówienie (numer zamówienia). */
async function linkOpsToOrders(companyId: string): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data: ops } = await allRows(
    supabase
      .from('shop_settlement_ops')
      .select('id, payment_id, order_external_id')
      .eq('company_id', companyId)
      .is('order_id', null)
      .or('payment_id.not.is.null,order_external_id.not.is.null'),
  )
  if (!ops?.length) return 0
  const payIds = [...new Set(ops.map(o => o.payment_id).filter(Boolean) as string[])]
  const extIds = [...new Set(ops.map(o => o.order_external_id).filter(Boolean) as string[])]
  const byPay = new Map<string, string>()
  const byExt = new Map<string, string>()
  for (let i = 0; i < payIds.length; i += 200) {
    const { data } = await supabase
      .from('shop_orders')
      .select('id, payment_id')
      .eq('company_id', companyId)
      .in('payment_id', payIds.slice(i, i + 200))
    for (const o of data ?? []) byPay.set(o.payment_id as string, o.id as string)
  }
  for (let i = 0; i < extIds.length; i += 200) {
    const { data } = await supabase
      .from('shop_orders')
      .select('id, external_id')
      .eq('company_id', companyId)
      .in('external_id', extIds.slice(i, i + 200))
    for (const o of data ?? []) byExt.set(o.external_id as string, o.id as string)
  }
  let n = 0
  for (const o of ops) {
    const orderId =
      (o.payment_id && byPay.get(o.payment_id as string)) ||
      (o.order_external_id && byExt.get(o.order_external_id as string))
    if (!orderId) continue
    await supabase.from('shop_settlement_ops').update({ order_id: orderId }).eq('id', o.id)
    n++
  }
  return n
}

/** Zamówienia bez faktury → faktura wystawiona w MiSK albo z KSeF (numer zamówienia, albo kwota + kupujący). */
async function matchOrdersToInvoices(companyId: string): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data: orders } = await allRows(
    supabase
      .from('shop_orders')
      .select('id, external_id, order_date, total, currency, buyer_nip, buyer_name, buyer_company')
      .eq('company_id', companyId)
      .is('invoice_id', null)
      .eq('ignored', false)
      .order('order_date'),
  )
  if (!orders?.length) return 0
  const from = new Date(Date.parse(`${orders[0].order_date}T00:00:00Z`) - 3 * DAY).toISOString().slice(0, 10)
  const used = new Set<string>()
  const { data: taken } = await allRows(
    supabase
      .from('shop_orders')
      .select('invoice_id')
      .eq('company_id', companyId)
      .not('invoice_id', 'is', null)
      .gte('order_date', from),
  )
  for (const t of taken ?? []) used.add(t.invoice_id as string)
  const [app, ksef] = await Promise.all([
    allRows(
      supabase
        .from('sales_invoices')
        .select('id, number, issue_date, buyer_name, buyer_nip, gross_total, currency, notes, order_number')
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .gte('issue_date', from),
    ),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('id, invoice_number, issue_date, buyer_name, buyer_nip, gross_amount, currency')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .gte('issue_date', from),
    ),
  ])
  const appRows: InvoiceLite[] = (app.data ?? []).map(r => ({
    source: 'app',
    id: r.id as string,
    number: (r.number as string | null) ?? null,
    issueDate: (r.issue_date as string | null) ?? null,
    buyerName: (r.buyer_name as string | null) ?? null,
    buyerNip: (r.buyer_nip as string | null) ?? null,
    gross: Number(r.gross_total),
    currency: (r.currency as string) || SHOP_COUNTRY.currency,
    text: [r.notes, r.order_number].filter(Boolean).join(' '),
  }))
  const appNumbers = new Set(appRows.map(r => r.number))
  const ksefRows: InvoiceLite[] = (ksef.data ?? [])
    .filter(r => !appNumbers.has(r.invoice_number as string))
    .map(r => ({
      source: 'ksef',
      id: r.id as string,
      number: (r.invoice_number as string | null) ?? null,
      issueDate: (r.issue_date as string | null) ?? null,
      buyerName: (r.buyer_name as string | null) ?? null,
      buyerNip: (r.buyer_nip as string | null) ?? null,
      gross: Number(r.gross_amount),
      currency: (r.currency as string) || SHOP_COUNTRY.currency,
    }))
  let pool = [...appRows, ...ksefRows].filter(i => !used.has(i.id))
  let n = 0
  for (const o of orders) {
    const hit = pickInvoiceForOrder(
      {
        externalId: o.external_id as string,
        orderDate: o.order_date as string,
        total: Number(o.total),
        currency: (o.currency as string) || SHOP_COUNTRY.currency,
        buyerNip: (o.buyer_nip as string | null) ?? null,
        buyerName: (o.buyer_name as string | null) ?? null,
        buyerCompany: (o.buyer_company as string | null) ?? null,
      },
      pool,
    )
    if (!hit) continue
    const { error } = await supabase
      .from('shop_orders')
      .update({ invoice_source: hit.source, invoice_id: hit.id, invoice_number: hit.number, invoice_mode: 'matched' })
      .eq('id', o.id)
      .is('invoice_id', null)
    if (error) continue
    pool = pool.filter(p => p.id !== hit.id)
    n++
  }
  return n
}

/**
 * Wpłaty kupujących → faktury: najpierw przez zamówienie (Allegro: ten sam identyfikator płatności),
 * potem – dla PayPal / P24 bez zamówienia – jak wpłata z wyciągu (numer faktury w opisie + kwota).
 */
async function applyPayments(companyId: string, userId: string | null): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data: ops } = await allRows(
    supabase
      .from('shop_settlement_ops')
      .select(
        'id, provider, op_date, amount, currency, order_id, participant, description, order_external_id, payment_id',
      )
      .eq('company_id', companyId)
      .eq('kind', 'payment')
      .eq('status', 'new')
      .gt('amount', 0)
      .order('op_date'),
  )
  if (!ops?.length) return 0
  const orderIds = [...new Set(ops.map(o => o.order_id).filter(Boolean) as string[])]
  const orderInv = new Map<string, { source: InvoiceSource; id: string; number: string | null }>()
  for (let i = 0; i < orderIds.length; i += 200) {
    const { data } = await supabase
      .from('shop_orders')
      .select('id, invoice_source, invoice_id, invoice_number')
      .in('id', orderIds.slice(i, i + 200))
      .not('invoice_id', 'is', null)
    for (const o of data ?? [])
      orderInv.set(o.id as string, {
        source: o.invoice_source as InvoiceSource,
        id: o.invoice_id as string,
        number: (o.invoice_number as string | null) ?? null,
      })
  }
  let invoices: Awaited<ReturnType<typeof openInvoices>> | null = null
  let n = 0
  for (const op of ops) {
    const viaOrder = op.order_id ? orderInv.get(op.order_id as string) : undefined
    let target: { source: InvoiceSource; id: string; amount: number; number: string | null } | null = null
    if (viaOrder) target = { ...viaOrder, amount: Number(op.amount) }
    else if (!op.order_id) {
      // PayPal / P24 / Allegro bez zamówienia w MiSK: dopasowanie jak przelew z wyciągu
      invoices ??= await openInvoices(companyId)
      const pick = autoPick(
        {
          amount: Number(op.amount),
          currency: op.currency as string,
          title: [op.description, op.order_external_id, op.payment_id].filter(Boolean).join(' '),
          counterparty_name: op.participant as string | null,
          matched_amount: 0,
        },
        invoices,
      )
      if (pick?.length === 1) {
        const inv = invoices.find(i => i.source === pick[0].source && i.id === pick[0].id)
        target = { source: pick[0].source, id: pick[0].id, amount: pick[0].amount, number: inv?.number ?? null }
      }
    }
    if (!target) continue
    // Najpierw zajmujemy operację warunkowym zapisem: cron, „Pobierz teraz”, callback i import CSV mogą działać
    // równocześnie, a wpłata z jednej operacji może trafić na fakturę tylko raz (G-04, przegląd architektury 15.12)
    const { data: claimed } = await supabase
      .from('shop_settlement_ops')
      .update({ status: 'matched' })
      .eq('id', op.id)
      .eq('status', 'new')
      .select('id')
    if (!claimed?.length) continue
    let payId: string | null = null
    try {
      const { data: pay, error } = await supabase
        .from('sales_invoice_payments')
        .insert({
          company_id: companyId,
          [refColumn(target.source)]: target.id,
          amount: round2(target.amount),
          payment_date: op.op_date,
          method: 'transfer',
          kind: 'payment',
          source: op.provider,
          note: [T.providerName(op.provider as string), op.participant, op.description]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 500),
          created_by: userId,
        })
        .select('id')
        .single()
      if (error) throw error
      payId = pay.id as string
      await recalcPayments({ source: target.source, id: target.id })
      await supabase
        .from('shop_settlement_ops')
        .update({
          status: 'matched',
          invoice_source: target.source,
          invoice_id: target.id,
          invoice_number: target.number,
          sales_payment_id: pay.id,
        })
        .eq('id', op.id)
      if (invoices) {
        const t = target
        invoices = invoices
          .map(i =>
            i.source === t.source && i.id === t.id ? { ...i, paid_amount: round2(i.paid_amount + t.amount) } : i,
          )
          .filter(i => i.paid_amount < targetDue(i) - 0.005)
      }
      n++
    } catch {
      // Wpłata zapisana – operacja zostaje rozliczona (bez ponownej wpłaty przy następnym przebiegu).
      // Wpłaty nie ma (np. faktura usunięta w międzyczasie) – operacja wraca do ręcznego dopasowania.
      await supabase
        .from('shop_settlement_ops')
        .update(payId ? { sales_payment_id: payId } : { status: 'new' })
        .eq('id', op.id)
    }
  }
  return n
}

/** Każda operacja portfela dostaje wypłatę, w której zeszła na rachunek firmy (payout_op_id). */
async function assignPayouts(companyId: string): Promise<number> {
  const supabase = createServiceRoleClient()
  const since = ymd(new Date(Date.now() - 400 * DAY))
  const ops: OpLite[] = []
  for (let page = 0; page < 20; page++) {
    const { data } = await supabase
      .from('shop_settlement_ops')
      .select('id, provider, kind, occurred_at, amount, fee, wallet')
      .eq('company_id', companyId)
      .gte('op_date', since)
      .order('occurred_at')
      .order('id')
      .range(page * 1000, page * 1000 + 999)
    for (const o of data ?? [])
      ops.push({
        id: o.id,
        provider: o.provider,
        kind: o.kind,
        occurredAt: o.occurred_at,
        amount: Number(o.amount),
        fee: o.fee == null ? null : Number(o.fee),
        wallet: o.wallet,
      })
    if ((data?.length ?? 0) < 1000) break
  }
  const { groups } = groupPayouts(ops)
  for (const g of groups) {
    for (let i = 0; i < g.opIds.length; i += 300)
      await supabase
        .from('shop_settlement_ops')
        .update({ payout_op_id: g.payoutId })
        .in('id', g.opIds.slice(i, i + 300))
  }
  return groups.length
}

const addDays = (d: string, n: number) => ymd(new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY))

/** Wypłata operatora ↔ wpływ na wyciągu (ta sama kwota, 0–7 dni później, nazwa operatora w nadawcy albo tytule). */
export async function linkPayoutsToBank(companyId: string, onlyBankIds?: string[]): Promise<Set<string>> {
  const linked = new Set<string>()
  if (onlyBankIds && !onlyBankIds.length) return linked
  const supabase = createServiceRoleClient()
  const { data: payouts, error } = await allRows(
    supabase
      .from('shop_settlement_ops')
      .select('id, provider, op_date, amount, currency')
      .eq('company_id', companyId)
      .eq('kind', 'payout')
      .is('bank_transaction_id', null)
      .order('op_date'),
  )
  if (error || !payouts?.length) return linked
  let q = supabase
    .from('bank_transactions')
    .select('id, booking_date, amount, currency, counterparty_name, title')
    .eq('company_id', companyId)
    .eq('status', 'new')
    .gt('amount', 0)
    .gte('booking_date', payouts[0].op_date as string)
    .lte('booking_date', addDays(payouts[payouts.length - 1].op_date as string, 7))
  if (onlyBankIds) q = q.in('id', onlyBankIds.slice(0, 1000))
  const { data: bank } = await allRows(q)
  for (const p of payouts) {
    const re = SHOP_COUNTRY.payoutSender[p.provider as string] ?? /$^/
    const amount = Math.abs(Number(p.amount))
    const hit = (bank ?? [])
      .filter(
        b =>
          !linked.has(b.id) &&
          re.test(`${b.counterparty_name ?? ''} ${b.title ?? ''}`) &&
          Math.abs(Number(b.amount) - amount) < 0.01 &&
          (b.currency || SHOP_COUNTRY.currency) === (p.currency || SHOP_COUNTRY.currency) &&
          b.booking_date >= p.op_date &&
          b.booking_date <= addDays(p.op_date as string, 7),
      )
      .sort((a, b) => a.booking_date.localeCompare(b.booking_date))[0]
    if (!hit) continue
    const { data: taken, error: e1 } = await supabase
      .from('bank_transactions')
      .update({ status: 'matched', matched_amount: amount })
      .eq('id', hit.id)
      .eq('status', 'new')
      .select('id')
    // Pusto = operację rozliczono w międzyczasie z czymś innym: wypłata zostaje bez niej
    if (e1 || !taken?.length) continue
    const { error: e2 } = await supabase
      .from('shop_settlement_ops')
      .update({ bank_transaction_id: hit.id })
      .eq('id', p.id)
    if (e2) {
      // Bez powiązania operacja byłaby rozliczona z niczym: wraca do nierozliczonych, następny przebieg spróbuje znowu
      await supabase
        .from('bank_transactions')
        .update({ status: 'new', matched_amount: 0 })
        .eq('id', hit.id)
        .eq('status', 'matched')
      continue
    }
    linked.add(hit.id)
  }
  return linked
}

// Faktury z zamówień

export interface IssueResult {
  created: number
  issued: number
  needsReview: string[]
  errors: { order: string; error: string }[]
}

type OrderInvoiceRow = { id: string; status?: string; number?: string | null }

/** Zajęcie zamówienia do fakturowania starsze niż tyle uznajemy za przerwane. */
const ORDER_CLAIM_STALE_MS = 10 * 60_000

async function releaseOrderClaim(supabase: ReturnType<typeof createServiceRoleClient>, id: string, at: string) {
  await supabase.from('shop_orders').update({ invoice_claimed_at: null }).eq('id', id).eq('invoice_claimed_at', at)
}

/** Szkice (albo od razu wystawione faktury) dla zamówień bez faktury. */
export async function invoicesForOrders(
  companyId: string,
  userId: string,
  orderIds: string[],
  issue: boolean,
): Promise<IssueResult> {
  const supabase = createServiceRoleClient()
  const res: IssueResult = { created: 0, issued: 0, needsReview: [], errors: [] }
  const { data: orders, error } = await supabase
    .from('shop_orders')
    .select('*')
    .eq('company_id', companyId)
    .in('id', orderIds.slice(0, 500))
    .is('invoice_id', null)
  if (error) throw error
  const { data: conns } = await supabase.from('shop_connections').select('id, settings').eq('company_id', companyId)
  const settingsOf = (id: string | null) => ({
    ...DEFAULT_SETTINGS,
    ...((conns ?? []).find(c => c.id === id)?.settings as Partial<ShopSettings> | undefined),
  })
  const { data: company } = await supabase.from('companies').select('city').eq('id', companyId).maybeSingle()
  for (const o of orders ?? []) {
    const s = settingsOf(o.connection_id as string | null)
    const lines = (o.lines as ShopOrderInput['lines']) ?? []
    const items = orderInvoiceItems(
      { lines, deliveryCost: Number(o.delivery_cost), total: Number(o.total) },
      s.vat_rate,
      T.delivery,
    )
    if (!items.length) {
      res.errors.push({ order: o.external_id as string, error: T.noLines })
      continue
    }
    const exact = itemsMatchTotal(items, Number(o.total))
    const nip = ((o.buyer_nip as string | null) ?? '').replace(/\D/g, '')
    const isCompany = SHOP_COUNTRY.taxIdOk(nip, o.buyer_country as string | null)
    const issueDate = SHOP_COUNTRY.today()
    const input: InvoiceInput = {
      company_id: companyId,
      kind: 'VAT',
      issue_date: issueDate,
      sale_date: o.order_date as string,
      due_date: issueDate,
      place_of_issue: (company?.city as string | null) ?? null,
      payment_method: 'other',
      payment_status: 'unpaid',
      currency: (o.currency as string) || SHOP_COUNTRY.currency,
      calc_from: 'gross',
      buyer_id_type: isCompany ? 'NIP' : 'NONE',
      buyer_nip: isCompany ? nip : null,
      buyer_name:
        (o.buyer_company as string | null) ||
        (o.buyer_name as string | null) ||
        (o.buyer_login as string | null) ||
        T.buyerFallback,
      buyer_address: (o.buyer_address as string | null) ?? null,
      buyer_postal_code: (o.buyer_postal_code as string | null) ?? null,
      buyer_city: (o.buyer_city as string | null) ?? null,
      buyer_country: (o.buyer_country as string | null) || SHOP_COUNTRY.code,
      buyer_email: (o.buyer_email as string | null) ?? null,
      order_number: o.external_id as string,
      order_date: o.order_date as string,
      notes: null,
      items,
    } as InvoiceInput
    const built = buildInvoice(input, false)
    if ('errors' in built) {
      res.errors.push({ order: o.external_id as string, error: built.errors[0] })
      continue
    }
    // Zajęcie zamówienia przed utworzeniem faktury (audyt A-03): równoległe wywołanie (podwójne kliknięcie, cron
    // i ręczne „Wystaw”) dostaje pustą odpowiedź i pomija zamówienie. Zajęcie starsze niż 10 min = przerwane.
    const claimedAt = new Date().toISOString()
    const { data: claimed, error: ce } = await supabase
      .from('shop_orders')
      .update({ invoice_claimed_at: claimedAt })
      .eq('id', o.id)
      .is('invoice_id', null)
      .or(
        `invoice_claimed_at.is.null,invoice_claimed_at.lt.${new Date(Date.now() - ORDER_CLAIM_STALE_MS).toISOString()}`,
      )
      .select('id')
    // Baza bez migracji 466 (kod wdraża się chwilę przed migracją): fakturujemy jak dotąd, bez zajęcia
    const legacy = !!ce && /invoice_claimed_at|schema cache/.test(ce.message)
    if (ce && !legacy) {
      res.errors.push({ order: o.external_id as string, error: ce.message })
      continue
    }
    if (!legacy && !claimed?.length) continue
    let row: OrderInvoiceRow | null = null
    let resumed = false
    const { data: insRow, error: ie } = await supabase
      .from('sales_invoices')
      .insert({
        ...built.row,
        status: 'draft',
        created_by: userId,
        created_via: 'shop',
        ...(legacy ? {} : { shop_order_id: o.id }),
      })
      .select('id')
      .single()
    if (ie?.code === '23505' && /shop_order/.test(ie.message)) {
      // Faktura do tego zamówienia już jest (poprzednie wywołanie przerwało się przed podpięciem): podpinamy ją
      const { data: existing, error: xe } = await supabase
        .from('sales_invoices')
        .select('id, status, number')
        .eq('shop_order_id', o.id)
        .neq('status', 'cancelled')
        .maybeSingle()
      if (xe || !existing) {
        await releaseOrderClaim(supabase, o.id as string, claimedAt)
        res.errors.push({ order: o.external_id as string, error: xe?.message ?? T.saveFailed })
        continue
      }
      row = existing as OrderInvoiceRow
      resumed = true
    } else if (ie || !insRow) {
      await releaseOrderClaim(supabase, o.id as string, claimedAt)
      res.errors.push({ order: o.external_id as string, error: ie?.message ?? T.saveFailed })
      continue
    } else row = insRow
    if (!row) continue
    if (!resumed) {
      const itemsErr = await saveItems(row.id, built.items)
      if (itemsErr) {
        await supabase.from('sales_invoices').delete().eq('id', row.id)
        await releaseOrderClaim(supabase, o.id as string, claimedAt)
        res.errors.push({ order: o.external_id as string, error: itemsErr })
        continue
      }
      res.created++
    }
    let number: string | null = resumed && row.status === 'issued' ? (row.number ?? null) : null
    // Kwota pozycji ≠ kwota zamówienia (rabat, dopłata): zostaje szkic do sprawdzenia
    if (issue && exact && !number && (!resumed || row.status === 'draft')) {
      const r = await issueInvoice(row.id, userId)
      if ('number' in r) {
        number = r.number
        res.issued++
      } else res.errors.push({ order: o.external_id as string, error: r.error })
    }
    if (!exact) res.needsReview.push(o.external_id as string)
    await supabase
      .from('shop_orders')
      .update({
        invoice_source: 'app',
        invoice_id: row.id,
        invoice_number: number,
        invoice_mode: 'issued',
        ...(legacy ? {} : { invoice_claimed_at: null }),
      })
      .eq('id', o.id)
  }
  await applyPayments(companyId, userId)
  return res
}

export async function setOrderIgnored(companyId: string, id: string, ignored: boolean) {
  const { error } = await createServiceRoleClient()
    .from('shop_orders')
    .update({ ignored })
    .eq('id', id)
    .eq('company_id', companyId)
  if (error) throw error
}

export async function unlinkOrderInvoice(companyId: string, id: string) {
  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('shop_orders')
    .update({
      invoice_source: null,
      invoice_id: null,
      invoice_number: null,
      invoice_mode: null,
      invoice_claimed_at: null,
    })
    .eq('id', id)
    .eq('company_id', companyId)
  if (error) throw error
  // Odpięta faktura przestaje być „fakturą tego zamówienia” – można wystawić nową
  const { error: e2 } = await supabase
    .from('sales_invoices')
    .update({ shop_order_id: null })
    .eq('shop_order_id', id)
    .eq('company_id', companyId)
  if (e2 && !/shop_order_id/.test(e2.message)) throw e2
}

export async function setOpIgnored(companyId: string, id: string, ignored: boolean) {
  const supabase = createServiceRoleClient()
  const { data: op } = await supabase
    .from('shop_settlement_ops')
    .select('status')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!op) throw new Error(T.opNotFound)
  if (op.status === 'matched') throw new Error(T.unlinkFirst)
  await supabase
    .from('shop_settlement_ops')
    .update({ status: ignored ? 'ignored' : 'new' })
    .eq('id', id)
}

export async function unmatchOp(companyId: string, id: string) {
  const supabase = createServiceRoleClient()
  const { data: op } = await supabase
    .from('shop_settlement_ops')
    .select('id, sales_payment_id, invoice_source, invoice_id, provider')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!op) throw new Error(T.opNotFound)
  if (op.sales_payment_id) {
    // Błąd usunięcia przerywa: operacja nie może się odpiąć, gdy wpłata została na fakturze
    const { error } = await supabase
      .from('sales_invoice_payments')
      .delete()
      .eq('id', op.sales_payment_id)
      .eq('source', op.provider)
    if (error) throw new Error(error.message)
  }
  await supabase
    .from('shop_settlement_ops')
    .update({ status: 'ignored', invoice_source: null, invoice_id: null, invoice_number: null, sales_payment_id: null })
    .eq('id', id)
  if (op.invoice_source && op.invoice_id)
    await recalcPayments({ source: op.invoice_source as InvoiceSource, id: op.invoice_id as string })
}

// Listy

export async function listOrders(companyId: string, from: string, to: string) {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('shop_orders')
      .select(
        'id, platform, external_id, order_date, status, buyer_login, buyer_name, buyer_company, buyer_nip, buyer_email, invoice_required, payment_provider, payment_type, paid_amount, total, delivery_cost, currency, lines, invoice_source, invoice_id, invoice_number, invoice_mode, ignored',
      )
      .eq('company_id', companyId)
      .gte('order_date', from)
      .lte('order_date', to)
      .order('order_date', { ascending: false }),
  )
  if (error) throw error
  return (data ?? []).map(o => ({
    ...o,
    total: Number(o.total),
    delivery_cost: Number(o.delivery_cost),
    paid_amount: o.paid_amount == null ? null : Number(o.paid_amount),
  }))
}

export async function listOps(companyId: string, from: string, to: string) {
  const supabase = createServiceRoleClient()
  const { data, error } = await allRows(
    supabase
      .from('shop_settlement_ops')
      .select(
        'id, provider, kind, op_type, occurred_at, op_date, amount, currency, fee, participant, description, order_id, order_external_id, invoice_source, invoice_id, invoice_number, payout_op_id, bank_transaction_id, status, wallet',
      )
      .eq('company_id', companyId)
      .gte('op_date', from)
      .lte('op_date', to)
      .order('occurred_at', { ascending: false }),
  )
  if (error) throw error
  const ops = (data ?? []).map(o => ({ ...o, amount: Number(o.amount), fee: o.fee == null ? null : Number(o.fee) }))
  const bankIds = [...new Set(ops.map(o => o.bank_transaction_id).filter(Boolean) as string[])]
  const bank = new Map<string, string>()
  for (let i = 0; i < bankIds.length; i += 300) {
    const { data: b } = await supabase
      .from('bank_transactions')
      .select('id, booking_date')
      .in('id', bankIds.slice(i, i + 300))
    for (const r of b ?? []) bank.set(r.id, r.booking_date)
  }
  return ops.map(o => ({ ...o, bank_date: o.bank_transaction_id ? (bank.get(o.bank_transaction_id) ?? null) : null }))
}
