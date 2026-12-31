import { loadCashReports } from '@/lib/cash-register/server'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { currentMonth, shiftMonth, monthRange } from '@/lib/months'
import { saleDay, saleOrIssueFilter } from '@/lib/invoicing/sale-period'
import { ksefHasSaleDate } from '@/lib/invoicing/sale-date-column'
import { ensureTaxHistory } from '@/lib/tax/history'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/** Wszystkie wiersze zapytania, stronami po 1000 (limit odpowiedzi bazy). */
async function allPages<T>(
  page: (from: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<{ data: T[] }> {
  const out: T[] = []
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await page(from)
    if (error) break
    out.push(...(data ?? []))
    if ((data ?? []).length < 1000) break
  }
  return { data: out }
}

/**
 * GET /api/client/settlements?company_id=…&months=12
 * Rozliczenia klienta miesiąc po miesiącu (od bieżącego wstecz): status miesiąca,
 * podatki i składki z tax_obligations, liczba faktur sprzedaży i zakupów.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'finance')
  if (g.error) return g.error
  const count = Math.min(24, Math.max(1, Number(sp.get('months')) || 12))

  const now = currentMonth()
  const oldest = shiftMonth(now, -(count - 1))
  const from = monthRange(oldest).from
  const to = monthRange(now).to
  const supabase = createServiceRoleClient()
  const ksefSale = await ksefHasSaleDate(supabase)

  const [checklists, taxes, salesOwn, purchases, salesKsef] = await Promise.all([
    supabase
      .from('monthly_checklists')
      .select('month, month_status, client_confirmed_complete')
      .eq('company_id', companyId!)
      .gte('month', oldest)
      .lte('month', now),
    allRows(
      supabase
        .from('tax_obligations')
        .select('month, tax_type, amount, status, due_date')
        .eq('company_id', companyId!)
        .not('sent_at', 'is', null)
        .gte('month', oldest)
        .lte('month', now),
    ),
    allPages(p =>
      supabase
        .from('sales_invoices')
        .select('issue_date, sale_date, gross_total, status, ksef_number')
        .eq('company_id', companyId!)
        .or(saleOrIssueFilter(from, to))
        .neq('status', 'cancelled')
        .neq('kind', 'PRO')
        .order('id')
        .range(p, p + 999),
    ),
    // Zakupy jak w kafelku „Zakupy” na pulpicie: wszystkie źródła, bez ukrytych i odrzuconych; strony po 1000
    // (baza zwraca najwyżej 1000 wierszy, a firma ma ich w roku więcej – starsze miesiące wychodziły zaniżone)
    allPages(p =>
      supabase
        .from('ksef_imported_invoices')
        .select('issue_date')
        .eq('company_id', companyId!)
        .eq('subject_type', 'Subject2')
        .not('review_status', 'in', '(hidden,rejected)')
        .gte('issue_date', from)
        .lte('issue_date', to)
        .order('id')
        .range(p, p + 999),
    ),
    allPages(p =>
      supabase
        .from('ksef_imported_invoices')
        .select(
          (ksefSale
            ? 'issue_date, sale_date, ksef_number'
            : 'issue_date, ksef_number') as 'issue_date, sale_date, ksef_number',
        )
        .eq('company_id', companyId!)
        .eq('subject_type', 'Subject1')
        .neq('review_status', 'hidden')
        .or(saleOrIssueFilter(from, to, ksefSale))
        .order('id')
        .range(p, p + 999),
    ),
  ])

  const { reports: cash } = await loadCashReports(companyId!, { fromMonth: oldest, toMonth: now }).catch(() => ({
    reports: [],
  }))
  const ownKsef = new Set((salesOwn.data ?? []).map(r => r.ksef_number).filter(Boolean))
  const sales = {
    data: [
      ...(salesOwn.data ?? []),
      ...(salesKsef.data ?? []).filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number)),
    ],
  }

  const months = Array.from({ length: count }, (_, i) => shiftMonth(now, -i)).map(month => {
    const cl = (checklists.data ?? []).find(c => c.month === month)
    const tx = (taxes.data ?? []).filter(t => t.month === month)
    const sum = (types: string[]) =>
      tx.filter(t => types.includes(t.tax_type)).reduce((s, t) => s + (Number(t.amount) || 0), 0)
    // Sprzedaż miesiąca wg daty sprzedaży (gdy brak – data wystawienia)
    const s = (sales.data ?? []).filter(r => saleDay(r).startsWith(month))
    const p = (purchases.data ?? []).filter(r => String(r.issue_date).startsWith(month))
    return {
      month,
      month_status: cl?.month_status ?? null,
      confirmed: !!cl?.client_confirmed_complete,
      vat: sum(['VAT']),
      pit: sum(['PIT', 'PIT4']),
      cit: sum(['CIT']),
      zus: sum(['ZUS', 'ZUS_SPOLKA']),
      taxes_count: tx.length,
      taxes_paid: tx.length > 0 && tx.every(t => t.status === 'paid'),
      taxes_overdue: tx.some(t => t.status === 'overdue'),
      sales_count: s.length,
      cash_reports_count: cash.filter(c => c.period_month === month).length,
      cash_gross:
        Math.round(cash.filter(c => c.period_month === month).reduce((t, c) => t + c.gross_total, 0) * 100) / 100,
      purchases_count: p.length,
    }
  })

  return NextResponse.json({ months })
}
