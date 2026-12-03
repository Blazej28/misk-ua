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

/** Minimalna atrapa zapytań Supabase: filtry eq / in / is / not na tablicy wierszy */
function fakeSupabase(tables: Record<string, Record<string, unknown>[]>) {
  return {
    from(name: string) {
      let rows = [...(tables[name] ?? [])]
      const q: any = {
        select: () => q,
        eq: (k: string, v: unknown) => ((rows = rows.filter(r => r[k] === v)), q),
        in: (k: string, v: unknown[]) => ((rows = rows.filter(r => v.includes(r[k]))), q),
        is: (k: string, v: unknown) => ((rows = rows.filter(r => (r[k] ?? null) === v)), q),
        not: (k: string, _op: string, _v: unknown) => ((rows = rows.filter(r => r[k] != null)), q),
        gt: (k: string, v: any) => ((rows = rows.filter(r => String(r[k]) > String(v))), q),
        order: () => q,
        limit: (n: number) => ((rows = rows.slice(0, n)), q),
        update: (patch: Record<string, unknown>) => {
          const t = tables[name] ?? []
          return { eq: (k: string, v: unknown) => (t.filter(r => r[k] === v).forEach(r => Object.assign(r, patch)), Promise.resolve({ data: null })) }
        },
        maybeSingle: () => Promise.resolve({ data: rows[0] ?? null }),
        then: (res: (x: { data: unknown[] }) => unknown) => Promise.resolve({ data: rows }).then(res),
      }
      return q
    },
  }
}

describe('wysyłka do KSeF: czyim tokenem', () => {
  it('najpierw własny token osoby; przy „tylko własnym tokenem” bez tokena firmy', async () => {
    process.env.KSEF_CREDENTIALS_KEY = 'klucz-testowy-2'
    const { sealSecret, sendCredentials } = await import('@/lib/ksef/credentials')
    const tok = (t: string) => sealSecret({ type: 'token', token: t })
    const base = { revoked_at: null, company_id: 'c1', can_write: true }
    const db = (ownOnly: boolean, passes: Record<string, unknown>[] = []) =>
      fakeSupabase({
        ksef_send_passes: passes,
        companies: [{ id: 'c1', ksef_send_own_token_only: ownOnly }],
        company_users: [],
        ksef_credentials: [
          { ...base, id: 'firma', kind: 'company_token', user_id: 'owner', user_name: 'Właściciel', encrypted: tok('F') },
          { ...base, id: 'ania', kind: 'user_token', user_id: 'u-ania', user_name: 'Ania', encrypted: tok('A') },
          { ...base, id: 'olek', kind: 'user_token', user_id: 'u-olek', user_name: 'Olek', encrypted: tok('O'), can_write: false },
        ],
      })
    expect((await sendCredentials('c1', 'u-ania', db(false))).map(c => c.id)).toEqual(['ania', 'firma'])
    expect((await sendCredentials('c1', 'u-olek', db(false))).map(c => c.id)).toEqual(['firma'])
    expect((await sendCredentials('c1', 'u-ania', db(true))).map(c => c.id)).toEqual(['ania'])
    expect((await sendCredentials('c1', 'u-olek', db(true))).map(c => c.id)).toEqual([])
    expect((await sendCredentials('c1', null, db(true))).map(c => c.id)).toEqual([])
    // autor tokena firmy (dodał go w MiSK) wysyła nim także przy „tylko własnym tokenem”
    expect((await sendCredentials('c1', 'owner', db(true))).map(c => c.id)).toEqual(['firma'])
    // tymczasowa zgoda właściciela: ważna → token firmy; wygasła albo cofnięta → nic
    const future = new Date(Date.now() + 3600_000).toISOString()
    const past = new Date(Date.now() - 60_000).toISOString()
    const pass = { id: 'p1', company_id: 'c1', user_id: 'u-olek', revoked_at: null, valid_until: future, used_count: 0 }
    const passes = [pass]
    expect((await sendCredentials('c1', 'u-olek', db(true, passes))).map(c => c.id)).toEqual(['firma'])
    expect(pass.used_count).toBe(1)
    expect((await sendCredentials('c1', 'u-olek', db(true, [{ ...pass, valid_until: past }]))).map(c => c.id)).toEqual([])
    expect((await sendCredentials('c1', 'u-olek', db(true, [{ ...pass, revoked_at: past }]))).map(c => c.id)).toEqual([])
    expect((await sendCredentials('c1', 'u-ania', db(true, [{ ...pass, user_id: 'u-ania' }]))).map(c => c.id)).toEqual(['ania'])
  })
})
