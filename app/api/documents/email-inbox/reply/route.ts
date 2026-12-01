import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { replyToInboundEmail } from '@/lib/email/inbound'

export const dynamic = 'force-dynamic'

/**
 * POST /api/documents/email-inbox/reply { companyId, logId, text } – odpowiedź nadawcy maila odebranego na adres firmy
 * (Faktury → Zakupy → „Przekazywanie dokumentów z maila” → „Odpowiedz”). Adresat zawsze = nadawca tego maila.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; logId?: string; text?: string }
  const g = await requireCompanyAccess(body.companyId ?? null, { view: 'documents' })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !g.access.permissions.some(p => p === 'invoices' || p === 'documents')) {
    return NextResponse.json({ error: 'Brak uprawnień do dokumentów w tej firmie.' }, { status: 403 })
  }
  const r = await replyToInboundEmail({
    companyId: body.companyId!,
    logId: String(body.logId ?? ''),
    text: String(body.text ?? ''),
    user: { id: g.access.user.id, name: g.access.user.name, email: g.access.user.email },
  })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}
