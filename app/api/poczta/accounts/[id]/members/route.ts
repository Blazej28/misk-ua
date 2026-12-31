import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { getMailAccess, mailShareCandidates, publicForAccess, setMailMembers } from '@/lib/mail/accounts'
import { mailErrorResponse, noStore, requireMailAccount } from '@/lib/mail/api'
import { MT } from '@/lib/mail/texts'
import { MailError } from '@/lib/mail/types'

export const dynamic = 'force-dynamic'

/** Udostępnianie skrzynki: tylko właściciel, tylko skrzynka firmowa (nie prywatna), tylko osobom wybranej firmy. */
async function guard(id: string, companyId: string | null) {
  const g = await requireMailAccount(id)
  if (g.error) return g
  if (g.access.role !== 'owner') return { error: mailErrorResponse(new MailError(MT.errShareOwner, 403)) }
  if (g.account.is_private) return { error: mailErrorResponse(new MailError(MT.errSharePrivate, 400)) }
  // Skrzynkę udostępnia jej właściciel (własne konto pocztowe, nie dane firmy) – także osoba z rolą podglądu
  const ca = await requireCompanyAccess(companyId, { write: false })
  if (ca.error) return ca
  return { ...g, companyId: companyId! }
}

/** GET /api/poczta/accounts/[id]/members?companyId= — osoby firmy, którym można udostępnić skrzynkę (member = ma dostęp). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guard(id, request.nextUrl.searchParams.get('companyId'))
  if (g.error) return g.error
  try {
    return NextResponse.json({ people: await mailShareCandidates(g.user.id, id, g.companyId) }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}

/** PUT /api/poczta/accounts/[id]/members — { companyId, userIds: [] } (pusta lista = skrzynka tylko dla właściciela). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const b = (await request.json().catch(() => ({}))) as { companyId?: unknown; userIds?: unknown }
  const g = await guard(id, typeof b.companyId === 'string' ? b.companyId : null)
  if (g.error) return g.error
  try {
    const ids = Array.isArray(b.userIds)
      ? b.userIds.filter((x): x is string => typeof x === 'string').slice(0, 100)
      : []
    await setMailMembers(g.user.id, id, g.companyId, ids)
    const account = await publicForAccess(g.user.id, await getMailAccess(g.user.id, id))
    return NextResponse.json(
      { ok: true, account, people: await mailShareCandidates(g.user.id, id, g.companyId) },
      noStore,
    )
  } catch (e) {
    return mailErrorResponse(e)
  }
}
