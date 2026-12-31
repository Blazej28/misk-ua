import { createServiceRoleClient } from '@/lib/supabase/server'
import { CC_COUNTRY } from '@/lib/client-comm/country'
import {
  DEFAULT_BILLING_SETTINGS,
  addStat,
  billCategory,
  costLocal,
  messageLimitHit,
  metaCategory,
  monthKey,
  parseBillingSettings,
  planForMode,
  quote,
  recipientCountry,
  round2,
  round4,
  settle,
  shouldWarnLow,
  smsSegments,
  type BillCategory,
  type BillChannel,
  type BillingSettings,
  type BlockReason,
  type PlanCode,
  type RateRow,
  type StatRow,
} from './core'
import { CB_T } from './texts'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Rozliczanie komunikacji firm z klientami (28E) – serwer. Saldo zmienia się WYŁĄCZNIE przez funkcję bazy
 * comm_wallet_apply (blokada wiersza firmy + unikalny klucz operacji), więc ponowiony webhook, retry wysyłki
 * czy podwójne kliknięcie niczego nie naliczą drugi raz.
 */

export const CB_SETTINGS_KEY = 'comm_billing'
export const CURRENCY = CC_COUNTRY.currency
const db = () => createServiceRoleClient()

const isMissing = (m: string | undefined | null) =>
  !!m && /relation .* does not exist|Could not find the (table|function)|schema cache|column .* does not exist/i.test(m)

export async function getBillingSettings(): Promise<BillingSettings> {
  const { data, error } = await db().from('system_settings').select('value').eq('key', CB_SETTINGS_KEY).maybeSingle()
  if (error) return { ...DEFAULT_BILLING_SETTINGS, fx: { [CURRENCY]: 1 } }
  return parseBillingSettings(data?.value ?? null, CURRENCY)
}

export async function saveBillingSettings(s: BillingSettings): Promise<string | null> {
  const { error } = await db()
    .from('system_settings')
    .upsert(
      { key: CB_SETTINGS_KEY, value: JSON.stringify(s), updated_at: new Date().toISOString() },
      { onConflict: 'key' },
    )
  return error?.message ?? null
}

export async function loadRates(): Promise<RateRow[]> {
  const { data, error } = await allRows(db().from('comm_rates').select('*').eq('active', true))
  if (error) return []
  return (data ?? []).map(r => ({
    ...r,
    provider_cost: Number(r.provider_cost),
    client_price: r.client_price == null ? null : Number(r.client_price),
    margin_pct: r.margin_pct == null ? null : Number(r.margin_pct),
  })) as RateRow[]
}

export interface Wallet {
  company_id: string
  plan_code: PlanCode | null
  balance: number
  currency: string
  low_balance_threshold: number
  daily_limit: number
  monthly_limit: number
  hourly_messages: number
  daily_messages: number
  blocked: boolean
  blocked_reason: string | null
  low_notified_at: string | null
}

const EMPTY_WALLET = (companyId: string): Wallet => ({
  company_id: companyId,
  plan_code: null,
  balance: 0,
  currency: CURRENCY,
  low_balance_threshold: 0,
  daily_limit: 0,
  monthly_limit: 0,
  hourly_messages: 0,
  daily_messages: 0,
  blocked: false,
  blocked_reason: null,
  low_notified_at: null,
})

const toWallet = (r: Record<string, unknown>): Wallet => ({
  company_id: String(r.company_id),
  plan_code: (r.plan_code as PlanCode | null) ?? null,
  balance: Number(r.balance ?? 0),
  currency: String(r.currency ?? CURRENCY),
  low_balance_threshold: Number(r.low_balance_threshold ?? 0),
  daily_limit: Number(r.daily_limit ?? 0),
  monthly_limit: Number(r.monthly_limit ?? 0),
  hourly_messages: Number(r.hourly_messages ?? 0),
  daily_messages: Number(r.daily_messages ?? 0),
  blocked: r.blocked === true,
  blocked_reason: (r.blocked_reason as string | null) ?? null,
  low_notified_at: (r.low_notified_at as string | null) ?? null,
})

export async function getWallet(companyId: string): Promise<Wallet> {
  const { data } = await db().from('comm_wallets').select('*').eq('company_id', companyId).maybeSingle()
  return data ? toWallet(data) : EMPTY_WALLET(companyId)
}

interface ApplyResult {
  ok: boolean
  duplicate?: boolean
  reason?: string
  balance?: number
  threshold?: number
  low_notified_at?: string | null
}

/** Jedyna droga zmiany salda. amount < 0 = obciążenie, > 0 = uznanie. */
export async function walletApply(p: {
  companyId: string
  amount: number
  kind: string
  key: string
  allowNegative?: boolean
  checkLimits?: boolean
  messageId?: string | null
  packageId?: string | null
  meta?: Record<string, unknown>
  note?: string | null
  createdBy?: string | null
}): Promise<ApplyResult> {
  const { data, error } = await db().rpc('comm_wallet_apply', {
    p_company: p.companyId,
    p_currency: CURRENCY,
    p_amount: round4(p.amount),
    p_kind: p.kind,
    p_key: p.key,
    p_allow_negative: p.allowNegative ?? false,
    p_check_limits: p.checkLimits ?? false,
    p_message_id: p.messageId ?? null,
    p_package_id: p.packageId ?? null,
    p_meta: p.meta ?? {},
    p_note: p.note ?? null,
    p_created_by: p.createdBy ?? null,
  })
  if (error) return { ok: false, reason: error.message }
  const r = (data ?? {}) as ApplyResult
  if (r.ok && !r.duplicate && p.amount < 0 && typeof r.balance === 'number') {
    await maybeWarnLow(p.companyId, r.balance, Number(r.threshold ?? 0), r.low_notified_at ?? null).catch(
      () => undefined,
    )
  }
  return r
}

async function maybeWarnLow(companyId: string, balance: number, threshold: number, lastWarnedAt: string | null) {
  if (!shouldWarnLow(balance, threshold, lastWarnedAt)) return
  const d = db()
  const now = new Date().toISOString()
  // Warunkowa aktualizacja: przy równoległych wysyłkach ostrzeżenie wyjdzie tylko raz
  let q = d.from('comm_wallets').update({ low_notified_at: now }).eq('company_id', companyId)
  q = lastWarnedAt ? q.eq('low_notified_at', lastWarnedAt) : q.is('low_notified_at', null)
  const { data } = await q.select('company_id')
  if (!data?.length) return
  await d.from('client_notifications').insert({
    company_id: companyId,
    title: CB_T.lowBalance.title,
    body: CB_T.lowBalance.body(fmt(balance)),
    type: 'system',
    status: 'unread',
    metadata: { kind: 'comm_low_balance', link: '/settings/komunikacja-klientow?tab=saldo' },
  })
}

export const fmt = (n: number) =>
  `${n.toLocaleString(CC_COUNTRY.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${CURRENCY}`

// ── Wysyłka: blokada przed, rozliczenie po ─────────────────────────────────────

export type ChargeDecision = { ok: true; billed: boolean; price: number } | { ok: false; reason: BlockReason }

/**
 * Wywoływane w dispatchMessage tuż przed wysyłką przez API (WhatsApp/SMS). Gdy rozliczanie wyłączone – nic nie robi.
 * Kolejność: limity liczby wiadomości → stawka → pakiet → blokada kwoty na saldzie (z limitami kwotowymi).
 */
export async function reserveForMessage(m: {
  messageId: string
  companyId: string
  channel: BillChannel
  routeKind: 'api' | 'api_template'
  mode: string | null | undefined
  purpose?: string | null
  to: string
  text: string
}): Promise<ChargeDecision> {
  const settings = await getBillingSettings()
  if (!settings.enabled) return { ok: true, billed: false, price: 0 }
  const d = db()
  const plan = planForMode(m.mode)
  const category = billCategory(m.channel, m.routeKind, m.purpose)
  const country = recipientCountry(m.to)
  const units = m.channel === 'sms' ? smsSegments(m.text) : 1
  const wallet = await getWallet(m.companyId)
  if (wallet.blocked) return { ok: false, reason: 'blocked' }

  // Masowa wysyłka: limity liczby wiadomości na godzinę i dobę
  if (wallet.hourly_messages > 0 || wallet.daily_messages > 0) {
    const now = Date.now()
    const count = async (since: number) => {
      const { count: c } = await d
        .from('customer_messages')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', m.companyId)
        .eq('direction', 'out')
        .eq('mode', 'api')
        .neq('id', m.messageId)
        .gte('sent_at', new Date(since).toISOString())
      return c ?? 0
    }
    const hit = messageLimitHit(wallet, await count(now - 3600_000), await count(now - 24 * 3600_000))
    if (hit) return { ok: false, reason: hit }
  }

  const q = quote(await loadRates(), settings.fx, { plan, channel: m.channel, category, country, units })
  if (!q) return { ok: false, reason: 'no_rate' }

  // Bezpiecznik MiSK: dzienny limit kosztów dostawców w Business Plus (wszystkie firmy razem)
  if (plan === 'business_plus' && settings.globalDailyCap > 0) {
    const since = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z').toISOString()
    const { data } = await allRows(
      d
        .from('customer_messages')
        .select('provider_cost, provider_cost_currency')
        .eq('bill_plan', 'business_plus')
        .gte('sent_at', since),
    )
    let spent = 0
    for (const r of data ?? [])
      spent += costLocal(Number(r.provider_cost ?? 0), String(r.provider_cost_currency ?? 'USD'), settings.fx) ?? 0
    const next = costLocal(q.providerCost, q.providerCurrency, settings.fx) ?? 0
    if (spent + next > settings.globalDailyCap) return { ok: false, reason: 'global_cap' }
  }

  const base = {
    bill_plan: plan,
    bill_category: category,
    bill_country: country,
    bill_units: units,
    provider_cost: plan === 'business_plus' ? q.providerCost : null,
    provider_cost_currency: plan === 'business_plus' ? q.providerCurrency : null,
    provider_cost_source: plan === 'business_plus' ? 'rate' : 'company',
  }

  if (q.price <= 0) {
    await d
      .from('customer_messages')
      .update({ ...base, bill_status: 'free', bill_hold: 0, bill_price: 0 })
      .eq('id', m.messageId)
    return { ok: true, billed: true, price: 0 }
  }

  // Najpierw pakiet (wiadomości opłacone z góry)
  const { data: pkg } = await d.rpc('comm_package_take', {
    p_company: m.companyId,
    p_channel: m.channel,
    p_category: category,
    p_units: units,
    p_key: `pkg:${m.messageId}`,
    p_message_id: m.messageId,
  })
  if (pkg) {
    await d
      .from('customer_messages')
      .update({ ...base, bill_status: 'package', bill_hold: 0, bill_price: 0, bill_package_id: pkg })
      .eq('id', m.messageId)
    return { ok: true, billed: true, price: 0 }
  }

  const r = await walletApply({
    companyId: m.companyId,
    amount: -q.price,
    kind: 'hold',
    key: `hold:${m.messageId}`,
    checkLimits: true,
    messageId: m.messageId,
    meta: { plan, category, country, units, unit_price: q.unitPrice, rate_id: q.rateId },
  })
  if (!r.ok) {
    const reason =
      (['blocked', 'balance', 'daily_limit', 'monthly_limit'] as const).find(x => x === r.reason) ?? 'balance'
    if (!['blocked', 'balance', 'daily_limit', 'monthly_limit'].includes(String(r.reason)))
      console.error('[comm-billing] hold:', r.reason)
    return { ok: false, reason }
  }
  await d
    .from('customer_messages')
    .update({ ...base, bill_status: 'held', bill_hold: q.price, bill_price: null })
    .eq('id', m.messageId)
  return { ok: true, billed: true, price: q.price }
}

interface BilledMsg {
  id: string
  company_id: string
  channel: BillChannel
  bill_status: string | null
  bill_plan: PlanCode | null
  bill_category: BillCategory | null
  bill_country: string | null
  bill_units: number | null
  bill_hold: number | null
  provider: string | null
  provider_billable: boolean | null
}

const BILL_COLS =
  'id, company_id, channel, bill_status, bill_plan, bill_category, bill_country, bill_units, bill_hold, provider, provider_billable'

/** Wysyłka nie wyszła: zwrot blokady albo wiadomości do pakietu. */
export async function releaseMessage(messageId: string): Promise<void> {
  const d = db()
  const { data } = await d.from('customer_messages').select(BILL_COLS).eq('id', messageId).maybeSingle()
  const m = data as BilledMsg | null
  if (!m || (m.bill_status !== 'held' && m.bill_status !== 'package')) return
  if (m.bill_status === 'held' && Number(m.bill_hold ?? 0) > 0) {
    await walletApply({
      companyId: m.company_id,
      amount: Number(m.bill_hold),
      kind: 'release',
      key: `release:${m.id}`,
      messageId: m.id,
    })
  }
  if (m.bill_status === 'package')
    await d.rpc('comm_package_return', { p_take_key: `pkg:${m.id}`, p_return_key: `pkgret:${m.id}` })
  await d
    .from('customer_messages')
    .update({ bill_status: 'released', bill_price: 0, cost: 0 })
    .eq('id', m.id)
    .in('bill_status', ['held', 'package'])
}

/** Po udanej wysyłce: bramki bez statusów doręczenia (SMSAPI) rozliczamy od razu. */
export async function afterSent(messageId: string, provider: string): Promise<void> {
  if (provider === 'smsapi') await settleMessage(messageId, null)
}

/**
 * Rozliczenie wiadomości po doręczeniu. Kategoria i „płatna” z Meta (pricing) mogą zmienić cenę: różnica
 * do blokady wraca na saldo albo jest dopłacana (jedna operacja na wiadomość – klucz settle:<id>).
 */
export async function settleMessage(
  messageId: string,
  pricing: { billable?: boolean | null; category?: string | null } | null,
): Promise<void> {
  const d = db()
  const { data } = await d.from('customer_messages').select(BILL_COLS).eq('id', messageId).maybeSingle()
  const m = data as BilledMsg | null
  if (!m || (m.bill_status !== 'held' && m.bill_status !== 'package')) return
  const billable = pricing?.billable ?? m.provider_billable
  let finalCat: BillCategory = (m.bill_category as BillCategory) ?? 'utility'
  if (m.channel === 'whatsapp') {
    if (billable === false) finalCat = 'service'
    else finalCat = metaCategory(pricing?.category) ?? finalCat
  }
  const units = Number(m.bill_units ?? 1) || 1
  const plan = (m.bill_plan as PlanCode) ?? 'business'
  const settings = await getBillingSettings()
  const q = quote(await loadRates(), settings.fx, {
    plan,
    channel: m.channel,
    category: finalCat,
    country: m.bill_country ?? '*',
    units,
  })
  const costPatch =
    plan === 'business_plus' && q
      ? {
          provider_cost: billable === false ? 0 : q.providerCost,
          provider_cost_currency: q.providerCurrency,
          provider_cost_source: pricing ? 'meta_rate' : 'rate',
        }
      : {}

  if (m.bill_status === 'package') {
    await d
      .from('customer_messages')
      .update({ bill_status: 'charged', bill_category: finalCat, bill_price: 0, cost: 0, ...costPatch })
      .eq('id', m.id)
      .eq('bill_status', 'package')
    return
  }
  const hold = Number(m.bill_hold ?? 0)
  const s = settle({ hold, status: 'delivered', finalPrice: q ? q.price : hold })
  if (s.diff !== 0) {
    await walletApply({
      companyId: m.company_id,
      amount: s.diff,
      kind: s.diff > 0 ? 'refund_diff' : 'charge_diff',
      key: `settle:${m.id}`,
      allowNegative: true,
      messageId: m.id,
      meta: { from: m.bill_category, to: finalCat, billable },
    })
  }
  await d
    .from('customer_messages')
    .update({ bill_status: 'charged', bill_category: finalCat, bill_price: s.price, cost: s.price, ...costPatch })
    .eq('id', m.id)
    .eq('bill_status', 'held')
}

/** Status od dostawcy (Meta) – wołane z applyProviderStatus. */
export async function billingOnStatus(
  providerMessageId: string,
  status: string,
  pricing?: { billable?: boolean | null; category?: string | null } | null,
  companyId?: string | null,
): Promise<void> {
  const d = db()
  const { data } = await d
    .from('customer_messages')
    .select('id, bill_status, company_id')
    .eq('provider_message_id', providerMessageId)
    .eq('direction', 'out')
    .limit(1)
  const row = data?.[0]
  if (!row || !row.bill_status || (companyId && row.company_id !== companyId)) return
  if (pricing && (pricing.billable != null || pricing.category)) {
    await d
      .from('customer_messages')
      .update({ provider_billable: pricing.billable ?? null })
      .eq('id', row.id)
  }
  if (status === 'failed') await releaseMessage(row.id)
  else if (status === 'delivered' || status === 'read') await settleMessage(row.id, pricing ?? null)
}

// ── Cron: rozliczenia zaległe, opłaty miesięczne, wygasłe pakiety ─────────────

export async function runBillingCron(deadline: number): Promise<Record<string, number | string>> {
  const settings = await getBillingSettings()
  const out: Record<string, number | string> = { settled: 0, fees: 0, expired: 0 }
  const d = db()
  // Wygasłe pakiety (także przy wyłączonym rozliczaniu)
  const { data: exp } = await d
    .from('comm_company_packages')
    .update({ status: 'expired' })
    .eq('status', 'active')
    .lt('expires_at', new Date().toISOString())
    .select('id')
  out.expired = exp?.length ?? 0

  // Wiadomości bez statusu doręczenia po X h → rozliczone jak doręczone
  const cutoff = new Date(Date.now() - settings.settleAfterHours * 3600_000).toISOString()
  const { data: stale } = await d
    .from('customer_messages')
    .select('id')
    .in('bill_status', ['held', 'package'])
    .lt('sent_at', cutoff)
    .limit(200)
  for (const r of stale ?? []) {
    if (Date.now() > deadline) break
    await settleMessage(r.id, null)
    out.settled = Number(out.settled) + 1
  }

  if (!settings.enabled) return { ...out, enabled: 'false' }

  // Opłaty miesięczne: wariant + numery od MiSK. Klucz z miesiącem = raz w miesiącu.
  const month = monthKey()
  const { data: plans } = await d.from('comm_plans').select('code, monthly_fee, number_fee, active')
  const planMap = new Map((plans ?? []).map(p => [String(p.code), p]))
  const { data: wallets } = await allRows(
    d.from('comm_wallets').select('company_id, plan_code').not('plan_code', 'is', null),
    { key: 'company_id' },
  )
  for (const w of wallets ?? []) {
    if (Date.now() > deadline) break
    const p = planMap.get(String(w.plan_code))
    const fee = Number(p?.monthly_fee ?? 0)
    if (!p?.active || fee <= 0) continue
    const r = await walletApply({
      companyId: String(w.company_id),
      amount: -fee,
      kind: 'plan_fee',
      key: `plan:${w.company_id}:${month}`,
      allowNegative: true,
      meta: { plan: w.plan_code, month },
    })
    if (r.ok && !r.duplicate) out.fees = Number(out.fees) + 1
  }
  const { data: nums } = await d
    .from('customer_comm_channels')
    .select('id, company_id, number_price, sender_number')
    .eq('mode', 'misk')
    .eq('status', 'active')
  const plusFee = Number(planMap.get('business_plus')?.number_fee ?? 0)
  for (const n of nums ?? []) {
    if (Date.now() > deadline) break
    const fee = n.number_price != null ? Number(n.number_price) : plusFee
    if (fee <= 0) continue
    const r = await walletApply({
      companyId: String(n.company_id),
      amount: -fee,
      kind: 'number_fee',
      key: `num:${n.id}:${month}`,
      allowNegative: true,
      meta: { number: n.sender_number, month },
    })
    if (r.ok && !r.duplicate) out.fees = Number(out.fees) + 1
  }
  return out
}

// ── Pakiety i doładowania ──────────────────────────────────────────────────────

/** Zakup pakietu z salda (nonce z przeglądarki = drugie kliknięcie nie kupi drugi raz). */
export async function buyPackageFromBalance(
  companyId: string,
  packageId: string,
  nonce: string,
  userId: string,
): Promise<{ ok: boolean; error?: string }> {
  const d = db()
  const { data: p } = await d.from('comm_packages').select('*').eq('id', packageId).eq('active', true).maybeSingle()
  if (!p) return { ok: false, error: CB_T.err.noPackage }
  const key = `buy:${companyId}:${nonce}`
  const r = await walletApply({
    companyId,
    amount: -Number(p.price),
    kind: 'package_buy',
    key,
    packageId: p.id,
    meta: { name: p.name, quantity: p.quantity },
    createdBy: userId,
  })
  if (!r.ok) return { ok: false, error: r.reason === 'balance' ? CB_T.err.balance : r.reason || CB_T.err.generic }
  if (r.duplicate) return { ok: true }
  const { error } = await d.from('comm_company_packages').insert({
    company_id: companyId,
    package_id: p.id,
    name: p.name,
    channel: p.channel,
    category: p.category,
    quantity: p.quantity,
    price: p.price,
    currency: p.currency,
    expires_at: new Date(Date.now() + Number(p.validity_days) * 24 * 3600_000).toISOString(),
    source: 'balance',
    created_by: userId,
  })
  if (error) {
    await walletApply({
      companyId,
      amount: Number(p.price),
      kind: 'adjustment',
      key: `${key}:undo`,
      note: 'Zwrot – pakiet nie został zapisany',
    })
    return { ok: false, error: safeErrorText(error.message) }
  }
  return { ok: true }
}

export async function requestTopup(
  companyId: string,
  o: { kind: 'topup' | 'package'; amount?: number; packageId?: string },
  user: { id: string; name?: string | null },
) {
  const d = db()
  const { count } = await d
    .from('comm_topup_requests')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('status', 'pending')
  if ((count ?? 0) >= 3) return { ok: false, error: CB_T.err.tooManyRequests }
  let amount = round2(Number(o.amount ?? 0))
  let packageId: string | null = null
  if (o.kind === 'package') {
    const { data: p } = await d
      .from('comm_packages')
      .select('id, price')
      .eq('id', String(o.packageId ?? ''))
      .eq('active', true)
      .maybeSingle()
    if (!p) return { ok: false, error: CB_T.err.noPackage }
    amount = Number(p.price)
    packageId = p.id
  }
  if (!(amount > 0) || amount > 100000) return { ok: false, error: CB_T.err.amount }
  const { error } = await d.from('comm_topup_requests').insert({
    company_id: companyId,
    kind: o.kind,
    package_id: packageId,
    amount,
    currency: CURRENCY,
    requested_by: user.id,
    requested_by_name: user.name ?? null,
  })
  return error ? { ok: false, error: safeErrorText(error.message) } : { ok: true }
}

/**
 * Superadmin potwierdza wpłatę: saldo albo pakiet. Warunkowa zmiana statusu = potwierdzenie działa raz.
 * Gdy saldo albo pakiet się nie zapisze, prośba wraca do „pending” i można ją potwierdzić ponownie (SEC-32);
 * powtórka niczego nie zdubluje: saldo ma klucz `req:<id>`, a pakiet dostaje id prośby jako własne id.
 */
export async function confirmTopup(
  requestId: string,
  adminId: string,
  decision: 'paid' | 'cancelled',
): Promise<{ ok: boolean; error?: string }> {
  const d = db()
  const { data: rows, error: claimError } = await d
    .from('comm_topup_requests')
    .update({ status: decision, decided_by: adminId, decided_at: new Date().toISOString() })
    .eq('id', requestId)
    .eq('status', 'pending')
    .select('*')
  if (claimError) return { ok: false, error: safeErrorText(claimError.message) }
  const r = rows?.[0]
  if (!r) return { ok: false, error: 'Prośba była już rozpatrzona' }
  if (decision === 'cancelled') return { ok: true }
  const reopen = async (error: string) => {
    const { error: e } = await d
      .from('comm_topup_requests')
      .update({ status: 'pending', decided_by: null, decided_at: null })
      .eq('id', r.id)
      .eq('status', 'paid')
    if (e) console.error('[comm-billing] prośba opłacona bez zapisu salda:', r.id, e.message)
    return { ok: false, error }
  }
  if (r.kind === 'topup') {
    const a = await walletApply({
      companyId: r.company_id,
      amount: Number(r.amount),
      kind: 'topup',
      key: `req:${r.id}`,
      createdBy: adminId,
      meta: { request: r.id },
    })
    return a.ok ? { ok: true } : reopen(a.reason || CB_T.err.generic)
  }
  const { data: p, error: pError } = await d.from('comm_packages').select('*').eq('id', r.package_id).maybeSingle()
  if (pError) return reopen(safeErrorText(pError.message))
  if (!p) return reopen('Pakiet nie istnieje')
  const { error } = await d.from('comm_company_packages').insert({
    id: r.id,
    company_id: r.company_id,
    package_id: p.id,
    name: p.name,
    channel: p.channel,
    category: p.category,
    quantity: p.quantity,
    price: r.amount,
    currency: r.currency,
    expires_at: new Date(Date.now() + Number(p.validity_days) * 24 * 3600_000).toISOString(),
    source: 'payment',
    created_by: adminId,
  })
  // 23505 = pakiet z tej prośby już jest (poprzednia próba zapisała go, a odpowiedź nie dotarła)
  if (error && error.code !== '23505') return reopen(safeErrorText(error.message))
  await walletApply({
    companyId: r.company_id,
    amount: 0,
    kind: 'package_buy',
    key: `req:${r.id}`,
    packageId: p.id,
    createdBy: adminId,
    meta: { request: r.id, paid: Number(r.amount), name: p.name },
  })
  return { ok: true }
}

// ── Widoki ─────────────────────────────────────────────────────────────────────

const monthRange = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return { from: new Date(Date.UTC(y, m - 1, 1)).toISOString(), to: new Date(Date.UTC(y, m, 1)).toISOString() }
}

/** Panel przedsiębiorcy: saldo, pakiety, zużycie w miesiącu, historia doładowań. */
export async function companyBillingView(companyId: string, month: string = monthKey()) {
  const d = db()
  const { from, to } = monthRange(month)
  const [settings, wallet, pk, avail, msgs, ledger, reqs, plans] = await Promise.all([
    getBillingSettings(),
    getWallet(companyId),
    d
      .from('comm_company_packages')
      .select('*')
      .eq('company_id', companyId)
      .order('purchased_at', { ascending: false })
      .limit(50),
    d.from('comm_packages').select('*').eq('active', true).order('sort'),
    allRows(
      d
        .from('customer_messages')
        .select('channel, mode, bill_status, bill_price, bill_units')
        .eq('company_id', companyId)
        .eq('direction', 'out')
        .gte('created_at', from)
        .lt('created_at', to),
    ),
    d
      .from('comm_ledger')
      .select('id, kind, amount, balance_after, note, meta, created_at')
      .eq('company_id', companyId)
      .in('kind', ['topup', 'package_buy', 'plan_fee', 'number_fee', 'adjustment'])
      .order('created_at', { ascending: false })
      .limit(100),
    d
      .from('comm_topup_requests')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(20),
    d.from('comm_plans').select('*').order('sort'),
  ])
  const usage = {
    whatsapp: { sent: 0, manual: 0, package: 0, cost: 0 },
    sms: { sent: 0, manual: 0, package: 0, cost: 0 },
  }
  for (const m of msgs.data ?? []) {
    const u = usage[m.channel as 'whatsapp' | 'sms']
    if (!u) continue
    if (m.mode === 'manual') u.manual++
    else if (m.bill_status !== 'released') {
      u.sent += m.channel === 'sms' ? Number(m.bill_units ?? 1) || 1 : 1
      if (m.bill_status === 'package' || (m.bill_status === 'charged' && Number(m.bill_price ?? 0) === 0)) u.package++
      u.cost = round2(u.cost + Number(m.bill_price ?? 0))
    }
  }
  const active = (pk.data ?? []).filter(p => p.status === 'active')
  return {
    enabled: settings.enabled,
    currency: CURRENCY,
    wallet,
    plans: plans.data ?? [],
    packages: pk.data ?? [],
    packageUsage: {
      quantity: active.reduce((s, p) => s + Number(p.quantity), 0),
      used: active.reduce((s, p) => s + Number(p.used), 0),
    },
    available: avail.data ?? [],
    usage,
    history: ledger.data ?? [],
    requests: reqs.data ?? [],
    month,
    low: wallet.low_balance_threshold > 0 && wallet.balance <= wallet.low_balance_threshold,
  }
}

/** Superadmin: statystyki przychodów, kosztów i marży wg firmy w miesiącu. */
export async function billingStats(month: string = monthKey()) {
  const d = db()
  const { from, to } = monthRange(month)
  const settings = await getBillingSettings()
  const stats = new Map<string, StatRow>()
  const { data: msgs } = await allRows(
    d
      .from('customer_messages')
      .select('company_id, bill_plan, bill_status, bill_price, provider_cost, provider_cost_currency')
      .in('bill_status', ['charged', 'held', 'package', 'free'])
      .gte('sent_at', from)
      .lt('sent_at', to),
  )
  for (const m of msgs ?? []) {
    let cost = 0
    let missing = 0
    if (m.bill_plan === 'business_plus' && m.provider_cost != null) {
      const c = costLocal(Number(m.provider_cost), String(m.provider_cost_currency ?? 'USD'), settings.fx)
      if (c == null) missing = 1
      else cost = c
    }
    addStat(stats, String(m.company_id), {
      messages: 1,
      revenue: Number(m.bill_price ?? 0),
      cost,
      costMissing: missing,
    })
  }
  const { data: pk } = await d
    .from('comm_company_packages')
    .select('company_id, price, source')
    .neq('source', 'admin')
    .gte('purchased_at', from)
    .lt('purchased_at', to)
  for (const p of pk ?? []) addStat(stats, String(p.company_id), { packages: Number(p.price ?? 0) })
  const { data: fees } = await d
    .from('comm_ledger')
    .select('company_id, amount')
    .in('kind', ['plan_fee', 'number_fee'])
    .gte('created_at', from)
    .lt('created_at', to)
  for (const f of fees ?? []) addStat(stats, String(f.company_id), { revenue: -Number(f.amount ?? 0) })
  const { data: nums } = await d
    .from('customer_comm_channels')
    .select('company_id, number_cost, number_cost_currency')
    .eq('mode', 'misk')
    .eq('status', 'active')
  for (const n of nums ?? []) {
    if (n.number_cost == null) continue
    const c = costLocal(Number(n.number_cost), String(n.number_cost_currency ?? 'USD'), settings.fx)
    addStat(stats, String(n.company_id), c == null ? { costMissing: 1 } : { cost: c })
  }
  const ids = [...stats.keys()]
  const { data: cos } = ids.length ? await d.from('companies').select('id, name').in('id', ids) : { data: [] }
  const names = new Map((cos ?? []).map(c => [String(c.id), String(c.name ?? '')]))
  const rows = [...stats.values()]
    .map(r => ({ ...r, company_name: names.get(r.company_id) ?? r.company_id }))
    .sort((a, b) => b.revenue + b.packages - (a.revenue + a.packages))
  const total = rows.reduce(
    (t, r) => ({
      messages: t.messages + r.messages,
      revenue: round2(t.revenue + r.revenue),
      packages: round2(t.packages + r.packages),
      cost: round2(t.cost + r.cost),
      margin: round2(t.margin + r.margin),
    }),
    { messages: 0, revenue: 0, packages: 0, cost: 0, margin: 0 },
  )
  return { month, rows, total }
}

export { isMissing as isBillingTableMissing }
