import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { cleanPricing, getPricing } from '@/lib/billing/usage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { billingCompany } from '@/lib/billing/seller'

export const dynamic = 'force-dynamic'

/** Obsługa programu MiSK (Goldfish) ustawia stawki wystawcy faktur za program, choć nie należy do jego firmy. */
async function serviceOnSeller(companyId: string | null) {
  if (!companyId) return null
  const s = await requireServiceAccess()
  if (s.error || s.superAdmin) return null
  const seller = await billingCompany()
  return seller?.id === companyId ? s : null
}

/** GET /api/billing/pricing?company_id=… → cennik zużycia wystawcy faktur cyklicznych. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = (await serviceOnSeller(companyId)) ?? (await guardCompany(companyId, undefined, 'invoices'))
  if (g.error) return g.error
  return NextResponse.json({ pricing: await getPricing(companyId!) })
}

/** PUT /api/billing/pricing { company_id, ...ceny netto } → zapis cennika (właściciel/administrator lub superadmin). */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = (await serviceOnSeller(companyId)) ?? (await guardCompanyAdmin(companyId))
  if (g.error) return g.error
  const p = cleanPricing(body)
  if ('error' in p) return NextResponse.json({ error: p.error }, { status: 400 })
  const { error } = await createServiceRoleClient()
    .from('usage_pricing')
    .upsert({ company_id: companyId, ...p, updated_by: g.user.id, updated_at: new Date().toISOString() })
  if (error) {
    const missing = /does not exist|Could not find the table|schema cache/i.test(error.message)
    return NextResponse.json(
      {
        error: missing ? 'Brak tabeli cennika. Uruchom skrypt 037-whatsapp-zuzycie.sql.' : safeErrorText(error.message),
      },
      { status: safeErrorStatus(error.message) },
    )
  }
  return NextResponse.json({ pricing: p })
}
