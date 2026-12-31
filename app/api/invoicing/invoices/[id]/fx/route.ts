import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { advanceValue, type AdvanceAmounts } from '@/lib/invoicing/advances-core'
import { fxSettlement, type FxPayment } from '@/lib/invoicing/fx-settlement'
import { fetchHomeRate } from '@/lib/invoicing/fx-rate'
import { FT_HOME_CURRENCY, FT_RATE_SOURCE, FT_UI } from '@/lib/invoicing/foreign-trade-country'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

/** Zaliczki rozliczone fakturą końcową: kwota przychodu z zaliczki po kursie z faktury zaliczkowej. */
async function settledAdvanceRows(
  inv: { kind?: unknown; company_id: string; advance_invoices?: unknown },
  supabase: ReturnType<typeof createServiceRoleClient>,
): Promise<FxPayment[]> {
  const list = inv.kind === 'ROZ' ? ((inv.advance_invoices ?? []) as AdvanceAmounts[]) : []
  if (!list.length) return []
  const [company, advances] = await Promise.all([
    supabase.from('companies').select('vat_payer').eq('id', inv.company_id).maybeSingle(),
    supabase
      .from('sales_invoices')
      .select('id, number, issue_date, exchange_rate, exchange_rate_date, exchange_rate_table')
      .eq('company_id', inv.company_id)
      .in(
        'id',
        list.map(a => a.id),
      )
      .limit(list.length),
  ])
  const error = company.error ?? advances.error
  if (error) throw new Error(error.message)
  const vatPayer = company.data?.vat_payer !== false
  return list.map(a => {
    const z = advances.data?.find(r => r.id === a.id)
    return {
      id: a.id,
      advance: z?.number || a.number || 'bez numeru',
      amount: advanceValue(a, vatPayer),
      payment_date: z?.issue_date ?? '',
      exchange_rate: z?.exchange_rate ?? null,
      exchange_rate_date: z?.exchange_rate_date ?? null,
      exchange_rate_table: z?.exchange_rate_table ?? null,
    }
  })
}

/**
 * GET /api/invoicing/invoices/[id]/fx — rozliczenie walutowe faktury: wpłaty po kursie z dnia zapłaty
 * i różnice kursowe zrealizowane. Brakujący kurs wpłaty pobiera i zapisuje przy wpłacie (sales_invoice_payments.exchange_rate*).
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const inv = await loadInvoice(id)
  if (!inv) return NextResponse.json({ error: FT_UI.errNotFound }, { status: 404 })
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  const currency = String(inv.currency ?? FT_HOME_CURRENCY)
  if (currency === FT_HOME_CURRENCY) return NextResponse.json({ foreign: false })
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('sales_invoice_payments')
    .select('id, amount, payment_date, exchange_rate, exchange_rate_date, exchange_rate_table')
    .eq('invoice_id', id)
    .order('payment_date')
  // Baza bez migracji (brak kolumn kursu przy wpłacie): rozliczenie bez zapisu kursów
  const rows: FxPayment[] = error
    ? (((
        await supabase
          .from('sales_invoice_payments')
          .select('id, amount, payment_date')
          .eq('invoice_id', id)
          .order('payment_date')
      ).data ?? []) as FxPayment[])
    : ((data ?? []) as FxPayment[])
  for (const p of rows) {
    if (Number(p.exchange_rate) || !p.payment_date) continue
    try {
      const r = await fetchHomeRate(currency, p.payment_date)
      p.exchange_rate = r.rate
      p.exchange_rate_date = r.date
      p.exchange_rate_table = r.table
      if (!error && p.id)
        await supabase
          .from('sales_invoice_payments')
          .update({ exchange_rate: r.rate, exchange_rate_date: r.date, exchange_rate_table: r.table })
          .eq('id', p.id)
    } catch (e) {
      console.error('[fx] kurs wpłaty:', (e as Error).message)
    }
  }
  const summary = fxSettlement(Number(inv.exchange_rate), [
    ...(await settledAdvanceRows(inv, supabase)),
    ...rows.map(r => ({ ...r, amount: Number(r.amount) })),
  ])
  return NextResponse.json({
    foreign: true,
    currency,
    home_currency: FT_HOME_CURRENCY,
    source: FT_RATE_SOURCE.short,
    invoice_rate: Number(inv.exchange_rate) || null,
    invoice_rate_date: inv.exchange_rate_date ?? null,
    ...summary,
  })
}
