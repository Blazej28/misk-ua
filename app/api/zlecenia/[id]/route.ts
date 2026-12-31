import { NextRequest, NextResponse } from 'next/server'
import { readBody } from '@/lib/vehicle-history/api'
import { guardOrderRow, result } from '@/lib/service-orders/api'
import { deleteOrder, orderDetails, updateOrder } from '@/lib/service-orders/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** GET — karta zlecenia z częściami, robocizną i towarami z magazynu do wyboru. */
export async function GET(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardOrderRow('service_orders', id)
  if (g.error) return g.error
  const r = await orderDetails(g.companyId, id)
  return r ? result(r) : NextResponse.json({ error: 'Nie znaleziono.' }, { status: 404 })
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardOrderRow('service_orders', id, true)
  return g.error ?? result(await updateOrder(g.companyId, id, await readBody(request)))
}

export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardOrderRow('service_orders', id, true)
  return g.error ?? result(await deleteOrder(g.companyId, id))
}
