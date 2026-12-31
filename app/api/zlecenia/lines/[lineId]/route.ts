import { NextRequest } from 'next/server'
import { readBody } from '@/lib/vehicle-history/api'
import { guardOrderRow, result } from '@/lib/service-orders/api'
import { deleteLine, updateLine } from '@/lib/service-orders/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ lineId: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { lineId } = await params
  const g = await guardOrderRow('service_order_lines', lineId, true)
  return g.error ?? result(await updateLine(g.companyId, lineId, await readBody(request)))
}

/** DELETE — usuwa pozycję; część pobrana z magazynu wraca na stan. */
export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { lineId } = await params
  const g = await guardOrderRow('service_order_lines', lineId, true)
  return g.error ?? result(await deleteLine(g.companyId, lineId))
}
