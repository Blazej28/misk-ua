import { describe, it, expect, beforeAll } from 'vitest'
import fs from 'fs'
import path from 'path'
import { createVerify, createPrivateKey, generateKeyPairSync, privateDecrypt, constants, X509Certificate } from 'crypto'
import { DOMParser } from '@xmldom/xmldom'
import { ExclusiveCanonicalization } from 'xml-crypto'
import { buildAuthTokenRequest, readSignedAuthRequest, signAuthTokenRequest } from '@/lib/ksef/xades'

beforeAll(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-secret-for-ksef-connect'
})

const fx = (f: string) => fs.readFileSync(path.resolve(__dirname, 'fixtures/ksef-connect', f), 'utf8')
const CHALLENGE = '20251201-CR-226FB7B000-3ACF9BE4C0-10'
const NIP = '1234567890'

function verifySignedInfo(xml: string, certPem: string) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const si = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'SignedInfo')[0]
  const sv = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'SignatureValue')[0].textContent!
  const method = doc
    .getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'SignatureMethod')[0]
    .getAttribute('Algorithm')!
  const canon = new ExclusiveCanonicalization().process(si as any, {}) as string
  const v = createVerify('SHA256')
  v.update(canon)
  const key = new X509Certificate(certPem).publicKey
  return {
    method,
    ok: method.includes('ecdsa')
      ? v.verify({ key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sv, 'base64'))
      : v.verify(key, Buffer.from(sv, 'base64')),
  }
}

describe('KSeF: plik logowania (AuthTokenRequest) i podpis XAdES', () => {
  it('buduje niepodpisany plik z wyzwaniem i NIP-em', () => {
    const xml = buildAuthTokenRequest(CHALLENGE, NIP)
    expect(xml).toContain(`<Challenge>${CHALLENGE}</Challenge>`)
    expect(xml).toContain(`<Nip>${NIP}</Nip>`)
    expect(readSignedAuthRequest(xml)).toEqual({ challenge: CHALLENGE, nip: NIP, signed: false })
  })

  it('odrzuca zły NIP i złe wyzwanie', () => {
    expect(() => buildAuthTokenRequest(CHALLENGE, '123')).toThrow()
    expect(() => buildAuthTokenRequest('<x/>', NIP)).toThrow()
  })

  it('podpisuje kluczem EC z hasłem (jak nasz certyfikat KSeF)', () => {
    const signed = signAuthTokenRequest(
      buildAuthTokenRequest(CHALLENGE, NIP),
      fx('ec.crt'),
      fx('ec-enc.key'),
      'tajne123',
    )
    const r = verifySignedInfo(signed, fx('ec.crt'))
    expect(r.method).toContain('ecdsa-sha256')
    expect(r.ok).toBe(true)
    expect(readSignedAuthRequest(signed)).toEqual({ challenge: CHALLENGE, nip: NIP, signed: true })
  })

  it('podpisuje kluczem RSA (certyfikat KSeF klienta)', () => {
    const signed = signAuthTokenRequest(buildAuthTokenRequest(CHALLENGE, NIP), fx('rsa.crt'), fx('rsa.key'))
    const r = verifySignedInfo(signed, fx('rsa.crt'))
    expect(r.method).toContain('rsa-sha256')
    expect(r.ok).toBe(true)
  })

  it('złe hasło do klucza = błąd', () => {
    expect(() =>
      signAuthTokenRequest(buildAuthTokenRequest(CHALLENGE, NIP), fx('ec.crt'), fx('ec-enc.key'), 'zle'),
    ).toThrow()
  })

  it('nie czyta plików, które nie są logowaniem do KSeF', () => {
    expect(readSignedAuthRequest('<Faktura/>').challenge).toBeNull()
    expect(readSignedAuthRequest('to nie xml').challenge).toBeNull()
  })
})

describe('KSeF: stan logowania i walidacja podpisanego pliku', () => {
  it('stan jest zaszyfrowany, odporny na zmiany i wygasa', async () => {
    const { sealState, openState } = await import('@/lib/ksef/client-connect')
    const st = {
      v: 1 as const,
      step: 'challenge' as const,
      companyId: 'c1',
      nip: NIP,
      challenge: CHALLENGE,
      timestampMs: 1,
      exp: Date.now() + 60_000,
    }
    const sealed = sealState(st)
    expect(sealed).not.toContain(NIP)
    expect(openState(sealed)).toEqual(st)
    const tampered = sealed.slice(0, -4) + (sealed.endsWith('AAAA') ? 'BBBB' : 'AAAA')
    expect(openState(tampered)).toBeNull()
    expect(openState(sealed, Date.now() + 120_000)).toBeNull()
    expect(openState(123)).toBeNull()
  })

  it('odrzuca plik innej firmy, z innym NIP-em, wyzwaniem albo bez podpisu – zanim cokolwiek pójdzie do KSeF', async () => {
    const { sealState, submitSignedXml } = await import('@/lib/ksef/client-connect')
    const state = sealState({
      v: 1,
      step: 'challenge',
      companyId: 'c1',
      nip: NIP,
      challenge: CHALLENGE,
      timestampMs: 1,
      exp: Date.now() + 60_000,
    })
    const sign = (ch: string, nip: string) =>
      Buffer.from(signAuthTokenRequest(buildAuthTokenRequest(ch, nip), fx('rsa.crt'), fx('rsa.key')))

    await expect(submitSignedXml(state, 'c2', sign(CHALLENGE, NIP))).rejects.toThrow(/innej firmy/)
    await expect(submitSignedXml(state, 'c1', sign(CHALLENGE, '9999999999'))).rejects.toThrow(/innego NIP/)
    await expect(submitSignedXml(state, 'c1', sign('20251201-CR-000000000-0000000000-11', NIP))).rejects.toThrow(
      /wcześniejszej próby/,
    )
    await expect(submitSignedXml(state, 'c1', Buffer.from(buildAuthTokenRequest(CHALLENGE, NIP)))).rejects.toThrow(
      /nie ma podpisu/,
    )
    await expect(submitSignedXml('zly-stan', 'c1', sign(CHALLENGE, NIP))).rejects.toThrow(/wygasł/)
  })

  it('token KSeF szyfruje jako „token|timestamp” RSA-OAEP SHA-256', async () => {
    const { encryptKsefToken } = await import('@/lib/ksef/client-connect')
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const enc = encryptKsefToken('ABC-token', 1752236636015, publicKey)
    const dec = privateDecrypt(
      { key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.from(enc, 'base64'),
    )
    expect(dec.toString()).toBe('ABC-token|1752236636015')
  })

  it('komunikaty błędów logowania są po polsku i podpowiadają ZAW-FA', async () => {
    const { authFailureMessage } = await import('@/lib/ksef/client-connect')
    expect(authFailureMessage(415)).toMatch(/ZAW-FA/)
    expect(authFailureMessage(460, ['Certyfikat odwołany'])).toMatch(/Certyfikat odwołany/)
  })
})

// sanity: klucz testowy jest zaszyfrowany
it('fixture: klucz EC wymaga hasła', () => {
  expect(() => createPrivateKey({ key: fx('ec-enc.key') })).toThrow()
})

describe('KSeF: własne tokeny firm zamiast certyfikatu platformy (PESEL)', () => {
  const ENV = [
    'KSEF_PLATFORM_CERT_ENABLED',
    'KSEF_ENTITY_CERT_PEM',
    'KSEF_ENTITY_CERT_KEY',
    'KSEF_CERT_PEM',
    'KSEF_CERT_KEY',
  ]
  const saved: Record<string, string | undefined> = {}
  beforeAll(() => ENV.forEach(k => (saved[k] = process.env[k])))
  const restore = () => ENV.forEach(k => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k])))

  it('certyfikat platformy jest domyślnie wyłączony, nawet gdy jest w env', async () => {
    ENV.forEach(k => delete process.env[k])
    process.env.KSEF_ENTITY_CERT_PEM = fx('rsa.crt')
    process.env.KSEF_ENTITY_CERT_KEY = fx('rsa.key')
    process.env.KSEF_CERT_PEM = fx('ec.crt')
    process.env.KSEF_CERT_KEY = fx('ec-enc.key')
    const { ksefCredentials, platformCertEnabled } = await import('@/lib/ksef/ksef-client')
    expect(platformCertEnabled()).toBe(false)
    expect(ksefCredentials()).toEqual([])
    process.env.KSEF_PLATFORM_CERT_ENABLED = '1'
    expect(ksefCredentials().map(c => c.kind)).toEqual(['entity', 'personal'])
    restore()
  })

  it('bez żadnego połączenia firmy logowanie mówi, co kliknąć', async () => {
    ENV.forEach(k => delete process.env[k])
    const { createKsefClient, NO_CONNECTION_MESSAGE } = await import('@/lib/ksef/ksef-client')
    const c = createKsefClient({
      companyId: 'x',
      nip: NIP,
      environment: 'production',
      authMethod: 'certificate',
      canReceiveInvoices: true,
      canSendInvoices: true,
    })
    await expect(c.authenticateWith(NIP, [])).rejects.toMatchObject({
      message: NO_CONNECTION_MESSAGE,
      noConnection: true,
    })
    restore()
  })

  it('rozpoznaje tylko stare uprawnienia nadane przez MiSK (do usunięcia)', async () => {
    const { isOldMiskGrant, LEGACY_GRANT_DESCRIPTION, tokenDescription } = await import('@/lib/ksef/client-connect')
    expect(isOldMiskGrant({ description: LEGACY_GRANT_DESCRIPTION })).toBe(true)
    expect(isOldMiskGrant({ description: 'Twoja Super Księgowa – biuro: przeglądanie faktur' })).toBe(true)
    expect(isOldMiskGrant({ description: 'Księgowa Kowalska' })).toBe(false)
    expect(isOldMiskGrant({ description: null })).toBe(false)
    expect(tokenDescription(new Date('2026-12-03T10:00:00Z'))).toBe(
      'MiSK – pobieranie i wystawianie faktur (2026-12-03)',
    )
  })

  it('uprawnienia z tokenu dostępu: Owner = przeglądanie i wystawianie', async () => {
    const { jwtPermissions } = await import('@/lib/ksef/client-connect')
    const jwt = (per: unknown) =>
      `x.${Buffer.from(JSON.stringify({ per: JSON.stringify(per) })).toString('base64url')}.y`
    expect(jwtPermissions(jwt(['Owner']))).toEqual(expect.arrayContaining(['InvoiceRead', 'InvoiceWrite']))
    expect(jwtPermissions(jwt(['InvoiceRead']))).toEqual(['InvoiceRead'])
    expect(jwtPermissions('zly')).toEqual([])
  })
})
