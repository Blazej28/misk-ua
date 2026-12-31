import { readChecked } from '@/lib/supabase/checked'
import { APP_LOCALE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { txRpc } from '@/lib/supabase/tx-rpc'
import { todayInCountry } from '@/lib/today'
import { TAX_TYPE_LABELS, type TaxType } from '@/lib/types'
import { monthLabelLower } from '@/lib/months'
import {
  MISSING_INFO_TEXT,
  isFundingTransfer,
  obligationStatus,
  pickObligation,
  taxTxKind,
  type ObligationLike,
  type TaxTxLike,
} from './match'
import { round2 } from '@/lib/utils'
import { effectiveDueDate } from './due-dates'
import { safeErrorText } from '@/lib/security/safe-error'
import { rowsIn, allRows } from '@/lib/supabase/fetch-all'
import { sendPushToUser } from '@/lib/push/send'
import { todayInPoland } from '@/lib/insurance/status'
import { isTaxUrgent, noticeObligations, settledNotices, taxDueRecipients } from './due-notice'

const pln = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const plural = (n: number, one: string, few: string, many: string) =>
  n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many

export const taxLabel = (t: string) => TAX_TYPE_LABELS[t as TaxType] ?? t

type Row = ObligationLike & { company_id: string; due_date: string | null }

/** Przelicza zapłaconą kwotę i status zobowiązań z przypisanych przelewów. */
export async function recomputeObligations(ids: string[]) {
  if (!ids.length) return
  const supabase = createServiceRoleClient()
  const read = () =>
    Promise.all([
      rowsIn(ids, part =>
        supabase
          .from('tax_obligations')
          .select('id, company_id, month, tax_type, amount, due_date, sent_at')
          .in('id', part),
      ),
      rowsIn(ids, part =>
        supabase
          .from('tax_obligation_payments')
          .select('obligation_id, amount, payment_date')
          .in('obligation_id', part),
      ),
    ])
  let [obsRes, paysRes] = await read()
  // Chwilowa awaria: jeszcze jedna próba, bo przelew mógł już zostać przypisany, a status czeka na to przeliczenie
  if (obsRes.error || paysRes.error) [obsRes, paysRes] = await read()
  // Awaria odczytu wpłat to nie „brak wpłat”: zapisałaby zapłacony podatek jako niezapłacony (PERF-05)
  if (obsRes.error) throw new Error(obsRes.error.message)
  if (paysRes.error) throw new Error(paysRes.error.message)
  const obs = obsRes.data
  const pays = paysRes.data
  // Suma i status liczone w bazie pod blokadą zobowiązania: dwa przeliczenia naraz nie zapiszą starej kwoty
  const recalc = await txRpc<null>('misk_tax_recalc', {
    p_items: obs.map(o => ({ id: o.id, due: effectiveDueDate(o.tax_type, o.due_date) })),
    p_today: todayInCountry(),
  })
  if (recalc.error) throw new Error(recalc.error.message)
  for (const o of recalc.missing ? obs : []) {
    const mine = pays.filter(p => p.obligation_id === o.id)
    const paid = round2(mine.reduce((s, p) => s + Number(p.amount), 0))
    const last =
      mine
        .map(p => p.payment_date)
        .sort()
        .pop() ?? null
    const { error: updErr } = await supabase
      .from('tax_obligations')
      .update({
        paid_amount: paid,
        paid_at: last ? `${last}T12:00:00Z` : null,
        status: obligationStatus(Number(o.amount), paid, effectiveDueDate(o.tax_type, o.due_date)),
        updated_at: new Date().toISOString(),
      })
      .eq('id', o.id)
    if (updErr) throw new Error(updErr.message)
  }
  // Okres, w którym wszystkie zobowiązania wysłane przez księgową są zapłacone, jest rozliczony podatkowo
  const periods = new Map<string, { company_id: string; month: string }>()
  for (const o of obs)
    if (o.sent_at) periods.set(`${o.company_id}|${o.month}`, { company_id: o.company_id, month: o.month })
  for (const p of periods.values()) {
    const { data: rows, error: rowsErr } = await supabase
      .from('tax_obligations')
      .select('status')
      .eq('company_id', p.company_id)
      .eq('month', p.month)
      .not('sent_at', 'is', null)
    if (rowsErr) throw new Error(rowsErr.message)
    const settled = (rows ?? []).length > 0 && (rows ?? []).every(r => r.status === 'paid')
    await supabase
      .from('monthly_checklists')
      .update({
        month_status: settled ? 'miesiac_zamkniety' : 'podatki_do_zaplaty',
        updated_at: new Date().toISOString(),
      })
      .eq('company_id', p.company_id)
      .eq('month', p.month)
      .in('month_status', settled ? ['rozliczenie_gotowe', 'podatki_do_zaplaty'] : ['miesiac_zamkniety'])
  }
  for (const companyId of new Set(obs.map(o => o.company_id as string)))
    await resolveSettledTaxNotices(companyId).catch(() => undefined)
}

/** Okresy (YYYY-MM) firmy rozliczone podatkowo: wszystkie wysłane zobowiązania zapłacone. */
export async function settledPeriods(companyId: string, months: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  if (!months.length) return out
  const supabase = createServiceRoleClient()
  const { data } = await readChecked(
    supabase
      .from('tax_obligations')
      .select('month, status')
      .eq('company_id', companyId)
      .in('month', months)
      .not('sent_at', 'is', null),
  )
  for (const m of months) {
    const rows = (data ?? []).filter(r => r.month === m)
    if (rows.length && rows.every(r => r.status === 'paid')) out.add(m)
  }
  return out
}

/**
 * Zajmuje cały przelew pod podatek przed zapisem zapłaty. Warunek na status i kwotę z chwili odczytu: gdy ktoś
 * w międzyczasie rozliczył go z fakturą (misk_bank_claim zmienia te same pola pod blokadą), nie zmienia nic
 * i zwraca false – przelew nie policzy się dwa razy (SEC-30).
 */
async function claimTxForTax(tx: { id: string; amount: number; matched_amount?: number | null }) {
  const { data, error } = await createServiceRoleClient()
    .from('bank_transactions')
    .update({ matched_amount: round2(Math.abs(Number(tx.amount))), status: 'matched' })
    .eq('id', tx.id)
    .eq('status', 'new')
    .eq('matched_amount', Number(tx.matched_amount ?? 0))
    .select('id')
  return !error && !!data?.length
}

/** Cofa zajęcie, gdy zapis zapłaty podatku się nie udał – przelew wraca do nierozliczonych. */
async function releaseTxForTax(tx: { id: string; amount: number; matched_amount?: number | null }) {
  const { error } = await createServiceRoleClient()
    .from('bank_transactions')
    .update({ matched_amount: Number(tx.matched_amount ?? 0), status: 'new' })
    .eq('id', tx.id)
    .eq('status', 'matched')
    .eq('matched_amount', round2(Math.abs(Number(tx.amount))))
  if (error) console.error('[tax-payments] zwolnienie przelewu:', tx.id, error.message)
}

const CHANGED = 'Ten przelew został właśnie rozliczony w innym oknie – odśwież listę'

/**
 * Przelew → zobowiązanie: zajęcie przelewu, zapłata i kwota zobowiązania w jednej transakcji (misk_tax_link).
 * `from` = zobowiązanie, z którego przepinamy. Zwraca treść błędu albo null; po błędzie nic nie jest zapisane.
 */
export async function linkTaxTx(input: {
  companyId: string
  tx: { id: string; amount: number; matched_amount?: number | null; status?: string | null; booking_date: string }
  obligationId: string
  amount: number
  source: 'auto' | 'manual'
  userId?: string
  from?: string | null
}): Promise<string | null> {
  const { companyId, tx, obligationId, source, userId, from } = input
  const saved = await txRpc<boolean>('misk_tax_link', {
    p_tx: tx.id,
    p_company: companyId,
    p_obligation: obligationId,
    p_expected: Number(tx.matched_amount ?? 0),
    p_amount: round2(input.amount),
    p_source: source,
    p_user: userId ?? null,
    p_from: from ?? null,
  })
  if (!saved.missing) return saved.error ? safeErrorText(saved.error.message) : saved.data ? null : CHANGED

  // Baza bez migracji 540: krok po kroku, z cofnięciem zajęcia po błędzie
  const supabase = createServiceRoleClient()
  const claimed = !from || tx.status === 'new'
  if (claimed && !(await claimTxForTax(tx))) return CHANGED
  if (from) {
    const { data: moved, error } = await supabase
      .from('tax_obligation_payments')
      .update({ obligation_id: obligationId, source, created_by: userId ?? null })
      .eq('bank_transaction_id', tx.id)
      .eq('obligation_id', from)
      .select('id')
    if (!error && moved?.length) return null
    if (claimed) await releaseTxForTax(tx)
    return error ? safeErrorText(error.message) : CHANGED
  }
  const { error } = await supabase.from('tax_obligation_payments').insert({
    company_id: companyId,
    obligation_id: obligationId,
    bank_transaction_id: tx.id,
    amount: round2(input.amount),
    payment_date: tx.booking_date,
    source,
    ...(userId ? { created_by: userId } : {}),
  })
  if (!error) return null
  await releaseTxForTax(tx)
  return safeErrorText(error.message)
}

/** Usuwa zobowiązania firmy; przypisane przelewy wracają do nierozliczonych (jedna transakcja: misk_tax_delete). */
export async function deleteObligations(companyId: string, ids: string[]): Promise<{ message: string } | null> {
  if (!ids.length) return null
  const saved = await txRpc<number>('misk_tax_delete', { p_company: companyId, p_ids: ids })
  if (!saved.missing) return saved.error
  const supabase = createServiceRoleClient()
  const { data: pays, error: readError } = await rowsIn(ids, part =>
    supabase.from('tax_obligation_payments').select('bank_transaction_id').in('obligation_id', part),
  )
  if (readError) return readError
  const txIds = (pays ?? []).map(p => p.bank_transaction_id)
  if (txIds.length) {
    const { error: payError } = await supabase.from('tax_obligation_payments').delete().in('obligation_id', ids)
    if (payError) return payError
    const { error: txError } = await supabase
      .from('bank_transactions')
      .update({ matched_amount: 0, status: 'new' })
      .in('id', txIds)
      .eq('company_id', companyId)
    if (txError) return txError
  }
  const { error } = await supabase.from('tax_obligations').delete().in('id', ids).eq('company_id', companyId)
  return error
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
  let cols =
    'id, amount, matched_amount, booking_date, title, counterparty_name, status, transfer_kind, bank_account_id'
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
  const { data: existing, error: existingErr } = await rowsIn(
    txs.map(t => t.id),
    part => supabase.from('tax_obligation_payments').select('bank_transaction_id').in('bank_transaction_id', part),
  )
  if (existingErr) throw new Error(existingErr.message)
  const taken = new Set((existing ?? []).map(e => e.bank_transaction_id))
  let todo = txs.filter(t => !taken.has(t.id)).sort((a, b) => a.booking_date.localeCompare(b.booking_date))

  // Przeniesienie z rachunku VAT na rachunek główny z tytułem podatku (np. „N … 26M10 VAT-7”) to nie zapłata:
  // do urzędu płaci rachunek główny i ten przelew liczymy. Szukamy lustrzanego wpływu na innym rachunku firmy.
  if (todo.length) {
    const days = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)
    const { data: credits, error: crErr } = await allRows(
      supabase
        .from('bank_transactions')
        .select('amount, booking_date, bank_account_id')
        .eq('company_id', companyId)
        .gt('amount', 0)
        .in('amount', [...new Set(todo.map(t => round2(Math.abs(t.amount))))].slice(0, 300))
        .gte('booking_date', days(todo[0].booking_date, -3))
        .lte('booking_date', days(todo[todo.length - 1].booking_date, 3)),
    )
    if (!crErr && credits?.length) {
      const list = credits.map(c => ({ ...c, amount: Number(c.amount) }))
      todo = todo.filter(t => !isFundingTransfer(t, list))
    }
  }

  const { data: obRows, error: obErr } = await allRows(
    supabase
      .from('tax_obligations')
      .select('id, company_id, month, tax_type, amount, paid_amount, sent_at, due_date')
      .eq('company_id', companyId)
      .not('sent_at', 'is', null),
  )
  if (obErr) throw new Error(obErr.message)
  const obligations = ((obRows ?? []) as Row[]).map(o => ({
    ...o,
    amount: Number(o.amount),
    paid_amount: Number(o.paid_amount || 0),
  }))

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
    // Błąd albo przelew rozliczony w międzyczasie (np. z fakturą): zostaje do następnego razu
    if (await linkTaxTx({ companyId, tx, obligationId: ob.id, amount, source: 'auto' })) continue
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
    supabase
      .from('bank_transactions')
      .select('id, company_id, amount, matched_amount, booking_date, status')
      .eq('id', txId)
      .maybeSingle(),
    supabase.from('tax_obligations').select('id, company_id').eq('id', obligationId).maybeSingle(),
  ])
  if (!tx || tx.company_id !== companyId || !ob || ob.company_id !== companyId)
    return { error: 'Nie znaleziono przelewu lub zobowiązania' }
  if (Number(tx.amount) >= 0) return { error: 'To nie jest wydatek' }
  const { data: prev } = await readChecked(
    supabase.from('tax_obligation_payments').select('obligation_id').eq('bank_transaction_id', txId).maybeSingle(),
  )
  if (!prev && (tx.status !== 'new' || Number(tx.matched_amount) > 0.005))
    return { error: 'Ten przelew jest już rozliczony z fakturą' }
  const failed = await linkTaxTx({
    companyId,
    tx,
    obligationId,
    amount: Math.abs(Number(tx.amount)),
    source: 'manual',
    userId,
    from: prev?.obligation_id,
  })
  if (failed) return { error: failed }
  await recomputeObligations([obligationId, ...(prev ? [prev.obligation_id] : [])])
  return { ok: true }
}

/** Odłącza przelew od zobowiązania; operacja wraca do nierozliczonych. */
export async function unlinkPayment(companyId: string, txId: string) {
  const supabase = createServiceRoleClient()
  const { data: prev } = await readChecked(
    supabase
      .from('tax_obligation_payments')
      .select('obligation_id, company_id')
      .eq('bank_transaction_id', txId)
      .maybeSingle(),
  )
  if (!prev || prev.company_id !== companyId) return { error: 'Ten przelew nie jest przypisany do zobowiązania' }
  const undone = await txRpc<string | null>('misk_tax_unlink', { p_tx: txId, p_company: companyId })
  if (!undone.missing) {
    if (undone.error) return { error: safeErrorText(undone.error.message) }
    if (!undone.data) return { error: CHANGED }
    await recomputeObligations([undone.data])
    return { ok: true }
  }
  const { data: removed, error } = await supabase
    .from('tax_obligation_payments')
    .delete()
    .eq('bank_transaction_id', txId)
    .select('id')
  if (error) return { error: safeErrorText(error.message) }
  // Ktoś odłączył go chwilę wcześniej i przelew mógł już dostać fakturę – nie zerujemy jej rozliczenia
  if (!removed?.length) return { error: CHANGED }
  await supabase
    .from('bank_transactions')
    .update({ matched_amount: 0, status: 'new' })
    .eq('id', txId)
    .eq('company_id', companyId)
  await recomputeObligations([prev.obligation_id])
  return { ok: true }
}

async function insertNotification(input: Record<string, unknown> | Record<string, unknown>[]) {
  const rows = Array.isArray(input) ? input : [input]
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('client_notifications').insert(rows)
  // Baza bez migracji 024 nie zna nowych typów
  if (error) await supabase.from('client_notifications').insert(rows.map(r => ({ ...r, type: 'system' })))
}

const unreadTaxNotices = (companyId: string) =>
  allRows(
    createServiceRoleClient()
      .from('client_notifications')
      .select('id, metadata')
      .eq('company_id', companyId)
      .eq('type', 'tax_due')
      .eq('status', 'unread'),
  )

async function resolveNotices(ids: string[]) {
  const supabase = createServiceRoleClient()
  for (let i = 0; i < ids.length; i += 200)
    await supabase
      .from('client_notifications')
      .update({ status: 'resolved' })
      .in('id', ids.slice(i, i + 200))
}

/** Zapłacone (z wyciągu albo potwierdzone przez klienta): „Do zapłaty” przestaje świecić w dzwonku. */
export async function resolveSettledTaxNotices(companyId: string) {
  const { data: notices, error: readError } = await unreadTaxNotices(companyId)
  if (readError || !notices?.length) return
  const supabase = createServiceRoleClient()
  const { data: open, error } = await allRows(
    supabase
      .from('tax_obligations')
      .select('id')
      .eq('company_id', companyId)
      .neq('status', 'paid')
      .is('client_paid_at', null),
  )
  if (error) return
  await resolveNotices(settledNotices(notices, new Set((open ?? []).map(o => String(o.id)))))
}

/** Codziennie: gasi w dzwonku „Do zapłaty” dla pozycji już zapłaconych (także starsze, wspólne wpisy firmy). */
export async function resolveAllSettledTaxNotices(deadline?: number) {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('client_notifications')
      .select('id, company_id')
      .eq('type', 'tax_due')
      .eq('status', 'unread'),
  )
  if (error) throw new Error(error.message)
  for (const companyId of new Set((data ?? []).map(n => String(n.company_id)))) {
    if (deadline && Date.now() > deadline) break
    await resolveSettledTaxNotices(companyId)
  }
}

/** Powiadomienie: przelewy do US/ZUS, do których księgowa nie podała zobowiązania. */
export async function notifyMissingTaxInfo(companyId: string, txs: TaxTxLike[]) {
  if (!txs.length) return
  const sum = round2(txs.reduce((s, t) => s + Math.abs(t.amount), 0))
  const list = txs
    .slice(0, 5)
    .map(
      t => `${t.booking_date}: ${pln(Math.abs(t.amount))} PLN (${(t.counterparty_name || t.title || '').slice(0, 60)})`,
    )
    .join('; ')
  await insertNotification({
    company_id: companyId,
    title: `${MISSING_INFO_TEXT}: ${txs.length} ${plural(txs.length, 'przelew', 'przelewy', 'przelewów')}`,
    body: `Przelewy do urzędu skarbowego lub ZUS na ${pln(sum)} PLN nie mają zobowiązania wyliczonego przez księgową: ${list}${txs.length > 5 ? '…' : ''}. Księgowa powinna wpisać kwoty z rozliczenia.`,
    type: 'tax_missing_info',
    status: 'unread',
    metadata: {
      kind: 'tax_missing_info',
      transaction_ids: txs.map(t => t.id).slice(0, 200),
      link: '/invoices/bank?filter=tax',
    },
  })
}

/**
 * Powiadomienie dla klienta: księgowa wysłała kwoty do zapłaty (PDF albo wpisane ręcznie).
 * Każdy właściciel i administrator z dostępem do finansów dostaje własny wpis w dzwonku i dymek na telefon,
 * więc przeczytanie przez jedną osobę nie gasi go u pozostałych.
 */
export async function notifyTaxDue(
  companyId: string,
  rows: { id: string; month: string; tax_type: string; amount: number; due_date: string | null }[],
) {
  if (!rows.length) return
  const months = [...new Set(rows.map(r => r.month))]
  const total = round2(rows.reduce((s, r) => s + Number(r.amount), 0))
  const lines = rows.map(
    r =>
      `${taxLabel(r.tax_type)}: ${pln(Number(r.amount))} PLN${r.due_date ? `, termin ${new Date(r.due_date).toLocaleDateString(APP_LOCALE)}` : ''}`,
  )
  const title = `Do zapłaty: ${pln(total)} PLN za ${months.map(monthLabelLower).join(', ')}`
  const row = {
    company_id: companyId,
    title,
    body: `Księgowa wyliczyła podatki i składki. ${lines.join('; ')}.`,
    type: 'tax_due',
    status: 'unread',
    metadata: { kind: 'tax_due', obligation_ids: rows.map(r => r.id), months, total, link: '/client' },
  }
  const supabase = createServiceRoleClient()
  // Poprawiona kwota zastępuje poprzednie powiadomienie, jeśli dotyczyło tylko tych samych pozycji
  const ids = new Set(rows.map(r => r.id))
  const { data: previous, error: prevError } = await unreadTaxNotices(companyId)
  if (prevError) console.error('[tax-due] odczyt poprzednich powiadomień:', prevError.message)
  const replaced = (previous ?? []).filter(n => {
    const own = noticeObligations(n)
    return own.length > 0 && own.every(id => ids.has(id))
  })
  await resolveNotices(replaced.map(n => String(n.id)))

  const { data: members, error: membersError } = await supabase
    .from('company_users')
    .select('user_id, role, permissions')
    .eq('company_id', companyId)
  if (membersError) console.error('[tax-due] odczyt osób w firmie:', membersError.message)
  const recipients = taxDueRecipients(members ?? [])
  // Nikt nie pasuje (np. firma bez właściciela w programie): wpis wspólny dla firmy, jak dawniej
  await insertNotification(recipients.length ? recipients.map(uid => ({ ...row, assigned_to: uid })) : row)
  const urgent = isTaxUrgent(
    rows.map(r => r.due_date),
    todayInPoland(),
  )
  await Promise.all(
    recipients.map(uid =>
      sendPushToUser(uid, {
        title,
        body: lines.join('; '),
        url: '/client',
        companyId,
        tag: `tax-due-${rows
          .map(r => r.id)
          .join('-')
          .slice(0, 80)}`,
        urgent,
      }).catch(() => 0),
    ),
  )
}
