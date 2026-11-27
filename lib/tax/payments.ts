import { createServiceRoleClient } from '@/lib/supabase/server'
import { TAX_TYPE_LABELS, type TaxType } from '@/lib/types'
import { monthLabelLower } from '@/lib/months'
import { MISSING_INFO_TEXT, isFundingTransfer, obligationStatus, pickObligation, taxTxKind, type ObligationLike, type TaxTxLike } from './match'

const round2 = (n: number) => Math.round(n * 100) / 100
const pln = (n: number) => n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const plural = (n: number, one: string, few: string, many: string) =>
  n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many

export const taxLabel = (t: string) => TAX_TYPE_LABELS[t as TaxType] ?? t

type Row = ObligationLike & { company_id: string; due_date: string | null }

/** Przelicza zapłaconą kwotę i status zobowiązań z przypisanych przelewów. */
export async function recomputeObligations(ids: string[]) {
  if (!ids.length) return
  const supabase = createServiceRoleClient()
  const [{ data: obs }, { data: pays }] = await Promise.all([
    supabase.from('tax_obligations').select('id, company_id, month, amount, due_date, sent_at').in('id', ids),
    supabase.from('tax_obligation_payments').select('obligation_id, amount, payment_date').in('obligation_id', ids),
  ])
  for (const o of obs ?? []) {
    const mine = (pays ?? []).filter(p => p.obligation_id === o.id)
    const paid = round2(mine.reduce((s, p) => s + Number(p.amount), 0))
    const last = mine.map(p => p.payment_date).sort().pop() ?? null
    await supabase
      .from('tax_obligations')
      .update({
        paid_amount: paid,
        paid_at: last ? `${last}T12:00:00Z` : null,
        status: obligationStatus(Number(o.amount), paid, o.due_date),
        updated_at: new Date().toISOString(),
      })
      .eq('id', o.id)
  }
  // Okres, w którym wszystkie zobowiązania wysłane przez księgową są zapłacone, jest rozliczony podatkowo
  const periods = new Map<string, { company_id: string; month: string }>()
  for (const o of obs ?? []) if (o.sent_at) periods.set(`${o.company_id}|${o.month}`, { company_id: o.company_id, month: o.month })
  for (const p of periods.values()) {
    const { data: rows } = await supabase
      .from('tax_obligations')
      .select('status')
      .eq('company_id', p.company_id)
      .eq('month', p.month)
      .not('sent_at', 'is', null)
    const settled = (rows ?? []).length > 0 && (rows ?? []).every(r => r.status === 'paid')
    await supabase
      .from('monthly_checklists')
      .update({ month_status: settled ? 'miesiac_zamkniety' : 'podatki_do_zaplaty', updated_at: new Date().toISOString() })
      .eq('company_id', p.company_id)
      .eq('month', p.month)
      .in('month_status', settled ? ['rozliczenie_gotowe', 'podatki_do_zaplaty'] : ['miesiac_zamkniety'])
  }
}

/** Okresy (YYYY-MM) firmy rozliczone podatkowo: wszystkie wysłane zobowiązania zapłacone. */
export async function settledPeriods(companyId: string, months: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  if (!months.length) return out
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('tax_obligations')
    .select('month, status')
    .eq('company_id', companyId)
    .in('month', months)
    .not('sent_at', 'is', null)
  for (const m of months) {
    const rows = (data ?? []).filter(r => r.month === m)
    if (rows.length && rows.every(r => r.status === 'paid')) out.add(m)
  }
  return out
}

/**
 * Przypisuje nierozliczone przelewy do US/ZUS do zobowiązań wysłanych klientowi.
 * Zwraca przypisane oraz przelewy, dla których księgowa nie podała zobowiązania.
 */
export async function matchTaxPayments(companyId: string, opts: { txIds?: string[] } = {}) {
  const supabase = createServiceRoleClient()
  if (opts.txIds && !opts.txIds.length) return { linked: [], missing: [] as TaxTxLike[] }
  // Strony po 1000 (limit odpowiedzi bazy); przelewy własne (np. z rachunku VAT) pomijamy
  type TxRow = TaxTxLike & { transfer_kind?: string | null; bank_account_id?: string | null }
  const txRows: TxRow[] = []
  let cols = 'id, amount, matched_amount, booking_date, title, counterparty_name, status, transfer_kind, bank_account_id'
  for (let from = 0; from < 50000; from += 1000) {
    let q = supabase
      .from('bank_transactions')
      .select(cols)
      .eq('company_id', companyId)
      .eq('status', 'new')
      .lt('amount', 0)
      .order('id')
      .range(from, from + 999)
    if (opts.txIds) q = q.in('id', opts.txIds.slice(0, 1000))
    const { data, error } = await q
    if (error && cols.includes('transfer_kind') && /transfer_kind/.test(error.message)) {
      cols = 'id, amount, matched_amount, booking_date, title, counterparty_name, status' // baza bez migracji 025 (bez kolumn rachunków)
      from -= 1000
      continue
    }
    if (error) throw new Error(error.message)
    txRows.push(...((data ?? []) as unknown as TxRow[]))
    if ((data ?? []).length < 1000 || opts.txIds) break
  }
  const txs = txRows
    .filter(t => t.transfer_kind !== 'own' && t.transfer_kind !== 'vat')
    .map(t => ({ ...t, amount: Number(t.amount), matched_amount: Number(t.matched_amount || 0) }))
    .filter(t => taxTxKind(t) && Math.abs(t.amount) - (t.matched_amount ?? 0) > 0.005)
  if (!txs.length) return { linked: [], missing: [] as TaxTxLike[] }

  // Już przypisane (np. ręcznie) pomijamy
  const { data: existing } = await supabase.from('tax_obligation_payments').select('bank_transaction_id').in('bank_transaction_id', txs.map(t => t.id))
  const taken = new Set((existing ?? []).map(e => e.bank_transaction_id))
  let todo = txs.filter(t => !taken.has(t.id)).sort((a, b) => a.booking_date.localeCompare(b.booking_date))

  // Przeniesienie z rachunku VAT na rachunek główny z tytułem podatku (np. „N … 26M10 VAT-7”) to nie zapłata:
  // do urzędu płaci rachunek główny i ten przelew liczymy. Szukamy lustrzanego wpływu na innym rachunku firmy.
  if (todo.length) {
    const days = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)
    const { data: credits, error: crErr } = await supabase
      .from('bank_transactions')
      .select('amount, booking_date, bank_account_id')
      .eq('company_id', companyId)
      .gt('amount', 0)
      .in('amount', [...new Set(todo.map(t => round2(Math.abs(t.amount))))].slice(0, 300))
      .gte('booking_date', days(todo[0].booking_date, -3))
      .lte('booking_date', days(todo[todo.length - 1].booking_date, 3))
    if (!crErr && credits?.length) {
      const list = credits.map(c => ({ ...c, amount: Number(c.amount) }))
      todo = todo.filter(t => !isFundingTransfer(t, list))
    }
  }

  const { data: obRows } = await supabase
    .from('tax_obligations')
    .select('id, company_id, month, tax_type, amount, paid_amount, sent_at, due_date')
    .eq('company_id', companyId)
    .not('sent_at', 'is', null)
  const obligations = ((obRows ?? []) as Row[]).map(o => ({ ...o, amount: Number(o.amount), paid_amount: Number(o.paid_amount || 0) }))

  const linked: { tx: TaxTxLike; obligation: Row; amount: number }[] = []
  const missing: TaxTxLike[] = []
  // Najpierw przelewy o kwocie równej pozostałej części zobowiązania, potem reszta
  // (inaczej mniejszy przelew z tym samym tytułem mógłby „zająć” zobowiązanie przed właściwym)
  const remaining = (tx: TaxTxLike) => round2(Math.abs(tx.amount) - (tx.matched_amount ?? 0))
  const isExact = (tx: TaxTxLike) => {
    const ob = pickObligation(tx, obligations)
    return !!ob && Math.abs(round2(ob.amount - ob.paid_amount) - remaining(tx)) < 0.01
  }
  const exactFirst = [...todo.filter(isExact), ...todo.filter(t => !isExact(t))]
  for (const tx of exactFirst) {
    const ob = pickObligation(tx, obligations) as Row | null
    if (!ob) {
      missing.push(tx)
      continue
    }
    const amount = remaining(tx)
    const { error: insErr } = await supabase.from('tax_obligation_payments').insert({
      company_id: companyId,
      obligation_id: ob.id,
      bank_transaction_id: tx.id,
      amount,
      payment_date: tx.booking_date,
      source: 'auto',
    })
    if (insErr) continue // np. równoległe dopasowanie tego samego przelewu
    await supabase.from('bank_transactions').update({ matched_amount: round2(Math.abs(tx.amount)), status: 'matched' }).eq('id', tx.id)
    ob.paid_amount = round2(ob.paid_amount + amount)
    linked.push({ tx, obligation: ob, amount })
  }
  await recomputeObligations([...new Set(linked.map(l => l.obligation.id))])
  return { linked, missing }
}

/** Ręczne przypisanie przelewu do zobowiązania (np. gdy tytuł przelewu był nietypowy). */
export async function linkPayment(companyId: string, txId: string, obligationId: string, userId: string) {
  const supabase = createServiceRoleClient()
  const [{ data: tx }, { data: ob }] = await Promise.all([
    supabase.from('bank_transactions').select('id, company_id, amount, matched_amount, booking_date, status').eq('id', txId).maybeSingle(),
    supabase.from('tax_obligations').select('id, company_id').eq('id', obligationId).maybeSingle(),
  ])
  if (!tx || tx.company_id !== companyId || !ob || ob.company_id !== companyId) return { error: 'Nie znaleziono przelewu lub zobowiązania' }
  if (Number(tx.amount) >= 0) return { error: 'To nie jest wydatek' }
  const { data: prev } = await supabase.from('tax_obligation_payments').select('obligation_id').eq('bank_transaction_id', txId).maybeSingle()
  if (!prev && (tx.status !== 'new' || Number(tx.matched_amount) > 0.005)) return { error: 'Ten przelew jest już rozliczony z fakturą' }
  await supabase.from('tax_obligation_payments').delete().eq('bank_transaction_id', txId)
  const { error } = await supabase.from('tax_obligation_payments').insert({
    company_id: companyId,
    obligation_id: obligationId,
    bank_transaction_id: txId,
    amount: round2(Math.abs(Number(tx.amount))),
    payment_date: tx.booking_date,
    source: 'manual',
    created_by: userId,
  })
  if (error) return { error: error.message }
  await supabase.from('bank_transactions').update({ matched_amount: round2(Math.abs(Number(tx.amount))), status: 'matched' }).eq('id', txId)
  await recomputeObligations([obligationId, ...(prev ? [prev.obligation_id] : [])])
  return { ok: true }
}

/** Odłącza przelew od zobowiązania; operacja wraca do nierozliczonych. */
export async function unlinkPayment(companyId: string, txId: string) {
  const supabase = createServiceRoleClient()
  const { data: prev } = await supabase.from('tax_obligation_payments').select('obligation_id, company_id').eq('bank_transaction_id', txId).maybeSingle()
  if (!prev || prev.company_id !== companyId) return { error: 'Ten przelew nie jest przypisany do zobowiązania' }
  await supabase.from('tax_obligation_payments').delete().eq('bank_transaction_id', txId)
  await supabase.from('bank_transactions').update({ matched_amount: 0, status: 'new' }).eq('id', txId).eq('company_id', companyId)
  await recomputeObligations([prev.obligation_id])
  return { ok: true }
}

async function insertNotification(row: Record<string, unknown>) {
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('client_notifications').insert(row)
  // Baza bez migracji 024 nie zna nowych typów
  if (error) await supabase.from('client_notifications').insert({ ...row, type: 'system' })
}

/** Powiadomienie: przelewy do US/ZUS, do których księgowa nie podała zobowiązania. */
export async function notifyMissingTaxInfo(companyId: string, txs: TaxTxLike[]) {
  if (!txs.length) return
  const sum = round2(txs.reduce((s, t) => s + Math.abs(t.amount), 0))
  const list = txs
    .slice(0, 5)
    .map(t => `${t.booking_date}: ${pln(Math.abs(t.amount))} PLN (${(t.counterparty_name || t.title || '').slice(0, 60)})`)
    .join('; ')
  await insertNotification({
    company_id: companyId,
    title: `${MISSING_INFO_TEXT}: ${txs.length} ${plural(txs.length, 'przelew', 'przelewy', 'przelewów')}`,
    body: `Przelewy do urzędu skarbowego lub ZUS na ${pln(sum)} PLN nie mają zobowiązania wyliczonego przez księgową: ${list}${txs.length > 5 ? '…' : ''}. Księgowa powinna wpisać kwoty z rozliczenia.`,
    type: 'tax_missing_info',
    status: 'unread',
    metadata: { kind: 'tax_missing_info', transaction_ids: txs.map(t => t.id).slice(0, 200), link: '/invoices/bank?filter=tax' },
  })
}

/** Powiadomienie dla klienta: księgowa wysłała kwoty do zapłaty. */
export async function notifyTaxDue(companyId: string, rows: { id: string; month: string; tax_type: string; amount: number; due_date: string | null }[]) {
  if (!rows.length) return
  const months = [...new Set(rows.map(r => r.month))]
  const total = round2(rows.reduce((s, r) => s + Number(r.amount), 0))
  const lines = rows.map(r => `${taxLabel(r.tax_type)}: ${pln(Number(r.amount))} PLN${r.due_date ? `, termin ${new Date(r.due_date).toLocaleDateString('pl-PL')}` : ''}`)
  await insertNotification({
    company_id: companyId,
    title: `Do zapłaty: ${pln(total)} PLN za ${months.map(monthLabelLower).join(', ')}`,
    body: `Księgowa wyliczyła podatki i składki. ${lines.join('; ')}.`,
    type: 'tax_due',
    status: 'unread',
    metadata: { kind: 'tax_due', obligation_ids: rows.map(r => r.id), months, total, link: '/client' },
  })
}
