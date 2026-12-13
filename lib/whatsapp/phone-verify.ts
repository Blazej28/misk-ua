import { randomInt } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { metaConfigured } from '@/lib/whatsapp/meta'
import { PHONE_T } from '@/lib/auth/auth-texts'
import { createPhoneClaim, phoneOwner, releaseDemoHolders, type ClaimSource } from '@/lib/whatsapp/phone-claims'

/**
 * Potwierdzanie numeru WhatsApp konta (audyt bezpieczeństwa 10.12.2026).
 * Numer trafia do users.phone dopiero, gdy z TEGO telefonu przyjdzie na WhatsApp MiSKI wiadomość „KOD 123456”.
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
  /** Link wa.me z gotową wiadomością (gdy znamy numer MiSKI) */
  waHref: string | null
  /** Numer MiSKI do wyświetlenia (gdy znany) */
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
    await createPhoneClaim(phone, userId, source).catch(e => console.error('[phone-verify] claim:', (e as Error).message))
    return { ok: false, status: 409, error: PHONE_T.claimSent }
  }
  const db = createServiceRoleClient()
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count } = await db.from(TABLE).select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', hourAgo)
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
  const m = String(text ?? '').trim().match(/^(?:kod|kód|код|code)?\s*[:#-]?\s*(\d{6})\s*[.!]?$/iu)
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
  const { data: user, error } = await db.from('users').update({ phone, updated_at: now }).eq('id', row.user_id).select('name').maybeSingle()
  if (error) {
    console.error('[phone-verify] users.phone:', error.message)
    return null
  }
  await db.from(TABLE).update({ verified_at: now }).eq('id', row.id)
  return PHONE_T.confirmed((user as { name?: string | null } | null)?.name ?? null)
}
