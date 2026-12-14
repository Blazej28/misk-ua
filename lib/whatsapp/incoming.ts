/**
 * Wspólna obsługa przychodzącej wiadomości WhatsApp (MiSKA, router akcji, zapis do bazy),
 * wywoływana z webhooka Meta Cloud API (/api/whatsapp/meta-webhook).
 */

import { strongestMembership } from '@/lib/auth/company-access'
import { effectivePermissions, roleLabel, type Permission } from '@/lib/team'
import { routeWhatsApp, normalizeText as normalizeForRouter, type WaMedia } from '@/lib/whatsapp/router'
import { mirrorAiTurn, routeToTakenOverCase } from '@/lib/messages/cases'
import { CASE_WA } from '@/lib/messages/case-texts'
import { ensureWhatsAppActions } from '@/lib/whatsapp/actions'
import { prepareSiteWorker } from '@/lib/whatsapp/site-worker'
import { postedWorkerReply } from '@/lib/whatsapp/posted-worker'
import { sendWhatsAppText } from '@/lib/whatsapp/send'
import { askSiMsk } from '@/lib/si-msk/ask'
import { whatsappHistory, type ChatTurn } from '@/lib/si-msk/conversation'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import { invoiceIssuerCompany } from '@/lib/whatsapp/invoice-issuer'
import { IW_T } from '@/lib/invoicing/invoice-wa-texts'
import { ATTACHMENT_WAIT_MS, mentionsAttachment } from '@/lib/whatsapp/attachment-wait'
import { isInvoiceRequest } from '@/lib/si-msk/invoice-request'
import { finishMiskaConversation, logMiskaConversation, type MiskaRoute, type MiskaUsage } from '@/lib/si-msk/conversation-log'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { confirmPhoneFromWhatsApp } from '@/lib/whatsapp/phone-verify'
import { claimAnswerFromWhatsApp } from '@/lib/whatsapp/phone-claims'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { MAX_MEDIA_BYTES } from '@/lib/whatsapp/meta'
import { getUnpaidTaxObligations } from '@/lib/tax-obligations'
import { TaxType } from '@/lib/types'
import { 
  matchIntentFromPatterns, 
  normalizeText, 
  applyHardRules, 
  getTaxTypeFromIntent,
  isTaxRelatedIntent,
  renderAnswerTemplate,
  getAIPatterns,
  type IntentMatchResult,
  type AIIntentPattern
} from '@/lib/intent-matcher'
import { getAISettings, recordAIInteraction } from '@/lib/ai-helper'
import { taxIntentOf } from '@/lib/si-msk/tax-answer'
import { hasMessagePrefix } from '@/lib/whatsapp/actions/message'
import { isPurchaseNoticeText } from '@/lib/whatsapp/actions/purchase-notice'
import { assessVoice, confirmationText, detectVoiceIntent, findSensitive, parseConfirmationReply, VOICE_CONFIRM_MINUTES } from '@/lib/voice/voice-core'
import { VOICE_LOCALE } from '@/lib/voice/voice-locale'
import { pendingVoiceConfirmation, updateVoiceRows } from '@/lib/voice/store'
import { canConfirmMonth, confirmMonthComplete, monthChecklistState } from '@/lib/client/month-confirm'
import { monthFromText } from '@/lib/client/month-confirm-core'
import { MONTH_CONFIRM_WA } from '@/lib/client/month-confirm-texts'



// Types
interface UserWithCompanies {
  id: string
  name: string
  email: string
  phone: string
  companies: {
    id: string
    name: string
    nip: string | null
    role: string
    permissions: Permission[]
  }[]
}

// Helper to get file extension from content type
export function getFileExtension(contentType: string | null): string {
  const mimeToExt: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/heic': 'heic',
    'application/pdf': 'pdf',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'image/heif': 'heif',
    'application/xml': 'xml',
    'text/xml': 'xml',
    'text/csv': 'csv',
    'text/plain': 'txt',
    'application/zip': 'zip',
    'application/vnd.oasis.opendocument.spreadsheet': 'ods',
    'application/vnd.oasis.opendocument.text': 'odt',
    'application/rtf': 'rtf',
  }
  return mimeToExt[(contentType || '').toLowerCase().split(';')[0].trim()] || 'bin'
}

export interface IncomingMedia {
  originalUrl: string
  storedUrl: string
  contentType: string
  fileName: string
  bytes: Uint8Array | null
  /** Nazwa pliku nadana przez wysyłającego (np. „RCA 10.2026 Andrii Demchuk.pdf”) */
  originalName?: string | null
  /** Plik nie dotarł: za duży albo błąd pobierania (bytes = null) */
  error?: 'too_large' | 'download' | null
}

export interface IncomingWhatsApp {
  /** Nadawca w formacie whatsapp:+48… */
  from: string
  /** Nasz numer w formacie whatsapp:+… */
  to: string
  body: string
  /** Identyfikator wiadomości Meta (wamid) */
  messageSid: string
  accountSid: string | null
  mediaFiles: IncomingMedia[]
  numMedia: number
  rawPayload: Record<string, unknown>
  startTime: number
  /** Wiadomość głosowa: body to transkrypcja, ids – zapisane nagrania (voice_messages) */
  voice?: { ids: string[] }
}

export interface IncomingResult {
  /** Odpowiedź do wysłania od razu (już zapisana w bazie jako wychodząca) */
  reply: string
  /** Dłuższa praca – wynik idzie osobną wiadomością */
  background: (() => Promise<string | null>) | null
  company: { id: string; name: string } | null
  userName: string | null
  /** Klucz akcji systemu, gdy odpowiedź jest wynikiem akcji (nie odpowiedzią MiSKI AI) */
  action: string | null
  /** Temat wiadomości rozpoznany przez MiSKĘ (po pracy w tle) – zapisywany przy odpowiedzi, żeby księgowa nie widziała pytań o program i pogaduszek */
  topic: () => string | null
}

/** Pobiera załącznik i zapisuje go w prywatnym magazynie. */
export async function storeIncomingMedia(opts: {
  buffer: ArrayBuffer
  contentType: string | null
  messageSid: string
  index: number
  /** Nazwa od wysyłającego – rozszerzenie, gdy typ jest ogólny (application/octet-stream) */
  originalName?: string | null
}): Promise<{ storedUrl: string; fileName: string; bytes: Uint8Array }> {
  if (opts.buffer.byteLength > MAX_MEDIA_BYTES) throw new Error('Załącznik za duży')
  const byType = getFileExtension(opts.contentType)
  const byName = (String(opts.originalName ?? '').toLowerCase().match(/\.([a-z0-9]{1,5})$/) ?? [])[1]
  const extension = byType === 'bin' && byName ? byName : byType
  const safeSid = opts.messageSid.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80)
  const fileName = `whatsapp-${safeSid}-${opts.index}-${Date.now()}.${extension}`
  const blob = await putPrivateFile(`whatsapp/${fileName}`, opts.buffer, opts.contentType || 'application/octet-stream')
  return { storedUrl: blob.url, fileName, bytes: new Uint8Array(opts.buffer) }
}

export async function handleIncomingWhatsApp(input: IncomingWhatsApp): Promise<IncomingResult> {
  const supabase = createServiceRoleClient()
  const { from, to, messageSid, accountSid, mediaFiles, numMedia, startTime } = input
  // Treść do rozpoznania; po potwierdzeniu nagrania („TAK”) to transkrypcja tego nagrania
  let body = input.body

  const primaryMedia = mediaFiles[0] || null
  const phoneNumber = from.replace('whatsapp:', '')

  // Potwierdzenie numeru WhatsApp: „KOD 123456” wysłany z telefonu, który ktoś dopisał do konta w aplikacji
  // (numer trafia do konta dopiero teraz – lib/whatsapp/phone-verify.ts)
  // Odpowiedź właściciela numeru na prośbę innego konta: „ЦЕ Я” / „ЦЕ НЕ Я” (lib/whatsapp/phone-claims.ts)
  const phoneConfirmReply =
    numMedia === 0 && !input.voice
      ? ((await confirmPhoneFromWhatsApp(phoneNumber, body).catch(() => null)) ??
        (await claimAnswerFromWhatsApp(phoneNumber, body).catch(() => null)))
      : null

  // Find user by phone number
  const user = await findUserByPhone(phoneNumber)

  // Wiadomość głosowa czekająca na potwierdzenie: TAK (albo numer firmy) wykonuje polecenie z nagrania,
  // NIE anuluje, a każda inna wiadomość zastępuje to polecenie (poprawka tekstem lub nowe nagranie)
  let voiceIds: string[] = input.voice?.ids ?? []
  let voiceConfirmed = false
  let voiceReply: string | null = null
  let forcedCompany: { id: string; name: string } | null = null
  if (user && (body.trim() || input.voice)) {
    const pending = await pendingVoiceConfirmation(user.id, phoneNumber, VOICE_CONFIRM_MINUTES).catch(() => null)
    if (pending) {
      const candidates = (pending.candidate_company_ids ?? []).map(id => user.companies.find(c => c.id === id)).filter((c): c is UserWithCompanies['companies'][number] => !!c)
      const ans = input.voice || numMedia > 0 ? null : parseConfirmationReply(normalizeForRouter(body), VOICE_LOCALE, candidates.length)
      if (ans?.kind === 'no') {
        await updateVoiceRows([pending.id], { status: 'cancelled' })
        voiceReply = VOICE_LOCALE.texts.cancelled
      } else if (ans && pending.transcript) {
        const chosen = ans.kind === 'company' ? candidates[ans.index] : candidates[0]
        if (chosen) forcedCompany = { id: chosen.id, name: chosen.name }
        body = pending.transcript
        voiceIds = [pending.id]
        voiceConfirmed = true
        await updateVoiceRows([pending.id], { status: 'confirmed', ...(chosen ? { company_id: chosen.id } : {}) })
      } else {
        await updateVoiceRows([pending.id], { status: 'cancelled' })
      }
    }
  }

  // Try to match company from message
  let matchedCompany: { id: string; name: string } | null = forcedCompany
  if (!matchedCompany && user && user.companies.length > 0) {
    // Prośba o fakturę: firma wystawcy („z Goldfisha”), nie nabywca („dla firmy X”), nawet gdy nabywca to też firma użytkownika
    const norm = normalizeForRouter(body)
    if (isInvoiceRequest(norm)) {
      const issuer = invoiceIssuerCompany(norm, user.companies, user.name)
      matchedCompany = issuer ? { id: issuer.id, name: issuer.name } : null
    } else {
      matchedCompany = matchCompanyFromMessage(body, user.companies, user.name)
    }
  }
  // Pracownik na budowie (moduł „Pracownicy na budowach”): godziny, zdjęcia z budowy, historia.
  // Numer bez konta – zawsze; numer z kontem – tylko wiadomości wyglądające na wpis z budowy.
  const siteWorker = await prepareSiteWorker({
    phone: phoneNumber,
    text: body,
    media: mediaFiles.map<WaMedia>(m => ({ bytes: m.bytes, contentType: m.contentType, fileName: m.fileName, storedUrl: m.storedUrl, originalName: m.originalName ?? null, error: m.error ?? null })),
    isUser: !!user,
  }).catch(e => {
    console.error('[whatsapp/site-worker]', (e as Error).message)
    return null
  })
  // Pracownik bez konta pyta o swoje delegowanie („gdzie moje A1?”) – numer z kartoteki pracownika w Kadrach
  const postedReply =
    !user && !siteWorker && numMedia === 0 && phoneConfirmReply === null
      ? await postedWorkerReply(phoneNumber, body).catch(e => {
          console.error('[whatsapp/posted-worker]', (e as Error).message)
          return null
        })
      : null
  // Licznik zużycia: wiadomość zawsze przypisujemy do firmy (nawet gdy AI dopiero dopytuje o firmę).
  // Jedna firma = ta firma, kilka = ostatnio używana z tego numeru, bez historii = pierwsza z listy.
  const billingCompany =
    siteWorker?.company ??
    matchedCompany ??
    (user && user.companies.length > 0 ? await defaultCompanyForPhone(supabase, phoneNumber, user.companies) : null)
  
  // Prepare raw payload for storage
  const rawPayload = input.rawPayload
  
  // Store incoming message in database
  const { data: savedMessage, error: dbError } = await supabase
    .from('whatsapp_messages')
    .insert({
      message_sid: messageSid,
      account_sid: accountSid,
      from_number: from,
      to_number: to,
      body: input.body,
      media_url: primaryMedia?.storedUrl || null,
      media_content_type: primaryMedia?.contentType || null,
      original_twilio_media_url: primaryMedia?.originalUrl || null,
      stored_file_url: primaryMedia?.storedUrl || null,
      file_name: primaryMedia?.fileName || null,
      num_media: numMedia,
      direction: 'incoming',
      status: 'received',
      user_phone: phoneNumber,
      user_name: user?.name || null,
      company_id: billingCompany?.id || null,
      company_name: billingCompany?.name || null,
      raw_payload: rawPayload,
      processed: false
    })
    .select()
    .single()
  
  if (dbError) {
    // Ta sama wiadomość przetwarzana równolegle (Meta ponowiła webhook, zanim skończyliśmy pobierać plik):
    // unikalny message_sid – drugi raz nic nie robimy, żeby nie powstał dubel dokumentu i drugiej odpowiedzi
    if (dbError.code === '23505') {
      console.warn('[whatsapp/incoming] pominięto powtórzoną wiadomość', messageSid)
      return { reply: '', background: null, company: null, userName: user?.name ?? null, action: null, topic: () => null }
    }
    console.error('Error saving message:', dbError)
  }
  
  // ==================== AI PATTERN PIPELINE ====================
  
  // Create response using AI pattern matching
  let responseMessage: string = ''
  let intentResult: IntentMatchResult | null = null
  let background: (() => Promise<string | null>) | null = null

  // 1. Router akcji: dokumenty, polisy, wiadomości do księgowej, moduły (np. Pojazdy – tankowanie)
  const membership = billingCompany && user ? user.companies.find(c => c.id === billingCompany.id) ?? null : null
  let routedIntent: string | null = null

  // Nagranie: przypisanie do osoby, firmy i wiadomości; polecenie zapisujące dane (faktura, koszt projektu)
  // z kwotą, numerem, kontrahentem, danymi osobowymi albo bez wskazania firmy (przy kilku) → najpierw potwierdzenie
  if (user && voiceIds.length) {
    await updateVoiceRows(voiceIds, { user_id: user.id, ...(savedMessage?.id ? { whatsapp_message_id: savedMessage.id } : {}), ...(billingCompany ? { company_id: billingCompany.id } : {}) })
  }
  if (user && input.voice && voiceIds.length && voiceReply === null && body.trim()) {
    const normalized = normalizeForRouter(body)
    const intent = detectVoiceIntent(normalized, VOICE_LOCALE, { accountant: hasMessagePrefix(normalized), invoice: isInvoiceRequest(normalized), tax: !!taxIntentOf(body), purchaseNotice: isPurchaseNoticeText(normalized) })
    const findings = findSensitive(body, normalized, VOICE_LOCALE)
    const check = assessVoice({ intent, findings, companiesCount: user.companies.length, companyNamed: !!matchedCompany })
    const candidates = matchedCompany
      ? [matchedCompany]
      : [...(billingCompany ? [billingCompany] : []), ...user.companies.filter(c => c.id !== billingCompany?.id)].map(c => ({ id: c.id, name: c.name }))
    await updateVoiceRows(voiceIds, {
      intent,
      findings,
      ...(check.needsConfirmation && candidates.length ? { status: 'awaiting_confirmation' as const, candidate_company_ids: candidates.map(c => c.id) } : {}),
    })
    if (check.needsConfirmation && candidates.length) {
      voiceReply = confirmationText({ transcript: body, findings, companies: candidates, companyNamed: !!matchedCompany }, VOICE_LOCALE)
    } else if (intent === 'accountant' && !hasMessagePrefix(normalized)) {
      // „Dzień dobry, zapytaj księgową…” – do akcji przekazania księgowej (z nagraniem)
      body = `do księgowej: ${body}`
    }
  }

  if (phoneConfirmReply !== null) {
    responseMessage = phoneConfirmReply
    routedIntent = 'phone_verified'
    intentResult = { intentKey: 'wa_phone_verified', confidence: 100, matchedKeywords: [], matchedPhrases: [], pattern: null, requiresAccountantApproval: false }
  } else if (voiceReply !== null) {
    responseMessage = voiceReply
    routedIntent = 'voice_confirm'
    intentResult = { intentKey: 'wa_voice_confirm', confidence: 100, matchedKeywords: [], matchedPhrases: [], pattern: null, requiresAccountantApproval: false }
  } else if (siteWorker) {
    try {
      const r = await siteWorker.run(savedMessage?.id ?? null)
      responseMessage = r.reply
      routedIntent = r.intent
      background = r.background ?? null
    } catch (e) {
      console.error('[whatsapp/site-worker] zapis:', (e as Error).message)
      responseMessage = 'Nie udało się zapisać wpisu. Spróbuj ponownie za chwilę.'
      routedIntent = 'site_error'
    }
    intentResult = { intentKey: `wa_${routedIntent}`, confidence: 100, matchedKeywords: [], matchedPhrases: [], pattern: null, requiresAccountantApproval: false }
  } else if (postedReply) {
    responseMessage = postedReply
    routedIntent = 'posted_worker'
    intentResult = {
      intentKey: 'wa_posted_worker',
      confidence: 100,
      matchedKeywords: [],
      matchedPhrases: [],
      pattern: null,
      requiresAccountantApproval: false,
    }
  } else if (user) {
    ensureWhatsAppActions()
    const routed = await routeWhatsApp({
      text: body.trim(),
      normalized: normalizeForRouter(body),
      media: mediaFiles.map<WaMedia>(m => ({ bytes: m.bytes, contentType: m.contentType, fileName: m.fileName, storedUrl: m.storedUrl, originalName: m.originalName ?? null, error: m.error ?? null })),
      phone: phoneNumber,
      messageId: savedMessage?.id ?? null,
      user: { id: user.id, name: user.name, email: user.email },
      company: membership ? { id: membership.id, name: membership.name, nip: membership.nip } : null,
      role: membership?.role ?? null,
      permissions: membership?.permissions ?? [],
      companies: user.companies.map(c => ({ id: c.id, name: c.name, role: c.role, permissions: c.permissions })),
      voice: voiceIds.length ? { ids: voiceIds, confirmed: voiceConfirmed } : undefined,
    })
    if (routed) {
      responseMessage = routed.reply
      routedIntent = routed.intent
      background = routed.background ?? null
      intentResult = { intentKey: `wa_${routed.intent}`, confidence: 100, matchedKeywords: [], matchedPhrases: [], pattern: null, requiresAccountantApproval: false }
    }
  } else if (numMedia > 0 || body.trim()) {
    responseMessage =
      'Nie znam tego numeru. Dopisz go do swojego konta w aplikacji MiSKA: zakladka WhatsApp, przycisk „Moj numer” (albo popros wlasciciela firmy o wpisanie go w Dostepach firmy).'
    routedIntent = 'unknown_number'
  }

  // Prośba o wystawienie faktury tekstem: zawsze MiSKA z narzędziem szkicu faktury, nie reguły słów kluczowych
  // (słowo „VAT” w „Stawka VAT 23%” dawało wcześniej odpowiedź o zaległym VAT)
  const invoiceRequest = !routedIntent && numMedia === 0 && isInvoiceRequest(normalizeForRouter(body))
  // Ścieżka do logu rozmów (superadmin → Rozmowy z MiSKA)
  let logRoute: MiskaRoute | null = routedIntent === 'unknown_number' ? 'nieznany_numer' : routedIntent ? 'akcja' : null
  const siMeta: { tools: string[]; invoiceId: string | null; failed: string | null; usage: MiskaUsage | null; topic: string | null } = { tools: [], invoiceId: null, failed: null, usage: null, topic: null }

  // 2. Stare reguły słów kluczowych i wzorce odpowiedzi tylko tam, gdzie MiSKA nie może odpowiedzieć
  // (plik, którego nie obsłużyła żadna akcja, albo numer bez firmy). Każde pytanie tekstem idzie do MiSKI –
  // reguły dawały odpowiedzi nie na temat („Ile mam pozycji w magazynie” → „nie masz zaległych podatków”).
  if (!routedIntent) {
    if (!invoiceRequest && (numMedia > 0 || !user || !membership)) {
     try {
      // Kilka firm: bez nazwy firmy w pytaniu odpowiadamy dla ostatnio używanej (z dopiskiem),
      // a „wszystkie firmy” daje odpowiedź dla wszystkich firm z tego numeru.
      const scope = companyScope(body, user, matchedCompany, billingCompany)
      const result = await createAIResponse(body, numMedia > 0, user, matchedCompany, supabase, scope)
      responseMessage = result.response
      if (scope.defaulted && scope.company && result.intentResult && isTaxRelatedIntent(result.intentResult.intentKey) && responseMessage) {
        responseMessage += `\n\n(Dotyczy firmy ${scope.company.name}. Napisz „wszystkie firmy” albo nazwe innej firmy, jesli chodzi o cos innego.)`
      }
      intentResult = result.intentResult
      logRoute = result.intentResult && result.intentResult.intentKey === applyHardRules(normalizeText(body)) ? 'regula' : 'wzorzec'
    } catch (responseError) {
      console.error('Error generating response:', responseError)
      responseMessage = 'Przepraszam, wystapil blad podczas przetwarzania. Sprobuj ponownie lub napisz "pomoc".'
     }
    }

    // 3. Każde pytanie tekstem: odpowiada MiSKA (model z narzędziami) na danych firmy przypisanej do numeru.
    // Ciągłość rozmowy: ostatnie wiadomości z tego numeru (2 godziny) idą do MiSKI jako historia,
    // a pytanie nawiązujące („a za wrzesień?”, „czy ten protokół…”) zawsze przejmuje MiSKA.
    // Księgowa przejęła rozmowę (sprawa „w trakcie”): wiadomość idzie do niej, MiSKA nie odpowiada sama,
    // żeby klient nie dostał dwóch sprzecznych odpowiedzi (od AI i od księgowej)
    let heldCase = false
    if (user && membership && body.trim() && numMedia === 0 && !invoiceRequest) {
      const held = await routeToTakenOverCase({ companyId: membership.id, userId: user.id, body: body.trim() }).catch(e => {
        console.error('[whatsapp/incoming] sprawa księgowej:', (e as Error).message)
        return null
      })
      if (held) {
        heldCase = true
        routedIntent = 'case_accountant'
        logRoute = 'akcja'
        intentResult = { intentKey: 'wa_case_accountant', confidence: 100, matchedKeywords: [], matchedPhrases: [], pattern: null, requiresAccountantApproval: false }
        // Potwierdzenie najwyżej raz na 30 minut (kolejne wiadomości trafiają do księgowej po cichu)
        const since = new Date(Date.now() - 30 * 60_000).toISOString()
        const { count } = await supabase
          .from('whatsapp_messages')
          .select('id', { count: 'exact', head: true })
          .eq('direction', 'outgoing')
          .eq('user_phone', phoneNumber)
          .eq('raw_payload->>action', 'case_accountant')
          .gte('created_at', since)
        responseMessage = count ? '' : CASE_WA.heldByAccountant(membership.name)
      }
    }
    const history = user && membership && !heldCase ? await recentConversation(supabase, phoneNumber, savedMessage?.created_at ?? null) : []
    if (!heldCase && user && membership && body.trim().length >= 1 && numMedia === 0) {
      const q = body.trim()
      const m = membership
      const u = user
      logRoute = 'miska'
      intentResult = { intentKey: invoiceRequest ? 'wa_invoice_request' : 'wa_si_msk', confidence: 100, matchedKeywords: [], matchedPhrases: [], pattern: null, requiresAccountantApproval: false }
      if (invoiceRequest && !m.permissions.includes('invoices')) {
        responseMessage = IW_T.noInvoicePermission(m.name)
      } else {
      responseMessage = invoiceRequest
        ? IW_T.preparing(m.name)
        : `Sprawdzam dane firmy ${m.name}, odpowiem za chwile.`
      const sentAt = savedMessage?.created_at ?? new Date().toISOString()
      background = async () => {
        // Tekst o zdjęciu przyszedł przed samym zdjęciem: gdy plik dojdzie, odpowiada ścieżka zdjęć, nie MiSKA
        if (mentionsAttachment(q)) {
          // Termin liczony od przyjścia wiadomości (przy głosówce część czasu zjadła już transkrypcja), sprawdzane co sekundę
          const deadline = startTime + ATTACHMENT_WAIT_MS
          for (;;) {
            const left = deadline - Date.now()
            if (left > 0) await new Promise(res => setTimeout(res, Math.min(1000, left)))
            const { count } = await supabase
              .from('whatsapp_messages')
              .select('id', { count: 'exact', head: true })
              .eq('from_number', from)
              .eq('direction', 'incoming')
              .gt('num_media', 0)
              .gte('created_at', sentAt)
            if (count) return null
            if (Date.now() >= deadline) break
          }
        }
        const r = await askSiMsk({ companyId: m.id, userId: u.id, role: m.role, permissions: m.permissions, question: q, channel: 'whatsapp', history, phone: phoneNumber, companies: u.companies.map(c => ({ name: c.name, role: roleLabel(c.role) })) })
        if (!r.ok) siMeta.failed = r.error
        if (r.ok) {
          siMeta.topic = r.topic
          // Temat od razu na wiadomości klienta (Centrum AI ukrywa przed księgową pytania o program, pogaduszki i treści nieprzyzwoite)
          if (r.topic && savedMessage?.id) {
            await supabase
              .from('whatsapp_messages')
              .update({ topic: r.topic })
              .eq('id', savedMessage.id)
              .then(({ error }) => error && console.error('[whatsapp/incoming] temat:', error.code))
          }
          siMeta.tools = r.tools
          siMeta.invoiceId = r.invoiceId
          siMeta.usage = r.usage
          // Sprawa czekająca na księgową: pytanie i odpowiedź MiSKI trafiają do jej historii (księgowa widzi, co odpisała MiSKA)
          if (r.forwarded !== 'accountant') await mirrorAiTurn({ companyId: m.id, userId: u.id, question: q, answer: r.text }).catch(() => undefined)
          return r.text
        }
        if (r.error === 'forbidden') {
          return 'Pytania o dane firmy przez MiSKE sa dostepne dla wlasciciela i ksiegowej. Mozesz napisac „do ksiegowej: …” – przekaze wiadomosc.'
        }
        return r.error
      }
      }
    }
    if (invoiceRequest && !responseMessage) {
      responseMessage = IW_T.whichCompany
      logRoute = 'miska'
    }
  }

  // Bez wiadomości „na uspokojenie” („Sprawdzam dane…, odpowiem za chwilę”): przy dłuższej pracy w tle
  // użytkownik widzi przeczytanie i „pisze…” (wskaźnik pisania Meta), a potem od razu wynik.
  if (background) responseMessage = ''

  // Log rozmowy do testów MiSKI; odpowiedź wysyłana później (background) uzupełnia ten sam wpis
  if (body.trim() || numMedia > 0) {
    const logId = await logMiskaConversation({
      channel: 'whatsapp',
      company_id: billingCompany?.id ?? null,
      company_name: billingCompany?.name ?? null,
      user_id: user?.id ?? null,
      user_name: user?.name ?? null,
      phone: phoneNumber,
      question: body,
      answer: responseMessage,
      route: logRoute,
      intent: intentResult?.intentKey ?? null,
      confidence: intentResult?.confidence ?? null,
      status: background ? 'pending' : 'ok',
      response_ms: background ? null : Date.now() - startTime,
      has_media: numMedia > 0,
      whatsapp_message_id: savedMessage?.id ?? null,
    })
    if (background) {
      const work = background
      background = async () => {
        try {
          const text = await work()
          await finishMiskaConversation(logId, {
            answer: [responseMessage, text].filter(Boolean).join('\n\n') || null,
            status: siMeta.failed ? 'error' : 'ok',
            error: siMeta.failed,
            response_ms: Date.now() - startTime,
            intent: siMeta.tools.length ? `${intentResult?.intentKey ?? ''} (${siMeta.tools.join(', ')})` : null,
            invoice_id: siMeta.invoiceId,
            usage: siMeta.usage,
          })
          return text
        } catch (e) {
          await finishMiskaConversation(logId, { status: 'error', error: (e as Error).message, response_ms: Date.now() - startTime })
          throw e
        }
      }
    }
  }

  // Record AI interaction for statistics
  const responseTimeMs = Date.now() - startTime
  await recordAIInteraction(supabase, {
    companyId: matchedCompany?.id,
    customerUserId: user?.id,
    messageId: savedMessage?.id,
    customerMessage: body,
    detectedIntent: intentResult?.intentKey,
    confidence: intentResult?.confidence || 0,
    aiDraftAnswer: responseMessage,
    finalAnswerSent: responseMessage,
    answerSource: intentResult?.confidence && intentResult.confidence >= 70 ? 'ai_auto' : 'ai_auto',
    status: intentResult?.requiresAccountantApproval ? 'pending_accountant_approval' : 'auto_sent',
    responseTimeMs,
  }).catch(err => console.error('Failed to record AI interaction:', err))
  
  // Wynik twardej akcji oznaczamy w historii, żeby MiSKA AI wiedziała, że to zrobił system (a nie odwoływała tego)
  const systemAction = routedIntent && routedIntent !== 'unknown_number' ? routedIntent : null
  // Save outgoing response (wynik pracy w tle zapisuje się przy wysyłce)
  if (responseMessage) await supabase
    .from('whatsapp_messages')
    .insert({
      from_number: to,
      to_number: from,
      body: responseMessage,
      direction: 'outgoing',
      status: 'sent',
      user_phone: phoneNumber,
      user_name: user?.name || null,
      company_id: billingCompany?.id || null,
      company_name: billingCompany?.name || null,
      ...(systemAction ? { raw_payload: { source: 'action', action: systemAction } } : {}),
    })
    .then(({ error }) => {
      if (error) console.error('Error saving outgoing message:', error)
    })
  

  return { reply: responseMessage, background, company: billingCompany, userName: user?.name ?? null, action: systemAction, topic: () => siMeta.topic }
}

// ==================== AI RESPONSE PIPELINE ====================

export interface CompanyScope {
  /** Firma, której dotyczy odpowiedź (null = wszystkie firmy lub brak firm) */
  company: { id: string; name: string } | null
  /** true, gdy firma została przyjęta domyślnie (ostatnio używana), a nie podana w wiadomości */
  defaulted: boolean
  /** true, gdy użytkownik prosi o wszystkie firmy */
  all: boolean
}

/** Czy wiadomość prosi o odpowiedź dla wszystkich firm („wszystkie firmy”, „podaj wszystkie”), a nie o wszystkie podatki. */
export function wantsAllCompanies(body: string): boolean {
  const t = (body || '').toLowerCase()
  if (/wszystk\w*\s+(moich\s+|moje\s+)?firm/.test(t)) return true
  return /\bwszystk\w*/.test(t) && !/wszystk\w*\s+(podatk|oplat|opłat|zobowiaz|zobowiąz)/.test(t)
}

export function companyScope(
  body: string,
  user: { companies: { id: string; name: string }[] } | null,
  matchedCompany: { id: string; name: string } | null,
  lastCompany: { id: string; name: string } | null,
): CompanyScope {
  if (matchedCompany) return { company: matchedCompany, defaulted: false, all: false }
  const count = user?.companies.length ?? 0
  if (count > 1 && wantsAllCompanies(body)) return { company: null, defaulted: false, all: true }
  if (count === 1) return { company: lastCompany, defaulted: false, all: false }
  return { company: lastCompany, defaulted: count > 1 && !!lastCompany, all: false }
}

interface AIResponseResult {
  response: string
  intentResult: IntentMatchResult | null
}

/**
 * Main AI response function using pattern matching from database
 */
async function createAIResponse(
  body: string,
  hasMedia: boolean,
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
  supabase: ReturnType<typeof createServiceRoleClient>,
  scope: CompanyScope = { company: matchedCompany, defaulted: false, all: false },
): Promise<AIResponseResult> {
  const normalizedMessage = normalizeText(body)
  // Pracownik (rola „employee”) widzi tylko własne dokumenty: odpowiedzi z danymi firmy (podatki, terminy,
  // polisy) nie obejmują firm, w których ma tylko tę rolę. Wysyłanie dokumentów działa jak dotąd.
  const mediaUser = user
  const mediaCompany = matchedCompany
  const ownOnlyIds = new Set((user?.companies ?? []).filter(c => c.role === 'employee').map(c => c.id))
  if (ownOnlyIds.size) {
    user = user ? { ...user, companies: user.companies.filter(c => !ownOnlyIds.has(c.id)) } : null
    if (matchedCompany && ownOnlyIds.has(matchedCompany.id)) matchedCompany = null
    if (scope.company && ownOnlyIds.has(scope.company.id)) scope = { ...scope, company: null }
  }
  const userName = user?.name?.split(' ')[0] || ''
  const greeting = userName ? `${userName}, ` : ''
  
  
  // Get AI settings (confidence threshold)
  const aiSettings = await getAISettings(supabase)
  
  // 1. HARD RULES FIRST - Tax keywords always take precedence
  const hardRuleIntent = applyHardRules(normalizedMessage)
  if (hardRuleIntent) {
    const patterns = await getAIPatterns()
    const pattern = patterns.find(p => p.intent_key === hardRuleIntent)
    
    return {
      response: await handleTaxIntent(hardRuleIntent, user, scope.company, userName, pattern, scope.all),
      intentResult: {
        intentKey: hardRuleIntent,
        confidence: 95,
        matchedKeywords: [],
        matchedPhrases: [],
        pattern: pattern || null,
        requiresAccountantApproval: false,
      }
    }
  }
  
  // 2. Check for document upload
  if (hasMedia) {
    return handleDocumentUpload(mediaUser, mediaCompany, greeting)
  }
  
  // 3. Check for company selection response
  const companySelectionResult = await handleCompanySelection(body, user)
  if (companySelectionResult) {
    return {
      response: companySelectionResult,
      intentResult: { intentKey: 'company_selection', confidence: 100, matchedKeywords: [], matchedPhrases: [], pattern: null, requiresAccountantApproval: false },
    }
  }
  
  // 4. Match intent using AI patterns from database
  const intentResult = await matchIntentFromPatterns(body)
  
  // 5. Handle based on intent and confidence
  const response = await handleIntent(
    intentResult,
    user,
    matchedCompany,
    userName,
    aiSettings.confidenceThreshold,
    body,
    scope,
  )
  
  return { response, intentResult }
}

/**
 * Handle intent based on action_key and confidence
 */
async function handleIntent(
  intentResult: IntentMatchResult,
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
  userName: string,
  confidenceThreshold: number,
  originalMessage: string,
  scope: CompanyScope = { company: matchedCompany, defaulted: false, all: false },
): Promise<string> {
  const { intentKey, confidence, pattern, requiresAccountantApproval } = intentResult
  
  
  // Check if confidence is below threshold or requires accountant approval
  if (requiresAccountantApproval || confidence < confidenceThreshold) {
    
    // For tax-related intents, still try to provide data but mark for review
    if (isTaxRelatedIntent(intentKey)) {
      return await handleTaxIntent(intentKey, user, scope.company, userName, pattern, scope.all)
    }
    
    // For other low-confidence intents, ask for clarification
    return 'Nie mam pewnosci, o co pytasz. Czy chodzi Ci o ZUS, VAT, PIT, CIT, PPE czy wszystkie podatki? Mozesz tez wyslac zdjecie dokumentu.'
  }
  
  // Handle based on action_key
  const actionKey = pattern?.action_key || ''
  
  switch (actionKey) {
    case 'get_unpaid_tax_obligations':
      return await handleTaxIntent(intentKey, user, scope.company, userName, pattern, scope.all)
    
    case 'get_missing_documents':
      return await handleMissingDocuments(user, scope.company, originalMessage)
    
    case 'mark_month_ready_for_accounting':
      return await handleMonthReady(user, matchedCompany, originalMessage, pattern)
    
    case 'send_greeting':
      return handleGreeting(userName, pattern)
    
    case 'send_help':
      return handleHelp(user, pattern)
    
    case 'escalate_to_accountant':
      return handleEscalation(userName, pattern)
    
    case 'faq_answer_requires_context':
    case 'faq_answer_requires_accountant_approval':
      return handleFAQWithContext(pattern, userName)
    
    case 'detect_foreign_subscription_document':
      return handleForeignSubscription(pattern)
    
    case 'get_payment_deadlines':
      return await handlePaymentDeadlines(user, matchedCompany, userName, pattern)
    
    case 'insurance_query':
      return await handleInsuranceQuery(user, matchedCompany, userName, pattern)
    
    case 'monthly_payments_query':
      return await handleMonthlyPaymentsQuery(user, matchedCompany, userName, pattern)
    
    default:
      // Unknown action - use template if available
      if (pattern?.answer_template) {
        return renderAnswerTemplate(pattern.answer_template, {
          company_name: matchedCompany?.name || 'Twoja firma',
          user_name: userName,
        })
      }
      return 'Jak moge Ci pomoc? Zapytaj o ZUS, VAT, PIT lub wyslij zdjecie dokumentu.'
  }
}

/**
 * Handle tax-related intents
 */
async function handleTaxIntent(
  intentKey: string,
  user: UserWithCompanies | null,
  targetCompany: { id: string; name: string } | null,
  userName: string,
  pattern?: AIIntentPattern | null,
  allCompanies = false,
): Promise<string> {
  
  if (!user || user.companies.length === 0) {
    return 'Nie znalazlem Twoich firm w systemie. Skontaktuj sie z ksiegowa.'
  }
  
  // If user has multiple companies and none matched, ask which one
  if (!targetCompany && user.companies.length > 1 && !allCompanies) {
    const companyList = user.companies.map((c, i) => `${i + 1}. ${c.name}`).join('\n')
    return `${userName ? userName + ', ' : ''}ktorej firmy dotyczy pytanie?\n\n${companyList}\n\nOdpowiedz numerem lub nazwa firmy.`
  }
  
  // Use the single company if only one
  if (!targetCompany && user.companies.length === 1) {
    targetCompany = { id: user.companies[0].id, name: user.companies[0].name }
  }
  
  // Get tax type from intent
  const taxType = getTaxTypeFromIntent(intentKey) as TaxType | null
  
  
  // Get unpaid tax obligations
  const result = await getUnpaidTaxObligations(
    user.id,
    taxType,
    targetCompany?.id || null,
    null
  )
  
  if (!result.success) {
    console.error('Tax query failed:', result.error)
    return userName 
      ? `${userName}, przepraszam - wystapil blad podczas sprawdzania zobowiazan. Sprobuj ponownie za chwile.`
      : 'Przepraszam, wystapil blad podczas sprawdzania zobowiazan. Sprobuj ponownie za chwile.'
  }
  
  // Format response
  let response = result.formatted_response
  
  // Add personalized greeting for positive results
  if (userName && result.total_pending > 0) {
    const taxLabel = taxType || 'podatki'
    response = `${userName}, ${taxLabel} do zaplaty:\n\n${response}`
  } else if (userName && result.total_pending === 0) {
    response = `${userName}, ${response}`
  }
  
  return response.trim()
}

/**
 * Handle document upload
 */
function handleDocumentUpload(
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
  greeting: string
): AIResponseResult {
  let response: string
  
  if (matchedCompany) {
    response = `${greeting}dziekuje za dokument! Przypisalem go do firmy ${matchedCompany.name}. Ksiegowa sprawdzi go wkrotce.`
  } else if (user && user.companies.length > 1) {
    const companyList = user.companies.map((c, i) => `${i + 1}. ${c.name}`).join('\n')
    response = `${greeting}dziekuje za dokument! Do ktorej firmy go przypisac?\n\n${companyList}\n\nOdpowiedz numerem lub nazwa firmy.`
  } else if (user && user.companies.length === 1) {
    response = `${greeting}dziekuje za dokument! Przypisalem go do firmy ${user.companies[0].name}. Ksiegowa sprawdzi go wkrotce.`
  } else {
    response = 'Dziekuje za dokument! Nasz system AI analizuje go teraz. Ksiegowa sprawdzi dokument i skontaktuje sie z Toba wkrotce.'
  }
  
  return {
    response,
    intentResult: {
      intentKey: 'document_upload',
      confidence: 100,
      matchedKeywords: [],
      matchedPhrases: [],
      pattern: null,
      requiresAccountantApproval: false,
    }
  }
}

/**
 * Handle company selection response
 */
async function handleCompanySelection(
  body: string,
  user: UserWithCompanies | null
): Promise<string | null> {
  if (!user || user.companies.length <= 1) return null
  // Wybór firmy ma sens tylko jako odpowiedź na pytanie „do której firmy przypisać dokument”:
  // krótka wiadomość (numer albo sama nazwa) i czekający dokument bez firmy.
  // Pytanie z nazwą firmy („ile Fachowcy mają przychodu…”) idzie dalej do zwykłych odpowiedzi.
  if (!isShortCompanyAnswer(body)) return null
  const pending = await pendingDocumentIds(user.phone)
  if (pending.length === 0) return null
  
  const companyNumber = parseInt(body?.trim())
  if (companyNumber >= 1 && companyNumber <= user.companies.length) {
    const selectedCompany = user.companies[companyNumber - 1]
    await updatePreviousDocumentWithCompany(user.id, user.phone, selectedCompany)
    return `${user.name?.split(' ')[0] || ''}, zapisalem! Dokument zostal przypisany do firmy ${selectedCompany.name}.`.trim()
  }
  
  // Check if user typed company name directly
  const typedCompany = matchCompanyFromMessage(body, user.companies)
  if (typedCompany) {
    await updatePreviousDocumentWithCompany(user.id, user.phone, typedCompany)
    return `${user.name?.split(' ')[0] || ''}, zapisalem! Dokument zostal przypisany do firmy ${typedCompany.name}.`.trim()
  }
  
  return null
}

/** Firma, której dotyczy pytanie o komplet dokumentów: wskazana w wiadomości albo jedyna firma osoby. */
function monthCompany(
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
): { company: { id: string; name: string } } | { reply: string } {
  if (matchedCompany) return { company: matchedCompany }
  const companies = user?.companies ?? []
  if (companies.length === 1) return { company: companies[0] }
  if (!companies.length) return { reply: MONTH_CONFIRM_WA.noCompany }
  return { reply: MONTH_CONFIRM_WA.whichCompany(companies.map(c => c.name)) }
}

/**
 * „Czego brakuje za listopad?” – pozycje z listy dokumentów miesiąca przygotowanej przez księgową.
 */
async function handleMissingDocuments(
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
  originalMessage: string,
): Promise<string> {
  const target = monthCompany(user, matchedCompany)
  if ('reply' in target) return target.reply
  const { company } = target
  if (!user || !(await canConfirmMonth(company.id, user.id))) return MONTH_CONFIRM_WA.noAccess(company.name)
  const month = monthFromText(originalMessage)
  const state = await monthChecklistState(company.id, month)
  if (!state) return MONTH_CONFIRM_WA.noChecklist(company.name, month)
  if (state.confirmed) return MONTH_CONFIRM_WA.confirmedBefore(company.name, month)
  if (state.open.length) return MONTH_CONFIRM_WA.missingList(company.name, month, state.open)
  return MONTH_CONFIRM_WA.allPresent(company.name, month)
}

/**
 * „Listopad gotowy” – potwierdzenie kompletu dokumentów, tak samo jak przycisk „Potwierdzam komplet dokumentów”
 * w Panelu klienta: tylko gdy księgowa przygotowała listę i nic na niej nie brakuje; biuro dostaje powiadomienie.
 */
async function handleMonthReady(
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
  originalMessage: string,
  pattern?: AIIntentPattern | null,
): Promise<string> {
  const target = monthCompany(user, matchedCompany)
  if ('reply' in target) return target.reply
  const { company } = target
  if (!user || !(await canConfirmMonth(company.id, user.id))) return MONTH_CONFIRM_WA.noAccess(company.name)
  const month = monthFromText(originalMessage)
  const state = await monthChecklistState(company.id, month)
  if (!state) return MONTH_CONFIRM_WA.noChecklist(company.name, month)
  if (state.confirmed) return MONTH_CONFIRM_WA.alreadyConfirmed(company.name, month)
  if (state.open.length) return MONTH_CONFIRM_WA.missing(company.name, month, state.open)
  const saved = await confirmMonthComplete(company.id, month, user.id)
  if (!saved.ok)
    return saved.reason === 'no_checklist' ? MONTH_CONFIRM_WA.noChecklist(company.name, month) : MONTH_CONFIRM_WA.failed
  if (pattern?.answer_template) {
    return renderAnswerTemplate(pattern.answer_template, { company_name: company.name, period: month })
  }
  return MONTH_CONFIRM_WA.confirmed(company.name, month)
}

/**
 * Handle greeting
 */
function handleGreeting(userName: string, pattern?: AIIntentPattern | null): string {
  if (pattern?.answer_template) {
    return renderAnswerTemplate(pattern.answer_template, { user_name: userName })
  }
  
  if (userName) {
    return `Dzien dobry ${userName}! Jak moge Ci dzis pomoc? Mozesz zapytac o ZUS, VAT, PIT lub wyslac zdjecie dokumentu.`
  }
  return 'Dzien dobry! Jestem MiSKA – Moja Interaktywna Super Ksiegowa AI, osobista asystentka Twojej firmy. Jak moge Ci pomoc?'
}

/**
 * Handle help request
 */
function handleHelp(user: UserWithCompanies | null, pattern?: AIIntentPattern | null): string {
  const companies = user?.companies.map(c => c.name).join(', ') || ''
  
  if (pattern?.answer_template) {
    return renderAnswerTemplate(pattern.answer_template, { companies })
  }
  
  return `MiSKA – Moja Interaktywna Super Ksiegowa AI - Pomoc

Mozesz:
- Zapytac "ile ZUS?" lub "ile VAT?"
- Zapytac "ile mam do zaplaty?"
- Wyslac zdjecie faktury lub paragonu
- Zapytac o status rozliczenia

${companies ? `Twoje firmy: ${companies}` : ''}

Jak moge Ci pomoc?`
}

/**
 * Handle escalation to accountant
 */
function handleEscalation(userName: string, pattern?: AIIntentPattern | null): string {
  if (pattern?.answer_template) {
    return renderAnswerTemplate(pattern.answer_template, { user_name: userName })
  }
  
  return 'Przekazuje sprawe do ksiegowej. Odpowie po sprawdzeniu danych.'
}

/**
 * Handle FAQ with context (requires accountant approval)
 */
function handleFAQWithContext(pattern?: AIIntentPattern | null, userName?: string): string {
  if (pattern?.answer_template) {
    return renderAnswerTemplate(pattern.answer_template, { user_name: userName || '' })
  }
  
  return 'Przygotowuje odpowiedz dla ksiegowej do zatwierdzenia. Odpowiem wkrotce.'
}

/**
 * Handle foreign subscription detection
 */
function handleForeignSubscription(pattern?: AIIntentPattern | null): string {
  if (pattern?.answer_template) {
    return pattern.answer_template
  }
  
  return 'Widze, ze moze chodzic o subskrypcje zagraniczna. Dodaj fakture lub potwierdzenie z danej uslugi, jesli dotyczy tego miesiaca.'
}

/**
 * Handle payment deadlines query
 */
async function handlePaymentDeadlines(
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
  userName: string,
  pattern?: AIIntentPattern | null
): Promise<string> {
  // Use tax obligations to get deadlines
  if (!user) {
    return 'Nie znalazlem Twoich firm w systemie. Skontaktuj sie z ksiegowa.'
  }
  
  const result = await getUnpaidTaxObligations(
    user.id,
    null,
    matchedCompany?.id || null,
    null
  )
  
  if (result.success && result.total_pending > 0) {
    return `${userName ? userName + ', t' : 'T'}erminy platnosci: ${result.formatted_response}`
  }
  
  return `${userName ? userName + ', n' : 'N'}ie masz zalegych platnosci!`
}

// ==================== HELPER FUNCTIONS ====================

/**
 * Find user by phone number
 */
async function findUserByPhone(phone: string): Promise<UserWithCompanies | null> {
  const supabase = createServiceRoleClient()
  const e164 = normalizePhone(phone)
  if (!e164) return null

  // Numer konta (users.phone) w kilku zapisach; przy duplikacie bierzemy ostatnio logowane konto
  const { data: candidates } = await supabase
    .from('users')
    .select('id, name, email, phone, role, is_demo, last_login_at')
    .in('phone', phoneVariants(e164))
    .order('last_login_at', { ascending: false, nullsFirst: false })
    .limit(5)
  // Ten sam numer może mieć kilka kont (np. superadmin i konto klienta, stare konto demo).
  // Kolejność: zwykłe konto z firmą → superadmin z firmą → zwykłe konto → reszta; konto demo zawsze na końcu
  // (demo nie może przejąć wiadomości prawdziwego konta – lib/whatsapp/phone-claims.ts).
  let found = candidates?.[0]
  if (candidates && candidates.length > 1) {
    const { data: members } = await supabase
      .from('company_users')
      .select('user_id')
      .in('user_id', candidates.map(c => c.id))
    const withCompany = new Set((members ?? []).map(m => m.user_id))
    const rank = (c: { id: string; role?: string | null; is_demo?: boolean | null }) =>
      (c.is_demo ? 10 : 0) + (withCompany.has(c.id) ? 0 : 2) + (c.role === 'super_admin' ? 1 : 0)
    found = [...candidates].sort((a, b) => rank(a) - rank(b))[0]
    console.warn('[whatsapp/webhook] ten sam numer ma kilka kont, wybrano konto wg pierwszeństwa')
  }
  if (!found) {
    console.log('[whatsapp/webhook] nie znaleziono konta dla numeru')
    return null
  }
  const user = { id: found.id, name: found.name, email: found.email, phone: found.phone }

  const { data: companyUsers } = await supabase
    .from('company_users')
    .select('company_id, role, permissions')
    .eq('user_id', user.id)
  
  if (!companyUsers || companyUsers.length === 0) {
    return { ...user, companies: [] }
  }
  
  const companyIds = [...new Set(companyUsers.map(cu => cu.company_id))]
  const { data: companies } = await supabase
    .from('companies')
    .select('id, name, nip')
    .in('id', companyIds)
    .is('deleted_at', null)
  
  if (!companies) {
    return { ...user, companies: [] }
  }
  
  // Ta sama osoba może mieć kilka wierszy w firmie – bierzemy najmocniejszą rolę
  const companiesWithRoles = companies.map(c => {
    const cu = strongestMembership(companyUsers.filter(x => x.company_id === c.id) as { role: string; permissions: string[] | null }[])
    const role = cu?.role || 'viewer'
    return { id: c.id, name: c.name, nip: (c.nip as string | null) ?? null, role, permissions: effectivePermissions(role, cu?.permissions) }
  })
  
  return { ...user, companies: companiesWithRoles }
}

async function defaultCompanyForPhone(
  supabase: ReturnType<typeof createServiceRoleClient>,
  phone: string,
  companies: { id: string; name: string }[],
): Promise<{ id: string; name: string } | null> {
  if (companies.length === 1) return { id: companies[0].id, name: companies[0].name }
  const e164 = normalizePhone(phone)
  if (e164) {
    const { data } = await supabase
      .from('whatsapp_messages')
      .select('company_id')
      .in('user_phone', phoneVariants(e164))
      .not('company_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
    const last = data?.[0]?.company_id
    const c = companies.find(x => x.id === last)
    if (c) return { id: c.id, name: c.name }
  }
  return companies[0] ? { id: companies[0].id, name: companies[0].name } : null
}

/**
 * Match company from message content
 */
function matchCompanyFromMessage(
  message: string,
  companies: { id: string; name: string; role: string }[],
  senderName?: string | null,
): { id: string; name: string } | null {
  const c = matchCompanyInText(message, companies, [senderName])
  return c ? { id: c.id, name: c.name } : null
}

/**
 * Update previous document with company
 */
/** Krótka odpowiedź z wyborem firmy: sam numer albo kilka słów bez pytania. */
const HISTORY_WINDOW_MS = 2 * 60 * 60 * 1000

/** Ostatnie wiadomości rozmowy z tego numeru sprzed bieżącej wiadomości, jako historia dla MiSKI. */
async function recentConversation(
  supabase: ReturnType<typeof createServiceRoleClient>,
  phone: string,
  beforeIso: string | null,
): Promise<ChatTurn[]> {
  const before = beforeIso ?? new Date().toISOString()
  const since = new Date(new Date(before).getTime() - HISTORY_WINDOW_MS).toISOString()
  const { data, error } = await supabase
    .from('whatsapp_messages')
    .select('direction, body, media_content_type, num_media, raw_payload, created_at')
    .in('user_phone', phoneVariants(phone))
    .gte('created_at', since)
    .lt('created_at', before)
    .order('created_at', { ascending: false })
    .limit(10)
  if (error) {
    console.error('[whatsapp] historia rozmowy:', error.code)
    return []
  }
  return whatsappHistory(data ?? [])
}

/**
 * Pytanie, które nawiązuje do wcześniejszej rozmowy i bez niej nie ma sensu:
 * „a za wrzesień?”, „i w Fachowcach?”, „czy ten protokół został zapisany?”, „a to?”.
 */
export function isFollowUpQuestion(body: string): boolean {
  const n = normalizeForRouter(body)
  if (!n) return false
  if (/^(a|i|oraz|no i|a co|a jak|a ile|a czy|a gdzie|a kiedy)\b/.test(n)) return true
  if (/\b(ten|ta|to|tego|tej|tym|te|tych|tamten|powyzsz\w*|wczesniejsz\w*|poprzedni\w*|ostatni\w*|wyslan\w*)\s+(protokol|plik|dokument|zdjeci|paragon|faktur|pytani|odpowiedz|wiadomosc)/.test(n)) return true
  if (/^(czy|gdzie|kiedy)\b.*\b(zapisal|zapisan|dodal|dodan|przypisal|przypisan|trafil|zostal (zapisan|dodan|przypisan|wyslan|zaksiegowan))/.test(n)) return true
  if (/\b(jw|to samo|tak samo|jeszcze raz|dlaczego|czemu)\b/.test(n) && n.split(' ').length <= 6) return true
  return false
}

export function isShortCompanyAnswer(body: string): boolean {
  const t = (body || '').trim()
  if (!t || t.includes('?')) return false
  if (/^\d{1,2}$/.test(t)) return true
  return t.split(/\s+/).length <= 5 && !/\b(ile|podaj|jaki|jaka|jakie|kiedy|czy|pokaz|pokaż|sprawdz|sprawdź)\b/i.test(t)
}

/** Dokumenty (zdjęcia, pliki) z ostatnich 24 h z tego numeru, które czekają na przypisanie firmy. */
async function pendingDocumentIds(userPhone: string): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const phoneVariants = [userPhone, userPhone.replace('+', ''), `whatsapp:${userPhone}`, `whatsapp:+${userPhone.replace('+', '')}`]
  const { data } = await supabase
    .from('whatsapp_messages')
    .select('id')
    .in('from_number', phoneVariants)
    .eq('direction', 'incoming')
    .is('company_id', null)
    .not('media_url', 'is', null)
    .gte('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString())
    .order('created_at', { ascending: false })
    .limit(5)
  return (data ?? []).map(m => m.id as string)
}

async function updatePreviousDocumentWithCompany(
  userId: string,
  userPhone: string,
  company: { id: string; name: string }
): Promise<void> {
  const supabase = createServiceRoleClient()
  try {
    const phoneVariants = [
      userPhone,
      userPhone.replace('+', ''),
      `whatsapp:${userPhone}`,
      `whatsapp:+${userPhone.replace('+', '')}`
    ]
    
    const { data: messages } = await supabase
      .from('whatsapp_messages')
      .select('id')
      .in('from_number', phoneVariants)
      .eq('direction', 'incoming')
      .is('company_id', null)
      .not('media_url', 'is', null)
      .order('created_at', { ascending: false })
      .limit(5)
    
    if (messages && messages.length > 0) {
      await supabase
        .from('whatsapp_messages')
        .update({
          company_id: company.id,
          company_name: company.name,
          updated_at: new Date().toISOString()
        })
        .in('id', messages.map(m => m.id))
    }
  } catch (err) {
    console.error('Error updating documents:', err)
  }
}


/**
 * Handle insurance policy queries
 */
async function handleInsuranceQuery(
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
  userName: string,
  pattern?: AIIntentPattern | null
): Promise<string> {
  if (!user || user.companies.length === 0) {
    return 'Nie znalazlem Twoich firm w systemie. Skontaktuj sie z ksiegowa.'
  }

  if (!matchedCompany && user.companies.length === 1) {
    matchedCompany = { id: user.companies[0].id, name: user.companies[0].name }
  }

  if (!matchedCompany) {
    return 'Nie moglem okreslic, ktorej firmy dotyczy pytanie o polise. Sprobuj podac nazwe firmy.'
  }

  try {
    const supabase = createServiceRoleClient()
    
    // Extract policy number from message if present (handled by parent)
    const policies = await supabase
      .from('insurance_policies')
      .select('*')
      .eq('company_id', matchedCompany.id)
      .neq('status', 'cancelled')
      .order('end_date', { ascending: true })
      .limit(5)

    if (!policies.data || policies.data.length === 0) {
      return 'Nie masz jeszcze zapisanych polis ubezpieczeniowych w systemie. Mozesz je dodac w panelu lub przeslac dokument polisy.'
    }

    const lines = policies.data.map((p: any) => {
      const endDate = new Date(p.end_date).toLocaleDateString('pl-PL')
      const daysLeft = Math.ceil((new Date(p.end_date).getTime() - Date.now()) / 86400000)
      const status = daysLeft < 0 ? '🔴 WYGASŁA' : daysLeft <= 30 ? `🟡 wygasa za ${daysLeft} dni` : `🟢 aktywna`
      const agent = p.agent_name ? `\nAgent: ${p.agent_name}${p.agent_phone ? ` (${p.agent_phone})` : ''}` : ''
      return `📋 ${p.policy_number}\n   Typ: ${p.policy_type}\n   Ubezpieczyciel: ${p.insurer_name}\n   Wygasa: ${endDate} (${status})${p.insured_object ? `\n   Dotyczy: ${p.insured_object}` : ''}${agent}`
    })

    return `Twoje polisy ubezpieczeniowe:\n\n${lines.join('\n\n')}`
  } catch (error) {
    console.error('Insurance query error:', error)
    return 'Przepraszam, nie moglem pobrać informacji o polisach. Sprobuj ponownie za chwile.'
  }
}

/**
 * Handle monthly payments query (taxes + insurance)
 */
async function handleMonthlyPaymentsQuery(
  user: UserWithCompanies | null,
  matchedCompany: { id: string; name: string } | null,
  userName: string,
  pattern?: AIIntentPattern | null
): Promise<string> {
  if (!user || user.companies.length === 0) {
    return 'Nie znalazlem Twoich firm w systemie.'
  }

  if (!matchedCompany && user.companies.length === 1) {
    matchedCompany = { id: user.companies[0].id, name: user.companies[0].name }
  }

  if (!matchedCompany) {
    return 'Nie moglem okreslic, ktorej firmy dotyczy pytanie. Sprobuj podac nazwe firmy.'
  }

  try {
    const supabase = createServiceRoleClient()
    const now = new Date()
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const monthStart = `${currentMonth}-01`
    const monthEnd = `${currentMonth}-31`

    // Get tax obligations
    const taxObligations = await supabase
      .from('tax_obligations')
      .select('*')
      .eq('company_id', matchedCompany.id)
      .eq('month', currentMonth)
      .not('sent_at', 'is', null)
      .neq('status', 'paid')

    // Get insurance policies with payments or expiring this month
    const policies = await supabase
      .from('insurance_policies')
      .select('*')
      .eq('company_id', matchedCompany.id)
      .neq('status', 'cancelled')
      .or(`end_date.gte.${monthStart},end_date.lte.${monthEnd},next_payment_date.gte.${monthStart},next_payment_date.lte.${monthEnd}`)

    const parts: string[] = [`📅 Płatności na ${new Date(monthStart).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })}:\n`]

    if (taxObligations.data && taxObligations.data.length > 0) {
      parts.push('💰 PODATKI I ZUS:')
      taxObligations.data.forEach((t: any) => {
        const dueDate = new Date(t.due_date).toLocaleDateString('pl-PL')
        const amount = t.amount.toLocaleString('pl-PL', { style: 'currency', currency: 'UAH' })
        parts.push(`  • ${t.tax_type}: ${amount} (termin: ${dueDate})`)
      })
    }

    if (policies.data && policies.data.length > 0) {
      parts.push('\n🛡️ POLISY UBEZPIECZENIOWE:')
      policies.data.forEach((p: any) => {
        const endDate = new Date(p.end_date).toLocaleDateString('pl-PL')
        const isEndingThisMonth = p.end_date >= monthStart && p.end_date <= monthEnd
        if (p.next_payment_amount && p.next_payment_date) {
          const amount = p.next_payment_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'UAH' })
          const date = new Date(p.next_payment_date).toLocaleDateString('pl-PL')
          parts.push(`  • ${p.policy_type} (${p.insurer_name}): ${amount} — płatność ${date}`)
        } else if (isEndingThisMonth) {
          parts.push(`  • ${p.policy_type} (${p.insurer_name}): wygasa ${endDate} — wymaga odnowienia`)
        }
      })
    }

    if (parts.length === 1) {
      return 'Brak zaplanowanych płatności ani wygasających polis w bieżącym miesiącu. 👍'
    }

    return parts.join('\n')
  } catch (error) {
    console.error('Monthly payments query error:', error)
    return 'Przepraszam, nie moglem pobrać informacji o płatnościach. Sprobuj ponownie za chwile.'
  }
}
