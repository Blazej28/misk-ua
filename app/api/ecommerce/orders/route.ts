import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { SHOP_ACCESS, SHOP_INVOICE_ACCESS } from '@/lib/ecommerce/access'
import { invoicesForOrders, listOrders, setOrderIgnored, unlinkOrderInvoice } from '@/lib/ecommerce/server'
import { isDate, shopFail } from '../_shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** GET /api/ecommerce/orders?companyId=&from=&to= — zamówienia z platform z powiązaną fakturą. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, SHOP_ACCESS)
  if (g.error) return g.error
  const from = sp.get('from')
  const to = sp.get('to')
  if (!isDate(from) || !isDate(to) || from > to) return jsonError(400, 'Виберіть правильний період (від – до)')
  try {
    return NextResponse.json(
      { orders: await listOrders(companyId!, from, to) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return shopFail(e)
  }
}

/**
 * POST /api/ecommerce/orders — { companyId, action, ids?, id? }
 *   action 'invoices' (ids, issue: bool) – faktury do zamówień (szkice albo od razu wystawione),
 *   'ignore' / 'unignore' (id), 'unlink' (id) – odpięcie faktury od zamówienia.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { ...SHOP_INVOICE_ACCESS, write: true })
  if (g.error) return g.error
  try {
    if (body.action === 'invoices') {
      const ids = Array.isArray(body.ids)
        ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 500)
        : []
      if (!ids.length) return jsonError(400, 'Позначте замовлення')
      return NextResponse.json(await invoicesForOrders(companyId!, g.access.user.id, ids, body.issue === true))
    }
    if (typeof body.id !== 'string') return jsonError(400, 'Немає замовлення')
    if (body.action === 'ignore' || body.action === 'unignore')
      await setOrderIgnored(companyId!, body.id, body.action === 'ignore')
    else if (body.action === 'unlink') await unlinkOrderInvoice(companyId!, body.id)
    else return jsonError(400, 'Невідома дія')
    return NextResponse.json({ ok: true })
  } catch (e) {
    return shopFail(e)
  }
}
