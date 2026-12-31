import { sameUaSupplier, uaSupplierCode } from '@/lib/country/ua'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { bankVisibility, filterTxQuery } from '@/lib/bank/accountant-visibility'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { toPurchase } from '@/lib/bank/purchase'
import { rankPurchaseCandidates } from '@/lib/bank/purchase-rank'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/bank/purchase/[id] — strona faktury zakupowej (KSeF, Subject2):
 *  - payments: operacje z wyciągu, którymi faktura została zapłacona,
 *  - candidates: nierozliczone wydatki z wyciągów, które pasują do tej faktury.
 * Firmę bierzemy z faktury i sprawdzamy dostęp użytkownika do niej.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: row } = await supabase
    .from('ksef_imported_invoices')
    .select(
      'id, company_id, invoice_number, seller_name, seller_nip, issue_date, currency, net_amount, vat_amount, gross_amount, gross_pln, paid_amount, payment_status, subject_type',
    )
    .eq('id', id)
    .maybeSingle()
  if (!row || row.subject_type !== 'Subject2')
    return NextResponse.json({ error: 'Nie znaleziono faktury zakupowej' }, { status: 404 })
  const g = await guardCompany(row.company_id)
  if (g.error) return g.error
  const inv = toPurchase(row)
  // Szczegóły operacji z wyciągów tylko z uprawnieniem „Rachunki bankowe i wyciągi”
  const acc = await requireCompanyAccess(row.company_id)
  const canBank = !acc.error && acc.access.permissions.includes('bank')

  const { data: pays, error: payErr } = await supabase
    .from('purchase_invoice_payments')
    .select(
      'id, amount, payment_date, split_payment, vat_amount, source, bank_transaction_id, bank_transactions(booking_date, amount, currency, counterparty_name, title, bank_account_id)',
    )
    .eq('ksef_invoice_id', id)
    .eq('company_id', row.company_id)
    .order('payment_date', { ascending: true })
  const migrated = !payErr

  // Rachunki ukryte przed księgową: bez szczegółów operacji (A-L12, przegląd 15.12)
  const visAll = canBank ? await bankVisibility(row.company_id, g.access) : null
  let candidates: unknown[] = []
  const remaining = Math.max(0, inv.gross - inv.paid_amount)
  if (canBank && migrated && remaining > 0.005) {
    const from = inv.issue_date
      ? new Date(Date.parse(inv.issue_date) - 30 * 86400000).toISOString().slice(0, 10)
      : '2000-01-01'
    // Księgowa: propozycje tylko z rachunków udostępnionych przez właściciela
    const vis = await bankVisibility(row.company_id, g.access)
    const { data: txs, error: txErr } = await allRows(
      filterTxQuery(
        supabase
          .from('bank_transactions')
          .select('id, booking_date, amount, currency, counterparty_name, title, status, matched_amount')
          .eq('company_id', row.company_id),
        vis,
      )
        .eq('status', 'new')
        .lt('amount', 0)
        .gte('booking_date', from)
        .order('booking_date', { ascending: false }),
    )
    if (txErr) return dbError(txErr.message)
    candidates = (txs ?? [])
      .map(t => {
        const tx = { ...t, amount: Number(t.amount), matched_amount: Number(t.matched_amount) }
        const c = rankPurchaseCandidates(tx, [inv])[0]
        return c && c.score >= 30 ? { tx, score: c.score, reasons: c.reasons, amount: c.amount } : null
      })
      .filter(Boolean)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .sort((a: any, b: any) => b.score - a.score)
      .slice(0, 5)
  }

  // Konto przedpłatowe dostawcy (migracja 161): saldo, z którego można rozliczyć tę fakturę (dostawca po ЄДРПОУ / РНОКПП / ІПН)
  let prepaid: { account_id: string; seller_name: string; balance: number } | null = null
  const sellerCode = uaSupplierCode(row.seller_nip)
  if (canBank && sellerCode) {
    const { data: accs } = await supabase
      .from('supplier_prepaid_accounts')
      .select('id, seller_name, seller_nip, active')
      .eq('company_id', row.company_id)
      .eq('active', true)
      .not('seller_nip', 'is', null)
    const acc = (accs ?? []).find(a => sameUaSupplier(a.seller_nip as string, sellerCode))
    if (acc) {
      const { data: tops } = await supabase
        .from('bank_transactions')
        .select('amount, matched_amount')
        .eq('prepaid_account_id', acc.id)
        .lt('amount', 0)
        .neq('status', 'ignored')
      const balance =
        Math.round(
          (tops ?? []).reduce((s, t) => s + Math.abs(Number(t.amount)) - Number(t.matched_amount ?? 0), 0) * 100,
        ) / 100
      prepaid = { account_id: acc.id as string, seller_name: acc.seller_name as string, balance }
    }
  }

  return NextResponse.json({
    migrated,
    company_id: row.company_id,
    prepaid,
    invoice: {
      id: inv.id,
      number: inv.number,
      currency: inv.currency,
      gross: inv.gross,
      vat: inv.vat,
      paid_amount: inv.paid_amount,
      payment_status: inv.payment_status,
      remaining,
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    payments: ((pays ?? []) as any[]).map(p => ({
      id: p.id,
      amount: Number(p.amount),
      payment_date: p.payment_date,
      split_payment: !!p.split_payment,
      prepaid: p.source === 'prepaid',
      vat_amount: p.vat_amount === null ? null : Number(p.vat_amount),
      bank_transaction_id: p.bank_transaction_id,
      tx:
        canBank && p.bank_transactions && visAll?.sees(p.bank_transactions.bank_account_id)
          ? (({ bank_account_id: _b, ...t }) => t)(p.bank_transactions)
          : null,
    })),
    candidates,
  })
}
