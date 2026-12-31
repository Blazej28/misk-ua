import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { cleanLevels, dbError, text } from '@/lib/produkcja/server'

export const dynamic = 'force-dynamic'

/** PUT /api/produkcja/zamowienia/ustawienia — progi zatwierdzania i lista MPK (Właściciel albo Administrator). */
export async function PUT(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { module: 'purchase_orders', permission: 'documents', write: true })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && g.access.role !== 'company_owner' && g.access.role !== 'company_admin') {
    return NextResponse.json({ error: 'Progi zatwierdzania ustawia Właściciel albo Administrator' }, { status: 403 })
  }
  const levels = cleanLevels(b.levels)
  const cost_centers = (Array.isArray(b.cost_centers) ? b.cost_centers : [])
    .map(c => text(c, 100))
    .filter(Boolean)
    .slice(0, 100)
  const { error } = await createServiceRoleClient()
    .from('purchase_order_settings')
    .upsert({
      company_id: companyId,
      levels,
      cost_centers: [...new Set(cost_centers)],
      updated_at: new Date().toISOString(),
    })
  if (error) return dbError(error.message)
  return NextResponse.json({ levels, cost_centers })
}
