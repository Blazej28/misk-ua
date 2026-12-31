import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { bankVisibility } from '@/lib/bank/accountant-visibility'
import { rowsIn } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f-]{36}$/i

interface PayRow {
  bank_transaction_id: string
  amount: number
  number: string | null
  purchase: boolean
}

/**
 * GET /api/invoicing/bank/confirmation?company_id&tx=<id operacji> | &ksef=<id faktury KSeF> | &invoice=<id faktury sprzedaży>
 * Dane do „Potwierdzenia płatności”: operacja z wyciągu (z połączenia z bankiem albo z wgranego wyciągu), rachunek firmy,
 * kontrahent i faktury, które ta operacja rozliczyła. Przy fakturze – wszystkie operacje, które ją opłaciły.
 * To potwierdzenie z danych zapisanych w MiSK, nie dokument wystawiony przez bank.
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, undefined, 'bank')
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const tx = p.get('tx')
  const ksef = p.get('ksef')
  const invoice = p.get('invoice')
  if (![tx, ksef, invoice].some(v => v && UUID.test(v)))
    return NextResponse.json({ error: 'Brak operacji albo faktury' }, { status: 400 })

  // Operacje do pokazania
  let txIds: string[] = []
  if (tx && UUID.test(tx)) txIds = [tx]
  else if (ksef && UUID.test(ksef)) {
    const [a, b] = await Promise.all([
      db.from('purchase_invoice_payments').select('bank_transaction_id').eq('ksef_invoice_id', ksef),
      db.from('sales_invoice_payments').select('bank_transaction_id').eq('ksef_invoice_id', ksef),
    ])
    if (a.error) return dbError(a.error.message)
    txIds = [...(a.data ?? []), ...(b.data ?? [])].map(r => r.bank_transaction_id).filter(Boolean)
  } else if (invoice && UUID.test(invoice)) {
    const { data, error } = await db
      .from('sales_invoice_payments')
      .select('bank_transaction_id')
      .eq('invoice_id', invoice)
    if (error) return dbError(error.message)
    txIds = (data ?? []).map(r => r.bank_transaction_id).filter(Boolean)
  }
  txIds = [...new Set(txIds)]

  const { data: company } = await db
    .from('companies')
    .select('name, nip, address, street, city, postal_code')
    .eq('id', companyId!)
    .maybeSingle()
  if (!txIds.length) return NextResponse.json({ company, transactions: [] })

  const { data: allRows, error } = await db
    .from('bank_transactions')
    .select(
      'id, booking_date, amount, currency, counterparty_name, counterparty_account, title, bank_ref, bank_account_id, import_id, created_at, company_bank_accounts!bank_transactions_bank_account_id_fkey(account_number, bank_name, name), bank_imports(format)',
    )
    .eq('company_id', companyId!)
    .in('id', txIds)
    .order('booking_date')
  if (error) return dbError(error.message)

  // Księgowa: bez operacji z rachunków, których właściciel jej nie udostępnił
  const vis = await bankVisibility(companyId!, g.access)
  const rows = (allRows ?? []).filter(r => vis.sees(r.bank_account_id))
  const ids = rows.map(r => r.id)
  const [sp, pp] = await Promise.all([
    rowsIn(ids, part =>
      db
        .from('sales_invoice_payments')
        .select('bank_transaction_id, amount, sales_invoices(number), ksef_imported_invoices(invoice_number)')
        .in('bank_transaction_id', part),
    ),
    rowsIn(ids, part =>
      db
        .from('purchase_invoice_payments')
        .select('bank_transaction_id, amount, ksef_imported_invoices(invoice_number)')
        .in('bank_transaction_id', part),
    ),
  ])
  const one = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null))
  const pays: PayRow[] = [
    ...((sp.data ?? []) as Record<string, unknown>[]).map(r => ({
      bank_transaction_id: String(r.bank_transaction_id),
      amount: Number(r.amount),
      number:
        (one(r.sales_invoices as { number: string | null })?.number ??
          one(r.ksef_imported_invoices as { invoice_number: string | null })?.invoice_number) ||
        null,
      purchase: false,
    })),
    ...((pp.data ?? []) as Record<string, unknown>[]).map(r => ({
      bank_transaction_id: String(r.bank_transaction_id),
      amount: Number(r.amount),
      number: one(r.ksef_imported_invoices as { invoice_number: string | null })?.invoice_number ?? null,
      purchase: true,
    })),
  ]

  return NextResponse.json({
    company,
    transactions: rows.map(r => {
      const acc = one(
        r.company_bank_accounts as unknown as {
          account_number: string
          bank_name: string | null
          name: string | null
        } | null,
      )
      const imp = one(r.bank_imports as unknown as { format: string } | null)
      return {
        id: r.id,
        booking_date: r.booking_date,
        amount: Number(r.amount),
        currency: r.currency,
        counterparty_name: r.counterparty_name,
        counterparty_account: r.counterparty_account,
        title: r.title,
        bank_ref: r.bank_ref,
        own_account: acc?.account_number ?? null,
        own_bank: acc?.bank_name ?? null,
        source: imp?.format === 'enable_banking' ? 'bank_api' : 'statement',
        invoices: pays
          .filter(x => x.bank_transaction_id === r.id)
          .map(({ amount, number, purchase }) => ({ amount, number, purchase })),
      }
    }),
  })
}
