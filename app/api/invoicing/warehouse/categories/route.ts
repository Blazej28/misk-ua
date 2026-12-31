import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { guardCompany, guardCompanyAdmin, dbError } from '@/lib/invoicing/api-guard'
import {
  WAREHOUSE_CATEGORIES_HINT,
  addWarehouseCategory,
  deleteWarehouseCategory,
  loadWarehouseCategories,
  renameWarehouseCategory,
  reorderWarehouseCategories,
} from '@/lib/warehouse/categories'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/warehouse/categories?company_id=… — kategorie magazynu firmy w kolejności i czy wolno nimi zarządzać. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'warehouse')
  if (g.error) return g.error
  try {
    const a = await requireCompanyAccess(companyId)
    const canManage = !a.error && (a.access.isSuperAdmin || isTeamAdminRole(a.access.role))
    return NextResponse.json({ ...(await loadWarehouseCategories(companyId!)), can_manage: canManage })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/**
 * POST /api/invoicing/warehouse/categories
 * action: add (name; każdy, kto może zmieniać magazyn) | rename (from, to) | delete (name, move_to) | reorder (names) — tylko administrator firmy.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g =
    body.action === 'add'
      ? await guardCompany(companyId, 'invoices', undefined, 'warehouse', true)
      : await guardCompanyAdmin(companyId, 'warehouse')
  if (g.error) return g.error
  try {
    let moved: number | undefined
    switch (body.action) {
      case 'add':
        await addWarehouseCategory(companyId!, g.user.id, body.name)
        break
      case 'rename':
        await renameWarehouseCategory(companyId!, g.user.id, body.from, body.to)
        break
      case 'delete':
        moved = await deleteWarehouseCategory(companyId!, g.user.id, body.name, body.move_to)
        break
      case 'reorder':
        await reorderWarehouseCategories(companyId!, g.user.id, body.names)
        break
      default:
        return apiError(400, 'unknown_operation')
    }
    return NextResponse.json({ ...(await loadWarehouseCategories(companyId!)), moved })
  } catch (e) {
    const m = (e as Error).message
    if (m === WAREHOUSE_CATEGORIES_HINT)
      return NextResponse.json({ error: safeErrorText(m) }, { status: safeErrorStatus(m) })
    if (/^(Podaj|Nie znaleziono)/.test(m)) return NextResponse.json({ error: safeErrorText(m) }, { status: 400 })
    return dbError(m)
  }
}
