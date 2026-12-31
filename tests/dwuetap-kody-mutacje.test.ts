import { createHash } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkSecondFactor } from '@/lib/auth/two-factor'
import { totpSealer, totpAt, currentStep, generateTotpSecret, hashRecoveryCode } from '@/lib/auth/totp'
import { verifyEmailCode, emailHash } from '@/lib/auth/email-code'
import { signSession, verifySession } from '@/lib/auth/session-token'

/**
 * Drugi krok logowania (TOTP, kody zapasowe) i kody z e-maila – testy zachowania dopisane po teście mutacyjnym
 *: zły kod TOTP = „ok”, brak warunkowego zużycia kodu, brak limitu prób
 * i porównanie skrótu kodu tylko po długości przechodziły bez czerwonego testu.
 *
 * Baza w pamięci z filtrami jak w PostgREST (eq/is/lt/gt/contains); update zwraca zmienione wiersze.
 */
type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}

function from(table: string) {
  let patch: Row | null = null
  let limit = Infinity
  const filters: ((r: Row) => boolean)[] = []
  const q = {
    select: () => q,
    update: (p: Row) => ((patch = p), q),
    eq: (k: string, v: unknown) => (filters.push(r => r[k] === v), q),
    is: (k: string, v: unknown) => (filters.push(r => (r[k] ?? null) === v), q),
    lt: (k: string, v: number) => (filters.push(r => r[k] != null && (r[k] as number) < v), q),
    gt: (k: string, v: string) => (filters.push(r => r[k] != null && String(r[k]) > v), q),
    contains: (k: string, arr: unknown[]) => (
      filters.push(r => arr.every(x => ((r[k] as unknown[]) ?? []).includes(x))),
      q
    ),
    order: () => q,
    limit: (n: number) => ((limit = n), q),
    then: (res: (v: { data: Row[]; error: null }) => void) => {
      const rows = (tables[table] ??= []).filter(r => filters.every(f => f(r))).slice(0, limit)
      if (patch) rows.forEach(r => Object.assign(r, patch))
      res({ data: rows.map(r => ({ ...r })), error: null })
    },
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from }) }))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  sendEmail: async () => ({ ok: true }),
  textToHtml: (s: string) => s,
}))

const SECRET = 'test-secret-2fa-kody-1234567890'
beforeAll(() => {
  process.env.SESSION_SECRET = SECRET
})
beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k]
})

function userWith2fa(extra: Row = {}) {
  const secret = generateTotpSecret()
  const u = {
    id: 'u1',
    totp_enabled_at: '2026-01-01T00:00:00Z',
    totp_secret_enc: totpSealer.seal(secret),
    totp_last_step: null as number | null,
    totp_recovery_hashes: [] as string[],
    ...extra,
  }
  tables.users = [{ ...u }]
  return { u, secret }
}

describe('checkSecondFactor: kod z aplikacji', () => {
  it('zły 6-cyfrowy kod → invalid, dobry → ok', async () => {
    const { u, secret } = userWith2fa()
    const good = totpAt(secret, currentStep())
    const bad = String((Number(good) + 1) % 1_000_000).padStart(6, '0')
    expect(await checkSecondFactor(u, bad)).toBe('invalid')
    expect(await checkSecondFactor(u, good)).toBe('ok')
  })
  it('ten sam kod w dwóch równoległych logowaniach (ten sam odczyt użytkownika) – przechodzi tylko jedno', async () => {
    const { u, secret } = userWith2fa()
    const code = totpAt(secret, currentStep())
    // oba logowania odczytały użytkownika, zanim pierwsze zapisało totp_last_step
    const stale1 = { ...u }
    const stale2 = { ...u }
    const r = [await checkSecondFactor(stale1, code), await checkSecondFactor(stale2, code)]
    expect(r.sort()).toEqual(['invalid', 'ok'])
  })
})

describe('checkSecondFactor: kod zapasowy', () => {
  it('kod zapasowy działa raz – drugie logowanie tym samym kodem (równoległe) odrzucone', async () => {
    const code = 'abcde-fghjk'
    const { u } = userWith2fa({ totp_recovery_hashes: [hashRecoveryCode(code), hashRecoveryCode('zzzzz-yyyyy')] })
    const stale = { ...u, totp_recovery_hashes: [...u.totp_recovery_hashes] }
    expect(await checkSecondFactor(u, code)).toBe('ok')
    expect(await checkSecondFactor(stale, code)).toBe('invalid')
    expect(tables.users[0].totp_recovery_hashes).toEqual([hashRecoveryCode('zzzzz-yyyyy')])
  })
})

// Skrót kodu liczony niezależnie (ten sam wzór co w lib/auth/email-code.ts: sha256 „sól:code:e-mail:kod”)
const codeHash = (email: string, code: string) =>
  createHash('sha256').update(`${SECRET}:code:${email.trim().toLowerCase()}:${code}`).digest('hex')

function seedCode(email: string, code: string, attempts = 0) {
  tables.auth_email_codes = [
    {
      id: 'c1',
      purpose: 'reset',
      email_hash: emailHash(email),
      used_at: null,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      created_at: new Date().toISOString(),
      code_hash: codeHash(email, code),
      attempts,
    },
  ]
}

describe('verifyEmailCode (reset hasła, rejestracja)', () => {
  it('inny 6-cyfrowy kod → odrzucony; właściwy → ok', async () => {
    seedCode('jan@firma.test', '123456')
    expect((await verifyEmailCode('reset', 'jan@firma.test', '654321', false)).ok).toBe(false)
    expect((await verifyEmailCode('reset', 'jan@firma.test', '123456', false)).ok).toBe(true)
  })
  it('po 5 próbach nawet właściwy kod nie przejdzie', async () => {
    seedCode('jan@firma.test', '123456', 5)
    const r = await verifyEmailCode('reset', 'jan@firma.test', '123456', false)
    expect(r).toEqual({ ok: false, error: expect.stringContaining('Забагато') })
  })
  it('równoległe sprawdzenia przy ostatniej próbie: limit nie do obejścia (przechodzi jedno)', async () => {
    seedCode('jan@firma.test', '123456', 4)
    const r = await Promise.all([
      verifyEmailCode('reset', 'jan@firma.test', '123456', false),
      verifyEmailCode('reset', 'jan@firma.test', '123456', false),
    ])
    expect(r.filter(x => x.ok)).toHaveLength(1)
    expect(tables.auth_email_codes[0].attempts).toBe(5)
  })
})

describe('token sesji', () => {
  it('token z doklejonym trzecim segmentem jest odrzucany', () => {
    const t = signSession({ uid: 'u1', role: 'client', exp: Date.now() + 60_000 })
    expect(verifySession(t)).not.toBeNull()
    expect(verifySession(`${t}.x`)).toBeNull()
  })
})

describe('verifyEmailCode: po użyciu kodu starsze kody tego adresu nie działają', () => {
  it('reset hasła kodem B unieważnia wcześniejszy kod A (audyt 16.12, INF-01)', async () => {
    const email = 'jan@firma.test'
    const base = {
      purpose: 'reset',
      email_hash: emailHash(email),
      used_at: null,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      attempts: 0,
    }
    // atrapa nie sortuje: pierwszy wiersz = najnowszy
    tables.auth_email_codes = [
      { ...base, id: 'B', created_at: new Date().toISOString(), code_hash: codeHash(email, '222222') },
      {
        ...base,
        id: 'A',
        created_at: new Date(Date.now() - 60_000).toISOString(),
        code_hash: codeHash(email, '111111'),
      },
    ]
    expect((await verifyEmailCode('reset', email, '222222', true)).ok).toBe(true)
    expect((await verifyEmailCode('reset', email, '111111', true)).ok).toBe(false)
    expect(tables.auth_email_codes.every(r => r.used_at)).toBe(true)
  })
})

describe('verifyEmailCode: ten sam kod w dwóch równoległych resetach', () => {
  it('kod zużyty przez równoległe żądanie między odczytem a zużyciem: odmowa (zużycie warunkowe)', async () => {
    seedCode('jan@firma.test', '123456')
    // used_at: przy odczycie jeszcze pusty, przy zużyciu już ustawiony przez drugie żądanie
    let reads = 0
    Object.defineProperty(tables.auth_email_codes[0], 'used_at', {
      get: () => (++reads === 1 ? null : '2026-12-16T00:00:00Z'),
      set: () => {},
      enumerable: true,
    })
    expect((await verifyEmailCode('reset', 'jan@firma.test', '123456', true)).ok).toBe(false)
  })
})
