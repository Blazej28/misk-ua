import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { cleanPricing, getPricing } from '@/lib/billing/usage'

export const dynamic = 'force-dynamic'

/** GET /api/billing/pricing?company_id=… → cennik zużycia wystawcy faktur cyklicznych. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  return NextResponse.json({ pricing: await getPricing(companyId!) })
}

/** PUT /api/billing/pricing { company_id, ...ceny netto } → zapis cennika (właściciel/administrator lub superadmin). */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyAdmin(companyId)
  if (g.error) return g.error
  const p = cleanPricing(body)
  if ('error' in p) return NextResponse.json({ error: p.error }, { status: 400 })
  const { error } = await createServiceRoleClient()
    .from('usage_pricing')
    .upsert({ company_id: companyId, ...p, updated_by: g.user.id, updated_at: new Date().toISOString() })
  if (error) {
    const missing = /does not exist|Could not find the table|schema cache/i.test(error.message)
    return NextResponse.json({ error: missing ? 'Brak tabeli cennika. Uruchom skrypt 037-whatsapp-zuzycie.sql.' : error.message }, { status: 500 })
  }
  return NextResponse.json({ pricing: p })
}
