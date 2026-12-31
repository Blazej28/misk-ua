import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { generateTextTracked } from '@/lib/ai/tracked'
import { aiBudgetExceeded } from '@/lib/ai/budget'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionSecret } from '@/lib/auth/session-token'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { maskedWho } from '@/lib/whatsapp/phone-claims'
import { appUrl } from '@/lib/team-server'
import {
  buildVisitorPrompt,
  isOfficeHours,
  parseVisitorAnswer,
  sanitizeVisitorHistory,
  VISITOR_LIMITS,
  VISITOR_MODEL,
} from '@/lib/visitor-chat/core'
import {
  extractReferralCode,
  GUEST_DAILY_LIMIT,
  GUEST_GLOBAL_DAILY_LIMIT,
  GUEST_T,
  GUEST_TOKEN_TTL_MS,
  guestRegisterLink,
  hasRealQuestion,
  sealGuestToken,
} from './guest-core'

/**
 * WhatsApp MiSKi dla numeru spoza MiSK: powitanie, rozmowa o programie (wiedza czatu ze strony, bez danych
 * klientów) i link rejestracji
 * z kodem polecającego oraz tokenem numeru (lib/whatsapp/guest-core.ts).
 * Rozmowy trafiają do logu MiSKi (ścieżka „nieznany_numer”); superadmin widzi je w /nimda/whatsapp-bez-konta.
 */

type Db = ReturnType<typeof createServiceRoleClient>

export interface GuestResult {
  reply: string
  background: (() => Promise<string | null>) | null
  intent: 'guest_welcome' | 'guest_answer' | 'guest_media' | 'guest_limit' | 'guest_pending_code'
}

/** Kod polecającego: z tej wiadomości albo z wcześniejszych wiadomości tego numeru (60 dni); tylko istniejący link. */
async function referralCodeFor(db: Db, phone: string, body: string): Promise<string | null> {
  const candidates: string[] = []
  const now = extractReferralCode(body)
  if (now) candidates.push(now)
  const { data } = await db
    .from('whatsapp_messages')
    .select('body')
    .in('user_phone', phoneVariants(phone))
    .eq('direction', 'incoming')
    .gte('created_at', new Date(Date.now() - 60 * 24 * 3600 * 1000).toISOString())
    .or('body.ilike.%polec%,body.ilike.%/p/%,body.ilike.%kod%')
    .order('created_at', { ascending: false })
    .limit(20)
  for (const r of (data ?? []) as { body: string | null }[]) {
    const c = extractReferralCode(r.body ?? '')
    if (c && !candidates.includes(c)) candidates.push(c)
  }
  if (!candidates.length) return null
  const { data: codes } = await db.from('referral_codes').select('code').in('code', candidates)
  const known = new Set(((codes ?? []) as { code: string }[]).map(c => c.code))
  return candidates.find(c => known.has(c)) ?? null
}

/**
 * Numer czeka na „KOD 123456” (ktoś wpisał go w koncie) – wtedy przypominamy kod zamiast witać od nowa.
 * Odpowiedź mówi, które konto prosi o numer (imię i zamaskowany e-mail), i ostrzega, żeby nie wysyłać kodu,
 * gdy to nie ta osoba wpisała numer – inaczej ktoś obcy mógłby podpiąć cudzy numer do swojego konta (RC-04).
 */
async function pendingCodeFor(db: Db, phone: string): Promise<{ code: string; who: string } | null> {
  const { data } = await db
    .from('phone_verifications')
    .select('code, user_id')
    .in('phone', phoneVariants(phone))
    .is('verified_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
  const row = (data ?? [])[0] as { code?: string; user_id?: string } | undefined
  if (!row?.code) return null
  const { data: u } = await db
    .from('users')
    .select('name, email')
    .eq('id', row.user_id ?? '')
    .maybeSingle()
  return { code: row.code, who: maskedWho(u as { name?: string | null; email?: string | null } | null) }
}

export async function guestWhatsAppReply(input: {
  phone: string
  body: string
  numMedia: number
  messageId: string | null
}): Promise<GuestResult> {
  const db = createServiceRoleClient()
  const phone = normalizePhone(input.phone) ?? input.phone
  const body = input.body.trim()

  const pending = await pendingCodeFor(db, phone).catch(() => null)
  if (pending)
    return { reply: GUEST_T.pendingCode(pending.code, pending.who), background: null, intent: 'guest_pending_code' }

  const code = await referralCodeFor(db, phone, body).catch(() => null)
  const token = sealGuestToken({ phone, code, exp: Date.now() + GUEST_TOKEN_TTL_MS }, getSessionSecret())
  const link = guestRegisterLink(appUrl(), code, token)

  if (input.numMedia > 0) return { reply: GUEST_T.media(link), background: null, intent: 'guest_media' }

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const { data: recent } = await db
    .from('whatsapp_messages')
    .select('id, body, direction, created_at')
    .in('user_phone', phoneVariants(phone))
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(40)
  const rows = ((recent ?? []) as { id: string; body: string | null; direction: string }[]).filter(
    r => r.id !== input.messageId,
  )
  const greeted = rows.some(r => r.direction === 'outgoing')
  const asked = rows.filter(r => r.direction === 'incoming').length + 1
  // Limit AI: pytania tego numeru na dobę i wszystkie rozmowy z numerami spoza MiSK (log rozmów MiSKi)
  const { count: allGuests } = await db
    .from('miska_conversations')
    .select('id', { count: 'exact', head: true })
    .eq('route', 'nieznany_numer')
    .gte('created_at', since)
  const overLimit = asked > GUEST_DAILY_LIMIT || (allGuests ?? 0) >= GUEST_GLOBAL_DAILY_LIMIT

  if (!greeted) {
    // Pierwsza wiadomość: powitanie od razu; prawdziwe pytanie w tej samej wiadomości – odpowiedź osobno
    return {
      reply: GUEST_T.welcome(link, !!code),
      background: hasRealQuestion(body) && !overLimit ? () => answer(body, [], link) : null,
      intent: 'guest_welcome',
    }
  }
  if (overLimit) return { reply: GUEST_T.limit(link), background: null, intent: 'guest_limit' }
  if (!body) return { reply: '', background: null, intent: 'guest_answer' }

  const history = rows
    .slice(0, VISITOR_LIMITS.maxHistoryMessages)
    .reverse()
    .map(r => ({ role: r.direction === 'outgoing' ? 'assistant' : 'user', content: r.body ?? '' }))
  return { reply: '', background: () => answer(body, history, link), intent: 'guest_answer' }
}

async function answer(question: string, history: { role: string; content: string }[], link: string) {
  const hist = sanitizeVisitorHistory([
    ...history,
    { role: 'user', content: question.slice(0, VISITOR_LIMITS.maxQuestionChars) },
  ])
  if ('error' in hist) return null
  // Dzienny limit kosztu AI całej MiSK (AI_GLOBAL_DAILY_USD): bez odpowiedzi modelu
  if (await aiBudgetExceeded(null)) return null
  const today = new Date().toLocaleDateString(APP_LOCALE, {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
  try {
    const result = await generateTextTracked(
      { source: 'whatsapp_guest' },
      {
        model: VISITOR_MODEL,
        system: buildVisitorPrompt(today, !isOfficeHours(), { registerLink: link }),
        messages: hist.messages,
        maxOutputTokens: VISITOR_LIMITS.maxOutputTokens,
        abortSignal: AbortSignal.timeout(25_000),
      },
    )
    return parseVisitorAnswer(result.text).text.replace(/\*\*(.+?)\*\*/g, '*$1*')
  } catch (e) {
    console.error('[whatsapp/guest] model:', (e as Error).name, (e as Error).message?.slice(0, 200))
    return GUEST_T.aiFailed(link)
  }
}
