import { NextRequest, NextResponse } from 'next/server'
import { generateText } from '@/lib/ai/private'
import { stepCountIs } from 'ai'
import { purchaseTool } from '@/lib/si-msk/purchases'
import { lineSearchTool } from '@/lib/si-msk/line-search'
import { docSearchTool } from '@/lib/si-msk/doc-search'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { buildCompanyData } from '@/lib/si-msk/context'
import { loadKnowledge } from '@/lib/si-msk/knowledge'
import { draftStateText, invoiceDraftTool, newDraftState } from '@/lib/si-msk/invoice-draft'
import { moduleDataTool } from '@/lib/si-msk/modules'
import { siModulesFor } from '@/lib/si-msk/modules-core'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import { normalizeText } from '@/lib/intent-matcher'
import { logMiskaConversation } from '@/lib/si-msk/conversation-log'
import { answerTaxQuestion, memberCompanies, taxIntentOf } from '@/lib/si-msk/tax-answer'
import { notifyAdminsOfQuestion } from '@/lib/si-msk/escalation'
import { shouldEscalate, withAdminHint } from '@/lib/si-msk/escalation-core'
import { runMiskaCommand, type MiskaPageContext } from '@/lib/si-msk/commands'
import { insertAiAnswer } from '@/lib/si-msk/answer-quality'
import { assistantTools } from '@/lib/si-msk/assistant-tools'
import { assistantDataTools } from '@/lib/si-msk/assistant-data-tools'
import { contractorCheckTool } from '@/lib/si-msk/contractor-check'
import { assistantCalendarTools } from '@/lib/si-msk/assistant-calendar-tools'
import { assistantAbsenceTools } from '@/lib/si-msk/assistant-absence-tools'
import { legalizationTool } from '@/lib/si-msk/legalization-tool'
import { assistantTripTools } from '@/lib/si-msk/assistant-trip-tools'
import { assistantPostingTools } from '@/lib/si-msk/assistant-posting-tools'
import { agendaTools } from '@/lib/si-msk/assistant-agenda'
import { briefTool } from '@/lib/si-msk/brief'
import { anomalyTool } from '@/lib/si-msk/anomalies'
import { cashForecastTool } from '@/lib/si-msk/cash-forecast'
import { dunningTool } from '@/lib/si-msk/dunning'
import { officeTool } from '@/lib/si-msk/office'
import { actionLogTool, logServerActions } from '@/lib/si-msk/action-log'
import { getMemory, memoryRule, memoryTool } from '@/lib/si-msk/user-memory'
import { AT as MISKA_AT } from '@/lib/si-msk/assistant-actions-texts'
import { markFeedbackAsked, shouldAskFeedback, suggestionTool } from '@/lib/si-msk/suggestions'
import { cleanScreens, pickActions, safeInternalHref as safeHref, type MiskaAssistantAction, type MiskaScreen } from '@/lib/si-msk/assistant-actions-core'
import { EXTRA_SCREENS } from '@/lib/si-msk/assistant-actions-texts'
import { localizeScreens } from '@/lib/si-msk/assistant-screens-i18n'
import { projectBudgetTool } from '@/lib/si-msk/project-budget-tool'
import { qualityFields } from '@/lib/si-msk/answer-quality-core'
import { canUseSiMsk, SI_MSK_FORBIDDEN, ACCOUNTANT_HINT, buildSystemPrompt, reviewAnswer, sanitizeHistory, siSectionsFor, PROMPT_CACHE, SI_LIMITS, SI_MODEL, SI_SECTION_LABELS } from '@/lib/si-msk/scope'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function dayStart() {
  const d = new Date()
  d.setUTCHours(0, 0, 0, 0)
  return d.toISOString()
}

async function usage(supabase: ReturnType<typeof createServiceRoleClient>, companyId: string, userId: string) {
  const since = dayStart()
  const [u, c] = await Promise.all([
    supabase.from('ai_assistant_usage').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', since),
    supabase.from('ai_assistant_usage').select('id', { count: 'exact', head: true }).eq('company_id', companyId).gte('created_at', since),
  ])
  if (u.error || c.error) return null
  return { user: u.count ?? 0, company: c.count ?? 0 }
}

/** Kontekst ekranu z okna czatu (otwarty mail w Poczcie: temat, nadawca, nazwy załączników) – tylko krótkie teksty. */
function cleanPage(v: unknown): MiskaPageContext | null {
  const m = (v as { mail?: unknown } | null)?.mail as { subject?: unknown; from?: unknown; attachments?: unknown } | undefined
  if (!m || typeof m !== 'object') return null
  const str = (x: unknown, n: number) => (typeof x === 'string' ? x.slice(0, n) : '')
  const atts = Array.isArray(m.attachments) ? m.attachments.slice(0, 30) : []
  return {
    mail: {
      subject: str(m.subject, 300),
      from: str(m.from, 300),
      attachments: atts
        .map(a => ({ id: str((a as { id?: unknown })?.id, 100), name: str((a as { name?: unknown })?.name, 200) }))
        .filter(a => a.id && a.name),
    },
  }
}

/** Ekrany z menu tej osoby (wysyła okno czatu) + zakładki pochodne (np. Faktury → Zakupy). */
function screensFrom(v: unknown): MiskaScreen[] {
  const list = cleanScreens(v)
  const hrefs = new Set(list.map(s => s.href))
  for (const x of EXTRA_SCREENS) if (hrefs.has(x.needs) && !hrefs.has(x.href)) list.push({ title: x.title, href: x.href })
  return list
}

/** GET /api/si-msk/chat?companyId= – zakres danych dla mojej roli i pozostały limit na dziś. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { module: 'si_msk', write: false })
  if (g.error) return g.error
  if (!canUseSiMsk(g.access.role, g.access.isSuperAdmin)) return jsonError(403, SI_MSK_FORBIDDEN)
  const sections = siSectionsFor(g.access.role, g.access.permissions, g.access.isSuperAdmin)
  const used = await usage(createServiceRoleClient(), companyId!, g.access.user.id)
  return NextResponse.json(
    {
      success: true,
      enabled: process.env.SI_MSK_DISABLED !== '1' && used !== null,
      sections: sections.map(s => SI_SECTION_LABELS[s]),
      remaining: used ? Math.max(0, Math.min(SI_LIMITS.perUserPerDay - used.user, SI_LIMITS.perCompanyPerDay - used.company)) : 0,
      limit: SI_LIMITS.perUserPerDay,
      maxQuestionChars: SI_LIMITS.maxQuestionChars,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST /api/si-msk/chat { companyId, messages: [{role, content}] }
 * Każda rola w firmie może pytać. Firma, rola i uprawnienia brane z bazy (nie z żądania);
 * do modelu idą tylko dane z sekcji dozwolonych dla tej roli.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { module: 'si_msk', write: false })
  if (g.error) return g.error
  if (!canUseSiMsk(g.access.role, g.access.isSuperAdmin)) return jsonError(403, SI_MSK_FORBIDDEN)
  if (process.env.SI_MSK_DISABLED === '1') return jsonError(503, 'MiSKA jest chwilowo wyłączona')

  const hist = sanitizeHistory(body?.messages)
  if ('error' in hist) return jsonError(400, hist.error)

  const { access } = g
  const question = hist.messages[hist.messages.length - 1].content
  const supabase = createServiceRoleClient()
  // okno czatu: lista ekranów z menu osoby (otwórz ekran) i tryb rozmowy głosowej (krótsze odpowiedzi do czytania)
  const screens = body?.assistant === true ? await localizeScreens(screensFrom(body?.screens), body?.lang) : []
  const voice = body?.voice === true
  const assistant = body?.assistant === true

  // Polecenia (jak przez WhatsApp): „бухгалтеру: …”, „додай витрату … до проєкту …”, „допомога” / „що ти вмієш?”.
  // MiSKA wykonuje je od razu, bez modelu i bez liczenia do dziennego limitu pytań.
  {
    const started = Date.now()
    const page = cleanPage(body?.page)
    const cmd = await runMiskaCommand({ companyId: companyId!, access, question, page, screens }).catch(e => {
      console.error('[si-msk] polecenie:', (e as Error).message?.slice(0, 200))
      return { intent: 'polecenie (błąd)', reply: 'Не вдалося виконати команду. Спробуйте ще раз за хвилину.' }
    })
    if (cmd) {
      const { data: cur } = await supabase.from('companies').select('name').eq('id', companyId!).maybeSingle()
      const answerId = await saveAnswer(supabase, {
        company_id: companyId!,
        user_id: access.user.id,
        role: access.isSuperAdmin ? 'super_admin' : access.role,
        question,
        answer: cmd.reply,
        flag_reason: null,
        flag_detail: null,
        quality: qualityFields({ question, source: 'code', forwarded: 'forwarded' in cmd && cmd.forwarded === true, intent: cmd.intent }),
      })
      await logMiskaConversation({
        channel: 'app',
        company_id: companyId!,
        company_name: (cur?.name as string | undefined) ?? '',
        user_id: access.user.id,
        user_name: access.user.name || access.user.email,
        question,
        answer: cmd.reply,
        route: 'akcja',
        intent: cmd.intent,
        response_ms: Date.now() - started,
      })
      return NextResponse.json({ success: true, answer: cmd.reply, answerId, command: cmd.intent, clientAction: 'clientAction' in cmd ? cmd.clientAction ?? null : null, actions: 'actions' in cmd ? cmd.actions ?? [] : [] }, { headers: { 'Cache-Control': 'no-store' } })
    }
  }

  // Pytania o podatki i składki („ZUS”, „Ile mam VAT?”): zestawienie z rozliczeń od księgowej, bez modelu
  // (krótkie „ZUS” nie daje powitania, a „Ile VAT?” nie trafia do księgowej, gdy dane są w aplikacji)
  if (taxIntentOf(question)) {
    const started = Date.now()
    const { data: cur } = await supabase.from('companies').select('name').eq('id', companyId!).maybeSingle()
    const current = { id: companyId!, name: (cur?.name as string | undefined) ?? '' }
    const tax = await answerTaxQuestion({
      question,
      channel: 'app',
      companies: await memberCompanies(access.user.id, current, access.isSuperAdmin),
      currentCompanyId: companyId!,
      senderName: access.user.name,
      isSuperAdmin: access.isSuperAdmin,
    })
    if (tax) {
      const answerId = await saveAnswer(supabase, {
        company_id: companyId!,
        user_id: access.user.id,
        role: access.isSuperAdmin ? 'super_admin' : access.role,
        question,
        answer: tax.text,
        flag_reason: null,
        flag_detail: null,
        quality: qualityFields({ question, source: 'code', forwarded: false, taxIntent: true }),
      })
      await logMiskaConversation({
        channel: 'app',
        company_id: companyId!,
        company_name: current.name,
        user_id: access.user.id,
        user_name: access.user.name || access.user.email,
        question,
        answer: tax.text,
        route: 'regula',
        intent: tax.missing ? 'podatki (brak danych)' : 'podatki',
        response_ms: Date.now() - started,
      })
      return NextResponse.json({ success: true, answer: tax.text, answerId }, { headers: { 'Cache-Control': 'no-store' } })
    }
  }

  const used = await usage(supabase, companyId!, access.user.id)
  if (!used) return jsonError(503, 'MiSKA nie jest jeszcze włączona w bazie (migracja 021)')
  if (used.user >= SI_LIMITS.perUserPerDay) return jsonError(429, `Wykorzystano dzienny limit ${SI_LIMITS.perUserPerDay} pytań. Spróbuj jutro.`)
  if (used.company >= SI_LIMITS.perCompanyPerDay) return jsonError(429, 'Firma wykorzystała dzienny limit pytań do MiSKI. Spróbuj jutro.')

  // rezerwujemy pytanie przed wywołaniem modelu (równoległe żądania nie ominą limitu)
  const { data: row, error: insErr } = await supabase
    .from('ai_assistant_usage')
    .insert({ company_id: companyId, user_id: access.user.id, role: access.isSuperAdmin ? 'super_admin' : access.role, model: SI_MODEL, channel: 'app' })
    .select('id')
    .single()
  if (insErr || !row) return jsonError(503, 'MiSKA nie jest jeszcze włączona w bazie (migracja 021)')

  const sections = siSectionsFor(access.role, access.permissions, access.isSuperAdmin)
  const data = await buildCompanyData(supabase, companyId!, access.user.id, sections)
  const started = Date.now()
  const invoiceTool = (access.isSuperAdmin || access.permissions.includes('invoices')) && isInvoiceRequest(normalizeText(question))
  const modules = siModulesFor(access.role, access.permissions, access.isSuperAdmin)
  const draftState = newDraftState()
  const nip = invoiceTool ? ((await supabase.from('companies').select('nip').eq('id', companyId!).maybeSingle()).data?.nip as string | null | undefined) ?? null : null
  const actions: MiskaAssistantAction[] = []
  const tools = {
    ...(assistant ? assistantTools({ screens, actions, mailAvailable: true }) : {}),
    ...(assistant
      ? assistantDataTools({
          supabase,
          companyId: companyId!,
          actions,
          missing: data.missing,
          sales: sections.includes('sales'),
          contractors: sections.includes('sales') || sections.includes('costs'),
          canEdit: access.isSuperAdmin || access.permissions.includes('invoices'),
        })
      : {}),
    // Kalendarz Google osoby (nie w podglądzie „jako użytkownik” – cudzego kalendarza nie czytamy)
    ...(assistant && !(access.previewBy ?? access.user.previewBy) ? assistantCalendarTools({ userId: access.user.id, actions, missing: data.missing }) : {}),
    ...(assistant ? agendaTools({ supabase, companyId: companyId!, userId: access.user.id, sections, actions }) : {}),
    // planowane nieobecności firmy (odczyt i zapis; nie w podglądzie „jako użytkownik”)
    ...(assistant && !(access.previewBy ?? access.user.previewBy) ? assistantAbsenceTools({ supabase, companyId: companyId!, userId: access.user.id }) : {}),
    // відрядження: звіти, квитки й готелі (лише з дозволом Kadry)
    ...(assistant && !(access.previewBy ?? access.user.previewBy) && (access.isSuperAdmin || access.permissions.includes('hr'))
      ? assistantTripTools({ supabase, companyId: companyId!, userId: access.user.id })
      : {}),
    // delegowanie za granicę (A1): pracovník o svoj výjazd, Personalistika – register, nové vyslanie, číslo PD A1 / hlásenia
    ...(assistant && !(access.previewBy ?? access.user.previewBy)
      ? assistantPostingTools({ supabase, companyId: companyId!, userId: access.user.id, hr: access.isSuperAdmin || access.permissions.includes('hr') })
      : {}),
    ...(assistant && !access.isSuperAdmin
      ? {
          poranny_brief: briefTool({ supabase, companyId: companyId!, userId: access.user.id, sections, actions }),
          zapisz_sugestie: suggestionTool({ supabase, companyId: companyId!, userId: access.user.id, actions }),
        }
      : {}),
    ...(assistant && (sections.includes('costs') || sections.includes('taxes'))
      ? { anomalie: anomalyTool({ supabase, companyId: companyId!, userId: access.user.id, sections, actions }) }
      : {}),
    ...(assistant && sections.includes('taxes') ? { prognoza_gotowki: cashForecastTool({ supabase, companyId: companyId!, sections }) } : {}),
    ...(assistant && sections.includes('sales')
      ? { windykacja: dunningTool({ supabase, companyId: companyId!, canEdit: access.isSuperAdmin || access.permissions.includes('invoices'), actions }) }
      : {}),
    ...(assistant && (sections.includes('sales') || sections.includes('costs'))
      ? { sprawdz_kontrahenta: contractorCheckTool({ supabase, companyId: companyId!, userId: access.user.id, isSuperAdmin: access.isSuperAdmin, missing: data.missing }) }
      : {}),
    ...(assistant && !access.isSuperAdmin && !(access.previewBy ?? access.user.previewBy)
      ? {
          dziennik: actionLogTool({ supabase, userId: access.user.id, actions }),
          pamiec: memoryTool({
            supabase,
            userId: access.user.id,
            companyId: companyId!,
            actions,
            labels: { saved: MISKA_AT.memorySaved, forgot: MISKA_AT.memoryForgot, askFirst: MISKA_AT.askFirstSet },
          }),
        }
      : {}),
    ...(assistant && (access.role === 'accountant' || access.role === 'accountant_admin')
      ? { biuro: officeTool({ supabase, userId: access.user.id, actions }) }
      : {}),
    ...(modules.includes('projekty') && (sections.includes('costs') || access.isSuperAdmin)
      ? { budzet_projektu: projectBudgetTool({ companyId: companyId!, withJournal: false, missing: data.missing }) }
      : {}),
    // legalizacja cudzoziemców: sama wiedza (przewodnik + ściąga), bez danych firmy
    legalizacja_cudzoziemcow: legalizationTool(),
    ...(modules.length ? { dane_modulu: moduleDataTool(supabase, companyId!, modules, data.missing, access.isSuperAdmin ? null : access.role) } : {}),
    ...(sections.includes('costs')
      ? {
          suma_zakupow: purchaseTool(supabase, companyId!, data.missing),
          pozycje_faktur: lineSearchTool(supabase, companyId!, data.missing),
          szukaj_dokumentow: docSearchTool(supabase, { userId: access.user.id, companyId: companyId!, isSuperAdmin: access.isSuperAdmin }, data.missing),
        }
      : {}),
    ...(invoiceTool
      ? { utworz_szkic_faktury: invoiceDraftTool({ companyId: companyId!, companyName: data.companyName, companyNip: nip, userId: access.user.id, state: draftState }) }
      : {}),
  }
  const logBase = {
    channel: 'app' as const,
    company_id: companyId!,
    company_name: data.companyName,
    user_id: access.user.id,
    user_name: access.user.name || access.user.email,
    question,
    route: 'miska' as const,
  }
  // etap 5b: co jakiś czas (raz na 14 dni, w dłuższej rozmowie) MiSKa sama pyta o potrzeby
  // Niezależne odczyty naraz (pytanie o potrzeby, pamięć osoby, wiedza administracji)
  const [askFeedbackRaw, memory, knowledgeText] = await Promise.all([
    assistant && !access.isSuperAdmin ? shouldAskFeedback(supabase, access.user.id, hist.messages.length).catch(() => false) : Promise.resolve(false),
    assistant && !access.isSuperAdmin ? getMemory(supabase, access.user.id).catch(() => ({ items: [], askFirst: false })) : Promise.resolve(null),
    loadKnowledge(supabase, companyId!),
  ])
  const askFeedback = assistant && !access.isSuperAdmin && askFeedbackRaw
  if (askFeedback) void markFeedbackAsked(supabase, access.user.id).catch(() => {})
  // etap 10: pamięć preferencji osoby i „pytaj przed każdą zmianą”
  const userMemoryRule = memory ? memoryRule(memory) : ''
  const system = buildSystemPrompt({
    companyName: data.companyName,
    role: access.role,
    isSuperAdmin: access.isSuperAdmin,
    sections,
    dataBlock: data.block,
    purchaseTool: sections.includes('costs'),
    docSearchTool: sections.includes('costs'),
    invoiceTool,
    modules,
    knowledge: [knowledgeText, userMemoryRule].filter(Boolean).join('\n'),
    today: new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'long', day: 'numeric' }),
    assistant,
    voice,
    askFeedback,
  })

  try {
    const result = await generateText({
      model: SI_MODEL,
      system,
      messages: hist.messages,
      maxOutputTokens: SI_LIMITS.maxOutputTokens,
      providerOptions: PROMPT_CACHE,
      ...(Object.keys(tools).length ? { tools, stopWhen: stepCountIs(4) } : {}),
      abortSignal: AbortSignal.timeout(55_000),
    })
    const tokens = { input_tokens: result.totalUsage?.inputTokens ?? null, output_tokens: result.totalUsage?.outputTokens ?? null }
    await supabase.from('ai_assistant_usage').update(tokens).eq('id', row.id)
    const used = [...new Set((result.steps ?? []).flatMap(st => (st.toolCalls ?? []).flatMap(c => (c ? [c.toolName] : []))))]
    const draftText = draftStateText(draftState, 'app')
    // Asystentka: jeden szkic faktury od razu otwiera się do sprawdzenia (zatwierdza człowiek)
    const draftHref = assistant && draftState.drafts.length === 1 ? safeHref(draftState.drafts[0].summary.link) : null
    if (draftHref) actions.push({ type: 'navigate', href: draftHref, title: draftState.drafts[0].summary.companyName })
    const reviewed = draftText
      ? { text: draftText, flag: null, detail: null }
      : reviewAnswer(result.text, data.missing)
    // MiSKA nie wiedziała: pytanie idzie do administracji, a użytkownik dostaje informację, że odpowiedź przyjdzie
    // sprawdzenie kontrahenta odpowiada z rejestrów – „brak historii” w raporcie to nie pytanie do administracji
    const escalate = shouldEscalate(reviewed.flag) && !used.includes('sprawdz_kontrahenta')
    if (escalate) {
      reviewed.text = withAdminHint(reviewed.text, 'app')
      await notifyAdminsOfQuestion({ question, companyName: data.companyName, channel: 'app' })
    }
    const answerId = await saveAnswer(supabase, {
      company_id: companyId!,
      user_id: access.user.id,
      role: access.isSuperAdmin ? 'super_admin' : access.role,
      question,
      answer: reviewed.text,
      flag_reason: reviewed.flag,
      flag_detail: reviewed.detail,
      escalated_at: escalate ? new Date().toISOString() : null,
      quality: qualityFields({ question, source: 'model', forwarded: escalate, tools: used }),
    })
    await logMiskaConversation({
      ...logBase,
      answer: reviewed.text,
      intent: used.length ? used.join(', ') : 'odpowiedz',
      response_ms: Date.now() - started,
      invoice_id: draftState.drafts[0]?.invoiceId ?? null,
      model: SI_MODEL,
      ...tokens,
    })
    if (assistant) await logServerActions(supabase, access.user.id, pickActions(actions)).catch(() => {})
    return NextResponse.json({ success: true, answer: reviewed.text, answerId, actions: pickActions(actions) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    // bez treści pytania w logach serwera; zgłoszenie trafia do panelu superadmina
    console.error('[si-msk] model error:', (e as Error).name, (e as Error).message?.slice(0, 200))
    await saveAnswer(supabase, {
      company_id: companyId!,
      user_id: access.user.id,
      role: access.isSuperAdmin ? 'super_admin' : access.role,
      question,
      answer: null,
      flag_reason: 'error',
      flag_detail: `${(e as Error).name}: ${(e as Error).message?.slice(0, 300) ?? ''}`,
      quality: qualityFields({ question, source: 'model', forwarded: false }),
    })
    await logMiskaConversation({
      ...logBase,
      route: 'blad',
      status: 'error',
      error: `${(e as Error).name}: ${(e as Error).message?.slice(0, 300) ?? ''}`,
      response_ms: Date.now() - started,
    })
    return jsonError(502, `MiSKA nie odpowiedziała. Spróbuj ponownie za chwilę. ${ACCOUNTANT_HINT}`)
  }
}

/**
 * Zapis pytania i odpowiedzi do ocen i zgłoszeń superadmina (tabela z migracji 036).
 * Brak tabeli nie psuje odpowiedzi – wtedy po prostu nie ma oceny (answerId = null).
 */
async function saveAnswer(
  supabase: ReturnType<typeof createServiceRoleClient>,
  row: {
    company_id: string
    user_id: string
    role: string | null
    question: string
    answer: string | null
    flag_reason: 'no_data' | 'unknown' | 'error' | null
    flag_detail: string | null
    escalated_at?: string | null
    quality?: ReturnType<typeof qualityFields>
  },
): Promise<string | null> {
  const { quality, ...rest } = row
  const { id, error } = await insertAiAnswer(
    supabase,
    { ...rest, channel: 'app', model: SI_MODEL, flagged: rest.flag_reason !== null, question: rest.question.slice(0, 4000) },
    quality ?? null,
  )
  if (error) {
    console.error('[si-msk] save answer:', error.code)
    return null
  }
  return id
}
