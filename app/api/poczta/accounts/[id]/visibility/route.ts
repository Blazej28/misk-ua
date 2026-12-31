import { NextRequest, NextResponse } from 'next/server'
import { setMailCompanies } from '@/lib/mail/accounts'
import { mailErrorResponse, noStore, requireMailAccount } from '@/lib/mail/api'
import { MT } from '@/lib/mail/texts'
import { MailError } from '@/lib/mail/types'

export const dynamic = 'force-dynamic'

/**
 * PUT /api/poczta/accounts/[id]/visibility { companyIds: [] } – w których firmach osoby skrzynka ma się pokazywać
 * w Poczcie (w pozostałych jej nie widać, połączenie zostaje). Tylko własna skrzynka firmowa.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id)
  if (g.error) return g.error
  if (g.access.role !== 'owner') return mailErrorResponse(new MailError(MT.errShareOwner, 403))
  if (g.account.is_private) return mailErrorResponse(new MailError(MT.errSharePrivate, 400))
  const b = (await request.json().catch(() => ({}))) as { companyIds?: unknown }
  // Brak listy (np. karta otwarta przed aktualizacją) nie może zdjąć skrzynki ze wszystkich firm
  if (!Array.isArray(b.companyIds)) return mailErrorResponse(new MailError(MT.errGeneric))
  const ids = b.companyIds.filter((x): x is string => typeof x === 'string').slice(0, 200)
  try {
    return NextResponse.json({ ok: true, shown_in: await setMailCompanies(g.user.id, id, ids) }, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}
