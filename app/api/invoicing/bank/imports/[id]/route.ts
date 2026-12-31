import { rowsIn } from '@/lib/supabase/fetch-all'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { syncCompanyAccounts } from '@/lib/bank/own-accounts'
import { txHiddenFromAccountant } from '@/lib/bank/accountant-visibility'
import { undoMatch, type BankTx } from '@/lib/bank/matching'
import { unlinkPayment } from '@/lib/tax/payments'
import { unpinTx } from '@/lib/financing/store'
import { unmarkTopUp } from '@/lib/bank/prepaid'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

type Db = ReturnType<typeof createServiceRoleClient>
type TxRow = BankTx & {
  bank_account_id: string | null
  financing_id?: string | null
  prepaid_account_id?: string | null
}

async function loadImport(db: Db, id: string) {
  const { data } = await db
    .from('bank_imports')
    .select('id, company_id, bank_account_id, file_name, total_count, new_count, created_at')
    .eq('id', id)
    .maybeSingle()
  return data
}

/** Wszystkie operacje z wyciągu (paczkami po 1000). */
async function importTxs(db: Db, companyId: string, importId: string): Promise<TxRow[]> {
  const out: TxRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('bank_transactions')
      .select('*')
      .eq('company_id', companyId)
      .eq('import_id', importId)
      .order('id')
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(
      ...((data ?? []) as TxRow[]).map(t => ({
        ...t,
        amount: Number(t.amount),
        matched_amount: Number(t.matched_amount ?? 0),
      })),
    )
    if (!data || data.length < 1000) return out
  }
}

/** Operacje powiązane z fakturami, podatkami, pożyczkami albo przedpłatami (te powiązania cofamy przed usunięciem). */
async function linkedIds(db: Db, txs: TxRow[]): Promise<Set<string>> {
  const ids = new Set(txs.filter(t => t.matched_amount > 0 || t.financing_id || t.prepaid_account_id).map(t => t.id))
  const all = txs.map(t => t.id)
  for (const table of ['sales_invoice_payments', 'purchase_invoice_payments', 'tax_obligation_payments']) {
    for (let i = 0; i < all.length; i += 300) {
      const { data } = await db
        .from(table)
        .select('bank_transaction_id')
        .in('bank_transaction_id', all.slice(i, i + 300))
      for (const r of data ?? []) ids.add(r.bank_transaction_id as string)
    }
  }
  return ids
}

async function guarded(id: string, write: boolean) {
  const db = createServiceRoleClient()
  const imp = await loadImport(db, id)
  if (!imp) return { error: NextResponse.json({ error: 'Nie znaleziono wyciągu' }, { status: 404 }) }
  const g = await guardCompany(imp.company_id, 'bank', undefined, undefined, write)
  if (g.error) return { error: g.error }
  if (await txHiddenFromAccountant(imp.company_id, g.access, imp.bank_account_id))
    return { error: NextResponse.json({ error: 'Nie znaleziono wyciągu' }, { status: 404 }) }
  return { db, imp, g }
}

/** GET /api/invoicing/bank/imports/[id] — co zniknie przy usuwaniu: liczba operacji i ile z nich jest rozliczonych. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await guarded((await params).id, false)
  if (r.error) return r.error
  try {
    const txs = await importTxs(r.db, r.imp.company_id, r.imp.id)
    const linked = await linkedIds(r.db, txs)
    return NextResponse.json({
      file_name: r.imp.file_name,
      count: txs.length,
      linked: linked.size,
      created_at: r.imp.created_at,
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/**
 * DELETE /api/invoicing/bank/imports/[id] — usuń cały wgrany wyciąg (np. błędny plik, zapisy innej firmy).
 * Najpierw cofa rozliczenia operacji (faktury sprzedaży i zakupowe wracają do „do zapłaty”, przelewy do US/ZUS
 * odpinają się od zobowiązań, pożyczki i przedpłaty tak samo jak przy „Cofnij”), potem usuwa operacje i sam wyciąg.
 * Kopie usuniętych operacji zostają w bank_transactions_removed (skrypt 218), więc da się je odtworzyć.
 */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await guarded((await params).id, true)
  if (r.error) return r.error
  const { db, imp, g } = r
  try {
    const txs = await importTxs(db, imp.company_id, imp.id)
    const linked = await linkedIds(db, txs)
    // Wpisy „z wyciągów” w Historii rozliczeń, do których były przypięte te przelewy (usuwamy je, gdy zostaną puste)
    const taxObs = new Set<string>()
    const linkedList = [...linked]
    const taxPays = await rowsIn(linkedList, part =>
      db.from('tax_obligation_payments').select('id, obligation_id').in('bank_transaction_id', part),
    )
    if (taxPays.error) throw new Error(taxPays.error.message)
    for (const p of taxPays.data) taxObs.add(p.obligation_id as string)
    for (const tx of txs.filter(t => linked.has(t.id))) {
      const tax = await unlinkPayment(imp.company_id, tx.id)
      if (tax.ok) continue
      if (tx.financing_id) {
        await unpinTx(db, imp.company_id, tx.id)
        continue
      }
      if (tx.amount < 0 && tx.prepaid_account_id) await unmarkTopUp(tx)
      else await undoMatch(tx)
    }
    // Kopie operacji (do odtworzenia), potem usunięcie
    for (let i = 0; i < txs.length; i += 500) {
      const copies = txs
        .slice(i, i + 500)
        .map(t => ({ id: t.id, company_id: imp.company_id, removed_by: g.user.id, reason: 'import_deleted', data: t }))
      const { error } = await db.from('bank_transactions_removed').upsert(copies, { onConflict: 'id' })
      if (error)
        return NextResponse.json(
          {
            error: 'Brak kopii usuniętych operacji w bazie. Uruchom w Supabase skrypt scripts/218-saldo-ksiegowe.sql.',
          },
          { status: 503 },
        )
    }
    for (let i = 0; i < txs.length; i += 300) {
      const { error } = await db
        .from('bank_transactions')
        .delete()
        .eq('company_id', imp.company_id)
        .in(
          'id',
          txs.slice(i, i + 300).map(t => t.id),
        )
      if (error) return dbError(error.message)
    }
    const { error: impErr } = await db.from('bank_imports').delete().eq('id', imp.id).eq('company_id', imp.company_id)
    if (impErr) return dbError(impErr.message)
    // Usunięte operacje mogły być parą przelewu własnego
    await syncCompanyAccounts(imp.company_id).catch(() => null)
    // Powiadomienia „operacje bez pokrycia” z tego wyciągu prowadziłyby do pustej listy
    await db
      .from('client_notifications')
      .delete()
      .eq('company_id', imp.company_id)
      .eq('metadata->>import_id', imp.id)
      .then(
        () => null,
        () => null,
      )
    // Historia rozliczeń z wyciągów liczy się od nowa bez usuniętych przelewów
    for (const obId of taxObs) {
      const { count } = await db
        .from('tax_obligation_payments')
        .select('obligation_id', { count: 'exact', head: true })
        .eq('obligation_id', obId)
      if (!count)
        await db
          .from('tax_obligations')
          .delete()
          .eq('id', obId)
          .eq('company_id', imp.company_id)
          .eq('source', 'bank')
          .then(
            () => null,
            () => null,
          )
    }
    try {
      const { fillTaxHistoryFromBank } = await import('@/lib/tax/history')
      await fillTaxHistoryFromBank(imp.company_id)
    } catch (e) {
      console.error('[bank/imports] historia rozliczeń:', (e as Error).message)
    }
    return NextResponse.json({ ok: true, removed: txs.length, unlinked: linked.size })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
