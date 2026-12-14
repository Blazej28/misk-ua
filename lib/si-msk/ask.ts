import { assistantTripTools } from '@/lib/si-msk/assistant-trip-tools'
import { assistantPostingTools } from '@/lib/si-msk/assistant-posting-tools'
import { insertAiAnswer } from '@/lib/si-msk/answer-quality'
import { qualityFields } from '@/lib/si-msk/answer-quality-core'
import { addressForm } from './address-form'
import { generateText } from '@/lib/ai/private'
import type { MiskaUsage } from '@/lib/si-msk/conversation-log'
import { stepCountIs } from 'ai'
import { purchaseTool } from '@/lib/si-msk/purchases'
import { lineSearchTool } from '@/lib/si-msk/line-search'
import { docSearchTool } from '@/lib/si-msk/doc-search'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildCompanyData } from '@/lib/si-msk/context'
import { loadKnowledge } from '@/lib/si-msk/knowledge'
import { whatsappLinks } from '@/lib/si-msk/rich-text'
import { APP_URL, ACCOUNTANT_HINT, escapeData, buildSystemPrompt, canUseSiMsk, reviewAnswer, siSectionsFor, PROMPT_CACHE, SI_LIMITS, SI_MODEL } from '@/lib/si-msk/scope'
import type { Permission } from '@/lib/team'
import { notifyAdminsOfQuestion } from '@/lib/si-msk/escalation'
import { shouldEscalate, withAdminHint } from '@/lib/si-msk/escalation-core'
import { conversationMessages, SYSTEM_ACTIONS_NOTE, WHATSAPP_ACTIONS_NOTE, type ChatTurn } from '@/lib/si-msk/conversation'
import { moduleDataTool } from '@/lib/si-msk/modules'
import { siModulesFor } from '@/lib/si-msk/modules-core'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import { normalizeText } from '@/lib/intent-matcher'
import { draftStateText, invoiceDraftTool, newDraftState } from '@/lib/si-msk/invoice-draft'
import {
  AI_NOTICE_TEXT,
  escalationTarget,
  FORWARDED_TO_ACCOUNTANT_TEXT,
  parseMiskaMarkers,
  shouldAddAiNotice,
  WHATSAPP_MARKERS_NOTE,
  type MiskaTopic,
} from '@/lib/si-msk/accountant-core'
import { companyAccountants, lastAiNoticeAt, notifyAccountants, registerLateVerdict } from '@/lib/si-msk/accountant'
import { escalationToCase } from '@/lib/messages/cases'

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
  /** Wszystkie firmy tej osoby (z rolą) – żeby MiSKA umiała je wymienić i podpowiedzieć przełączenie */
  companies?: { name: string; role: string }[]
}): Promise<
  | { ok: true; text: string; tools: string[]; invoiceId: string | null; usage: MiskaUsage; topic: MiskaTopic | null; forwarded: 'accountant' | 'admin' | null }
  | { ok: false; error: string }
> {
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
  const sections = siSectionsFor(opts.role, opts.permissions, opts.isSuperAdmin)
  // Szkic faktury tylko, gdy TA wiadomość prosi o fakturę – inaczej „Halo” po wcześniejszej prośbie tworzyło drugi szkic z historii
  const invoiceTool = (!!opts.isSuperAdmin || opts.permissions.includes('invoices')) && isInvoiceRequest(normalizeText(question))
  // Niezależne odczyty naraz (wcześniej po kolei – kilkaset ms na każdą wiadomość)
  const [{ data: row }, { data: me }, data, knowledge, nip] = await Promise.all([
    supabase
      .from('ai_assistant_usage')
      .insert({ company_id: opts.companyId, user_id: opts.userId, role, model: SI_MODEL, channel: opts.channel === 'whatsapp' ? 'whatsapp' : 'app' })
      .select('id')
      .single(),
    supabase.from('users').select('name').eq('id', opts.userId).maybeSingle(),
    buildCompanyData(supabase, opts.companyId, opts.userId, sections),
    loadKnowledge(supabase, opts.companyId),
    invoiceTool ? companyNip(supabase, opts.companyId) : Promise.resolve(null),
  ])
  if (!row) return { ok: false, error: 'MiSKA nie jest włączona w bazie' }
  const userName = (me?.name as string | null | undefined)?.trim() || null
  const modules = siModulesFor(opts.role, opts.permissions, opts.isSuperAdmin)
  const draftState = newDraftState()
  const tools = {
    ...(modules.length ? { dane_modulu: moduleDataTool(supabase, opts.companyId, modules, data.missing, opts.isSuperAdmin ? null : opts.role) } : {}),
    ...(sections.includes('costs')
      ? {
          suma_zakupow: purchaseTool(supabase, opts.companyId, data.missing),
          pozycje_faktur: lineSearchTool(supabase, opts.companyId, data.missing),
          szukaj_dokumentow: docSearchTool(supabase, { userId: opts.userId, companyId: opts.companyId, isSuperAdmin: !!opts.isSuperAdmin }, data.missing),
        }
      : {}),
    // відрядження (WhatsApp): «додай готель до відрядження Олега»
    ...(opts.isSuperAdmin || opts.permissions.includes('hr') ? assistantTripTools({ supabase, companyId: opts.companyId, userId: opts.userId }) : {}),
    // відрядження за кордон (WhatsApp): „де моя довідка A1”, „відрядь Івана до Німеччини з…”
    ...assistantPostingTools({ supabase, companyId: opts.companyId, userId: opts.userId, hr: !!opts.isSuperAdmin || opts.permissions.includes('hr') }),
    ...(invoiceTool
      ? {
          utworz_szkic_faktury: invoiceDraftTool({
            companyId: opts.companyId,
            companyName: data.companyName,
            companyNip: nip,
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
      docSearchTool: sections.includes('costs'),
      invoiceTool,
      canInvoice: opts.permissions.includes('invoices'),
      userName,
      addressForm: addressForm(userName),
      modules,
      knowledge,
      today: new Date().toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'long', day: 'numeric' }),
    }) +
    (opts.channel === 'whatsapp' ? WHATSAPP_ACTIONS_NOTE + WHATSAPP_MARKERS_NOTE : '') +
    (opts.channel === 'whatsapp'
      ? '\n\nOdpowiadasz w WhatsApp: krótko jak zapracowana księgowa – najwyżej 2–3 krótkie zdania (ok. 40 słów) albo 3 punkty, sama odpowiedź, bez tłumaczenia, czego szukałaś i dlaczego, najwyżej jeden link, bez tabel i bez formatowania Markdown poza *pogrubieniem*. Linki do ekranów podawaj jako pełny adres (np. ' + APP_URL + '/integrations/ksef), bez nawiasów [ ]( ).'
      : '') +
    (opts.companies && opts.companies.length > 1
      ? `\n\nTa osoba ma dostęp do ${opts.companies.length} firm: ${opts.companies.map(c => `${escapeData(c.name)} (${escapeData(c.role)})`).join('; ')}. Ta rozmowa i wszystkie dane powyżej dotyczą tylko firmy „${escapeData(data.companyName)}”. Gdy pyta o inną firmę albo o wszystkie naraz, wymień jej firmy i napisz, że wystarczy podać nazwę firmy w pytaniu (np. „polisy w ${escapeData(opts.companies.find(c => c.name !== data.companyName)?.name.split(' ')[0] ?? 'Firma')}”) – odpowiesz wtedy z danych tamtej firmy, w zakresie jej uprawnień w tamtej firmie.${sections.includes('costs') ? ' Wyjątek: pytania o konkretny dokument, paragon, fakturę zakupu albo przeniesienie między firmami sprawdzasz od razu we wszystkich jej firmach narzędziem szukaj_dokumentow – nie każ wtedy podawać nazwy firmy.' : ''}`
      : '') +
    (opts.history?.length
      ? '\n\nPrzed pytaniem masz ostatnie wiadomości tej rozmowy. Pytania nawiązujące („a za wrzesień?”, „czy ten protokół…”) odnoś do nich. Wiadomości w nawiasach kwadratowych opisują pliki wysłane przez użytkownika albo akcje systemu.' + SYSTEM_ACTIONS_NOTE
      : '')

  try {
    const result = await generateText({
      model: SI_MODEL,
      system,
      messages: conversationMessages(opts.history ?? [], question),
      maxOutputTokens: SI_LIMITS.maxOutputTokens,
      providerOptions: PROMPT_CACHE,
      ...(Object.keys(tools).length ? { tools, stopWhen: stepCountIs(4) } : {}),
      abortSignal: AbortSignal.timeout(50_000),
    })
    const usage: MiskaUsage = {
      model: SI_MODEL,
      input_tokens: result.totalUsage?.inputTokens ?? null,
      output_tokens: result.totalUsage?.outputTokens ?? null,
    }
    await supabase
      .from('ai_assistant_usage')
      .update({ input_tokens: usage.input_tokens, output_tokens: usage.output_tokens })
      .eq('id', row.id)
    const used = [...new Set((result.steps ?? []).flatMap(st => (st.toolCalls ?? []).flatMap(c => (c ? [c.toolName] : []))))]
    // Utworzony szkic faktury: podsumowanie zawsze w tej samej, sprawdzonej formie (na WhatsAppie z TAK / NIE)
    const draftText = draftStateText(draftState, opts.channel === 'whatsapp' ? 'whatsapp' : 'app')
    const channel = opts.channel === 'whatsapp' ? 'whatsapp' : 'app'
    // Znaczniki tematu, propozycji dla księgowej i oceny (tylko WhatsApp) – klient ich nie widzi
    const marks = parseMiskaMarkers(result.text)
    const reviewed = draftText ? { text: draftText, flag: null, detail: null } : reviewAnswer(marks.text, data.missing)
    const topic = channel === 'whatsapp' ? (draftText ? 'ksiegowa' : marks.topic) : null
    // Klient napisał, że wcześniejsza odpowiedź była zła (albo dobra) – ocena trafia do tamtej odpowiedzi
    if (channel === 'whatsapp' && marks.verdict) await registerLateVerdict(supabase, opts.userId, marks.verdict, question).catch(() => undefined)

    // MiSKA nie wiedziała: pytanie do księgowej idzie do księgowej firmy (z propozycją odpowiedzi),
    // obsługa programu do administracji, a pogaduszki i treści nieprzyzwoite do nikogo
    const escalate = shouldEscalate(reviewed.flag)
    const accountants = escalate && topic === 'ksiegowa' ? await companyAccountants(supabase, opts.companyId) : []
    const target = channel === 'whatsapp' ? escalationTarget(escalate, topic, accountants.length > 0) : escalate ? 'admin' : 'none'
    const modelAnswer = reviewed.text
    if (target === 'accountant') reviewed.text = FORWARDED_TO_ACCOUNTANT_TEXT
    // Pogaduszki i treści nieprzyzwoite nie idą do nikogo, więc bez odsyłania do księgowej
    if (escalate && target === 'none' && channel === 'whatsapp') reviewed.text = stripHints(reviewed.text)
    if (target === 'admin') {
      reviewed.text = withAdminHint(reviewed.text, channel)
      await notifyAdminsOfQuestion({ question, companyName: data.companyName, channel })
    }
    // Co jakiś czas (raz na 7 dni) przypomnienie, że MiSKA to AI i wciąż się uczy
    const aiNotice = channel === 'whatsapp' && !draftText && shouldAddAiNotice(await lastAiNoticeAt(supabase, opts.userId))
    if (aiNotice) reviewed.text = `${reviewed.text}\n\n_${AI_NOTICE_TEXT}_`

    const now = new Date().toISOString()
    const { id: savedId, error: saveErr } = await insertAiAnswer(
      supabase,
      {
        company_id: opts.companyId,
        user_id: opts.userId,
        role,
        question: question.slice(0, 4000),
        answer: reviewed.text,
        flag_reason: reviewed.flag,
        flag_detail: reviewed.detail,
        flagged: reviewed.flag !== null,
        model: SI_MODEL,
        channel,
        phone: channel === 'whatsapp' ? (opts.phone ?? null) : null,
        escalated_at: target === 'admin' ? now : null,
        ...(channel === 'whatsapp'
          ? {
              topic,
              ai_notice: aiNotice,
              forwarded_at: target === 'accountant' ? now : null,
              proposal: target === 'accountant' ? (marks.proposal || stripHints(modelAnswer)).slice(0, 4000) : null,
            }
          : {}),
      },
      qualityFields({ question, source: 'model', forwarded: target !== 'none', tools: used, topic }),
    )
    if (saveErr) console.error('[si-msk/ask] zapis odpowiedzi:', saveErr.code)
    if (target === 'accountant') {
      await notifyAccountants(accountants, {
        answerId: savedId,
        companyId: opts.companyId,
        companyName: data.companyName,
        question,
        clientName: userName,
        hasProposal: true,
      })
      // Sprawa w Wiadomościach: pytanie, informacja o przekazaniu i propozycja MiSKI (notatka tylko dla księgowej)
      await escalationToCase({
        companyId: opts.companyId,
        user: { id: opts.userId, name: userName || 'Klient' },
        question,
        proposal: (marks.proposal || stripHints(modelAnswer)).slice(0, 4000),
        answerId: savedId ?? null,
      }).catch(e => console.error('[si-msk/ask] sprawa:', (e as Error).message))
    }
    return {
      ok: true,
      // WhatsApp nie zna linków Markdown: [tekst](adres) i same ścieżki → pełny, klikalny adres
      text: channel === 'whatsapp' ? whatsappLinks(reviewed.text, APP_URL) : reviewed.text,
      tools: used,
      invoiceId: draftState.drafts[0]?.invoiceId ?? null,
      usage,
      topic,
      forwarded: target === 'none' ? null : target,
    }
  } catch (e) {
    console.error('[si-msk/ask] model error:', (e as Error).name)
    return { ok: false, error: `MiSKA nie odpowiedziała. ${ACCOUNTANT_HINT}` }
  }
}

/** Propozycja dla księgowej bez dopisków dla klienta („Proszę sprawdzić to z księgową.”). */
function stripHints(text: string): string {
  const t = text.replace(ACCOUNTANT_HINT, '').trim()
  return t || text
}

async function companyNip(supabase: ReturnType<typeof createServiceRoleClient>, companyId: string): Promise<string | null> {
  const { data } = await supabase.from('companies').select('nip').eq('id', companyId).maybeSingle()
  return (data?.nip as string | null | undefined) ?? null
}
