import { NextRequest, NextResponse } from 'next/server'
import { commGuard } from '@/lib/client-comm/guard'
import { buyPackageFromBalance, companyBillingView, requestTopup } from '@/lib/comm-billing/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET – Ustawienia → Komunikacja z klientami → Saldo i pakiety: saldo, pakiety, zużycie, historia doładowań. */
export async function GET(request: NextRequest) {
  const g = await commGuard(request.nextUrl.searchParams.get('company_id'), 'view')
  if (g.error) return g.error
  const month = request.nextUrl.searchParams.get('month')
  const view = await companyBillingView(g.companyId, month && /^\d{4}-\d{2}$/.test(month) ? month : undefined).catch(
    e => ({ error: safeErrorText(e) }),
  )
  if ('error' in view) return NextResponse.json({ error: view.error }, { status: 500 })
  return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store' } })
}

/**
 * POST – zakup pakietu z salda (action 'buy', nonce z przeglądarki chroni przed podwójnym kliknięciem)
 * albo zamówienie doładowania / pakietu na fakturę (action 'request'). Tylko Właściciel/Administrator.
 */
export async function POST(request: NextRequest) {
  const b = await request.json().catch(() => ({}))
  const g = await commGuard(b.company_id, 'manage')
  if (g.error) return g.error
  if (g.isSuperAdmin) return NextResponse.json({ error: 'Superadmin nie kupuje w imieniu firmy' }, { status: 403 })
  if (b.action === 'buy') {
    const nonce = String(b.nonce ?? '')
      .replace(/[^a-zA-Z0-9-]/g, '')
      .slice(0, 64)
    if (nonce.length < 8) return NextResponse.json({ error: 'nonce' }, { status: 400 })
    const r = await buyPackageFromBalance(g.companyId, String(b.package_id ?? ''), nonce, g.user.id)
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 400 })
  }
  if (b.action === 'request') {
    const kind = b.kind === 'package' ? 'package' : 'topup'
    const r = await requestTopup(
      g.companyId,
      { kind, amount: Number(String(b.amount ?? '').replace(',', '.')), packageId: b.package_id },
      g.user,
    )
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 400 })
  }
  return NextResponse.json({ error: 'action' }, { status: 400 })
}
