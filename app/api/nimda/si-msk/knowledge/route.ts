import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { cleanKnowledge } from '@/lib/si-msk/knowledge-core'
import { personalDataHits } from '@/lib/si-msk/answer-quality-core'
import { AQ_ERRORS, PERSONAL_DATA_LABELS } from '@/lib/si-msk/answer-quality-texts'

export const dynamic = 'force-dynamic'

/**
 * Baza wiedzy MiSKI (tylko superadmin):
 * GET – lista wpisów; POST { question, answer, company_id? } – nowy wpis;
 * PATCH { id, question?, answer?, active? } – zmiana; DELETE ?id= – usunięcie.
 * Propozycje z korekt księgowych (status 'proposed', nieaktywne – MiSKA ich nie czyta):
 * PATCH { id, publish: { question, answer, scope: 'company' | 'all', anonymized } } – publikacja po sprawdzeniu;
 *   dla wszystkich firm tylko z zaznaczoną anonimizacją i bez wykrytych danych firmy/osób.
 * PATCH { id, reject: true } – odrzucenie propozycji.
 */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const list = (cols: string) => supabase.from('miska_knowledge').select(cols).order('created_at', { ascending: false }).limit(500)
  let { data, error } = await list(
    'id, question, answer, company_id, active, source_answer_id, created_at, status, anonymized, proposed_at, companies:company_id (name)',
  )
  // Bez migracji 214 (brak kolumn propozycji) – lista jak dawniej
  if (error?.code === '42703') ({ data, error } = await list('id, question, answer, company_id, active, source_answer_id, created_at, companies:company_id (name)'))
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return jsonError(503, 'Brak tabeli wiedzy MiSKI (migracja 104)')
    return jsonError(500, 'Błąd bazy')
  }
  return NextResponse.json({ success: true, items: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const parsed = cleanKnowledge(await request.json().catch(() => null))
  if ('error' in parsed) return jsonError(400, parsed.error)
  const { data, error } = await createServiceRoleClient()
    .from('miska_knowledge')
    .insert({ ...parsed, created_by: g.user.id })
    .select('id')
    .single()
  if (error) return jsonError(500, 'Nie udało się zapisać wiedzy')
  return NextResponse.json({ success: true, id: data.id })
}

export async function PATCH(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(400, 'Brak id')
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const { data: entry } = await supabase.from('miska_knowledge').select('*').eq('id', id).maybeSingle()
  if (!entry) return jsonError(404, 'Nie znaleziono wpisu')
  const isProposal = entry.status === 'proposed' || entry.status === 'rejected'

  if (body?.reject === true) {
    if (!isProposal) return jsonError(400, AQ_ERRORS.notProposal)
    const { error } = await supabase
      .from('miska_knowledge')
      .update({ status: 'rejected', active: false, reviewed_by: g.user.id, reviewed_at: now, updated_at: now })
      .eq('id', id)
    if (error) return jsonError(500, 'Nie udało się zapisać')
    if (entry.source_answer_id) await supabase.from('ai_assistant_answers').update({ knowledge_state: 'rejected' }).eq('id', entry.source_answer_id)
    return NextResponse.json({ success: true })
  }

  if (body?.publish && typeof body.publish === 'object') {
    const p = body.publish as Record<string, unknown>
    const parsed = cleanKnowledge({ question: p.question, answer: p.answer })
    if ('error' in parsed) return jsonError(400, parsed.error)
    const forAll = p.scope === 'all'
    if (forAll) {
      if (p.anonymized !== true) return jsonError(400, AQ_ERRORS.anonymizeForAll)
      // nazwy firmy i klienta z odpowiedzi źródłowej nie mogą zostać w tekście dla wszystkich
      const names: (string | null)[] = []
      if (entry.company_id) names.push(((await supabase.from('companies').select('name').eq('id', entry.company_id).maybeSingle()).data?.name as string | null) ?? null)
      if (entry.source_answer_id) {
        const { data: src } = await supabase.from('ai_assistant_answers').select('users:user_id (name)').eq('id', entry.source_answer_id).maybeSingle()
        names.push((src as unknown as { users: { name: string | null } | null } | null)?.users?.name ?? null)
      }
      const hits = personalDataHits(`${parsed.question}\n${parsed.answer}`, names)
      if (hits.length) return jsonError(400, `${AQ_ERRORS.personalDataFound}: ${hits.map(h => PERSONAL_DATA_LABELS[h] ?? h).join(', ')}`)
    }
    const { error } = await supabase
      .from('miska_knowledge')
      .update({
        question: parsed.question,
        answer: parsed.answer,
        company_id: forAll ? null : entry.company_id,
        active: true,
        status: 'published',
        anonymized: p.anonymized === true,
        reviewed_by: g.user.id,
        reviewed_at: now,
        updated_at: now,
      })
      .eq('id', id)
    if (error) return jsonError(500, AQ_ERRORS.publishFailed)
    if (entry.source_answer_id) await supabase.from('ai_assistant_answers').update({ knowledge_state: 'published' }).eq('id', entry.source_answer_id)
    return NextResponse.json({ success: true })
  }

  const patch: Record<string, unknown> = { updated_at: now }
  if (typeof body?.active === 'boolean') {
    // propozycji nie da się włączyć skrótem – tylko przez „Opublikuj” (sprawdzenie i anonimizacja)
    if (isProposal && body.active) return jsonError(400, AQ_ERRORS.useProposalPublish)
    patch.active = body.active
  }
  if (body?.question !== undefined || body?.answer !== undefined) {
    const parsed = cleanKnowledge({ question: body?.question, answer: body?.answer })
    if ('error' in parsed) return jsonError(400, parsed.error)
    patch.question = parsed.question
    patch.answer = parsed.answer
  }
  const { error } = await supabase.from('miska_knowledge').update(patch).eq('id', id)
  if (error) return jsonError(500, 'Nie udało się zapisać')
  return NextResponse.json({ success: true })
}

export async function DELETE(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const id = request.nextUrl.searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(400, 'Brak id')
  const { error } = await createServiceRoleClient().from('miska_knowledge').delete().eq('id', id)
  if (error) return jsonError(500, 'Nie udało się usunąć')
  return NextResponse.json({ success: true })
}
