import { createServiceRoleClient } from '@/lib/supabase/server'
import { currentMonth, shiftMonth } from '@/lib/months'
import { groupTaxHistory, historyNote, nominalDueDate, type HistoryTx } from './history-core'
import { isFundingTransfer, taxTxKind } from './match'
import { linkTaxTx, recomputeObligations } from './payments'
import { allRows } from '@/lib/supabase/fetch-all'

/** Ile miesięcy wstecz uzupełniamy historię rozliczeń z wyciągów. */
export const HISTORY_MONTHS = 24

type TxRow = HistoryTx & {
  status: string | null
  matched_amount: number | null
  transfer_kind?: string | null
  bank_account_id?: string | null
}

/**
 * Uzupełnia „Historię rozliczeń” z wyciągów: dla okresów, w których księgowa nie wpisała
 * zobowiązania, tworzy zobowiązanie „z wyciągów” (source = 'bank') z kwotą zapłaconą netto
 * (suma transz minus zwroty nadpłat) i przypina do niego przelewy.
 *
 * Bezpieczne do wielokrotnego uruchamiania: każdy przelew może być przypięty tylko raz
 * (unikalny bank_transaction_id), a zobowiązania „z wyciągów” są przeliczane, nie dublowane.
 * Gdy księgowa później wpisze zobowiązanie za ten sam okres, trigger w bazie przenosi przelewy
 * do jej wpisu i usuwa wpis „z wyciągów”.
 */
export async function fillTaxHistoryFromBank(companyId: string, opts: { months?: number } = {}) {
  const supabase = createServiceRoleClient()
  const toMonth = currentMonth()
  const fromMonth = shiftMonth(toMonth, -(opts.months ?? HISTORY_MONTHS))
  // Przelew za okres płaci się w następnym miesiącu: wyciągi od początku okresu
  const fromDate = `${fromMonth}-01`

  const txs: TxRow[] = []
  let cols =
    'id, amount, booking_date, title, counterparty_name, status, matched_amount, transfer_kind, bank_account_id'
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error } = await supabase
      .from('bank_transactions')
      .select(cols)
      .eq('company_id', companyId)
      .gte('booking_date', fromDate)
      .order('id')
      .range(from, from + 999)
    if (error && cols.includes('transfer_kind') && /transfer_kind|bank_account_id/.test(error.message)) {
      cols = 'id, amount, booking_date, title, counterparty_name, status, matched_amount'
      from -= 1000
      continue
    }
    if (error) throw new Error(error.message)
    txs.push(
      ...((data ?? []) as unknown as TxRow[]).map(t => ({
        ...t,
        amount: Number(t.amount),
        matched_amount: Number(t.matched_amount || 0),
      })),
    )
    if ((data ?? []).length < 1000) break
  }
  if (!txs.length) return { created: 0, updated: 0, linked: 0, groups: [] as ReturnType<typeof groupTaxHistory> }

  const [{ data: obRows, error: obErr }, { data: payRows, error: payErr }] = await Promise.all([
    allRows(supabase.from('tax_obligations').select('id, month, tax_type, source').eq('company_id', companyId)),
    allRows(
      supabase.from('tax_obligation_payments').select('obligation_id, bank_transaction_id').eq('company_id', companyId),
    ),
  ])
  if (obErr) throw new Error(obErr.message) // np. baza bez migracji (brak kolumny source)
  if (payErr) throw new Error(payErr.message)
  const bankObs = new Map<string, string>() // „okres|typ” → id zobowiązania z wyciągów
  const blocked = new Set<string>()
  for (const o of obRows ?? []) {
    const key = `${o.month}|${o.tax_type}`
    if (o.source === 'bank') bankObs.set(key, o.id)
    else blocked.add(key)
  }
  const bankObIds = new Set(bankObs.values())
  const linkedTo = new Map((payRows ?? []).map(p => [p.bank_transaction_id as string, p.obligation_id as string]))

  // Kandydaci: wolne przelewy do US/ZUS i zwroty z US oraz te już przypięte do wpisów „z wyciągów”
  const credits = txs.filter(t => t.amount > 0)
  const candidates = txs.filter(t => {
    const ob = linkedTo.get(t.id)
    if (ob) return bankObIds.has(ob)
    if (t.status !== 'new' || (t.matched_amount ?? 0) > 0.005) return false
    if (t.transfer_kind === 'own' || t.transfer_kind === 'vat') return false
    if (t.amount < 0) return !!taxTxKind(t) && !isFundingTransfer(t, credits)
    return true // wpływy: refundOf() w groupTaxHistory sprawdza, czy to zwrot z US/ZUS
  })

  const groups = groupTaxHistory(candidates, { blocked, fromMonth, toMonth })
  let created = 0
  let updated = 0
  let linked = 0
  const touched: string[] = []
  const matchedOf = new Map(txs.map(t => [t.id, t.matched_amount]))
  const now = new Date().toISOString()
  for (const g of groups) {
    const key = `${g.month}|${g.tax_type}`
    const fields = {
      amount: g.net,
      notes: historyNote(g),
      updated_at: now,
    }
    let id = bankObs.get(key)
    let fresh = false
    const before = linked
    if (id) {
      await supabase.from('tax_obligations').update(fields).eq('id', id)
      updated++
    } else {
      const { data: ins, error } = await supabase
        .from('tax_obligations')
        .insert({
          ...fields,
          company_id: companyId,
          month: g.month,
          tax_type: g.tax_type,
          due_date: nominalDueDate(g.month, g.tax_type),
          status: 'paid',
          paid_amount: 0,
          approved: true,
          approved_at: now,
          sent_at: now,
          source: 'bank',
        })
        .select('id')
        .single()
      if (error || !ins) continue
      id = ins.id as string
      bankObs.set(key, id)
      created++
      fresh = true
    }
    const rows = [
      ...g.payments.map(p => ({ tx: p.id, amount: p.amount, date: p.date })),
      ...g.refunds.map(r => ({ tx: r.id, amount: -r.amount, date: r.date })),
    ].filter(r => !linkedTo.has(r.tx))
    for (const r of rows) {
      const tx = { id: r.tx, amount: r.amount, matched_amount: matchedOf.get(r.tx), booking_date: r.date }
      // Błąd albo przelew rozliczony w międzyczasie (np. z fakturą): zostaje do następnego razu
      if (await linkTaxTx({ companyId, tx, obligationId: id, amount: r.amount, source: 'auto' })) continue
      linkedTo.set(r.tx, id)
      linked++
    }
    if (fresh && linked === before) {
      // Żaden przelew nie został przypisany: nowy wpis pokazywałby podatek do zapłaty, którego nie ma
      await supabase.from('tax_obligations').delete().eq('id', id)
      bankObs.delete(key)
      created--
    } else touched.push(id)
  }
  await recomputeObligations(touched)
  return { created, updated, linked, groups }
}

/**
 * Jednorazowe uzupełnienie dla firm, które wgrały wyciągi przed tą funkcją: przy pierwszym
 * otwarciu „Historii rozliczeń” (companies.tax_history_filled_at puste). Kolejne wyciągi
 * uzupełniają historię same przy wgraniu.
 */
export async function ensureTaxHistory(companyId: string) {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('companies')
    .select('tax_history_filled_at')
    .eq('id', companyId)
    .maybeSingle()
  if (error || !data || data.tax_history_filled_at) return // baza bez migracji 273 albo już uzupełnione
  await fillTaxHistoryFromBank(companyId)
  await markTaxHistoryFilled(companyId)
}

export async function markTaxHistoryFilled(companyId: string) {
  const supabase = createServiceRoleClient()
  await supabase.from('companies').update({ tax_history_filled_at: new Date().toISOString() }).eq('id', companyId)
}
