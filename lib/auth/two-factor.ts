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

export type SecondFactorResult = 'ok' | 'required' | 'invalid'

/**
 * Drugi krok logowania (i potwierdzanie zmian 2FA): kod z aplikacji albo jednorazowy kod zapasowy.
 * Użyty kod zapisujemy (totp_last_step / usunięcie skrótu kodu zapasowego), więc ten sam kod nie zadziała drugi raz.
 */
export async function checkSecondFactor(u: TwoFactorUser, code: string | null | undefined): Promise<SecondFactorResult> {
  if (!twoFactorEnabled(u)) return 'ok'
  const raw = (code ?? '').trim()
  if (!raw) return 'required'
  const supabase = createServiceRoleClient()

  if (looksLikeRecoveryCode(raw)) {
    const h = hashRecoveryCode(raw)
    const list = u.totp_recovery_hashes ?? []
    if (!list.includes(h)) return 'invalid'
    const { error } = await supabase.from('users').update({ totp_recovery_hashes: list.filter(x => x !== h) }).eq('id', u.id)
    return error ? 'invalid' : 'ok'
  }

  let secret: string
  try {
    secret = totpSealer.open(u.totp_secret_enc as string)
  } catch {
    return 'invalid'
  }
  const last = u.totp_last_step == null ? null : Number(u.totp_last_step)
  const step = verifyTotp(secret, raw, { lastStep: last })
  if (step === null) return 'invalid'
  await supabase.from('users').update({ totp_last_step: step }).eq('id', u.id).then(
    () => undefined,
    () => undefined,
  )
  return 'ok'
}
