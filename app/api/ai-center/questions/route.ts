import { noteSuperAdminReads } from '@/lib/auth/superadmin-audit'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireAccountantPanel } from '@/lib/auth/company-access'
import { aiCenterLimits, answersOr, seesAnswer } from '@/lib/ai-center/access'
import { deliverAccountantReply } from '@/lib/si-msk/accountant'
import { proposalVerdict } from '@/lib/si-msk/accountant-core'
import { openWhatsAppCase, recordAiCenterReply } from '@/lib/messages/cases'

export const dynamic = 'force-dynamic'

const SELECT: string =
  'id, company_id, user_id, question, answer, proposal, created_at, forwarded_at, accountant_reply, accountant_replied_at, proposal_verdict, accountant_delivery, phone, companies:company_id (name), users:user_id (name)'

/**
 * GET /api/ai-center/questions?status=open|answered&company_id=
 * Pytania klientów z WhatsAppa, na które MiSKa nie znała odpowiedzi i przekazała je księgowej (z propozycją odpowiedzi).
 * POST { id, reply, wrong?: boolean, remember?: boolean } – odpowiedź księgowej wraca do klienta (WhatsApp + dzwonek),
 *   ocena propozycji MiSKi (bez zmian / poprawiona / błędna) idzie do statystyk, a remember zapisuje odpowiedź
 *   w wiedzy MiSKi dla tej firmy (przy podobnym pytaniu odpowie sama).
 */
export async function GET(request: NextRequest) {
  const g = await requireAccountantPanel()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const status = sp.get('status') === 'answered' ? 'answered' : 'open'
  const companyId = sp.get('company_id')
  if (companyId && g.scope && !g.scope.includes(companyId)) return jsonError(403, 'Brak dostępu do tej firmy')
  const supabase = createServiceRoleClient()
  // Firmy: wybrana albo wszystkie firmy księgowej (null = superadmin, bez ograniczenia)
  const companies = companyId ? [companyId] : g.scope ? (g.scope.length ? g.scope : ['__none__']) : null
  const limitedTo = answersOr(await aiCenterLimits(g.user.id, g.scope), companies, true)
  let listQ = supabase
    .from('ai_assistant_answers')
    .select(SELECT)
    .not('forwarded_at', 'is', null)
    .filter('accountant_replied_at', status === 'open' ? 'is' : 'not.is', null)
    .filter(
      'company_id',
      companies ? 'in' : 'not.is',
      companies ? `(${companies.map(c => `"${c.replace(/"/g, '')}"`).join(',')})` : null,
    )
    .order('forwarded_at', { ascending: false })
    .limit(200)
  if (limitedTo) listQ = listQ.or(limitedTo)
  const { data, error } = await listQ
  if (error) {
    if (error.code === '42703') return NextResponse.json({ success: true, items: [], open: 0 })
    return apiError(500, 'database')
  }
  await noteSuperAdminReads(
    g.user,
    ((data ?? []) as unknown as { company_id: string | null }[]).map(r => r.company_id),
    'miska',
  )
  let openQ = supabase
    .from('ai_assistant_answers')
    .select('id', { count: 'exact', head: true })
    .not('forwarded_at', 'is', null)
    .is('accountant_replied_at', null)
  if (limitedTo) openQ = openQ.or(limitedTo)
  const { count } = await openQ.filter(
    'company_id',
    companies ? 'in' : 'not.is',
    companies ? `(${companies.map(c => `"${c.replace(/"/g, '')}"`).join(',')})` : null,
  )
  return NextResponse.json(
    { success: true, items: data ?? [], open: count ?? 0 },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function POST(request: NextRequest) {
  const g = await requireAccountantPanel({ write: true })
  if (g.error) return g.error
  const body = await request.json().catch(() => null)
  const id = typeof body?.id === 'string' ? body.id : ''
  const reply = typeof body?.reply === 'string' ? body.reply.trim() : ''
  if (!/^[0-9a-f-]{36}$/.test(id)) return apiError(400, 'missing_id')
  if (reply.length < 2) return jsonError(400, 'Wpisz odpowiedź')
  if (reply.length > 4000) return jsonError(400, 'Odpowiedź może mieć najwyżej 4000 znaków')
  const supabase = createServiceRoleClient()
  const { data: row, error } = await supabase
    .from('ai_assistant_answers')
    .select('id, company_id, user_id, question, phone, proposal, category, forwarded_at, accountant_replied_at')
    .eq('id', id)
    .maybeSingle()
  if (error) return apiError(500, 'database')
  if (!row || !row.forwarded_at || (g.scope && !g.scope.includes(row.company_id as string)))
    return jsonError(404, 'Nie ma takiego pytania')
  if (!seesAnswer(await aiCenterLimits(g.user.id, g.scope && [String(row.company_id)]), row))
    return jsonError(404, 'Nie ma takiego pytania')
  if (row.accountant_replied_at) return jsonError(409, 'Na to pytanie już odpowiedziano')
  // Rozmowę z tym klientem prowadzi inna księgowa (Wiadomości → „Przejmij rozmowę”) – nie wysyłamy drugiej, może sprzecznej odpowiedzi
  const held = row.user_id
    ? await openWhatsAppCase(row.company_id as string, row.user_id as string).catch(() => null)
    : null
  if (held?.taken_over_by && held.taken_over_by !== g.user.id) {
    return jsonError(
      409,
      'Rozmowę z tym klientem prowadzi inna księgowa (Wiadomości). Przejmij ją tam, żeby odpowiedzieć.',
    )
  }

  // Najpierw zajmujemy pytanie (dwie księgowe naraz nie wyślą dwóch odpowiedzi)
  const verdict = proposalVerdict(row.proposal as string | null, reply, body?.wrong === true)
  const { data: claimed } = await supabase
    .from('ai_assistant_answers')
    .update({
      accountant_reply: reply,
      accountant_replied_at: new Date().toISOString(),
      accountant_replied_by: g.user.id,
      proposal_verdict: verdict,
    })
    .eq('id', id)
    .is('accountant_replied_at', null)
    .select('id')
  if (!claimed?.length) return jsonError(409, 'Na to pytanie już odpowiedziano')

  const delivery = await deliverAccountantReply(
    {
      id: row.id as string,
      company_id: row.company_id as string,
      user_id: row.user_id as string | null,
      question: row.question as string,
      phone: row.phone as string | null,
    },
    reply,
  )
  await supabase.from('ai_assistant_answers').update({ accountant_delivery: delivery }).eq('id', id)
  // Historia sprawy w Wiadomościach: odpowiedź księgowej (już wysłana na WhatsApp – bez drugiej wysyłki)
  await recordAiCenterReply({
    companyId: row.company_id as string,
    clientUserId: row.user_id as string | null,
    replierId: g.user.id,
    body: reply,
    delivery:
      delivery.whatsapp === 'sent'
        ? 'sent'
        : delivery.whatsapp === 'queued' || delivery.whatsapp === 'window_closed'
          ? 'queued'
          : delivery.whatsapp === 'failed'
            ? 'failed'
            : 'app',
    answerId: row.id as string,
  }).catch(e => console.error('[ai-center/questions] sprawa:', (e as Error).message))

  // Nauka MiSKi: odpowiedź księgowej trafia do wiedzy tej firmy
  let remembered = false
  if (body?.remember !== false) {
    const { error: kErr } = await supabase.from('miska_knowledge').insert({
      question: String(row.question ?? '').slice(0, 1000),
      answer: reply,
      company_id: row.company_id,
      source_answer_id: row.id,
      created_by: g.user.id,
    })
    remembered = !kErr
    if (kErr) console.error('[ai-center/questions] wiedza MiSKi:', kErr.message)
  }
  return NextResponse.json({ success: true, delivery, remembered, verdict })
}
