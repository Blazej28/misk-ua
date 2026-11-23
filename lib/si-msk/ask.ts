import { generateText } from 'ai'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildCompanyData } from '@/lib/si-msk/context'
import { ACCOUNTANT_HINT, buildSystemPrompt, canUseSiMsk, reviewAnswer, siSectionsFor, SI_LIMITS, SI_MODEL } from '@/lib/si-msk/scope'
import type { Permission } from '@/lib/team'

/**
 * Jedno pytanie do SI MSK poza czatem w aplikacji (np. z WhatsApp).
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
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (process.env.SI_MSK_DISABLED === '1') return { ok: false, error: 'SI MSK jest wyłączona' }
  if (!canUseSiMsk(opts.role, opts.isSuperAdmin)) return { ok: false, error: 'forbidden' }
  const question = opts.question.slice(0, SI_LIMITS.maxQuestionChars)
  const supabase = createServiceRoleClient()

  const since = new Date()
  since.setUTCHours(0, 0, 0, 0)
  const [u, c] = await Promise.all([
    supabase.from('ai_assistant_usage').select('id', { count: 'exact', head: true }).eq('user_id', opts.userId).gte('created_at', since.toISOString()),
    supabase.from('ai_assistant_usage').select('id', { count: 'exact', head: true }).eq('company_id', opts.companyId).gte('created_at', since.toISOString()),
  ])
  if (u.error || c.error) return { ok: false, error: 'SI MSK nie jest włączona w bazie' }
  if ((u.count ?? 0) >= SI_LIMITS.perUserPerDay || (c.count ?? 0) >= SI_LIMITS.perCompanyPerDay) {
    return { ok: false, error: 'Wykorzystano dzienny limit pytań do SI MSK. Spróbuj jutro.' }
  }

  const role = opts.isSuperAdmin ? 'super_admin' : opts.role
  const { data: row } = await supabase
    .from('ai_assistant_usage')
    .insert({ company_id: opts.companyId, user_id: opts.userId, role, model: SI_MODEL })
    .select('id')
    .single()
  if (!row) return { ok: false, error: 'SI MSK nie jest włączona w bazie' }

  const sections = siSectionsFor(opts.role, opts.permissions, opts.isSuperAdmin)
  const data = await buildCompanyData(supabase, opts.companyId, opts.userId, sections)
  const system =
    buildSystemPrompt({
      companyName: data.companyName,
      role: opts.role,
      isSuperAdmin: !!opts.isSuperAdmin,
      sections,
      dataBlock: data.block,
      today: new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'long', day: 'numeric' }),
    }) +
    (opts.channel === 'whatsapp'
      ? '\n\nOdpowiadasz w WhatsApp: krótko (najwyżej kilka zdań lub krótka lista), bez tabel i bez formatowania Markdown poza *pogrubieniem*.'
      : '')

  try {
    const result = await generateText({
      model: SI_MODEL,
      system,
      messages: [{ role: 'user', content: question }],
      maxOutputTokens: SI_LIMITS.maxOutputTokens,
      abortSignal: AbortSignal.timeout(50_000),
    })
    await supabase
      .from('ai_assistant_usage')
      .update({ input_tokens: result.usage?.inputTokens ?? null, output_tokens: result.usage?.outputTokens ?? null })
      .eq('id', row.id)
    const reviewed = reviewAnswer(result.text, data.missing)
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
    return { ok: true, text: reviewed.text }
  } catch (e) {
    console.error('[si-msk/ask] model error:', (e as Error).name)
    return { ok: false, error: `SI MSK nie odpowiedziała. ${ACCOUNTANT_HINT}` }
  }
}
