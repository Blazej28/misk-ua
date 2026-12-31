import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { buildViuDo, ossRateDate, quarterBounds, viuDoDeadline, type OssInvoiceRow } from '@/lib/invoicing/oss'
import { getEcbRateOnOrAfter } from '@/lib/invoicing/ecb'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const shift = (iso: string, days: number) =>
  new Date(new Date(iso + 'T12:00:00Z').getTime() + days * 86400000).toISOString().slice(0, 10)

/**
 * GET /api/vat-oss?company_id&quarter=RRRR-Qn[&rate_PLN=4.25…]
 * Zestawienie do deklaracji VIU-DO (procedura OSS): faktury z aplikacji wystawione w procedurze OSS,
 * wg kraju konsumpcji, rodzaju (usługi / towary) i stawki, w euro po kursie EBC z ostatniego dnia kwartału.
 * Kurs można podać ręcznie (rate_<WALUTA>), gdy EBC nie odpowiada.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const quarter = sp.get('quarter') ?? ''
  const b = quarterBounds(quarter)
  if (!b) return NextResponse.json({ error: 'Podaj kwartał w formacie RRRR-Qn' }, { status: 400 })
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await allRows(
    supabase
      .from('sales_invoices')
      .select(
        'id, number, kind, issue_date, sale_date, currency, oss_country, oss_supply, vat_breakdown, corrected_issue_date',
      )
      .eq('company_id', companyId!)
      .eq('status', 'issued')
      .neq('kind', 'PRO')
      .not('oss_country', 'is', null)
      .gte('issue_date', shift(b.from, -92))
      .lte('issue_date', shift(b.to, 92))
      .order('issue_date'),
  )
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })

  // Okres: data sprzedaży (dostawy / wykonania usługi); zaliczka i korekta — data wystawienia
  const rows = ((data ?? []) as OssInvoiceRow[]).filter(r => {
    const d = r.kind === 'ZAL' || r.kind.startsWith('KOR') ? r.issue_date : r.sale_date || r.issue_date
    return d >= b.from && d <= b.to
  })

  const rateDate = ossRateDate(quarter)
  const currencies = [...new Set(rows.map(r => (r.currency || 'UAH').toUpperCase()))].filter(c => c !== 'EUR')
  const rates: Record<string, number> = {}
  const rateInfo: { currency: string; rate: number | null; date: string | null; manual: boolean; error?: string }[] = []
  for (const c of currencies) {
    const manual = Number(String(sp.get(`rate_${c}`) ?? '').replace(',', '.'))
    if (manual > 0) {
      rates[c] = manual
      rateInfo.push({ currency: c, rate: manual, date: null, manual: true })
      continue
    }
    try {
      const r = await getEcbRateOnOrAfter(c, rateDate)
      rates[c] = r.rate
      rateInfo.push({ currency: c, rate: r.rate, date: r.date, manual: false })
    } catch (e) {
      rateInfo.push({ currency: c, rate: null, date: null, manual: false, error: safeErrorText(e) })
    }
  }

  const summary = buildViuDo(quarter, rows, rates)
  return NextResponse.json({ ...summary, deadline: viuDoDeadline(quarter), rateDate, rates: rateInfo })
}
