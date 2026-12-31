import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { canAccessCompany, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { sendBroadcast } from '@/lib/office/broadcast-server'
import { DEFAULT_BROADCAST_ROLES } from '@/lib/office/broadcast-core'
import { isCompanyAccountant } from '@/lib/braki/server'
import { getEffectiveKsefOfficeFeatures } from '@/lib/ksef/office-features-server'
import { ksefQuestionMessage } from '@/lib/ksef/client-question-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/ksef/inbox/[id]/ask-client { question } – „Nie znam tej faktury → zapytaj klienta”.
 * Księgowa firmy pyta klienta o fakturę zakupową z KSeF: faktura dostaje status „Do wyjaśnienia”,
 * klient widzi czerwoną kartę na Panelu klienta i dostaje wiadomość w Wiadomościach (+ e-mail).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser()
  if (u.error) return u.error
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const question = String(body.question ?? '')
    .trim()
    .slice(0, 1000)
  if (!question) return NextResponse.json({ error: 'Wpisz pytanie do klienta' }, { status: 400 })

  const db = createServiceRoleClient()
  const { effective: features } = await getEffectiveKsefOfficeFeatures(db, u.user.id)
  if (!features.askClient) return NextResponse.json({ error: 'Funkcja jest wyłączona' }, { status: 403 })

  const { data: inv } = await db
    .from('ksef_imported_invoices')
    .select('id, company_id, subject_type, invoice_number, seller_name, seller_nip, gross_amount, currency, issue_date')
    .eq('id', id)
    .maybeSingle()
  if (!inv) return apiError(404, 'invoice_not_found')
  if (inv.subject_type !== 'Subject2')
    return NextResponse.json({ error: 'Klienta pytamy tylko o faktury zakupowe' }, { status: 400 })
  const companyId = String(inv.company_id)
  if (
    !(await canAccessCompany(u.user, companyId, { view: 'accounting', write: true })) ||
    !(await isCompanyAccountant(u.user, companyId))
  )
    return NextResponse.json({ error: 'Klienta pyta księgowa firmy' }, { status: 403 })

  const now = new Date().toISOString()
  const { error } = await db
    .from('ksef_imported_invoices')
    .update({
      review_status: 'to_clarify',
      client_question: question,
      client_question_at: now,
      client_question_by: u.user.name || u.user.email,
      client_answer: null,
      client_answer_known: null,
      client_answer_at: null,
      client_answer_by: null,
    })
    .eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })

  const msg = ksefQuestionMessage(
    {
      invoice_number: inv.invoice_number as string | null,
      seller_name: inv.seller_name as string | null,
      seller_nip: inv.seller_nip as string | null,
      gross_amount: Number(inv.gross_amount ?? 0),
      currency: (inv.currency as string | null) ?? 'UAH',
      issue_date: inv.issue_date as string | null,
    },
    question,
  )
  try {
    const res = await sendBroadcast(
      u.user,
      {
        subject: msg.subject,
        body: msg.body,
        companyIds: [companyId],
        roles: DEFAULT_BROADCAST_ROLES,
        sendEmail: true,
      },
      [],
    )
    // Pytanie jest zapisane i widoczne na Panelu klienta także wtedy, gdy wiadomości nie dało się wysłać
    const notice = res.skippedDuplicate.length
      ? 'Pytanie zapisane. Wiadomość o tę fakturę poszła już do klienta w ostatnich dniach, więc nie wysyłamy drugiej.'
      : res.noRecipients.length
        ? 'Pytanie zapisane, ale firma nie ma właściciela ani administratora w aplikacji – nikt nie dostanie wiadomości.'
        : null
    return NextResponse.json({ ok: true, sent: res.sent, emails: res.emails, notice })
  } catch (e) {
    return NextResponse.json({
      ok: true,
      sent: 0,
      notice: `Pytanie zapisane, ale wiadomości nie wysłano: ${safeErrorText((e as Error).message)}`,
    })
  }
}
