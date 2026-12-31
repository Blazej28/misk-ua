import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { unpinTx } from '@/lib/financing/store'
import { unlinkPayment } from '@/lib/tax/payments'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { txHiddenFromAccountant } from '@/lib/bank/accountant-visibility'
import { parseRef } from '@/lib/invoicing/payments'
import { applyMatch, applyRefund, NeedsConfirmError, undoMatch, type BankTx } from '@/lib/bank/matching'
import { applyPurchaseMatch, loadPurchase } from '@/lib/bank/purchase'
import { parseSplitPayment, purchaseMatchWarnings } from '@/lib/bank/purchase-rank'
import { syncCompanyAccounts } from '@/lib/bank/own-accounts'
import { markTopUp, prepaidAccount, TxTakenError, unmarkTopUp } from '@/lib/bank/prepaid'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MIXED = 'Fakturę zakupową i zwrot dla klienta rozlicz osobno'

async function load(id: string) {
  const { data } = await createServiceRoleClient()
    .from('bank_transactions')
    .select(
      'id, company_id, bank_account_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount',
    )
    .eq('id', id)
    .maybeSingle()
  if (!data) return null
  return { ...data, amount: Number(data.amount), matched_amount: Number(data.matched_amount) } as BankTx
}

/** Konto przedpłatowe, którego zasileniem jest operacja (null także bez migracji 161). */
async function prepaidOf(id: string): Promise<string | null> {
  const { data, error } = await createServiceRoleClient()
    .from('bank_transactions')
    .select('prepaid_account_id')
    .eq('id', id)
    .maybeSingle()
  return error ? null : ((data?.prepaid_account_id as string | null) ?? null)
}

/**
 * POST /api/invoicing/bank/transactions/[id]
 *   { action: 'match', parts: [{ source, id, amount }] } — rozlicz wpłatę na faktury sprzedaży (source 'app' | 'ksef')
 *     albo wydatek na faktury zakupowe z KSeF (source 'purchase'); wydatek z fakturą sprzedaży to zwrot dla klienta.
 *     Nadpłata i zwrot ponad nadpłatę: 409 needs_confirm, zapis dopiero z confirm: true
 *   { action: 'ignore' | 'restore' } — pomiń operację / przywróć do rozliczenia
 *   { action: 'transfer', counter_account_id? } — to przelew między rachunkami firmy (nie przychód ani koszt)
 *   { action: 'not_transfer' } — to nie jest przelew własny (automat nie oznaczy go ponownie)
 *   { action: 'auto_transfer' } — przywróć rozpoznawanie automatyczne
 *   { action: 'prepaid', account_id } — wydatek to zasilenie konta przedpłatowego u dostawcy (faktury zejdą z salda)
 *   { action: 'not_prepaid' } — to nie zasilenie: cofa rozliczenia faktur z tej przedpłaty
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const tx = await load((await params).id)
  if (!tx) return apiError(404, 'operation_not_found')
  const g = await guardCompany(tx.company_id, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  if (
    await txHiddenFromAccountant(tx.company_id, g.access, (tx as { bank_account_id?: string | null }).bank_account_id)
  )
    return apiError(404, 'operation_not_found')
  const body = (await request.json().catch(() => ({}))) as {
    action?: string
    confirm?: boolean
    parts?: { source: string; id: string; amount: number }[]
  }
  const supabase = createServiceRoleClient()
  if (body.action === 'ignore' || body.action === 'restore') {
    if (body.action === 'ignore' && tx.matched_amount > 0)
      return NextResponse.json({ error: 'Najpierw cofnij dopasowanie' }, { status: 400 })
    const { error } = await supabase
      .from('bank_transactions')
      .update({ status: body.action === 'ignore' ? 'ignored' : 'new' })
      .eq('id', tx.id)
    if (error) return dbError(error.message)
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'transfer' || body.action === 'not_transfer' || body.action === 'auto_transfer') {
    if (body.action === 'transfer' && tx.matched_amount > 0)
      return NextResponse.json({ error: 'Najpierw cofnij dopasowanie do faktury' }, { status: 400 })
    let counter: string | null = null
    const wanted = (body as { counter_account_id?: unknown }).counter_account_id
    if (body.action === 'transfer' && typeof wanted === 'string' && wanted) {
      const { data: acc } = await supabase
        .from('company_bank_accounts')
        .select('id')
        .eq('id', wanted)
        .eq('company_id', tx.company_id)
        .maybeSingle()
      if (!acc) return NextResponse.json({ error: 'Rachunek nie należy do tej firmy' }, { status: 400 })
      counter = acc.id
    }
    const upd =
      body.action === 'auto_transfer'
        ? { transfer_manual: false, transfer_kind: null, counter_account_id: null, paired_tx_id: null }
        : body.action === 'transfer'
          ? { transfer_manual: true, transfer_kind: 'own', counter_account_id: counter, paired_tx_id: null }
          : { transfer_manual: true, transfer_kind: 'none', counter_account_id: null, paired_tx_id: null }
    // Druga strona dotychczasowej pary wraca do rozpoznania automatycznego
    await supabase
      .from('bank_transactions')
      .update({ paired_tx_id: null })
      .eq('paired_tx_id', tx.id)
      .eq('company_id', tx.company_id)
    const { error } = await supabase.from('bank_transactions').update(upd).eq('id', tx.id)
    if (error) return dbError(error.message)
    await syncCompanyAccounts(tx.company_id).catch(() => null)
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'prepaid') {
    const accountId = (body as { account_id?: unknown }).account_id
    const account = typeof accountId === 'string' && accountId ? await prepaidAccount(tx.company_id, accountId) : null
    if (!account) return NextResponse.json({ error: 'Передоплату у постачальника не знайдено' }, { status: 404 })
    try {
      const r = await markTopUp(tx, account, g.user.id, account.auto_settle)
      return NextResponse.json({ ok: true, ...r })
    } catch (e) {
      return NextResponse.json({ error: safeErrorText(e) }, { status: 400 })
    }
  }
  if (body.action === 'not_prepaid') {
    const pre = await prepaidOf(tx.id)
    if (!pre) return NextResponse.json({ error: 'Ця операція не є поповненням передоплати' }, { status: 400 })
    try {
      await unmarkTopUp({ ...tx, prepaid_account_id: pre })
    } catch (e) {
      if (e instanceof TxTakenError) return NextResponse.json({ error: e.message }, { status: 409 })
      return dbError((e as Error).message)
    }
    return NextResponse.json({ ok: true })
  }
  if (tx.status !== 'new' || tx.matched_amount > 0.005) {
    // Zasilenie konta przedpłatowego nie trafia na zwykłą fakturę
    if (body.action === 'match' && (await prepaidOf(tx.id)))
      return NextResponse.json(
        { error: 'Це поповнення передоплати. Рахунки цього постачальника списуються з балансу автоматично.' },
        { status: 400 },
      )
  }
  if (body.action !== 'match') return apiError(400, 'unknown_action')
  const list = Array.isArray(body.parts) ? body.parts : []
  if (tx.amount < 0) {
    const purchases = list.filter(p => p?.source === 'purchase').length
    if (purchases === list.length) return matchPurchase(tx, list, g.user.id, body.confirm === true)
    if (purchases) return NextResponse.json({ error: MIXED }, { status: 400 })
  }
  if (tx.amount === 0) return NextResponse.json({ error: 'Operacja ma zerową kwotę' }, { status: 400 })
  const parts = []
  for (const p of list) {
    const ref = parseRef(p.source, p.id)
    const amount = Math.round(Number(p.amount) * 100) / 100
    if (!ref || !(amount > 0)) return NextResponse.json({ error: 'Nieprawidłowa pozycja dopasowania' }, { status: 400 })
    // Faktura musi należeć do tej samej firmy
    const { data: inv } = await supabase
      .from(ref.source === 'app' ? 'sales_invoices' : 'ksef_imported_invoices')
      .select('id')
      .eq('id', ref.id)
      .eq('company_id', tx.company_id)
      .maybeSingle()
    if (!inv) return NextResponse.json({ error: 'Faktura nie należy do tej firmy' }, { status: 400 })
    parts.push({ ...ref, amount })
  }
  if (!parts.length) return NextResponse.json({ error: 'Wybierz fakturę' }, { status: 400 })
  try {
    const matched = await (tx.amount < 0 ? applyRefund : applyMatch)(tx, parts, g.user.id, body.confirm === true)
    return NextResponse.json({ ok: true, matched_amount: matched })
  } catch (e) {
    if (e instanceof NeedsConfirmError)
      return NextResponse.json({ error: e.message, warnings: [e.message], needs_confirm: true }, { status: 409 })
    return NextResponse.json({ error: safeErrorText(e) }, { status: 400 })
  }
}

/** DELETE /api/invoicing/bank/transactions/[id] — cofnij dopasowanie (usuwa wpłaty z tej operacji). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const tx = await load((await params).id)
  if (!tx) return apiError(404, 'operation_not_found')
  const g = await guardCompany(tx.company_id, 'bank', undefined, undefined, true)
  if (g.error) return g.error
  if (
    await txHiddenFromAccountant(tx.company_id, g.access, (tx as { bank_account_id?: string | null }).bank_account_id)
  )
    return apiError(404, 'operation_not_found')
  try {
    // Przelew do US/ZUS przypisany do zobowiązania od księgowej
    const un = await unlinkPayment(tx.company_id, tx.id)
    if (un.ok) return NextResponse.json({ ok: true })
    // Operacja przypięta do pożyczki / użyczenia (Rachunki firmy → Pożyczki i użyczenia)
    const { data: fin } = await createServiceRoleClient()
      .from('bank_transactions')
      .select('financing_id')
      .eq('id', tx.id)
      .maybeSingle()
    if (fin?.financing_id) {
      await unpinTx(createServiceRoleClient(), tx.company_id, tx.id)
      return NextResponse.json({ ok: true })
    }
    const pre = tx.amount < 0 ? await prepaidOf(tx.id) : null
    if (pre) await unmarkTopUp({ ...tx, prepaid_account_id: pre })
    else await undoMatch(tx)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** Wydatek → faktury zakupowe (tylko faktury zakupowe tej samej firmy). */
async function matchPurchase(
  tx: BankTx,
  raw: { source: string; id: string; amount: number }[],
  userId: string,
  confirmed: boolean,
) {
  const mpp = parseSplitPayment(tx.title)
  const parts = []
  const warnings: string[] = []
  for (const p of raw) {
    const amount = Math.round(Number(p.amount) * 100) / 100
    if (p.source !== 'purchase' || typeof p.id !== 'string' || !p.id || !(amount > 0)) {
      return NextResponse.json({ error: 'Nieprawidłowa pozycja dopasowania' }, { status: 400 })
    }
    const inv = await loadPurchase(tx.company_id, p.id)
    if (!inv) return NextResponse.json({ error: 'Faktura zakupowa nie należy do tej firmy' }, { status: 400 })
    warnings.push(...purchaseMatchWarnings(tx, inv))
    if ((inv.currency || 'UAH') !== (tx.currency || 'UAH')) {
      // Faktura w walucie obcej zapłacona z rachunku w UAH (np. kartą): cała operacja rozlicza całą fakturę
      if ((tx.currency || 'UAH') !== 'UAH' || raw.length !== 1)
        return NextResponse.json({ error: 'Валюта рахунку відрізняється від валюти операції' }, { status: 400 })
      const remaining = Math.round(Math.max(0, inv.gross - inv.paid_amount) * 100) / 100
      const free = Math.round((Math.abs(tx.amount) - tx.matched_amount) * 100) / 100
      if (!(remaining > 0) || !(free > 0)) return NextResponse.json({ error: 'Немає що зіставляти' }, { status: 400 })
      parts.push({ id: inv.id, amount: remaining, tx_amount: free, split_payment: false, vat_amount: null })
      continue
    }
    const split = !!mpp || (inv.vat > 0 && Math.abs(amount - (inv.gross - inv.vat)) < 0.01)
    parts.push({ id: inv.id, amount, split_payment: split, vat_amount: split ? (mpp?.vat ?? inv.vat) : null })
  }
  if (!parts.length) return NextResponse.json({ error: 'Wybierz fakturę' }, { status: 400 })
  // Wątpliwe powiązanie (inna faktura w tytule, zapłata długo przed wystawieniem) wymaga świadomego potwierdzenia
  if (warnings.length && !confirmed) {
    return NextResponse.json({ error: warnings.join(' '), warnings, needs_confirm: true }, { status: 409 })
  }
  try {
    const matched = await applyPurchaseMatch(tx, parts, userId)
    return NextResponse.json({ ok: true, matched_amount: matched })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 400 })
  }
}
