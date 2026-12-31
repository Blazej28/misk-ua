import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { guardCompany, guardCompanyAdmin, dbError } from '@/lib/invoicing/api-guard'
import { cleanDepartmentName } from '@/lib/invoicing/product-departments'
import { loadDepartments } from '@/lib/invoicing/product-departments-server'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/product-departments?company_id=… — działy cennika firmy i czy wolno nimi zarządzać. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const a = await requireCompanyAccess(companyId)
  const canManage = !a.error && (a.access.isSuperAdmin || isTeamAdminRole(a.access.role))
  return NextResponse.json({
    departments: await loadDepartments(companyId!),
    can_manage: canManage,
  })
}

/** POST /api/invoicing/product-departments — nowy dział (tylko właściciel / administrator firmy). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = body.company_id as string | undefined
  const g = await guardCompanyAdmin(companyId)
  if (g.error) return g.error
  const name = cleanDepartmentName(body.name)
  if (!name) return NextResponse.json({ error: 'Podaj nazwę działu' }, { status: 400 })
  const existing = await loadDepartments(companyId!)
  if (existing.some(d => d.name.toLowerCase() === name.toLowerCase()))
    return NextResponse.json({ error: 'Taki dział już jest' }, { status: 409 })
  if (existing.length >= 30) return NextResponse.json({ error: 'Firma może mieć najwyżej 30 działów' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const sort = Math.max(0, ...existing.filter(d => !d.is_fallback).map(d => d.sort)) + 1
  // Pierwszy dział w firmie: od razu dział zapasowy „Inne” dla pozycji, które nigdzie nie pasują
  const rows = [{ company_id: companyId, name, sort, created_by: g.user.id }]
  if (!existing.length && name.toLowerCase() !== 'inne')
    rows.push({
      company_id: companyId,
      name: 'Inne',
      sort: 99,
      created_by: g.user.id,
      is_fallback: true,
    } as never)
  const { error } = await supabase.from('product_departments').insert(rows)
  if (error) return dbError(error.message)
  return NextResponse.json({ departments: await loadDepartments(companyId!) })
}
