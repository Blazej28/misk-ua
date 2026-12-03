import { describe, expect, it } from 'vitest'

describe('sejf poświadczeń KSeF', () => {
  it('szyfruje i odczytuje token oraz certyfikat, a obcy klucz nic nie odczyta', async () => {
    process.env.KSEF_CREDENTIALS_KEY = 'klucz-testowy-1'
    const { sealSecret, openSecret } = await import('@/lib/ksef/credentials')
    const t = sealSecret({ type: 'token', token: 'ABC-123-token' })
    expect(t.startsWith('v1.')).toBe(true)
    expect(t).not.toContain('ABC-123')
    expect(openSecret(t)).toEqual({ type: 'token', token: 'ABC-123-token' })
    const c = sealSecret({ type: 'certificate', certPem: 'C', keyPem: 'K', password: 'P' })
    expect(openSecret(c)).toEqual({ type: 'certificate', certPem: 'C', keyPem: 'K', password: 'P' })
    process.env.KSEF_CREDENTIALS_KEY = 'inny-klucz'
    expect(openSecret(t)).toBeNull()
    expect(openSecret('śmieci')).toBeNull()
  })

  it('wiersz z sejfu zamienia się w poświadczenie do logowania', async () => {
    const { fromStored } = await import('@/lib/ksef/ksef-client')
    expect(fromStored({ id: '1', kind: 'company_token', userId: 'u', userName: 'Firma', secret: { type: 'token', token: 'T' } })).toMatchObject({
      kind: 'company_token',
      token: 'T',
      storedId: '1',
    })
    expect(fromStored({ id: '2', kind: 'accountant_cert', userId: 'u', userName: 'Anna', secret: { type: 'certificate', certPem: 'C', keyPem: 'K', password: '' } })).toMatchObject({
      kind: 'accountant_cert',
      certPem: 'C',
      ownerName: 'Anna',
    })
  })
})
