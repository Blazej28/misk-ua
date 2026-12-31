import { clearRateKey, keyRateLimited } from '@/lib/security/ip-rate-limit'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { hashRecoveryCode, looksLikeRecoveryCode, totpSealer, verifyTotp } from '@/lib/auth/totp'

/** Pola users potrzebne do 2FA (kolumny z migracji „weryfikacja dwuetapowa”). */
export interface TwoFactorUser {
  id: string
  totp_enabled_at?: string | null
  totp_secret_enc?: string | null
  totp_last_step?: number | string | null
  totp_recovery_hashes?: string[] | null
}

export function twoFactorEnabled(u: TwoFactorUser | null | undefined): boolean {
  return !!u?.totp_enabled_at && !!u.totp_secret_enc
}

export type SecondFactorResult = 'ok' | 'required' | 'invalid' | 'limited'

/**
 * Zgadywanie kodu z aplikacji (audyt P4-01): limit na konto niezależnie od adresu IP. Kto podaje kody, zna już hasło,
 * więc zmiana adresu nie może dawać nowych prób. Kod zapasowy i klucz dostępu działają dalej, a ustawienie nowego hasła
 * kodem z e-maila zeruje licznik – obcy nie zamknie właścicielowi konta.
 */
const CODE_BUCKETS = [
  { bucket: '2fa-hour', max: 10, windowMs: 60 * 60 * 1000 },
  { bucket: '2fa-day', max: 40, windowMs: 24 * 60 * 60 * 1000 },
] as const

async function codeGuessesLimited(userId: string): Promise<boolean> {
  for (const b of CODE_BUCKETS) if (await keyRateLimited(b.bucket, userId, b.max, b.windowMs)) return true
  return false
}

/** Po ustawieniu nowego hasła: próby osoby, która znała stare, nie blokują właściciela. */
export async function clearCodeGuesses(userId: string): Promise<void> {
  for (const b of CODE_BUCKETS) await clearRateKey(b.bucket, userId)
}

/**
 * Drugi krok logowania (i potwierdzanie zmian 2FA): kod z aplikacji albo jednorazowy kod zapasowy.
 * Użyty kod zapisujemy (totp_last_step / usunięcie skrótu kodu zapasowego), więc ten sam kod nie zadziała drugi raz.
 */
export async function checkSecondFactor(
  u: TwoFactorUser,
  code: string | null | undefined,
): Promise<SecondFactorResult> {
  if (!twoFactorEnabled(u)) return 'ok'
  const raw = (code ?? '').trim()
  if (!raw) return 'required'
  const supabase = createServiceRoleClient()

  if (looksLikeRecoveryCode(raw)) {
    const h = hashRecoveryCode(raw)
    const list = u.totp_recovery_hashes ?? []
    if (!list.includes(h)) return 'invalid'
    // Tylko gdy kod wciąż jest na liście (dwa równoległe logowania tym samym kodem zapasowym – przejdzie jedno)
    const { data: claimed, error } = await supabase
      .from('users')
      .update({ totp_recovery_hashes: list.filter(x => x !== h) })
      .eq('id', u.id)
      .contains('totp_recovery_hashes', [h])
      .select('id')
    return error || !claimed?.length ? 'invalid' : 'ok'
  }

  if (await codeGuessesLimited(u.id)) return 'limited'

  let secret: string
  try {
    secret = totpSealer.open(u.totp_secret_enc as string)
  } catch {
    return 'invalid'
  }
  const last = u.totp_last_step == null ? null : Number(u.totp_last_step)
  const step = verifyTotp(secret, raw, { lastStep: last })
  if (step === null) return 'invalid'
  // Zapis warunkowy (ten sam odczytany last_step): z dwóch równoległych logowań tym samym kodem przejdzie jedno (D1-02/L1)
  let q = supabase.from('users').update({ totp_last_step: step }).eq('id', u.id)
  q = last == null ? q.is('totp_last_step', null) : q.lt('totp_last_step', step)
  const { data: claimed, error } = await q.select('id')
  if (error) return 'invalid'
  return claimed?.length ? 'ok' : 'invalid'
}
