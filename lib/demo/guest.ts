import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { DEMO_ACCOUNTANT_EMAIL_PREFIX } from '@/lib/demo/accountant-view'
import { DEMO_TTL_DAYS } from '@/lib/demo/kinds'

/**
 * Demo bez rejestracji („Wejdź bez zakładania konta”): osoba nie podaje nic, dostaje anonimowe konto demo
 * z technicznym adresem w domenie demo (nikt go nie posiada, blokada wysyłek demo go zna – lib/demo/guard.ts).
 * Wraca do demo w tej samej przeglądarce (ciasteczko sesji, 30 dni). Kontakt (e-mail albo telefon) jest
 * dobrowolny i trafia tylko do demo_leads – nigdy do konta demo (I-01: niepotwierdzony adres mógłby być cudzy).
 */
export const GUEST_EMAIL_PREFIX = 'gosc-'
export const GUEST_EMAIL_DOMAIN = '@demo.misk.work'
export const GUEST_NAME = 'Gość demo'
/** Nazwa leada bez kontaktu (panel superadmina → Leady z demo). */
export const GUEST_LEAD_NAME = 'Gość demo (bez kontaktu)'

/**
 * Najwięcej nowych kont gości demo na godzinę w całej platformie (Guardian 19.12.2026, G-01): limit 10/h na IP
 * nie chroni przed wieloma adresami IP, a każdy gość dostaje firmę demo i pytania do MiSKi (koszt AI liczony
 * w dziennym limicie całej platformy). DEMO_GUEST_GLOBAL_PER_HOUR nadpisuje.
 */
export const DEFAULT_GUEST_GLOBAL_PER_HOUR = 60
export function guestGlobalPerHour(): number {
  const v = Number(process.env.DEMO_GUEST_GLOBAL_PER_HOUR)
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : DEFAULT_GUEST_GLOBAL_PER_HOUR
}

export function guestDemoEmail(): string {
  return `${GUEST_EMAIL_PREFIX}${crypto.randomBytes(10).toString('hex')}${GUEST_EMAIL_DOMAIN}`
}

export function isGuestDemoEmail(email: string | null | undefined): boolean {
  const e = String(email ?? '').toLowerCase()
  return e.startsWith(GUEST_EMAIL_PREFIX) && e.endsWith(GUEST_EMAIL_DOMAIN)
}

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/

/** Dobrowolny kontakt z jednego pola: e-mail albo numer telefonu. */
export function parseGuestContact(
  raw: string,
  normalizePhone: (v: string) => string | null,
): { email: string | null; phone: string | null } | null {
  const v = raw.trim()
  if (!v) return { email: null, phone: null }
  if (v.includes('@')) return EMAIL_RE.test(v) ? { email: v.toLowerCase().slice(0, 200), phone: null } : null
  const phone = normalizePhone(v)
  return phone ? { email: null, phone } : null
}

/**
 * Nocne sprzątanie: konta gości i „mojej księgowej” z demo (lib/demo/accountant-view.ts), którym nie została żadna
 * firma demo (firmy znikły po DEMO_TTL_DAYS dniach bez wejścia). Na te konta nie da się zalogować hasłem.
 */
export async function cleanupGuestDemoUsers(deadline?: number): Promise<{ removed: number }> {
  const supabase = createServiceRoleClient()
  const limit = new Date(Date.now() - DEMO_TTL_DAYS * 86400000).toISOString()
  const { data } = await supabase
    .from('users')
    .select('id')
    .eq('is_demo', true)
    .or(
      `email.like.${GUEST_EMAIL_PREFIX}%${GUEST_EMAIL_DOMAIN},email.like.${DEMO_ACCOUNTANT_EMAIL_PREFIX}%${GUEST_EMAIL_DOMAIN}`,
    )
    .lt('created_at', limit)
    .limit(200)
  let removed = 0
  for (const u of (data ?? []) as { id: string }[]) {
    if (deadline && Date.now() > deadline) break
    const { count, error: countError } = await supabase
      .from('company_users')
      .select('company_id', { count: 'exact', head: true })
      .eq('user_id', u.id)
    // Bez pewności, że konto nie ma firm, nie usuwamy
    if (countError || count === null || count > 0) continue
    const { error } = await supabase.from('users').delete().eq('id', u.id).eq('is_demo', true)
    if (!error) removed++
  }
  return { removed }
}
