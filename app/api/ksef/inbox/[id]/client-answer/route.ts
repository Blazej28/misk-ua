import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { canAccessCompany, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getKsefOfficeFeatures } from '@/lib/ksef/office-features-server'
import { canReportNotMine, reportUpdate, withdrawUpdate } from '@/lib/ksef/not-mine-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/ksef/inbox/[id]/client-answer { known: boolean, answer } – odpowiedź klienta na pytanie księgowej
 * („To nasz zakup” / „Odrzuć dokument”). Faktura zostaje „Do wyjaśnienia”, księgowa widzi odpowiedź na
 * liście Faktur z KSeF i w Panelu biura → „KSeF klientów”, i sama decyduje, co dalej.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser()
  if (u.error) return u.error
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (typeof body.known !== 'boolean') return NextResponse.json({ error: 'Wybierz odpowiedź' }, { status: 400 })
  const known = body.known
  const answer = String(body.answer ?? '')
    .trim()
    .slice(0, 1000)
  if (known && !answer)
    return NextResponse.json({ error: 'Napisz krótko, co to za zakup i do czego służy' }, { status: 400 })

  const db = createServiceRoleClient()
  if (!(await getKsefOfficeFeatures(db)).askClient)
    return NextResponse.json({ error: 'Funkcja jest wyłączona' }, { status: 403 })
  const { data: inv } = await db.from('ksef_imported_invoices').select('*').eq('id', id).maybeSingle()
  if (!inv) return apiError(404, 'invoice_not_found')
  if (!(await canAccessCompany(u.user, String(inv.company_id), { view: 'accounting', write: true })))
    return apiError(403, 'forbidden')
  if (!inv.client_question_at) return NextResponse.json({ error: 'Księgowa nie pytała o tę fakturę' }, { status: 400 })

  const now = new Date().toISOString()
  // „Odrzuć dokument” = zgłoszenie „To nie moja faktura”: księgowa potwierdza je jednym przyciskiem.
  // Status zostaje „Do wyjaśnienia” do jej decyzji.
  const notMine =
    !known && canReportNotMine(inv) && !inv.not_mine_at
      ? {
          ...reportUpdate(inv, {
            reason: 'unknown',
            note: answer,
            userId: u.user.id,
            userName: u.user.name || u.user.email,
            byAccountant: false,
            bankPaid: false,
            now,
          }),
          review_status: 'to_clarify',
        }
      : {}
  const { error } = await db
    .from('ksef_imported_invoices')
    .update({
      ...notMine,
      ...(known && inv.own_check === 'ask' ? { own_check: 'ours' } : {}),
      // „To nasz zakup” po wcześniejszym „To nie moja faktura”: zgłoszenie znika, decyzję dalej podejmuje księgowa
      ...(known && inv.not_mine_at && !inv.not_mine_confirmed_at
        ? { ...withdrawUpdate(inv, now), review_status: 'to_clarify' }
        : {}),
      client_answer: answer || null,
      client_answer_known: known,
      client_answer_at: now,
      client_answer_by: u.user.name || u.user.email,
    })
    .eq('id', id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  return NextResponse.json({ ok: true })
}
