import { NextRequest, NextResponse } from 'next/server'
import { logAccessEvent, personOf } from '@/lib/access-history'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { mailErrorResponse, noStore, requireMailUser } from '@/lib/mail/api'
import { setMemberMailboxes, teamMailboxes } from '@/lib/mail/team-access'
import { parseMailGrants } from '@/lib/mail/team-access-core'

export const dynamic = 'force-dynamic'

/** Zarządzający zespołem firmy, bez podglądu „jako użytkownik” (cudzej poczty nie udostępnia nikt poza właścicielem). */
async function guard(companyId: string, write: boolean) {
  const g = await requireMailUser()
  if (g.error) return { error: g.error }
  return requireCompanyAccess(companyId, { view: 'team', write })
}

/** GET /api/team/mailboxes?companyId= – skrzynki e-mail firmy i kto je widzi (bez haseł i treści). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId') ?? ''
  const g = await guard(companyId, false)
  if (g.error) return g.error
  try {
    const mailboxes = await teamMailboxes(companyId, g.access.user.id)
    return NextResponse.json({ success: true, mailboxes }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}

/** PUT /api/team/mailboxes { companyId, userId, mailboxes: [{ id, level: 'none'|'view'|'full' }] } – tylko własne skrzynki. */
export async function PUT(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as { companyId?: unknown; userId?: unknown; mailboxes?: unknown }
  const companyId = typeof b.companyId === 'string' ? b.companyId : ''
  const g = await guard(companyId, true)
  if (g.error) return g.error
  const { user } = g.access
  try {
    const userId = typeof b.userId === 'string' ? b.userId : ''
    const changes = await setMemberMailboxes(user.id, companyId, userId, parseMailGrants(b.mailboxes))
    if (changes.length)
      await logAccessEvent({
        companyId,
        action: 'changed',
        actor: { id: user.id, name: user.name },
        target: await personOf(userId),
        details: { mailboxes: changes },
      })
    return NextResponse.json({ success: true, mailboxes: await teamMailboxes(companyId, user.id) }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}
