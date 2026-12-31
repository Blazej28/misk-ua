import { createServiceRoleClient } from '@/lib/supabase/server'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { PHONE_T } from '@/lib/auth/auth-texts'

/**
 * Prośby o numer WhatsApp, który jest już na innym koncie.
 *
 * Jeden numer = jedno konto. Gdy inne konto chce dodać zajęty numer:
 * - nowa osoba słyszy „numer jest już używany, poczekaj na zweryfikowanie”,
 * - właściciel numeru dostaje pytanie w aplikacji (okno po zalogowaniu) i na WhatsAppie („TO JA” / „TO NIE JA”),
 * - do decyzji numer zostaje przy obecnym koncie; po „to ja” przechodzi na nowe konto, po „to nie ja” prośba wygasa.
 * Konta demo nigdy nie zabierają numeru (app/api/demo/start, trigger w bazie: scripts/298-…sql).
 *
 * Kod jest wspólny dla wersji krajowych: teksty są w PHONE_T (lib/auth/auth-texts.ts).
 */

const TABLE = 'phone_claims'
export const CLAIM_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_CLAIMS_PER_PHONE_DAY = 3

type Db = ReturnType<typeof createServiceRoleClient>

export type ClaimSource = 'profile' | 'team' | 'register' | 'whatsapp_code'

export interface PhoneClaimView {
  id: string
  phone: string
  claimantName: string
  createdAt: string
}

interface UserRow {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  role: string | null
  is_demo: boolean | null
}

/** „Jan Kowalski, j***@firma.pl” – kto prosi o numer (bez pełnego adresu). */
export function maskedWho(u: { name?: string | null; email?: string | null } | null | undefined): string {
  const email = String(u?.email ?? '')
  const at = email.indexOf('@')
  const masked = at > 0 ? `${email[0]}***${email.slice(at)}` : ''
  const name = String(u?.name ?? '').trim()
  return [name, masked].filter(Boolean).join(', ') || '?'
}

/** Właściciel numeru: prawdziwe konto (nie demo, nie superadmin), inne niż proszące. */
export async function phoneOwner(
  phone: string,
  exceptUserId: string,
  db: Db = createServiceRoleClient(),
): Promise<UserRow | null> {
  const { data } = await db
    .from('users')
    .select('id, name, email, phone, role, is_demo, last_login_at')
    .in('phone', phoneVariants(phone))
    .neq('id', exceptUserId)
    .order('last_login_at', { ascending: false, nullsFirst: false })
    .limit(5)
  const rows = (data ?? []) as UserRow[]
  return rows.find(r => !r.is_demo && r.role !== 'super_admin') ?? null
}

/** Konta demo nie trzymają numeru, który bierze prawdziwe konto. */
export async function releaseDemoHolders(
  phone: string,
  exceptUserId: string,
  db: Db = createServiceRoleClient(),
): Promise<void> {
  const { error } = await db
    .from('users')
    .update({ phone: null, updated_at: new Date().toISOString() })
    .in('phone', phoneVariants(phone))
    .eq('is_demo', true)
    .neq('id', exceptUserId)
  if (error) console.error('[phone-claims] demo:', error.message)
}

/**
 * Zakłada prośbę o zajęty numer i powiadamia właściciela na WhatsAppie (raz na parę konto–numer).
 * Zwraca opis właściciela (do odpowiedzi) albo null, gdy numer nie jest zajęty.
 */
export async function createPhoneClaim(
  rawPhone: string,
  claimantUserId: string,
  source: ClaimSource,
  opts: { notifyOwner?: boolean } = {},
): Promise<{ claimId: string | null; ownerWho: string } | null> {
  const phone = normalizePhone(rawPhone)
  if (!phone) return null
  const db = createServiceRoleClient()
  const owner = await phoneOwner(phone, claimantUserId, db)
  if (!owner) return null
  const ownerWho = maskedWho(owner)

  const since = new Date(Date.now() - CLAIM_TTL_MS).toISOString()
  const { data: open } = await db
    .from(TABLE)
    .select('id')
    .eq('phone', phone)
    .eq('claimant_user_id', claimantUserId)
    .eq('status', 'pending')
    .gte('created_at', since)
    .limit(1)
  if (open?.[0]) return { claimId: String(open[0].id), ownerWho }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const { count } = await db
    .from(TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('phone', phone)
    .gte('created_at', dayAgo)
  if ((count ?? 0) >= MAX_CLAIMS_PER_PHONE_DAY) return { claimId: null, ownerWho }

  const { data: row, error } = await db
    .from(TABLE)
    .insert({ phone, owner_user_id: owner.id, claimant_user_id: claimantUserId, source, status: 'pending' })
    .select('id')
    .single()
  if (error) {
    console.error('[phone-claims] insert:', error.message)
    return { claimId: null, ownerWho }
  }

  if (opts.notifyOwner !== false) {
    const { data: claimant } = await db.from('users').select('name, email').eq('id', claimantUserId).maybeSingle()
    try {
      const { sendOrQueueWhatsApp } = await import('@/lib/whatsapp/send')
      await sendOrQueueWhatsApp({
        to: phone,
        body: PHONE_T.claimOwnerWhatsApp(maskedWho(claimant as UserRow | null)),
        userName: owner.name ?? null,
        senderLabel: PHONE_T.claimOwnerSender,
        action: 'phone_claim',
      })
    } catch (e) {
      console.error('[phone-claims] whatsapp:', (e as Error).message)
    }
  }
  return { claimId: String(row.id), ownerWho }
}

/** Czekające prośby o numer tego konta (okno po zalogowaniu). */
export async function pendingClaimsForOwner(ownerUserId: string): Promise<PhoneClaimView[]> {
  const db = createServiceRoleClient()
  const since = new Date(Date.now() - CLAIM_TTL_MS).toISOString()
  const { data } = await db
    .from(TABLE)
    .select('id, phone, claimant_user_id, created_at')
    .eq('owner_user_id', ownerUserId)
    .eq('status', 'pending')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(5)
  const rows = (data ?? []) as { id: string; phone: string; claimant_user_id: string; created_at: string }[]
  if (!rows.length) return []
  const { data: users } = await db
    .from('users')
    .select('id, name, email')
    .in('id', [...new Set(rows.map(r => r.claimant_user_id))])
  const byId = new Map(((users ?? []) as UserRow[]).map(u => [u.id, u]))
  return rows.map(r => ({
    id: r.id,
    phone: r.phone,
    claimantName: maskedWho(byId.get(r.claimant_user_id)),
    createdAt: r.created_at,
  }))
}

/** Ostatnia prośba konta proszącego (do pokazania „czeka na zgodę” / „odrzucona”). */
export async function latestClaimOfClaimant(
  claimantUserId: string,
): Promise<{ phone: string; status: 'pending' | 'rejected' } | null> {
  const since = new Date(Date.now() - CLAIM_TTL_MS).toISOString()
  const { data } = await createServiceRoleClient()
    .from(TABLE)
    .select('phone, status')
    .eq('claimant_user_id', claimantUserId)
    .in('status', ['pending', 'rejected'])
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1)
  const r = data?.[0] as { phone: string; status: 'pending' | 'rejected' } | undefined
  return r ?? null
}

export type ClaimDecision = 'approve' | 'reject'

/**
 * Decyzja właściciela numeru. `byPhone` – decyzja przyszła z WhatsAppa z tego numeru (wtedy nie sprawdzamy konta).
 * Po „approve” numer znika z konta właściciela i trafia na konto proszącego.
 */
export async function decidePhoneClaim(
  claimId: string,
  decision: ClaimDecision,
  actor: { ownerUserId: string } | { byPhone: string },
): Promise<{ ok: true; claimantWho: string } | { ok: false; error: string }> {
  const db = createServiceRoleClient()
  const { data } = await db
    .from(TABLE)
    .select('id, phone, owner_user_id, claimant_user_id, status, created_at')
    .eq('id', claimId)
    .maybeSingle()
  const c = data as {
    id: string
    phone: string
    owner_user_id: string
    claimant_user_id: string
    status: string
    created_at: string
  } | null
  if (!c || c.status !== 'pending' || Date.parse(c.created_at) < Date.now() - CLAIM_TTL_MS)
    return { ok: false, error: PHONE_T.claimGone }
  if ('ownerUserId' in actor && actor.ownerUserId !== c.owner_user_id) return { ok: false, error: PHONE_T.claimGone }
  if ('byPhone' in actor && normalizePhone(actor.byPhone) !== normalizePhone(c.phone))
    return { ok: false, error: PHONE_T.claimGone }

  // Właściciel w międzyczasie zmienił numer – prośba nieaktualna
  const { data: owner } = await db.from('users').select('phone').eq('id', c.owner_user_id).maybeSingle()
  const ownerStillHolds =
    normalizePhone((owner as { phone?: string | null } | null)?.phone ?? '') === normalizePhone(c.phone)

  const { data: claimant } = await db.from('users').select('id, name, email').eq('id', c.claimant_user_id).maybeSingle()
  const claimantWho = maskedWho(claimant as UserRow | null)
  const now = new Date().toISOString()

  if (decision === 'reject') {
    await db.from(TABLE).update({ status: 'rejected', decided_at: now }).eq('id', c.id).eq('status', 'pending')
    return { ok: true, claimantWho }
  }
  if (!claimant) return { ok: false, error: PHONE_T.claimGone }

  // Zajęcie prośby (druga decyzja w tej samej chwili nic już nie zmieni)
  const { data: taken } = await db
    .from(TABLE)
    .update({ status: 'approved', decided_at: now })
    .eq('id', c.id)
    .eq('status', 'pending')
    .select('id')
  if (!taken?.length) return { ok: false, error: PHONE_T.claimGone }

  if (ownerStillHolds) {
    const { error: e1 } = await db.from('users').update({ phone: null, updated_at: now }).eq('id', c.owner_user_id)
    if (e1) {
      await db.from(TABLE).update({ status: 'pending', decided_at: null }).eq('id', c.id)
      return { ok: false, error: PHONE_T.saveFailed }
    }
  }
  await releaseDemoHolders(c.phone, c.claimant_user_id, db)
  const { error: e2 } = await db.from('users').update({ phone: c.phone, updated_at: now }).eq('id', c.claimant_user_id)
  if (e2) {
    console.error('[phone-claims] approve:', e2.message)
    if (ownerStillHolds) await db.from('users').update({ phone: c.phone, updated_at: now }).eq('id', c.owner_user_id)
    await db.from(TABLE).update({ status: 'pending', decided_at: null }).eq('id', c.id)
    return { ok: false, error: PHONE_T.saveFailed }
  }
  // Inne czekające prośby o ten numer są już nieaktualne
  await db.from(TABLE).update({ status: 'expired', decided_at: now }).eq('phone', c.phone).eq('status', 'pending')
  return { ok: true, claimantWho }
}

/** „TO JA” / „TO NIE JA” (też bez spacji, z kropką, małymi literami). */
export function parseClaimAnswer(text: string): ClaimDecision | null {
  const t = String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[.,!?\s]+/g, ' ')
    .trim()
  const ce = '(це|ce|tse|tce|cze)'
  const ya = '(я|ya|ja|ia)'
  const eto = '(это|ето)'
  if (new RegExp(`^(${ce} (не|ne) ${ya}|${eto} не я)$`).test(t)) return 'reject'
  if (new RegExp(`^(${ce} ${ya}|${eto} я)$`).test(t)) return 'approve'
  return null
}

/**
 * Odpowiedź właściciela na WhatsAppie: „TO JA” / „TO NIE JA” z numeru, o który ktoś prosi.
 * Zwraca odpowiedź do wysłania albo null (to nie decyzja – wiadomość idzie dalej zwykłą drogą).
 */
export async function claimAnswerFromWhatsApp(fromPhone: string, text: string): Promise<string | null> {
  const decision = parseClaimAnswer(text)
  const phone = normalizePhone(fromPhone)
  if (!decision || !phone) return null
  const since = new Date(Date.now() - CLAIM_TTL_MS).toISOString()
  const { data } = await createServiceRoleClient()
    .from(TABLE)
    .select('id')
    .in('phone', phoneVariants(phone))
    .eq('status', 'pending')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(5)
  const ids = (data ?? []).map(r => r.id as string)
  if (!ids.length) return null
  // „TO JA” musi dotyczyć jednej prośby: przy kilku naraz ktoś mógł podłożyć swoją (przegląd 15.12, F-8).
  // „TO NIE JA” odrzuca wszystkie czekające prośby o ten numer.
  if (ids.length > 1) {
    if (decision === 'approve') return PHONE_T.claimManyReply
    for (const other of ids) await decidePhoneClaim(other, 'reject', { byPhone: phone })
    return PHONE_T.claimRejectedReply
  }
  const id = ids[0]
  const r = await decidePhoneClaim(id, decision, { byPhone: phone })
  if (!r.ok) return r.error
  return decision === 'approve' ? PHONE_T.claimApprovedReply(r.claimantWho) : PHONE_T.claimRejectedReply
}
