import { after, NextRequest, NextResponse } from 'next/server'
import { rememberSeen } from '@/lib/mail/contacts'
import { mailErrorResponse, noStore, requireMailAccount } from '@/lib/mail/api'
import { withMailSession } from '@/lib/mail/session'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** GET /api/poczta/accounts/[id]/messages?folder=&page=&q= — lista wiadomości folderu (najnowsze pierwsze), wyszukiwanie na serwerze. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireMailAccount(id)
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const folder = (sp.get('folder') || (g.account.provider === 'microsoft' ? 'inbox' : 'INBOX')).slice(0, 500)
  const page = Math.max(0, Math.min(500, Number(sp.get('page')) || 0))
  try {
    const res = await withMailSession(g.account, s => s.list(folder, page, sp.get('q')), 'lista')
    // Podpowiedzi adresów przy pisaniu maila: nadawcy i adresaci z listy trafiają do książki adresowej osoby
    const userId = g.user.id
    const own = g.account.email
    after(() =>
      rememberSeen(
        userId,
        res.items.flatMap(m => [m.from, ...(m.to ?? [])]),
        [own],
      ),
    )
    return NextResponse.json(res, noStore)
  } catch (e) {
    return mailErrorResponse(e)
  }
}
