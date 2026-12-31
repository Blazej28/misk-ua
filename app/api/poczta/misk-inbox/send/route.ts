import { after, NextRequest, NextResponse } from 'next/server'
import { rememberSent } from '@/lib/mail/contacts'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'
import { buildMiskContactEmail } from '@/lib/mail/misk-kontakt-send'
import { isMiskPlatformCompany } from '@/lib/platform/misk-company'
import { sendEmail } from '@/lib/email/send'
import { saveMiskSent } from '@/lib/mail/misk-sent'

export const dynamic = 'force-dynamic'

/**
 * POST /api/poczta/misk-inbox/send { companyId, to, subject, text } – „Nowa wiadomość” z adresu kontakt@ firmy MiSK
 * (Poczta w firmie MiSK). Tylko firma MiSK i tylko jej Właściciel albo superadmin.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    companyId?: string
    to?: unknown
    subject?: unknown
    text?: unknown
  }
  if (!isMiskPlatformCompany(body.companyId))
    return NextResponse.json({ error: 'Nowa wiadomość z kontakt@ jest tylko w firmie MiSK.' }, { status: 403 })
  const g = await requireMiskInbox(body.companyId ?? null, { write: true })
  if (g.error) return g.error
  if (!g.canManage)
    return NextResponse.json({ error: 'Wysyłać z kontakt@ może tylko Właściciel firmy MiSK.' }, { status: 403 })
  const b = buildMiskContactEmail(body)
  if ('error' in b) return NextResponse.json({ error: b.error }, { status: 400 })
  const r = await sendEmail(b.message)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 502 })
  const userId = g.access.user.id
  after(() =>
    Promise.all([
      rememberSent(
        userId,
        b.message.to.map(address => ({ address })),
      ),
      // zakładka „Wysłane” w Poczcie firmy MiSK
      saveMiskSent({
        companyId: body.companyId!,
        userId,
        to: b.message.to,
        subject: b.message.subject,
        text: b.message.text,
        providerId: r.id ?? null,
      }),
    ]),
  )
  return NextResponse.json({ ok: true, id: r.id, to: b.message.to })
}
