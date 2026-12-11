import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { isTeamAdminRole } from '@/lib/team'
import { SHOP_ACCESS } from '@/lib/ecommerce/access'
import { deleteConnection, listConnections, saveMarketplaceConnection, savePaypalConnection, updateConnection } from '@/lib/ecommerce/server'
import { isDate, shopFail } from '../_shared'

export const dynamic = 'force-dynamic'

/** GET /api/ecommerce/connections?companyId= — połączenia (bez kluczy). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, SHOP_ACCESS)
  if (g.error) return g.error
  try {
    return NextResponse.json(
      {
        can_manage: g.access.isSuperAdmin || isTeamAdminRole(g.access.role),
        connections: await listConnections(companyId!),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return shopFail(e)
  }
}

/**
 * POST /api/ecommerce/connections (właściciel / administrator):
 *   { companyId, platform: 'prom', token } | { companyId, platform: 'rozetka', login, password } | { companyId, platform: 'paypal', client_id, secret }
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await guardCompanyAdmin(companyId)
  if (g.error) return g.error
  const text = (k: string) => (typeof body[k] === 'string' ? (body[k] as string).trim() : '')
  try {
    if (body.platform === 'prom') {
      const token = text('token')
      if (token.length < 20) return jsonError(400, 'Вставте API-токен з кабінету Prom.ua (Налаштування → Керування API)')
      return NextResponse.json({ ok: true, id: await saveMarketplaceConnection(companyId!, g.user.id, 'prom', '', token) })
    }
    if (body.platform === 'rozetka') {
      const login = text('login')
      const password = typeof body.password === 'string' ? body.password : ''
      if (!login || !password) return jsonError(400, 'Вкажіть логін і пароль кабінету продавця Rozetka')
      return NextResponse.json({ ok: true, id: await saveMarketplaceConnection(companyId!, g.user.id, 'rozetka', login, password) })
    }
    if (body.platform !== 'paypal') return jsonError(400, 'Невідомий майданчик')
    const clientId = text('client_id')
    const secret = text('secret')
    if (clientId.length < 20 || secret.length < 20) return jsonError(400, 'Вставте Client ID і Secret застосунку PayPal (Live) з developer.paypal.com')
    return NextResponse.json({ ok: true, id: await savePaypalConnection(companyId!, g.user.id, clientId, secret) })
  } catch (e) {
    return shopFail(e)
  }
}

/** PATCH /api/ecommerce/connections — { companyId, id, settings?, sync_from? } (właściciel / administrator). */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await guardCompanyAdmin(companyId)
  if (g.error) return g.error
  if (typeof body.id !== 'string') return jsonError(400, 'Немає підключення')
  const syncFrom = body.sync_from === undefined ? undefined : isDate(body.sync_from) ? body.sync_from : null
  try {
    await updateConnection(companyId!, body.id, { settings: (body.settings as Record<string, string> | undefined) ?? undefined, sync_from: syncFrom })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return shopFail(e)
  }
}

/** DELETE /api/ecommerce/connections?companyId=&id= — odłączenie (zamówienia i operacje zostają). */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await guardCompanyAdmin(companyId)
  if (g.error) return g.error
  const id = sp.get('id')
  if (!id) return jsonError(400, 'Немає підключення')
  try {
    await deleteConnection(companyId!, id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return shopFail(e)
  }
}
