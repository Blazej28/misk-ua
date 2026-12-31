import { getOfficeCommissionSettings } from '@/lib/office-commission/server'
import { assertAiBudget } from '@/lib/ai/budget'
import { officePricingConfig } from '@/lib/pricing/office'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { whatsappWriteTools } from '@/lib/si-msk/write-tools'
import { stepUsage } from '@/lib/ai/step-usage'
import { cancelPendingWrites, guardWriteTools } from '@/lib/si-msk/pending-writes'
import { withWriteQuestion } from '@/lib/si-msk/pending-writes-core'
import { hasPendingConfirmation, withClaimNote } from '@/lib/si-msk/action-claims-core'
import { insertAiAnswer } from '@/lib/si-msk/answer-quality'
import { qualityFields } from '@/lib/si-msk/answer-quality-core'
import { addressForm } from './address-form'
import { generateText } from '@/lib/ai/private'
import { reserveMiskaQuestion } from '@/lib/si-msk/reserve'
import { AI_GLOBAL_BUDGET_TEXT } from '@/lib/ai/budget'
import { taxSavingsTool } from '@/lib/si-msk/tax-savings-tool'
import { appGuideTools, guideFragmentsFor } from '@/lib/si-msk/app-guide-sections'
import { saveStepUsage, saveUsageTokens } from '@/lib/si-msk/usage'
import { miskaModel } from '@/lib/si-msk/model-router'
import { usageColumns, usageCostUsd } from '@/lib/si-msk/pricing'
import type { MiskaUsage } from '@/lib/si-msk/conversation-log'
import { purchaseTool } from '@/lib/si-msk/purchases'
import { lineSearchTool } from '@/lib/si-msk/line-search'
import { docSearchTool } from '@/lib/si-msk/doc-search'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { buildCompanyData } from '@/lib/si-msk/context'
import { hasAdminKnowledge, loadKnowledge } from '@/lib/si-msk/knowledge'
import { groupedTools, MORE_TOOLS } from '@/lib/si-msk/tool-groups'
import { readyAnswer } from '@/lib/si-msk/ready-answers'
import { loadVerifiedAccountingKnowledge } from '@/lib/decisions/knowledge-rag'
import { whatsappLinks } from '@/lib/si-msk/rich-text'
import {
  APP_URL,
  ACCOUNTANT_HINT,
  escapeData,
  buildSystemParts,
  miskaSystem,
  canUseSiMsk,
  reviewAnswer,
  siSectionsFor,
  miskaGatewayOptions,
  SI_LIMITS,
} from '@/lib/si-msk/scope'
import type { Permission } from '@/lib/team'
import { notifyAdminsOfQuestion } from '@/lib/si-msk/escalation'
import { shouldEscalate, withAdminHint } from '@/lib/si-msk/escalation-core'
import {
  conversationMessages,
  SYSTEM_ACTIONS_NOTE,
  WHATSAPP_ACTIONS_NOTE,
  type ChatTurn,
} from '@/lib/si-msk/conversation'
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
import { moduleDisabledMessage } from '@/lib/modules/server'
import { personModuleBlocked } from '@/lib/auth/company-access'

/**
 * Jedno pytanie do MiSKi poza czatem w aplikacji (np. z WhatsApp).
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
  /** Zmiany w firmie wstrzymane (zawieszone biuro) – powód; MiSKa odpowiada, ale niczego nie przygotowuje do zapisu */
  writeBlocked?: string | null
}): Promise<
  | {
      ok: true
      text: string
      tools: string[]
      invoiceId: string | null
      /** null = gotowa odpowiedź, bez pytania do modelu */
      usage: MiskaUsage | null
      topic: MiskaTopic | null
      forwarded: 'accountant' | 'admin' | null
    }
  | { ok: false; error: string }
> {
  if (process.env.SI_MSK_DISABLED === '1') return { ok: false, error: 'MiSKA jest wyłączona' }
  if (!canUseSiMsk(opts.role, opts.isSuperAdmin)) return { ok: false, error: 'forbidden' }
  // Jak w czacie w aplikacji: MiSKa wyłączona w firmie (Moduły) albo osobie („MiSKa: Brak” w Dostępach firmy)
  // nie odpowiada też na WhatsAppie – dane firmy nie idą wtedy do modelu (F-5, przegląd 15.12)
  if (!opts.isSuperAdmin) {
    const off =
      // MiSKa wyłączona przez właściciela nie odcina Księgowej (decyzja 17.12.2026)
      (isCompanyAccountantRole(opts.role) ? null : await moduleDisabledMessage(opts.companyId, 'si_msk')) ??
      (await personModuleBlocked(opts.companyId, opts.userId, 'si_msk', false))
    if (off) return { ok: false, error: off }
  }
  const question = opts.question.slice(0, SI_LIMITS.maxQuestionChars)
  const supabase = createServiceRoleClient()

  const role = opts.isSuperAdmin ? 'super_admin' : opts.role
  const sections = siSectionsFor(opts.role, opts.permissions, opts.isSuperAdmin)
  // Szkic faktury tylko, gdy TA wiadomość prosi o fakturę – inaczej „Halo” po wcześniejszej prośbie tworzyło drugi szkic z historii
  const invoiceTool =
    !opts.writeBlocked &&
    (!!opts.isSuperAdmin || opts.permissions.includes('invoices')) &&
    isInvoiceRequest(normalizeText(question))
  // Najczęstsze pytania o obsługę programu: gotowa odpowiedź bez modelu i bez limitu (lib/si-msk/ready-answers.ts)
  const ready = readyAnswer(question, APP_URL)
  if (ready && !(await hasAdminKnowledge(supabase, opts.companyId, question))) {
    const channel = opts.channel === 'whatsapp' ? 'whatsapp' : 'app'
    const topic = channel === 'whatsapp' ? ('program' as const) : null
    const { error } = await insertAiAnswer(
      supabase,
      {
        company_id: opts.companyId,
        user_id: opts.userId,
        role,
        question: question.slice(0, 4000),
        answer: ready.text,
        flagged: false,
        model: null,
        channel,
        phone: channel === 'whatsapp' ? (opts.phone ?? null) : null,
        ...(topic ? { topic } : {}),
      },
      qualityFields({ question, source: 'code', forwarded: false, topic }),
    )
    if (error) console.error('[si-msk/ask] zapis gotowej odpowiedzi:', error.code)
    return {
      ok: true,
      text: channel === 'whatsapp' ? whatsappLinks(ready.text, APP_URL) : ready.text,
      tools: [],
      invoiceId: null,
      usage: null,
      topic,
      forwarded: null,
    }
  }
  // trudne pytania o podatki i prawo: Opus, reszta: Sonnet
  const answerWith = miskaModel(question, opts.history ?? [])
  // Niezależne odczyty naraz (wcześniej po kolei – kilkaset ms na każdą wiadomość)
  // Limit dzienny sprawdzany i rezerwowany atomowo w bazie (F-06) – równoległe wiadomości z WhatsAppa go nie ominą
  const reserved = await reserveMiskaQuestion(supabase, {
    companyId: opts.companyId,
    userId: opts.userId,
    role,
    model: answerWith,
    channel: opts.channel === 'whatsapp' ? 'whatsapp' : 'app',
  })
  if (!reserved.ok) {
    return {
      ok: false,
      error:
        reserved.reason === 'db'
          ? 'MiSKa jest chwilowo niedostępna'
          : reserved.reason === 'global'
            ? AI_GLOBAL_BUDGET_TEXT
            : 'Wykorzystano dzienny limit pytań do MiSKi. Spróbuj jutro.',
    }
  }
  const row = { id: reserved.id }
  const [{ data: me }, data, knowledge, nip, accountingKnowledge] = await Promise.all([
    supabase.from('users').select('name').eq('id', opts.userId).maybeSingle(),
    buildCompanyData(supabase, opts.companyId, opts.userId, sections),
    loadKnowledge(supabase, opts.companyId, question),
    invoiceTool ? companyNip(supabase, opts.companyId) : Promise.resolve(null),
    loadVerifiedAccountingKnowledge(supabase, opts.companyId, question, {
      companyRules: sections.includes('taxes') || !!opts.isSuperAdmin,
    }),
  ])
  const userName = (me?.name as string | null | undefined)?.trim() || null
  const modules = siModulesFor(opts.role, opts.permissions, opts.isSuperAdmin)
  const draftState = newDraftState()
  const prepared: { id: string; question: string }[] = []
  // Zapisy (delegacje, delegowanie) dopiero po „TAK” od osoby (F-15) – lib/si-msk/pending-writes.ts
  const tools = guardWriteTools(
    {
      ...appGuideTools({ internal: !!opts.isSuperAdmin }),
      ...(modules.length
        ? {
            dane_modulu: moduleDataTool(
              supabase,
              opts.companyId,
              modules,
              data.missing,
              opts.isSuperAdmin ? null : opts.role,
              opts.isSuperAdmin ? null : opts.userId,
            ),
          }
        : {}),
      ...(sections.includes('costs')
        ? {
            suma_zakupow: purchaseTool(supabase, opts.companyId, data.missing),
            pozycje_faktur: lineSearchTool(supabase, opts.companyId, data.missing),
            szukaj_dokumentow: docSearchTool(
              supabase,
              { userId: opts.userId, companyId: opts.companyId, isSuperAdmin: !!opts.isSuperAdmin },
              data.missing,
            ),
          }
        : {}),
      // delegacje i delegowanie (WhatsApp): „dopisz hotel do delegacji Marka”, „deleguj Jana do Niemiec od…”, „A1 dla Jana przyszło…”
      ...whatsappWriteTools({
        supabase,
        companyId: opts.companyId,
        userId: opts.userId,
        permissions: opts.permissions,
        isSuperAdmin: !!opts.isSuperAdmin,
      }),
      ...(invoiceTool
        ? {
            utworz_szkic_faktury: invoiceDraftTool({
              companyId: opts.companyId,
              companyName: data.companyName,
              companyNip: nip,
              userId: opts.userId,
              phone: opts.channel === 'whatsapp' ? (opts.phone ?? null) : null,
              state: draftState,
            }),
          }
        : {}),
    },
    {
      supabase,
      userId: opts.userId,
      companyId: opts.companyId,
      channel: 'whatsapp',
      prepared,
      writeBlocked: opts.writeBlocked,
    },
  )
  const system = buildSystemParts({
    officePricing: await getOfficeCommissionSettings()
      .then(officePricingConfig)
      .catch(() => undefined),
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
    accountingKnowledge,
    today: new Date().toLocaleDateString(APP_LOCALE, {
      timeZone: APP_TIME_ZONE,
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
  })
  if (opts.channel === 'whatsapp') system.rules += WHATSAPP_ACTIONS_NOTE
  system.context +=
    (opts.channel === 'whatsapp' ? WHATSAPP_MARKERS_NOTE : '') +
    (opts.channel === 'whatsapp'
      ? '\n\nOdpowiadasz w WhatsApp: krótko, ciepło i konkretnie, jak życzliwa doświadczona księgowa – najwyżej 2–3 krótkie, płynne zdania (ok. 40 słów) albo 3 punkty, sama odpowiedź, bez tłumaczenia, czego szukałaś i dlaczego, najwyżej jeden link, bez tabel i bez formatowania Markdown poza *pogrubieniem*. Linki do ekranów podawaj jako pełny adres (np. ' +
        APP_URL +
        '/integrations/ksef), bez nawiasów [ ]( ).'
      : '') +
    (opts.companies && opts.companies.length > 1
      ? `\n\nTa osoba ma dostęp do ${opts.companies.length} firm: ${opts.companies.map(c => `${escapeData(c.name)} (${escapeData(c.role)})`).join('; ')}. Ta rozmowa i wszystkie dane powyżej dotyczą tylko firmy „${escapeData(data.companyName)}”. Gdy pyta o inną firmę albo o wszystkie naraz, wymień jej firmy i napisz, że wystarczy podać nazwę firmy w pytaniu (np. „polisy w ${escapeData(opts.companies.find(c => c.name !== data.companyName)?.name.split(' ')[0] ?? 'Firma')}”) – odpowiesz wtedy z danych tamtej firmy, w zakresie jej uprawnień w tamtej firmie.${sections.includes('costs') ? ' Wyjątek: pytania o konkretny dokument, paragon, fakturę zakupu albo przeniesienie między firmami sprawdzasz od razu we wszystkich jej firmach narzędziem szukaj_dokumentow – nie każ wtedy podawać nazwy firmy.' : ''}`
      : '') +
    (opts.history?.length
      ? '\n\nPrzed pytaniem masz ostatnie wiadomości tej rozmowy. Pytania nawiązujące („a za wrzesień?”, „czy ten protokół…”) odnoś do nich. Wiadomości w nawiasach kwadratowych opisują pliki wysłane przez użytkownika albo akcje systemu.' +
        SYSTEM_ACTIONS_NOTE
      : '')

  // w każdym pytaniu tylko narzędzia podstawowe i grupy, których dotyczy rozmowa (lib/si-msk/tool-groups.ts)
  const toolset = groupedTools(tools, question, opts.history ?? [])

  const doneSteps = stepUsage()
  try {
    await assertAiBudget(opts.companyId)
    const result = await generateText({
      onStepFinish: doneSteps.add,
      model: answerWith,
      maxOutputTokens: SI_LIMITS.maxOutputTokens,
      system: miskaSystem(
        system,
        guideFragmentsFor(
          question,
          (opts.history ?? []).map(m => m.content),
          5,
          { internal: !!opts.isSuperAdmin },
        ),
      ),
      messages: conversationMessages(opts.history ?? [], question),
      providerOptions: miskaGatewayOptions(opts.companyId, opts.channel === 'whatsapp' ? 'whatsapp' : 'app'),
      ...toolset,
      abortSignal: AbortSignal.timeout(85_000),
    })
    const cols = usageColumns(result.totalUsage)
    const usage: MiskaUsage = {
      model: answerWith,
      input_tokens: cols.input_tokens,
      output_tokens: cols.output_tokens,
    }
    await saveUsageTokens(supabase, row.id, { ...cols, cost_usd: usageCostUsd(answerWith, result) })
    const used = [
      ...new Set((result.steps ?? []).flatMap(st => (st.toolCalls ?? []).flatMap(c => (c ? [c.toolName] : [])))),
    ].filter(n => n !== MORE_TOOLS)
    // Utworzony szkic faktury: podsumowanie zawsze w tej samej, sprawdzonej formie (na WhatsAppie z TAK / NIE)
    const draftText = draftStateText(draftState, opts.channel === 'whatsapp' ? 'whatsapp' : 'app')
    const channel = opts.channel === 'whatsapp' ? 'whatsapp' : 'app'
    // Znaczniki tematu, propozycji dla księgowej i oceny (tylko WhatsApp) – klient ich nie widzi
    const marks = parseMiskaMarkers(result.text)
    const reviewed = draftText ? { text: draftText, flag: null, detail: null } : reviewAnswer(marks.text, data.missing)
    // Model twierdzi „wysłałam / zapisałam”, a nic nie zostało wykonane: dopisek kodem
    if (!draftText)
      reviewed.text = withClaimNote(reviewed.text, {
        pending: hasPendingConfirmation(result.steps),
        channel: opts.channel === 'whatsapp' ? 'whatsapp' : 'app',
      })
    const topic = channel === 'whatsapp' ? (draftText ? 'ksiegowa' : marks.topic) : null
    // Klient napisał, że wcześniejsza odpowiedź była zła (albo dobra) – ocena trafia do tamtej odpowiedzi
    if (channel === 'whatsapp' && marks.verdict)
      await registerLateVerdict(supabase, opts.userId, marks.verdict, question).catch(() => undefined)

    // MiSKA nie wiedziała: pytanie do księgowej idzie do księgowej firmy (z propozycją odpowiedzi),
    // obsługa programu do administracji, a pogaduszki i treści nieprzyzwoite do nikogo
    const escalate = shouldEscalate(reviewed.flag)
    const accountants = escalate && topic === 'ksiegowa' ? await companyAccountants(supabase, opts.companyId) : []
    const target =
      channel === 'whatsapp' ? escalationTarget(escalate, topic, accountants.length > 0) : escalate ? 'admin' : 'none'
    const modelAnswer = reviewed.text
    if (target === 'accountant') reviewed.text = FORWARDED_TO_ACCOUNTANT_TEXT
    // Pogaduszki i treści nieprzyzwoite nie idą do nikogo, więc bez odsyłania do księgowej
    if (escalate && target === 'none' && channel === 'whatsapp') reviewed.text = stripHints(reviewed.text)
    if (target === 'admin') {
      reviewed.text = withAdminHint(reviewed.text, channel)
      await notifyAdminsOfQuestion({ question, companyName: data.companyName, channel })
    }
    // Co jakiś czas (raz na 7 dni) przypomnienie, że MiSKA to AI i wciąż się uczy
    const aiNotice =
      channel === 'whatsapp' && !draftText && shouldAddAiNotice(await lastAiNoticeAt(supabase, opts.userId))
    if (aiNotice) reviewed.text = `${reviewed.text}\n\n_${AI_NOTICE_TEXT}_`
    // Pytanie o zapis dopisuje kod, w brzmieniu z bazy: osoba zawsze widzi, na co odpowiada TAK. Szkic faktury też
    // czeka na TAK, więc wtedy zapis przepada – jedno TAK nie może dotyczyć dwóch rzeczy (audyt 360, SEC-10).
    if (prepared.length && draftText) await cancelPendingWrites(supabase, opts.userId, { channel: 'whatsapp' })
    reviewed.text = withWriteQuestion(reviewed.text, prepared.at(-1)?.question ?? null, !!draftText)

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
        model: answerWith,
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
    // Ukończone kroki kosztowały, choć odpowiedzi nie ma (SEC-28)
    await saveStepUsage(supabase, row.id, answerWith, doneSteps)
    // Osoba nie zobaczy pytania, więc późniejsze TAK nie może wykonać tego zapisu
    if (prepared.length)
      await cancelPendingWrites(supabase, opts.userId, { channel: 'whatsapp' }).catch(() => undefined)
    return { ok: false, error: `MiSKa nie odpowiedziała. ${ACCOUNTANT_HINT}` }
  }
}

/** Propozycja dla księgowej bez dopisków dla klienta („Proszę sprawdzić to z księgową.”). */
function stripHints(text: string): string {
  const t = text.replace(ACCOUNTANT_HINT, '').trim()
  return t || text
}

async function companyNip(
  supabase: ReturnType<typeof createServiceRoleClient>,
  companyId: string,
): Promise<string | null> {
  const { data } = await supabase.from('companies').select('nip').eq('id', companyId).maybeSingle()
  return (data?.nip as string | null | undefined) ?? null
}
