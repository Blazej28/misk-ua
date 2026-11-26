import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { normalizeHex } from '@/lib/brand-color'

export const dynamic = 'force-dynamic'

/** GET /api/company-brand?companyId=… — kolor firmy (null = standardowy). Brak kolumny w bazie = standard. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const { data, error } = await createServiceRoleClient().from('companies').select('brand_color').eq('id', companyId!).maybeSingle()
  const color = error ? null : normalizeHex((data as { brand_color?: string | null } | null)?.brand_color)
  return NextResponse.json({ success: true, color }, { headers: { 'Cache-Control': 'no-store' } })
}

/** PUT /api/company-brand { companyId, color: '#rrggbb' | null } — zmienia Właściciel/Administrator firmy albo superadmin. */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  if (!(g.access.isSuperAdmin || isTeamAdminRole(g.access.role))) return jsonError(403, 'Kolorystykę zmienia administrator firmy')
  const color = body?.color === null ? null : normalizeHex(body?.color)
  if (body?.color !== null && !color) return jsonError(400, 'Podaj kolor w formacie #rrggbb')
  const { error } = await createServiceRoleClient()
    .from('companies')
    .update({ brand_color: color, updated_at: new Date().toISOString() })
    .eq('id', companyId!)
  if (error) return jsonError(500, /brand_color|schema cache|column/i.test(error.message) ? 'Brak kolumny w bazie. Uruchom skrypt scripts/073-kolor-firmy-i-personalizacja-demo.sql.' : 'Nie udało się zapisać koloru')
  return NextResponse.json({ success: true, color })
}
