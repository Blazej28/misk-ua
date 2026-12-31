import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { WZ_ACCESS } from '@/lib/purchases/wz-access'
import { linkAndApplyQuietly } from '@/lib/purchases/wz-server'
import type { WzCheck } from '@/lib/purchases/wz-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/purchases/wz/approve?companyId=…
 * Faktury zakupowe z powiązanymi WZ, których rozliczenie czeka na zatwierdzenie księgowej (wz_status = proposed),
 * z numerami WZ i wynikiem porównania.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, WZ_ACCESS)
  if (g.error) return g.error
  if (g.access.ownOnly) return NextResponse.json({ invoices: [] })
  await linkAndApplyQuietly(companyId!)
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('ksef_imported_invoices')
    .select(
      'id, invoice_number, issue_date, seller_name, net_amount, gross_amount, currency, wz_check, notes:received_delivery_notes!received_delivery_notes_invoice_id_fkey(id, number)',
    )
    .eq('company_id', companyId!)
    .eq('subject_type', 'Subject2')
    .eq('wz_status', 'proposed')
    .order('issue_date', { ascending: false })
    .limit(300)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  const invoices = (data ?? [])
    .filter(i => ((i.notes ?? []) as unknown[]).length)
    .map(i => {
      const check = i.wz_check as WzCheck | null
      const { wz_check: _c, ...rest } = i
      return { ...rest, issues: check ? check.issues.length : null }
    })
  return NextResponse.json({ invoices }, { headers: { 'Cache-Control': 'no-store' } })
}
