import { generateText } from '@/lib/ai/private'
import { stepCountIs } from 'ai'
import { purchaseTool } from '@/lib/si-msk/purchases'
import { lineSearchTool } from '@/lib/si-msk/line-search'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildCompanyData } from '@/lib/si-msk/context'
import { ACCOUNTANT_HINT, buildSystemPrompt, canUseSiMsk, reviewAnswer, siSectionsFor, SI_LIMITS, SI_MODEL } from '@/lib/si-msk/scope'
import type { Permission } from '@/lib/team'
import { conversationMessages, type ChatTurn } from '@/lib/si-msk/conversation'
import { formatInvoiceDraft, invoiceDraftTool, type InvoiceDraftState } from '@/lib/si-msk/invoice-draft'

/**
 * Jedno pytanie do MiSKI poza czatem w aplikacji (np. z WhatsApp).
 * Te same zasady co w czacie: tylko dane firmy i sekcje dozwolone dla roli, dzienne limity,
 * zużycie tokenów w ai_assistant_usage (licznik firmy), odpowiedź w ai_assistant_answers.
 */
export async function askSiMsk(opts: {
  companyId: string
  userId: string
  role: string | null
  permissions: Permission[]
  isSuperAdmin?: boolean
  question: string
  channel?: string
  /** Ostatnie wiadomości tej rozmowy (np. z WhatsApp), od najstarszej – żeby MiSKA rozumiała pytania nawiązujące. */
  history?: ChatTurn[]
  /** Numer WhatsApp – szkic faktury z prośby czeka wtedy na „TAK” w tej rozmowie */
  phone?: string | null
}): Promise<{ ok: true; text: string; tools: string[]; invoiceId: string | null } | { ok: false; error: string }> {
  if (process.env.SI_MSK_DISABLED === '1') return { ok: false, error: 'MiSKA jest wyłączona' }
  if (!canUseSiMsk(opts.role, opts.isSuperAdmin)) return { ok: false, error: 'forbidden' }
  const question = opts.question.slice(0, SI_LIMITS.maxQuestionChars)
  const supabase = createServiceRoleClient()

  const since = new Date()
  since.setUTCHours(0, 0, 0, 0)
  const [u, c] = await Promise.all([
    supabase.from('ai_assistant_usage').select('id', { count: 'exact', head: true }).eq('user_id', opts.userId).gte('created_at', since.toISOString()),
    supabase.from('ai_assistant_usage').select('id', { count: 'exact', head: true }).eq('company_id', opts.companyId).gte('created_at', since.toISOString()),
  ])
  if (u.error || c.error) return { ok: false, error: 'MiSKA nie jest włączona w bazie' }
  if ((u.count ?? 0) >= SI_LIMITS.perUserPerDay || (c.count ?? 0) >= SI_LIMITS.perCompanyPerDay) {
    return { ok: false, error: 'Wykorzystano dzienny limit pytań do MiSKI. Spróbuj jutro.' }
  }

  const role = opts.isSuperAdmin ? 'super_admin' : opts.role
  const { data: row } = await supabase
    .from('ai_assistant_usage')
    .insert({ company_id: opts.companyId, user_id: opts.userId, role, model: SI_MODEL })
    .select('id')
    .single()
  if (!row) return { ok: false, error: 'MiSKA nie jest włączona w bazie' }

  const sections = siSectionsFor(opts.role, opts.permissions, opts.isSuperAdmin)
  const data = await buildCompanyData(supabase, opts.companyId, opts.userId, sections)
  const invoiceTool = !!opts.isSuperAdmin || opts.permissions.includes('invoices')
  const draftState: InvoiceDraftState = { invoiceId: null, summary: null }
  const tools = {
    ...(sections.includes('costs')
      ? { suma_zakupow: purchaseTool(supabase, opts.companyId, data.missing), pozycje_faktur: lineSearchTool(supabase, opts.companyId, data.missing) }
      : {}),
    ...(invoiceTool
      ? {
          utworz_szkic_faktury: invoiceDraftTool({
            companyId: opts.companyId,
            companyName: data.companyName,
            companyNip: await companyNip(supabase, opts.companyId),
            userId: opts.userId,
            phone: opts.channel === 'whatsapp' ? opts.phone ?? null : null,
            state: draftState,
          }),
        }
      : {}),
  }
  const system =
    buildSystemPrompt({
      companyName: data.companyName,
      role: opts.role,
      isSuperAdmin: !!opts.isSuperAdmin,
      sections,
      dataBlock: data.block,
      purchaseTool: sections.includes('costs'),
      invoiceTool,
      today: new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'long', day: 'numeric' }),
    }) +
    (opts.channel === 'whatsapp'
      ? '\n\nOdpowiadasz w WhatsApp: krótko (najwyżej kilka zdań lub krótka lista), bez tabel i bez formatowania Markdown poza *pogrubieniem*.'
      : '') +
    (opts.history?.length
      ? '\n\nPrzed pytaniem masz ostatnie wiadomości tej rozmowy. Pytania nawiązujące („a za wrzesień?”, „czy ten protokół…”) odnoś do nich. Wiadomości w nawiasach kwadratowych opisują pliki wysłane przez użytkownika.'
      : '')

  try {
    const result = await generateText({
      model: SI_MODEL,
      system,
      messages: conversationMessages(opts.history ?? [], question),
      maxOutputTokens: SI_LIMITS.maxOutputTokens,
      ...(Object.keys(tools).length ? { tools, stopWhen: stepCountIs(4) } : {}),
      abortSignal: AbortSignal.timeout(50_000),
    })
    await supabase
      .from('ai_assistant_usage')
      .update({ input_tokens: result.totalUsage?.inputTokens ?? null, output_tokens: result.totalUsage?.outputTokens ?? null })
      .eq('id', row.id)
    const used = [...new Set((result.steps ?? []).flatMap(st => (st.toolCalls ?? []).flatMap(c => (c ? [c.toolName] : []))))]
    // Utworzony szkic faktury: podsumowanie zawsze w tej samej, sprawdzonej formie (na WhatsAppie z TAK / NIE)
    const reviewed = draftState.summary
      ? { text: formatInvoiceDraft(draftState.summary, opts.channel === 'whatsapp' ? 'whatsapp' : 'app'), flag: null, detail: null }
      : reviewAnswer(result.text, data.missing)
    await supabase
      .from('ai_assistant_answers')
      .insert({
        company_id: opts.companyId,
        user_id: opts.userId,
        role,
        question: question.slice(0, 4000),
        answer: reviewed.text,
        flag_reason: reviewed.flag,
        flag_detail: reviewed.detail,
        flagged: reviewed.flag !== null,
        model: SI_MODEL,
      })
      .then(({ error }) => error && console.error('[si-msk/ask] zapis odpowiedzi:', error.code))
    return { ok: true, text: reviewed.text, tools: used, invoiceId: draftState.invoiceId }
  } catch (e) {
    console.error('[si-msk/ask] model error:', (e as Error).name)
    return { ok: false, error: `MiSKA nie odpowiedziała. ${ACCOUNTANT_HINT}` }
  }
}

async function companyNip(supabase: ReturnType<typeof createServiceRoleClient>, companyId: string): Promise<string | null> {
  const { data } = await supabase.from('companies').select('nip').eq('id', companyId).maybeSingle()
  return (data?.nip as string | null | undefined) ?? null
}
