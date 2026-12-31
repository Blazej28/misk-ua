import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadMoves } from '@/lib/warehouse/store'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/warehouse/[id]?company_id=… — historia ruchów pozycji magazynu. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'warehouse')
  if (g.error) return g.error
  try {
    return NextResponse.json({ moves: await loadMoves(companyId!, id) })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
