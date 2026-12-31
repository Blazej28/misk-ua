import { NextRequest, NextResponse } from 'next/server'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'
import { replyToInboundEmail } from '@/lib/email/inbound'
import { isTeamAdminRole } from '@/lib/team'

export const dynamic = 'force-dynamic'

/**
 * POST /api/documents/email-inbox/reply { companyId, logId, text } – odpowiedź nadawcy maila odebranego na adres firmy
 * (Moje dokumenty → „Ostatnie maile” → „Odpowiedz”). Adresat zawsze = nadawca tego maila.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    companyId?: string
    logId?: string
    text?: string
    signatureUserId?: string | null
  }
  const g = await requireMiskInbox(body.companyId ?? null, { write: true })
  if (g.error) return g.error
  if (!g.granted && !g.access.isSuperAdmin && !g.access.permissions.some(p => p === 'invoices' || p === 'documents')) {
    return NextResponse.json({ error: 'Brak uprawnień do dokumentów w tej firmie.' }, { status: 403 })
  }
  // Stopka innej osoby (np. Właściciel odpisuje stopką handlowca) – tylko Właściciel, Administrator albo superadmin
  const sigUser = typeof body.signatureUserId === 'string' && body.signatureUserId ? body.signatureUserId : null
  if (
    sigUser &&
    sigUser !== 'none' &&
    sigUser !== g.access.user.id &&
    !g.access.isSuperAdmin &&
    !isTeamAdminRole(g.access.role)
  ) {
    return NextResponse.json(
      { error: 'Stopkę innej osoby może wybrać tylko Właściciel albo Administrator.' },
      { status: 403 },
    )
  }
  const r = await replyToInboundEmail({
    companyId: body.companyId!,
    logId: String(body.logId ?? ''),
    text: String(body.text ?? ''),
    user: { id: g.access.user.id, name: g.access.user.name, email: g.access.user.email },
    signatureUserId: sigUser,
  })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}
