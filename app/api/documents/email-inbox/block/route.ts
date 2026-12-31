import { NextRequest, NextResponse } from 'next/server'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'
import { setSenderBlocked } from '@/lib/email/inbound'

const OWNER_ROLES = ['company_owner', 'company_admin']

export const dynamic = 'force-dynamic'

/**
 * POST /api/documents/email-inbox/block { companyId, sender, blocked } – blokuje (blocked: true) albo odblokowuje nadawcę maili
 * na adres firmy. sender = adres („jan@bat.pl”) albo domena („@bat.pl”). Tylko Właściciel albo Administrator.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; sender?: string; blocked?: boolean }
  const g = await requireMiskInbox(body.companyId ?? null, { write: true })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !OWNER_ROLES.includes(String(g.access.role))) {
    return NextResponse.json({ error: 'Nadawców może blokować Właściciel albo Administrator firmy.' }, { status: 403 })
  }
  const r = await setSenderBlocked(
    body.companyId!,
    String(body.sender ?? ''),
    body.blocked !== false,
    g.access.user.email || g.access.user.id,
  )
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ sender: r.sender })
}
