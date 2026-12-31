import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { NextRequest, NextResponse } from 'next/server'
import { generateTextTracked } from '@/lib/ai/tracked'
import { aiBudgetExceeded } from '@/lib/ai/budget'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  buildVisitorPrompt,
  cleanPage,
  cleanSessionId,
  clientIp,
  hashIp,
  isOfficeHours,
  normalizeVisitorQuestion,
  OFFICE_HOURS,
  parseVisitorAnswer,
  sanitizeVisitorHistory,
  VISITOR_LIMITS,
  VISITOR_MODEL,
} from '@/lib/visitor-chat/core'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const NO_STORE = { 'Cache-Control': 'no-store' }

function err(status: number, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ success: false, error, ...extra }, { status, headers: NO_STORE })
}

function enabled() {
  return process.env.VISITOR_CHAT_DISABLED !== '1'
}

/** GET /api/visitor-chat – czy czat działa i czy biuro pracuje teraz (bez danych z bazy). */
export async function GET() {
  return NextResponse.json(
    {
      success: true,
      enabled: enabled(),
      officeHours: isOfficeHours(),
      hoursLabel: OFFICE_HOURS.label,
      maxQuestionChars: VISITOR_LIMITS.maxQuestionChars,
    },
    { headers: NO_STORE },
  )
}

/**
 * POST /api/visitor-chat { sessionId, page, messages: [{role, content}] }
 * Publiczny czat dla niezalogowanych gości. Odpowiada wyłącznie z wiedzy o programie
 * (lib/visitor-chat/knowledge.ts), bez dostępu do danych klientów. Limit pytań na IP i dobowy bezpiecznik.
 */
export async function POST(request: NextRequest) {
  if (!enabled()) return err(503, 'Czat jest chwilowo wyłączony')
  const body = await request.json().catch(() => null)
  const sessionId = cleanSessionId(body?.sessionId)
  if (!sessionId) return err(400, 'Brak identyfikatora rozmowy')
  const hist = sanitizeVisitorHistory(body?.messages)
  if ('error' in hist) return err(400, hist.error)
  const question = hist.messages[hist.messages.length - 1].content
  const page = cleanPage(body?.page)

  const ipHash = hashIp(clientIp(request.headers))
  const supabase = createServiceRoleClient()

  // Najpierw rezerwacja (zapis pytania), potem liczenie razem z nią (audyt C-11): równoległa seria żądań
  // widzi swoje rezerwacje, więc nie przekroczy limitu IP ani dobowego. Odrzucone pytanie jest usuwane,
  // żeby kolejne próby nie przedłużały blokady.
  const { data: row, error: insErr } = await supabase
    .from('visitor_chat_messages')
    .insert({
      session_id: sessionId,
      ip_hash: ipHash,
      page,
      question,
      question_norm: normalizeVisitorQuestion(question),
      model: VISITOR_MODEL,
    })
    .select('id')
    .single()
  if (insErr || !row) return err(503, 'Czat nie jest jeszcze włączony')
  const release = () =>
    supabase
      .from('visitor_chat_messages')
      .delete()
      .eq('id', row.id)
      .then(
        () => undefined,
        () => undefined,
      )

  const hourAgo = new Date(Date.now() - 3_600_000).toISOString()
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
  const [h, d, g] = await Promise.all([
    supabase
      .from('visitor_chat_messages')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ipHash)
      .gte('created_at', hourAgo),
    supabase
      .from('visitor_chat_messages')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ipHash)
      .gte('created_at', dayAgo),
    supabase.from('visitor_chat_messages').select('id', { count: 'exact', head: true }).gte('created_at', dayAgo),
  ])
  if (h.error || d.error || g.error) {
    await release()
    return err(503, 'Czat nie jest jeszcze włączony')
  }
  // Liczby obejmują już to pytanie, stąd „>” (wcześniej „>=” przed zapisem)
  if ((h.count ?? 0) > VISITOR_LIMITS.perIpPerHour || (d.count ?? 0) > VISITOR_LIMITS.perIpPerDay) {
    await release()
    return err(
      429,
      'Wysłano dużo pytań w krótkim czasie. Zostaw telefon lub e-mail, a odezwiemy się, albo spróbuj później.',
      { limit: true },
    )
  }
  if ((g.count ?? 0) > VISITOR_LIMITS.globalPerDay) {
    await release()
    return err(429, 'Czat jest chwilowo przeciążony. Zostaw telefon lub e-mail, a odezwiemy się.', { limit: true })
  }
  // Dzienny limit kosztu AI całej MiSK (AI_GLOBAL_DAILY_USD)
  if (await aiBudgetExceeded(null)) {
    await release()
    return err(429, 'Czat jest chwilowo przeciążony. Zostaw telefon lub e-mail, a odezwiemy się.', { limit: true })
  }

  const afterHours = !isOfficeHours()
  const today = new Date().toLocaleDateString(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
  try {
    const result = await generateTextTracked(
      { source: 'visitor_chat' },
      {
        model: VISITOR_MODEL,
        system: buildVisitorPrompt(today, afterHours),
        messages: hist.messages,
        maxOutputTokens: VISITOR_LIMITS.maxOutputTokens,
        abortSignal: AbortSignal.timeout(25_000),
      },
    )
    const parsed = parseVisitorAnswer(result.text)
    await supabase
      .from('visitor_chat_messages')
      .update({
        answer: parsed.text,
        answered: parsed.answered,
        sources: parsed.sources.map(s => s.id),
        input_tokens: result.totalUsage?.inputTokens ?? null,
        output_tokens: result.totalUsage?.outputTokens ?? null,
      })
      .eq('id', row.id)
    return NextResponse.json(
      {
        success: true,
        answer: parsed.text,
        answered: parsed.answered,
        sources: parsed.sources.map(s => ({ id: s.id, title: s.title, url: s.url })),
        afterHours,
      },
      { headers: NO_STORE },
    )
  } catch (e) {
    console.error('[visitor-chat] model error:', (e as Error).name, (e as Error).message?.slice(0, 200))
    await supabase
      .from('visitor_chat_messages')
      .update({ error: `${(e as Error).name}: ${(e as Error).message?.slice(0, 300) ?? ''}` })
      .eq('id', row.id)
    return err(502, 'MiSKa nie odpowiedziała. Spróbuj ponownie albo zostaw telefon lub e-mail.', { offerLead: true })
  }
}
