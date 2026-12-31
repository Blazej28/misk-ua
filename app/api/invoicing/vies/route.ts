import { signVies } from '@/lib/invoicing/vies-sign'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { checkVies } from '@/lib/invoicing/vies'
import { FT_HOME_COUNTRY } from '@/lib/invoicing/foreign-trade-country'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/invoicing/vies — body { company_id, country, number, invoice_id? }.
 * Sprawdza numer VAT UE nabywcy w VIES (z numerem konsultacji, gdy firma ma NIP).
 * Z invoice_id zapisuje wynik przy szkicu faktury (vies_*), żeby był dowodem przy WDT / usługach art. 28b.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, undefined, false)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  // UA: Ukraina nie jest w UE – zapytanie VIES bez numeru wnioskodawcy (bez numeru konsultacji); tylko nabywcy z UE
  let result
  try {
    result = await checkVies(String(body.country ?? ''), String(body.number ?? ''), null)
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 400 })
  }
  if (typeof body.invoice_id === 'string' && body.invoice_id) {
    const { error } = await supabase
      .from('sales_invoices')
      .update({
        vies_status: result.status,
        vies_checked_at: result.checkedAt,
        vies_request_id: result.requestId,
        vies_name: result.name,
        vies_address: result.address,
      })
      .eq('id', body.invoice_id)
      .eq('company_id', companyId!)
      .eq('status', 'draft')
    if (error) console.error('[vies] zapis przy fakturze:', error.message)
  }
  // Podpis wyniku: zapis faktury przyjmie pola VIES tylko z tym podpisem (A-L5, przegląd 15.12)
  const sig = signVies(
    {
      vies_status: result.status,
      vies_checked_at: result.checkedAt,
      vies_request_id: result.requestId,
      vies_name: result.name,
      vies_address: result.address,
    },
    String(body.country ?? ''),
    String(body.number ?? ''),
  )
  return NextResponse.json({ ...result, sig })
}
