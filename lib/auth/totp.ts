import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto'
import { makeSealer } from '@/lib/security/data-key'

/**
 * Weryfikacja dwuetapowa (2FA): kody TOTP z aplikacji (Google Authenticator, Microsoft Authenticator, 1Password…),
 * RFC 6238 – HMAC-SHA1, 6 cyfr, krok 30 s, tolerancja ±1 krok. Bez zewnętrznej biblioteki.
 * Sekret w bazie tylko zaszyfrowany (users.totp_secret_enc), kody zapasowe tylko jako skróty SHA-256.
 */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const TOTP_STEP_SECONDS = 30
export const TOTP_DIGITS = 6

export const totpSealer = makeSealer({
  label: 'totp-secret',
  legacy: ['SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: 'v1.',
  missing: 'Brak sekretu serwera do szyfrowania 2FA',
})

export function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(input: string): Buffer {
  const s = input.toUpperCase().replace(/[\s=-]/g, '')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of s) {
    const i = B32.indexOf(ch)
    if (i < 0) throw new Error('Nieprawidłowy sekret 2FA')
    value = (value << 5) | i
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** Nowy sekret: 20 losowych bajtów (160 bitów) w base32. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

export function currentStep(now = Date.now()): number {
  return Math.floor(now / 1000 / TOTP_STEP_SECONDS)
}

export function totpAt(secret: string, step: number): string {
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest()
  const off = h[h.length - 1] & 15
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3]
  return String(bin % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0')
}

/** Krok, dla którego kod pasuje (±1 krok), albo null. Kod z kroku ≤ lastStep jest odrzucany (nie da się go użyć drugi raz). */
export function verifyTotp(
  secret: string,
  code: string,
  opts: { now?: number; lastStep?: number | null } = {},
): number | null {
  const clean = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(clean)) return null
  const now = currentStep(opts.now)
  for (const step of [now, now - 1, now + 1]) {
    if (opts.lastStep != null && step <= opts.lastStep) continue
    const want = Buffer.from(totpAt(secret, step))
    if (timingSafeEqual(want, Buffer.from(clean))) return step
  }
  return null
}

/** Adres do kodu QR dla aplikacji uwierzytelniającej. */
export function otpauthUrl(secret: string, account: string, issuer = 'MiSK'): string {
  const label = encodeURIComponent(`${issuer}:${account}`)
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`
}

// ───────────── kody zapasowe ─────────────

const RC_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function looksLikeRecoveryCode(code: string): boolean {
  return normalizeRecoveryCode(code).length === 10 && !/^\d+$/.test(code.replace(/\s/g, ''))
}

/** 10 jednorazowych kodów w formacie xxxxx-xxxxx. */
export function generateRecoveryCodes(n = 10): string[] {
  return Array.from({ length: n }, () => {
    let s = ''
    for (let i = 0; i < 10; i++) s += RC_ALPHABET[randomInt(RC_ALPHABET.length)]
    return `${s.slice(0, 5)}-${s.slice(5)}`
  })
}

export function hashRecoveryCode(code: string): string {
  return createHash('sha256')
    .update(`misk-2fa-recovery:${normalizeRecoveryCode(code)}`)
    .digest('hex')
}
