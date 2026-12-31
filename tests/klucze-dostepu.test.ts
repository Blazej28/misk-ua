import { createHash, generateKeyPairSync, sign as cryptoSign, type KeyObject } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isoCBOR } from '@simplewebauthn/server/helpers'
import {
  authenticationOptions,
  deviceLabel,
  finishRegistration,
  PASSKEY_CHALLENGE_TTL_MS,
  refreshPasskeyFlag,
  registrationOptions,
  relyingParty,
  takeChallenge,
  verifyPasskeyLogin,
  type PasskeyUser,
} from '@/lib/auth/passkeys'
import { hasSecondStep, superAdminLockedWithout2fa } from '@/lib/auth/superadmin-2fa'

/**
 * Klucze dostępu (odcisk palca, Windows Hello) – migracja 472, lib/auth/passkeys.ts.
 * Pełny obieg z programowym „urządzeniem” (klucz P-256 w Node): dodanie klucza, logowanie podpisem,
 * jednorazowe wyzwanie, zła domena, powtórzona odpowiedź. Baza w pamięci z filtrami jak w PostgREST.
 */
type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}

function from(table: string) {
  let patch: Row | null = null
  let insert: Row | null = null
  let del = false
  let single = false
  const filters: ((r: Row) => boolean)[] = []
  const q = {
    select: () => q,
    update: (p: Row) => ((patch = p), q),
    insert: (r: Row) => ((insert = r), q),
    delete: () => ((del = true), q),
    eq: (k: string, v: unknown) => (filters.push(r => r[k] === v), q),
    order: () => q,
    maybeSingle: () => ((single = true), q),
    then: (res: (v: { data: unknown; error: { code: string } | null }) => void) => {
      const t = (tables[table] ??= [])
      if (insert) {
        if (table === 'user_passkeys' && t.some(r => r.credential_id === insert!.credential_id))
          return res({ data: null, error: { code: '23505' } })
        t.push({ id: `pk${t.length + 1}`, created_at: new Date().toISOString(), last_used_at: null, ...insert })
        return res({ data: null, error: null })
      }
      const rows = t.filter(r => filters.every(f => f(r)))
      if (patch) rows.forEach(r => Object.assign(r, patch))
      if (del) tables[table] = t.filter(r => !rows.includes(r))
      res({ data: single ? (rows[0] ? { ...rows[0] } : null) : rows.map(r => ({ ...r })), error: null })
    },
  }
  return q
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from }) }))

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k]
  tables.users = [{ id: 'u1', email: 'jan@firma.pl', name: 'Jan', passkey_enabled_at: null }]
})

const user = () => ({ ...tables.users[0] }) as unknown as PasskeyUser
const RP = { rpID: 'misk.work', origin: 'https://pl.misk.work' }

// ── Programowe urządzenie (authenticator) ──
const b64u = (b: Uint8Array | Buffer) => Buffer.from(b).toString('base64url')
const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest()

class SoftAuthenticator {
  key = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  credId = Buffer.from('cred-' + Math.random().toString(36).slice(2))
  counter = 0

  private cosePublicKey(): Uint8Array {
    const jwk = (this.key.publicKey as KeyObject).export({ format: 'jwk' }) as { x: string; y: string }
    const m = new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(Buffer.from(jwk.x, 'base64url'))],
      [-3, new Uint8Array(Buffer.from(jwk.y, 'base64url'))],
    ])
    return isoCBOR.encode(m)
  }

  private authData(rpID: string, flags: number, attested?: Uint8Array): Buffer {
    const c = Buffer.alloc(4)
    c.writeUInt32BE(this.counter)
    return Buffer.concat([sha256(rpID), Buffer.from([flags]), c, ...(attested ? [Buffer.from(attested)] : [])])
  }

  create(challenge: string, rpID: string, origin: string) {
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin }))
    const len = Buffer.alloc(2)
    len.writeUInt16BE(this.credId.length)
    const attested = Buffer.concat([Buffer.alloc(16), len, this.credId, Buffer.from(this.cosePublicKey())])
    const authData = this.authData(rpID, 0x01 | 0x04 | 0x40, attested) // UP | UV | AT
    const att = isoCBOR.encode(
      new Map<string, unknown>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', new Uint8Array(authData)],
      ]) as never,
    )
    return {
      id: b64u(this.credId),
      rawId: b64u(this.credId),
      type: 'public-key' as const,
      clientExtensionResults: {},
      response: { clientDataJSON: b64u(clientData), attestationObject: b64u(att), transports: ['internal' as const] },
    }
  }

  get(challenge: string, rpID: string, origin: string, uv = true) {
    this.counter++
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin }))
    const authData = this.authData(rpID, uv ? 0x05 : 0x01)
    const signature = cryptoSign('sha256', Buffer.concat([authData, sha256(clientData)]), this.key.privateKey)
    return {
      id: b64u(this.credId),
      rawId: b64u(this.credId),
      type: 'public-key' as const,
      clientExtensionResults: {},
      response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(authData), signature: b64u(signature) },
    }
  }
}

async function register(dev: SoftAuthenticator) {
  const opts = await registrationOptions(user(), RP, [])
  expect(opts).not.toBeNull()
  return finishRegistration(user(), dev.create(opts!.challenge, RP.rpID, RP.origin), RP, 'Laptop')
}

describe('relyingParty: domena klucza z nagłówków', () => {
  const h = (o: Record<string, string>) => new Headers(o)
  it('subdomeny misk.work → misk.work, adres strony bez zmian', () => {
    expect(relyingParty(h({ host: 'pl.misk.work' }))).toEqual({ rpID: 'misk.work', origin: 'https://pl.misk.work' })
    expect(relyingParty(h({ 'x-forwarded-host': 'www.mojasuperksiegowa.pl', host: 'x.vercel.app' }))?.rpID).toBe(
      'mojasuperksiegowa.pl',
    )
  })
  it('inny adres → sam adres; localhost po http', () => {
    expect(relyingParty(h({ host: 'misk-pl-git-x.vercel.app' }))?.rpID).toBe('misk-pl-git-x.vercel.app')
    expect(relyingParty(h({ host: 'localhost:3000' }))).toEqual({ rpID: 'localhost', origin: 'http://localhost:3000' })
  })
  it('odrzuca http poza localhost, podejrzane hosty i podszywanie się pod misk.work', () => {
    expect(relyingParty(h({ host: 'pl.misk.work', 'x-forwarded-proto': 'http' }))).toBeNull()
    expect(relyingParty(h({ host: 'evil.com/x' }))).toBeNull()
    expect(relyingParty(h({ host: 'evilmisk.work' }))?.rpID).toBe('evilmisk.work')
  })
})

describe('deviceLabel', () => {
  it('Windows + Chrome, iPhone + Safari', () => {
    expect(
      deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'),
    ).toEqual({ os: 'Windows', browser: 'Chrome' })
    expect(
      deviceLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Safari/604.1',
      ),
    ).toEqual({ os: 'iPhone', browser: 'Safari' })
  })
})

describe('superadmin: klucz dostępu liczy się jako drugi krok', () => {
  it('hasSecondStep i superAdminLockedWithout2fa', () => {
    expect(hasSecondStep({})).toBe(false)
    expect(hasSecondStep({ passkey_enabled_at: '2026-12-21' })).toBe(true)
    expect(superAdminLockedWithout2fa('super_admin', { passkey_enabled_at: '2026-12-21' }, undefined)).toBe(false)
    expect(superAdminLockedWithout2fa('super_admin', { passkey_enabled_at: null }, undefined)).toBe(true)
  })
})

describe('takeChallenge: jednorazowe i ważne 5 minut', () => {
  it('drugie zabranie tego samego wyzwania = null', async () => {
    tables.users[0].passkey_challenge = 'abc'
    tables.users[0].passkey_challenge_at = new Date().toISOString()
    const u = user()
    expect(await takeChallenge(u)).toBe('abc')
    expect(await takeChallenge(u)).toBeNull()
  })
  it('przeterminowane = null (i wyczyszczone)', async () => {
    tables.users[0].passkey_challenge = 'old'
    tables.users[0].passkey_challenge_at = new Date(Date.now() - PASSKEY_CHALLENGE_TTL_MS - 1000).toISOString()
    expect(await takeChallenge(user())).toBeNull()
    expect(tables.users[0].passkey_challenge).toBeNull()
  })
})

describe('pełny obieg: dodanie klucza i logowanie odciskiem palca', () => {
  it('dodaje klucz (tylko klucz publiczny) i ustawia passkey_enabled_at', async () => {
    const dev = new SoftAuthenticator()
    expect(await register(dev)).toBe('ok')
    expect(tables.user_passkeys).toHaveLength(1)
    const row = tables.user_passkeys[0]
    expect(row).toMatchObject({ user_id: 'u1', rp_id: 'misk.work', name: 'Laptop', credential_id: b64u(dev.credId) })
    expect(tables.users[0].passkey_enabled_at).toBeTruthy()
    expect(tables.users[0].passkey_challenge).toBeNull()
  })

  it('ta sama odpowiedź rejestracji drugi raz nie przechodzi (wyzwanie zużyte)', async () => {
    const dev = new SoftAuthenticator()
    const opts = await registrationOptions(user(), RP, [])
    const resp = dev.create(opts!.challenge, RP.rpID, RP.origin)
    expect(await finishRegistration(user(), resp, RP, 'A')).toBe('ok')
    expect(await finishRegistration(user(), resp, RP, 'B')).toBe('expired')
  })

  it('logowanie: poprawny podpis → true, licznik i „ostatnio użyty” zapisane; powtórka → false', async () => {
    const dev = new SoftAuthenticator()
    await register(dev)
    const opts = await authenticationOptions(user(), RP)
    expect(opts?.allowCredentials?.[0]?.id).toBe(b64u(dev.credId))
    const resp = dev.get(opts!.challenge, RP.rpID, RP.origin)
    expect(await verifyPasskeyLogin(user(), resp, RP)).toBe(true)
    expect(Number(tables.user_passkeys[0].counter)).toBe(1)
    expect(tables.user_passkeys[0].last_used_at).toBeTruthy()
    // Ta sama odpowiedź drugi raz (przechwycona) – wyzwanie już zużyte
    expect(await verifyPasskeyLogin(user(), resp, RP)).toBe(false)
  })

  it('logowanie bez weryfikacji użytkownika (bez odcisku/PIN) → false', async () => {
    const dev = new SoftAuthenticator()
    await register(dev)
    const opts = await authenticationOptions(user(), RP)
    expect(await verifyPasskeyLogin(user(), dev.get(opts!.challenge, RP.rpID, RP.origin, false), RP)).toBe(false)
  })

  it('podpis z innego urządzenia albo innej strony → false', async () => {
    const dev = new SoftAuthenticator()
    await register(dev)
    let opts = await authenticationOptions(user(), RP)
    const other = new SoftAuthenticator()
    other.credId = dev.credId // ten sam identyfikator, inny klucz prywatny
    expect(await verifyPasskeyLogin(user(), other.get(opts!.challenge, RP.rpID, RP.origin), RP)).toBe(false)
    opts = await authenticationOptions(user(), RP)
    expect(await verifyPasskeyLogin(user(), dev.get(opts!.challenge, RP.rpID, 'https://evil.example'), RP)).toBe(false)
  })

  it('klucz z innej domeny: brak opcji logowania na tym adresie', async () => {
    const dev = new SoftAuthenticator()
    await register(dev)
    expect(
      await authenticationOptions(user(), { rpID: 'misk-pl.vercel.app', origin: 'https://misk-pl.vercel.app' }),
    ).toBeNull()
  })

  it('klucz innej osoby nie loguje', async () => {
    const dev = new SoftAuthenticator()
    await register(dev)
    tables.users.push({ id: 'u2', passkey_enabled_at: '2026-12-21' })
    tables.users[1].passkey_challenge = 'x'
    tables.users[1].passkey_challenge_at = new Date().toISOString()
    const u2 = { ...tables.users[1] } as unknown as PasskeyUser
    expect(await verifyPasskeyLogin(u2, dev.get('x', RP.rpID, RP.origin), RP)).toBe(false)
  })

  it('usunięcie ostatniego klucza czyści passkey_enabled_at', async () => {
    await register(new SoftAuthenticator())
    tables.user_passkeys = []
    await refreshPasskeyFlag('u1')
    expect(tables.users[0].passkey_enabled_at).toBeNull()
  })
})
