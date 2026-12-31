import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { SHOP_ACCESS } from '@/lib/ecommerce/access'
import { listConnections, postProcess, syncConnection } from '@/lib/ecommerce/server'
import { shopFail } from '../_shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** POST /api/ecommerce/sync — { companyId, connectionId? } „Pobierz teraz” (bez connectionId: wszystkie połączenia + łączenie). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { ...SHOP_ACCESS, write: true })
  if (g.error) return g.error
  try {
    const conns = await listConnections(companyId!)
    const ids = typeof body.connectionId === 'string' ? [body.connectionId] : conns.map(c => c.id)
    if (typeof body.connectionId === 'string' && !conns.some(c => c.id === body.connectionId))
      return jsonError(404, 'Підключення не знайдено')
    let orders = 0
    let ops = 0
    const errors: string[] = []
    const deadline = Date.now() + 200_000
    for (const id of ids) {
      if (Date.now() > deadline) break
      try {
        const r = await syncConnection(companyId!, id)
        orders += r.orders
        ops += r.ops
      } catch (e) {
        errors.push((e as Error).message)
      }
    }
    const linked = await postProcess(companyId!, g.access.user.id)
    return NextResponse.json({ orders, ops, linked, errors, connections: conns.length })
  } catch (e) {
    return shopFail(e)
  }
}
