import { NextRequest, NextResponse } from 'next/server'
import { companyInboxAddress } from '@/lib/email/inbound'
import { noStore } from '@/lib/mail/api'
import { miskInboxPeople, requireMiskInbox, setMiskInboxAccess } from '@/lib/mail/misk-inbox'
import { MT } from '@/lib/mail/texts'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/poczta/misk-inbox?companyId=…[&people=1] – adres MiSK firmy jako skrzynka w Poczcie:
 * { available, address, open (maile do obróbki), canManage, people? (tylko Właściciel) }.
 * Brak dostępu = { available: false } (bez błędu – Poczta po prostu nie pokazuje tej skrzynki).
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await requireMiskInbox(companyId)
  if (g.error) return NextResponse.json({ available: false }, noStore)
  const [address, open] = await Promise.all([
    companyInboxAddress(companyId!),
    createServiceRoleClient()
      .from('email_inbound_log')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId!)
      .is('handled_at', null)
      .neq('status', 'processing')
      .then(
        r => r.count ?? 0,
        () => 0,
      ),
  ])
  if (!address) return NextResponse.json({ available: false }, noStore)
  const people = g.canManage && sp.get('people') === '1' ? await miskInboxPeople(companyId!) : undefined
  return NextResponse.json({ available: true, address, open, canManage: g.canManage, people }, noStore)
}

/** PUT /api/poczta/misk-inbox { companyId, changes: [{ userId, allowed: true|false|null }] } – tylko Właściciel firmy. */
export async function PUT(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as { companyId?: unknown; changes?: unknown }
  const companyId = typeof b.companyId === 'string' ? b.companyId : null
  const g = await requireMiskInbox(companyId, { write: true })
  if (g.error) return g.error
  if (!g.canManage) return NextResponse.json({ error: MT.miskManageOwner }, { status: 403 })
  const changes = (Array.isArray(b.changes) ? b.changes : []).filter(
    (c): c is { userId: string; allowed: boolean | null } =>
      !!c && typeof c.userId === 'string' && (typeof c.allowed === 'boolean' || c.allowed === null),
  )
  try {
    await setMiskInboxAccess(companyId!, g.access.user.id, changes)
    return NextResponse.json({ ok: true, people: await miskInboxPeople(companyId!) }, noStore)
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
