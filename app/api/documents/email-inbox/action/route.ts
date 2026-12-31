import { NextRequest, NextResponse } from 'next/server'
import { requireMiskInbox } from '@/lib/mail/misk-inbox'
import { deleteInboundEmail, emailDocumentToCost, markEmailHandled } from '@/lib/email/inbound'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/documents/email-inbox/action { companyId, logId, action, documentId? } – obróbka maila z dokumentami:
 * - 'cost' + documentId: „Dodaj do kosztów” (dokument → Faktury → Zakupy, do opisu), zwraca { invoiceId },
 * - 'rejected': „Odrzuć” (mail nie dotyczy firmy / spam; pliki zostają w Moich dokumentach),
 * - 'done': „Załatwione”, 'reopen': „Przywróć do obróbki”,
 * - 'spam': „To spam” (kolejne maile od nadawcy też idą do „Spamu”), 'not_spam': „To nie spam” (wraca do obróbki),
 * - 'delete': „Usuń” (znika z listy „Ostatnie maile”; pliki w Moich dokumentach i faktury w Zakupach zostają).
 * Dla osób z dostępem do dokumentów albo faktur.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    companyId?: string
    logId?: string
    action?: string
    documentId?: string
  }
  const g = await requireMiskInbox(body.companyId ?? null, { write: true })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !g.access.permissions.some(p => p === 'invoices' || p === 'documents')) {
    return NextResponse.json({ error: 'Brak uprawnień do dokumentów w tej firmie.' }, { status: 403 })
  }
  const companyId = body.companyId!
  const logId = String(body.logId ?? '')
  const { data: log } = await createServiceRoleClient()
    .from('email_inbound_log')
    .select('id')
    .eq('id', logId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!log) return NextResponse.json({ error: 'Nie znaleziono maila.' }, { status: 404 })
  const userId = g.access.user.id
  if (body.action === 'cost') {
    const r = await emailDocumentToCost(companyId, logId, String(body.documentId ?? ''), userId)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json(r)
  }
  if (
    body.action === 'rejected' ||
    body.action === 'done' ||
    body.action === 'reopen' ||
    body.action === 'spam' ||
    body.action === 'not_spam'
  ) {
    const r = await markEmailHandled(companyId, logId, body.action === 'reopen' ? null : body.action, userId)
    if ('error' in r) return NextResponse.json({ error: 'Nie udało się zapisać.' }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  if (body.action === 'delete') {
    const r = await deleteInboundEmail(companyId, logId)
    if ('error' in r) return NextResponse.json({ error: 'Nie udało się usunąć maila.' }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Nieznana akcja.' }, { status: 400 })
}
