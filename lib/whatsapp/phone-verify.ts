import { createHash, randomInt } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { metaConfigured } from '@/lib/whatsapp/meta'
import { PHONE_T } from '@/lib/auth/auth-texts'
import { createPhoneClaim, phoneOwner, releaseDemoHolders, type ClaimSource } from '@/lib/whatsapp/phone-claims'

/**
 * Potwierdzanie numeru WhatsApp konta.
 * Numer trafia do users.phone dopiero, gdy z TEGO telefonu przyjdzie na WhatsApp MiSKi wiadomość „KOD 123456”.
 * Dzięki temu nikt nie podepnie cudzego numeru (nie przejmie jego wiadomości ani nie zajmie mu numeru).
 * Kod nie jest tajemnicą chroniącą konto – ochroną jest numer nadawcy, którego nie da się podrobić w WhatsAppie;
 * kod tylko wskazuje, które konto prosiło o ten numer.
 * Bez skonfigurowanego WhatsAppa (META_WA_*) numer zapisuje się od razu – i tak nic z niego nie przychodzi.
 */

const TABLE = 'phone_verifications'
export const PHONE_CODE_TTL_MS = 24 * 60 * 60 * 1000
const MAX_PER_USER_HOUR = 10

export interface PendingPhone {
  phone: string
  code: string
  message: string
  expiresAt: string
  /** Link wa.me z gotową wiadomością (gdy znamy numer MiSKi) */
  waHref: string | null
  /** Numer MiSKi do wyświetlenia (gdy znany) */
  miskNumber: string | null
}

export function phoneVerificationRequired(): boolean {
  return metaConfigured()
}

function miskNumberDigits(): string | null {
  const d = (process.env.META_WA_DISPLAY_NUMBER || '').replace(/\D/g, '')
  return d.length >= 8 ? d : null
}

function toPending(row: { phone: string; code: string; expires_at: string }): PendingPhone {
  const digits = miskNumberDigits()
  const message = PHONE_T.message(row.code)
  return {
    phone: row.phone,
    code: row.code,
    message,
    expiresAt: row.expires_at,
    waHref: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null,
    miskNumber: digits ? `+${digits}` : null,
  }
}

/**
 * Czy numer jest zajęty przez inne konto (superadmin może mieć ten sam numer co swoje konto klienta).
 * Konto demo nie zajmuje numeru: prawdziwe konto, które potwierdzi numer, zabiera go z demo.
 */
export async function phoneTakenByOther(phone: string, userId: string): Promise<boolean> {
  const db = createServiceRoleClient()
  const { data: me } = await db.from('users').select('role').eq('id', userId).maybeSingle()
  if (me?.role === 'super_admin') return false
  return !!(await phoneOwner(phone, userId, db))
}

/** Zakłada prośbę o potwierdzenie numeru (poprzednie niepotwierdzone prośby tego konta wygasają). */
export async function startPhoneVerification(
  userId: string,
  rawPhone: string,
  requestedBy: string | null,
  source: ClaimSource = 'profile',
): Promise<{ ok: true; pending: PendingPhone } | { ok: false; status: number; error: string }> {
  const phone = normalizePhone(rawPhone)
  if (!phone) return { ok: false, status: 400, error: PHONE_T.invalid }
  if (await phoneTakenByOther(phone, userId)) {
    // Numer zostaje przy obecnym koncie; jego właściciel dostaje pytanie „to Ty?” (lib/whatsapp/phone-claims.ts)
    await createPhoneClaim(phone, userId, source).catch(e =>
      console.error('[phone-verify] claim:', (e as Error).message),
    )
    return { ok: false, status: 409, error: PHONE_T.claimSent }
  }
  const db = createServiceRoleClient()
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count } = await db
    .from(TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('created_at', hourAgo)
  if ((count ?? 0) >= MAX_PER_USER_HOUR) return { ok: false, status: 429, error: PHONE_T.tooMany }
  await db.from(TABLE).delete().eq('user_id', userId).is('verified_at', null)
  const row = {
    user_id: userId,
    phone,
    code: String(randomInt(100000, 1_000_000)),
    requested_by: requestedBy,
    expires_at: new Date(Date.now() + PHONE_CODE_TTL_MS).toISOString(),
  }
  const { error } = await db.from(TABLE).insert(row)
  if (error) {
    console.error('[phone-verify] insert:', error.message)
    return { ok: false, status: 500, error: PHONE_T.saveFailed }
  }
  return { ok: true, pending: toPending(row) }
}

/** Niepotwierdzona prośba konta (do pokazania kodu jeszcze raz). */
export async function pendingPhoneFor(userId: string): Promise<PendingPhone | null> {
  const { data } = await createServiceRoleClient()
    .from(TABLE)
    .select('phone, code, expires_at')
    .eq('user_id', userId)
    .is('verified_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
  const row = data?.[0] as { phone: string; code: string; expires_at: string } | undefined
  return row ? toPending(row) : null
}

export async function cancelPendingPhone(userId: string): Promise<void> {
  await createServiceRoleClient().from(TABLE).delete().eq('user_id', userId).is('verified_at', null)
}

/** Kod z wiadomości: „KOD 123456”, „kód 123456”, „код 123456”, „code 123456” albo same cyfry. */
export function parsePhoneCode(text: string): string | null {
  const m = String(text ?? '')
    .trim()
    .match(/^(?:kod|kód|код|code)?\s*[:#-]?\s*(\d{6})\s*[.!]?$/iu)
  return m ? m[1] : null
}

/**
 * Wiadomość z WhatsAppa: gdy to kod czekającej prośby z TEGO numeru – przypisuje numer do konta.
 * Zwraca odpowiedź do wysłania albo null (to nie kod – wiadomość idzie dalej zwykłą drogą).
 */
export async function confirmPhoneFromWhatsApp(fromPhone: string, text: string): Promise<string | null> {
  const code = parsePhoneCode(text)
  const phone = normalizePhone(fromPhone)
  if (!code || !phone) return null
  const db = createServiceRoleClient()
  const { data } = await db
    .from(TABLE)
    .select('id, user_id, phone')
    .in('phone', phoneVariants(phone))
    .eq('code', code)
    .is('verified_at', null)
    .gt('expires_at', new Date().toISOString())
    .limit(1)
  const row = data?.[0] as { id: string; user_id: string; phone: string } | undefined
  if (!row) return null
  if (await phoneTakenByOther(phone, row.user_id)) {
    // Kod przyszedł z tego telefonu, więc pisze właściciel numeru: może od razu odpisać „ЦЕ Я” / „ЦЕ НЕ Я”
    const claim = await createPhoneClaim(phone, row.user_id, 'whatsapp_code', { notifyOwner: false }).catch(() => null)
    return claim?.claimId ? PHONE_T.claimCodeReply(claim.ownerWho) : PHONE_T.takenReply
  }
  await releaseDemoHolders(phone, row.user_id, db)
  const now = new Date().toISOString()
  const { data: user, error } = await db
    .from('users')
    .update({ phone, updated_at: now })
    .eq('id', row.user_id)
    .select('name')
    .maybeSingle()
  if (error) {
    console.error('[phone-verify] users.phone:', error.message)
    return null
  }
  await db.from(TABLE).update({ verified_at: now }).eq('id', row.id)
  return PHONE_T.confirmed((user as { name?: string | null } | null)?.name ?? null)
}

/**
 * Link rejestracji z WhatsAppa jest jednorazowy (audyt A-07): po przypięciu numeru zapisujemy w phone_verifications
 * potwierdzony wiersz ze skrótem tokenu w polu `code` (bez nowej tabeli). Zwykłe kody „KOD 123456” to 6 cyfr i są
 * szukane tylko wśród niepotwierdzonych (verified_at IS NULL), więc ten wiersz ich nie dotyczy.
 */
export function waLinkMarker(token: string): string {
  return `wa-link:${createHash('sha256').update(`wa-link:${token}`).digest('hex').slice(0, 48)}`
}

/** true = link z tym tokenem już raz przypiął numer do konta (albo nie da się tego sprawdzić – wtedy bez skrótu). */
export async function waLinkUsed(token: string): Promise<boolean> {
  const { data, error } = await createServiceRoleClient()
    .from(TABLE)
    .select('id')
    .eq('code', waLinkMarker(token))
    .not('verified_at', 'is', null)
    .limit(1)
  if (error) return true
  return (data ?? []).length > 0
}

/**
 * Zajmuje link dla tego konta: najpierw zapis, potem liczenie (jak limit w lib/security/ip-rate-limit.ts) – przy dwóch
 * równoczesnych rejestracjach z tego samego linku żadna nie dostaje numeru bez kodu. true = link zajęty dla nas.
 */
async function claimWaLink(token: string, userId: string, phone: string, expiresAt: string): Promise<boolean> {
  const db = createServiceRoleClient()
  const code = waLinkMarker(token)
  const now = new Date().toISOString()
  const { data: mine, error } = await db
    .from(TABLE)
    .insert({ user_id: userId, phone, code, requested_by: userId, expires_at: expiresAt, verified_at: now })
    .select('id')
    .single()
  if (error || !mine) return false
  const { count, error: e2 } = await db
    .from(TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('code', code)
    .not('verified_at', 'is', null)
  if (e2 || (count ?? 0) > 1) {
    await db
      .from(TABLE)
      .delete()
      .eq('id', (mine as { id: string }).id)
    return false
  }
  return true
}

/**
 * Rejestracja z linku, który MiSKa wysłała na WhatsAppie numerowi spoza MiSK (lib/whatsapp/guest-core.ts):
 * link dostał tylko ten telefon, więc numer trafia do konta od razu, bez „KOD 123456” – ale tylko za pierwszym razem.
 * Link użyty już wcześniej (przekazany dalej, podgląd w komunikatorze) albo numer zajęty przez inne konto – zwykła
 * ścieżka: numer czeka na „KOD 123456” z tego telefonu (albo prośba do właściciela numeru). Zwraca true, gdy numer
 * przypisano.
 */
export async function attachPhoneFromWhatsAppLink(
  userId: string,
  rawPhone: string,
  link: { token: string; exp: number },
): Promise<boolean> {
  const phone = normalizePhone(rawPhone)
  if (!phone) return false
  const verifyByCode = async () => {
    await startPhoneVerification(userId, phone, userId, 'register').catch(() => undefined)
    return false
  }
  if (await phoneTakenByOther(phone, userId)) return verifyByCode()
  if (await waLinkUsed(link.token)) return verifyByCode()
  if (!(await claimWaLink(link.token, userId, phone, new Date(link.exp).toISOString()))) return verifyByCode()
  const db = createServiceRoleClient()
  await releaseDemoHolders(phone, userId, db)
  const { error } = await db.from('users').update({ phone, updated_at: new Date().toISOString() }).eq('id', userId)
  if (error) {
    console.error('[phone-verify] numer z linku WhatsApp:', error.message)
    // numer nie trafił do konta: link wraca do puli, osoba może dokończyć kodem
    await db.from(TABLE).delete().eq('code', waLinkMarker(link.token)).eq('user_id', userId)
    return false
  }
  return true
}
