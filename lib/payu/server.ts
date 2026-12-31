/**
 * PayU – wpłaty klientów firmy: zapis operacji z raportu PayU, dopasowanie wpłat do faktur sprzedaży,
 * połączenie zbiorczej wypłaty PayU z operacją na wyciągu bankowym.
 * To NIE jest płatność za abonament MiSK – tu chodzi o pieniądze, które klienci firmy płacą jej przez PayU.
 */

import { randomBytes } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { autoPick, openInvoices, rankCandidates, round2 } from '@/lib/bank/matching'
import { loadTarget, recalcPayments, targetDue, type InvoiceRef, type InvoiceSource } from '@/lib/invoicing/payments'
import { matchText, parsePayuReport, type PayuOpInput } from './report-parse'
import { basicAuth, isPayuUrl, parseReportNotify, reportRows } from './notify'
import { sealSecret, unsealSecret } from './secret'
import { allRows } from '@/lib/supabase/fetch-all'

export const PAYU_NO_TABLE =
  'PayU nie jest jeszcze uruchomione w bazie. Uruchom w Supabase skrypt scripts/203-payu-wplaty-klientow.sql.'

export interface PayuTx {
  id: string
  company_id: string
  kind: 'payment' | 'refund' | 'payout' | 'commission' | 'other'
  op_type: string | null
  op_date: string
  op_time: string | null
  amount: number
  currency: string
  commission: number | null
  trans_id: string | null
  order_id: string | null
  payu_order_id: string | null
  session_id: string | null
  description: string | null
  description2: string | null
  payment_type: string | null
  buyer_name: string | null
  buyer_email: string | null
  buyer_phone: string | null
  payout_id: string | null
  status: 'new' | 'matched' | 'ignored'
  invoice_source: InvoiceSource | null
  invoice_id: string | null
  invoice_number: string | null
  payment_id: string | null
  bank_transaction_id: string | null
}

const COLS =
  'id, company_id, kind, op_type, op_date, op_time, amount, currency, commission, trans_id, order_id, payu_order_id, session_id, description, description2, payment_type, buyer_name, buyer_email, buyer_phone, payout_id, status, invoice_source, invoice_id, invoice_number, payment_id, bank_transaction_id'

const num = (r: Record<string, unknown>): PayuTx => ({
  ...(r as unknown as PayuTx),
  amount: Number(r.amount),
  commission: r.commission == null ? null : Number(r.commission),
})

/** Wpłata z PayU jako „operacja” do istniejącego dopasowania wyciągów (numer faktury w opisie, kwota, płacący). */
function asBankLike(t: PayuTx) {
  return {
    amount: t.amount,
    currency: t.currency,
    title: matchText({
      orderId: t.order_id,
      description: t.description,
      description2: t.description2,
      sessionId: t.session_id,
    }),
    counterparty_name: t.buyer_name,
    matched_amount: 0,
  }
}

// Ustawienia (POS, klucz, adres powiadomień)

export async function getSettings(companyId: string) {
  const { data, error } = await createServiceRoleClient()
    .from('payu_settings')
    .select('pos_id, md5_key_enc, notify_token, last_report_at, last_error, updated_at')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) throw error
  return data
    ? {
        pos_id: data.pos_id as string | null,
        has_key: !!data.md5_key_enc,
        notify_token: data.notify_token as string,
        last_report_at: data.last_report_at as string | null,
        last_error: data.last_error as string | null,
      }
    : null
}

/** Zapis POS ID i drugiego klucza MD5 (klucz szyfrowany; pusty = bez zmiany). Token adresu powiadomień tworzy się raz. */
export async function saveSettings(
  companyId: string,
  posId: string | null,
  md5Key: string | null,
  userId: string,
  removeKey = false,
) {
  const supabase = createServiceRoleClient()
  const current = await getSettings(companyId)
  const row: Record<string, unknown> = {
    company_id: companyId,
    pos_id: posId,
    notify_token: current?.notify_token ?? randomBytes(24).toString('base64url'),
    updated_by: userId,
    updated_at: new Date().toISOString(),
  }
  if (md5Key) row.md5_key_enc = sealSecret(md5Key)
  else if (removeKey) row.md5_key_enc = null
  const { error } = await supabase.from('payu_settings').upsert(row, { onConflict: 'company_id' })
  if (error) throw error
  return getSettings(companyId)
}

// Import raportu

export async function importOps(
  companyId: string,
  ops: PayuOpInput[],
  meta: { source: 'upload' | 'api'; fileName: string | null; payuReportId?: string | null; userId: string | null },
) {
  const supabase = createServiceRoleClient()
  const { data: rep, error: repErr } = await supabase
    .from('payu_reports')
    .insert({
      company_id: companyId,
      source: meta.source,
      file_name: meta.fileName,
      // Numer raportu PayU (znacznik „raport już pobrany”) zapisujemy dopiero po udanym zapisie operacji: awaria bazy
      // w połowie importu nie może sprawić, że ponowione powiadomienie PayU zostanie pominięte (test)
      payu_report_id: null,
      rows_total: ops.length,
      created_by: meta.userId,
    })
    .select('id')
    .single()
  if (repErr) throw repErr
  let inserted = 0
  for (let i = 0; i < ops.length; i += 500) {
    const chunk = ops.slice(i, i + 500).map(o => ({
      company_id: companyId,
      report_id: rep.id,
      dedupe_key: o.dedupeKey,
      kind: o.kind,
      op_type: o.opType,
      op_date: o.date,
      op_time: o.time,
      amount: o.amount,
      currency: o.currency,
      commission: o.commission,
      commission_currency: o.commissionCurrency,
      trans_id: o.transId,
      order_id: o.orderId,
      payu_order_id: o.payuOrderId,
      session_id: o.sessionId,
      description: o.description,
      description2: o.description2,
      payment_type: o.paymentType,
      buyer_name: o.buyerName,
      buyer_email: o.buyerEmail,
      buyer_phone: o.buyerPhone,
      buyer_address: o.buyerAddress,
      payout_id: o.payoutId,
      pos_id: o.posId,
    }))
    const { data, error } = await supabase
      .from('payu_transactions')
      .upsert(chunk, { onConflict: 'company_id,dedupe_key', ignoreDuplicates: true })
      .select('id')
    if (error) throw error
    inserted += data?.length ?? 0
  }
  const matched = await autoMatchPayments(companyId, meta.userId)
  const payouts = await linkPayuPayouts(companyId)
  const { error: doneErr } = await supabase
    .from('payu_reports')
    .update({ rows_new: inserted, matched_count: matched, payu_report_id: meta.payuReportId ?? null })
    .eq('id', rep.id)
  // Bez znacznika następne powiadomienie pobierze raport jeszcze raz – operacje się nie zdublują (dedupe_key)
  if (doneErr) console.error('[payu] zapis raportu:', doneErr.message)
  return {
    reportId: rep.id as string,
    inFile: ops.length,
    inserted,
    duplicates: ops.length - inserted,
    matched,
    payoutsLinked: payouts.size,
  }
}

/** Wpłaty bez faktury: pewne trafienia (numer faktury w opisie + kwota, albo kwota + płacący bez konkurencji) zapisuje od razu. */
export async function autoMatchPayments(companyId: string, userId: string | null): Promise<number> {
  const supabase = createServiceRoleClient()
  const { data } = await allRows(
    supabase
      .from('payu_transactions')
      .select(COLS)
      .eq('company_id', companyId)
      .eq('kind', 'payment')
      .eq('status', 'new')
      .gt('amount', 0)
      .order('op_date'),
  )
  const txs = (data ?? []).map(num)
  if (!txs.length) return 0
  let invoices = await openInvoices(companyId)
  let matched = 0
  for (const t of txs) {
    if (!invoices.length) break
    const pick = autoPick(asBankLike(t), invoices)
    if (!pick || pick.length !== 1) continue
    try {
      await applyPayment(t, pick[0], userId)
      matched++
      invoices = invoices
        .map(inv =>
          inv.source === pick[0].source && inv.id === pick[0].id
            ? { ...inv, paid_amount: round2(inv.paid_amount + pick[0].amount) }
            : inv,
        )
        .filter(inv => inv.paid_amount < targetDue(inv) - 0.005)
    } catch (e) {
      // np. faktura zmieniona w międzyczasie – zostaje do ręcznego dopasowania
      console.error('[payu] automatyczne przypisanie wpłaty:', (e as Error).message)
    }
  }
  return matched
}

async function applyPayment(
  t: PayuTx,
  part: { source: InvoiceSource; id: string; amount: number },
  userId: string | null,
) {
  // Faktura musi należeć do tej samej firmy co wpłata PayU (id faktury przychodzi z przeglądarki).
  const target = await loadTarget({ source: part.source, id: part.id })
  if (!target || target.company_id !== t.company_id) throw new Error('Nie ma takiej faktury w tej firmie')
  const supabase = createServiceRoleClient()
  const card = /kart|card|visa|master|apple|google/i.test(t.payment_type ?? '')
  const note = ['PayU', t.buyer_name, t.buyer_email, t.description, t.order_id ? `zam. ${t.order_id}` : null]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 500)
  const inv = await invoiceNumber(part)
  // Zajęcie operacji, wpłata, powiązanie i status faktury w jednej transakcji bazy (migracja 524): przerwanie w połowie
  // niczego nie zapisuje, a drugie równoległe przypisanie dostaje odmowę.
  const { error } = await supabase.rpc('misk_payu_match', {
    p_tx: t.id,
    p_company: t.company_id,
    p_source: part.source,
    p_invoice: part.id,
    p_number: inv,
    p_amount: round2(part.amount),
    p_method: card ? 'card' : 'transfer',
    p_note: note,
    p_user: userId,
  })
  if (error) throw new Error(error.message)
}

async function invoiceNumber(ref: InvoiceRef): Promise<string | null> {
  const supabase = createServiceRoleClient()
  const table =
    ref.source === 'app' ? 'sales_invoices' : ref.source === 'ksef' ? 'ksef_imported_invoices' : 'archived_invoices'
  const col = ref.source === 'ksef' ? 'invoice_number' : 'number'
  const { data } = await supabase.from(table).select(col).eq('id', ref.id).maybeSingle()
  return ((data as Record<string, unknown> | null)?.[col] as string | null) ?? null
}

// Ręczne dopasowanie

export async function getTx(companyId: string, id: string): Promise<PayuTx | null> {
  const { data } = await createServiceRoleClient()
    .from('payu_transactions')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data ? num(data) : null
}

export async function candidatesFor(t: PayuTx) {
  if (t.kind !== 'payment' || t.amount <= 0) return []
  return rankCandidates(asBankLike(t), await openInvoices(t.company_id))
}

export async function matchManually(t: PayuTx, ref: InvoiceRef, userId: string) {
  if (t.kind !== 'payment' || t.amount <= 0) throw new Error('Do faktury można przypisać tylko wpłatę')
  if (t.status === 'matched') throw new Error('Ta wpłata jest już przypisana do faktury')
  const cands = rankCandidates(asBankLike(t), await openInvoices(t.company_id))
  const hit = cands.find(c => c.source === ref.source && c.id === ref.id)
  // Faktura spoza pierwszych propozycji: cała kwota wpłaty (recalcPayments policzy nadpłatę)
  await applyPayment(t, { source: ref.source, id: ref.id, amount: hit ? hit.amount : t.amount }, userId)
}

export async function unmatch(t: PayuTx) {
  const supabase = createServiceRoleClient()
  // Wpłata musi zniknąć, zanim operacja wróci do „nowych” – inaczej ponowne przypisanie zapisze ją drugi raz
  if (t.payment_id) {
    const { error } = await supabase.from('sales_invoice_payments').delete().eq('id', t.payment_id).eq('source', 'payu')
    if (error) throw new Error(error.message)
  }
  const { error: txErr } = await supabase
    .from('payu_transactions')
    .update({
      status: 'new',
      invoice_source: null,
      invoice_id: null,
      invoice_number: null,
      payment_id: null,
      matched_by: null,
      matched_at: null,
    })
    .eq('id', t.id)
  if (txErr) throw new Error(txErr.message)
  if (t.invoice_source && t.invoice_id) await recalcPayments({ source: t.invoice_source, id: t.invoice_id })
}

export async function setIgnored(t: PayuTx, ignored: boolean) {
  if (t.status === 'matched') throw new Error('Najpierw odepnij fakturę')
  await createServiceRoleClient()
    .from('payu_transactions')
    .update({ status: ignored ? 'ignored' : 'new' })
    .eq('id', t.id)
}

// Wypłaty PayU na wyciągu

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

/**
 * Łączy wypłaty z raportu PayU z wpływami na wyciągu (kwota równa, data do 7 dni później, „PayU” w nadawcy albo tytule).
 * Operację z wyciągu oznacza jako rozliczoną (wpłaty klientów są rozpisane na faktury z raportu PayU).
 * onlyBankIds – ogranicza do świeżo wgranych operacji (import wyciągu). Zwraca id połączonych operacji z wyciągu.
 */
export async function linkPayuPayouts(companyId: string, onlyBankIds?: string[]): Promise<Set<string>> {
  const linked = new Set<string>()
  if (onlyBankIds && !onlyBankIds.length) return linked
  const supabase = createServiceRoleClient()
  const { data: payouts, error } = await supabase
    .from('payu_transactions')
    .select('id, op_date, amount, currency, payout_id')
    .eq('company_id', companyId)
    .eq('kind', 'payout')
    .is('bank_transaction_id', null)
    .order('op_date')
    .limit(500)
  if (error || !payouts?.length) return linked
  const from = payouts[0].op_date as string
  const to = addDays(payouts[payouts.length - 1].op_date as string, 7)
  let q = supabase
    .from('bank_transactions')
    .select('id, booking_date, amount, currency, counterparty_name, title, status')
    .eq('company_id', companyId)
    .eq('status', 'new')
    .gt('amount', 0)
    .gte('booking_date', from)
    .lte('booking_date', to)
  if (onlyBankIds) q = q.in('id', onlyBankIds.slice(0, 1000))
  const { data: bank } = await allRows(q)
  const pool = (bank ?? []).filter(b => /payu/i.test(`${b.counterparty_name ?? ''} ${b.title ?? ''}`))
  for (const p of payouts) {
    const amount = Math.abs(Number(p.amount))
    const end = addDays(p.op_date as string, 7)
    const hit = pool
      .filter(
        b =>
          !linked.has(b.id) &&
          Math.abs(Number(b.amount) - amount) < 0.01 &&
          (b.currency || 'PLN') === (p.currency || 'PLN') &&
          b.booking_date >= p.op_date &&
          b.booking_date <= end,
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
      .from('payu_transactions')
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
    if (p.payout_id) {
      await supabase
        .from('payu_transactions')
        .update({ bank_transaction_id: hit.id })
        .eq('company_id', companyId)
        .eq('payout_id', p.payout_id)
        .is('bank_transaction_id', null)
    }
  }
  return linked
}

// Lista

export async function listTransactions(companyId: string, from: string, to: string) {
  const supabase = createServiceRoleClient()
  const { data, error } = await allRows(
    supabase
      .from('payu_transactions')
      .select(COLS)
      .eq('company_id', companyId)
      .gte('op_date', from)
      .lte('op_date', to)
      .order('op_date', { ascending: false })
      .order('op_time', { ascending: false }),
  )
  if (error) throw error
  const txs = (data ?? []).map(num)
  const bankIds = [...new Set(txs.map(t => t.bank_transaction_id).filter(Boolean) as string[])]
  const bank = new Map<string, { booking_date: string; amount: number }>()
  for (let i = 0; i < bankIds.length; i += 300) {
    const { data: b } = await supabase
      .from('bank_transactions')
      .select('id, booking_date, amount')
      .in('id', bankIds.slice(i, i + 300))
    for (const r of b ?? []) bank.set(r.id, { booking_date: r.booking_date, amount: Number(r.amount) })
  }
  return txs.map(t => ({ ...t, bank: t.bank_transaction_id ? (bank.get(t.bank_transaction_id) ?? null) : null }))
}

// Automatyczny raport z PayU (Notify url)

/** Obsługa powiadomienia PayU o gotowym raporcie: pobranie pliku i zapis operacji. */
export async function handleReportNotify(token: string, body: string) {
  const supabase = createServiceRoleClient()
  const { data: s } = await supabase
    .from('payu_settings')
    .select('company_id, pos_id, md5_key_enc')
    .eq('notify_token', token)
    .maybeSingle()
  if (!s) return { ok: false as const, status: 404, error: 'Nieznany adres powiadomień' }
  const n = parseReportNotify(body)
  if (!n.reportUrl) return { ok: true as const, ignored: 'brak reportUrl' }
  if (n.status && !/ready/i.test(n.status)) return { ok: true as const, ignored: `status ${n.status}` }
  const fail = async (msg: string) => {
    await supabase
      .from('payu_settings')
      .update({ last_error: msg.slice(0, 500), updated_at: new Date().toISOString() })
      .eq('company_id', s.company_id)
    return { ok: false as const, status: 502, error: msg }
  }
  if (!isPayuUrl(n.reportUrl)) return fail('Adres raportu nie jest adresem PayU – pominięto')
  if (!s.pos_id || !s.md5_key_enc) return fail('Brak POS ID albo drugiego klucza MD5 w ustawieniach PayU w MiSK')
  // Ten sam raport drugi raz (PayU ponawia powiadomienie) – bez ponownego pobierania
  if (n.reportId) {
    const { data: dup } = await supabase
      .from('payu_reports')
      .select('id')
      .eq('company_id', s.company_id)
      .eq('payu_report_id', n.reportId)
      .limit(1)
    if (dup?.length) return { ok: true as const, ignored: 'raport już pobrany' }
  }
  let res: Response
  try {
    res = await fetch(n.reportUrl, {
      method: 'GET',
      headers: { Authorization: basicAuth(s.pos_id, unsealSecret(s.md5_key_enc)) },
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    })
  } catch (e) {
    return fail(`Nie udało się pobrać raportu z PayU: ${(e as Error).message}`)
  }
  if (!res.ok) {
    return fail(
      res.status === 401 || res.status === 403
        ? 'PayU odrzuciło dane dostępu (sprawdź POS ID i drugi klucz MD5)'
        : res.status === 404
          ? 'PayU: ten POS nie należy do sklepu, z którego jest raport'
          : `PayU zwróciło błąd ${res.status}`,
    )
  }
  let parsed
  try {
    parsed = parsePayuReport(reportRows(new Uint8Array(await res.arrayBuffer())))
  } catch (e) {
    return fail((e as Error).message)
  }
  const r = await importOps(s.company_id, parsed.ops, {
    source: 'api',
    fileName: `PayU raport ${n.reportId ?? ''}`.trim(),
    payuReportId: n.reportId,
    userId: null,
  })
  await supabase
    .from('payu_settings')
    .update({ last_report_at: new Date().toISOString(), last_error: null })
    .eq('company_id', s.company_id)
  return { ok: true as const, ...r }
}
