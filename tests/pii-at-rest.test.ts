import { beforeEach, describe, expect, it } from 'vitest'
import {
  openPii,
  openPiiDeep,
  piiFetch,
  piiIsCurrent,
  sealPii,
  sealPiiFilters,
  sealPiiRows,
} from '@/lib/security/pii-at-rest'

beforeEach(() => {
  delete process.env.MISK_DATA_KEY
  process.env.SESSION_SECRET = 's'.repeat(40)
})

describe('PESEL zaszyfrowany w bazie', () => {
  it('szyfruje deterministycznie i odszyfrowuje', () => {
    const a = sealPii('90010112345') as string
    expect(a.startsWith('pp1.')).toBe(true)
    expect(a).not.toContain('90010112345')
    expect(sealPii('90010112345')).toBe(a)
    expect(openPii(a)).toBe('90010112345')
    expect(piiIsCurrent(a)).toBe(true)
    expect(openPii('90010112345')).toBe('90010112345')
    expect(sealPii('')).toBe('')
    expect(sealPii(null)).toBe(null)
  })

  it('filtr po zmianie klucza trafia w stare i nowe wartości', () => {
    const old = sealPii('90010112345') as string
    process.env.MISK_DATA_KEY = 'n'.repeat(40)
    const cur = sealPii('90010112345') as string
    const eq = sealPiiFilters(
      new URL('https://x.supabase.co/rest/v1/employees?pesel=eq.90010112345'),
      'employees',
    ).searchParams.get('pesel')!
    expect(eq).toBe(`in.("${cur}","${old}")`)
    const neq = sealPiiFilters(
      new URL('https://x.supabase.co/rest/v1/employees?pesel=neq.90010112345'),
      'employees',
    ).searchParams.get('pesel')!
    expect(neq).toBe(`not.in.("${cur}","${old}")`)
    expect(eq).not.toContain('90010112345')
  })

  it('stare wartości czytelne po dodaniu MISK_DATA_KEY', () => {
    const old = sealPii('90010112345') as string
    process.env.MISK_DATA_KEY = 'n'.repeat(40)
    expect(openPii(old)).toBe('90010112345')
    expect(piiIsCurrent(old)).toBe(false)
  })

  it('zapis: tylko kolumny PII tabeli', () => {
    const rows = sealPiiRows('attendance_workers', [{ pesel: '90010112345', first_name: 'Jan' }]) as Record<
      string,
      string
    >[]
    expect(rows[0].pesel.startsWith('pp1.')).toBe(true)
    expect(rows[0].first_name).toBe('Jan')
    expect(sealPiiRows('companies', { pesel: '1' })).toEqual({ pesel: '1' })
  })

  it('filtry eq / in', () => {
    const u = sealPiiFilters(
      new URL('https://x.supabase.co/rest/v1/employees?select=id&pesel=eq.90010112345&company_id=eq.c1'),
      'employees',
    )
    expect(u.searchParams.get('pesel')).toBe(`eq.${sealPii('90010112345')}`)
    expect(u.searchParams.get('company_id')).toBe('eq.c1')
    const v = sealPiiFilters(new URL('https://x.supabase.co/rest/v1/employees?pesel=in.(%2211%22,22)'), 'employees')
    expect(v.searchParams.get('pesel')).toBe(`in.("${sealPii('11')}","${sealPii('22')}")`)
  })

  it('odpowiedź: odszyfrowanie także w złączeniach', () => {
    const enc = sealPii('90010112345')
    expect(openPiiDeep({ a: [{ worker: { pesel: enc } }] })).toEqual({ a: [{ worker: { pesel: '90010112345' } }] })
  })

  it('fetch: zapis szyfruje, odczyt odszyfrowuje', async () => {
    let sentBody = ''
    let sentUrl = ''
    const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sentUrl = String(input)
      sentBody = String(init?.body ?? '')
      const stored = JSON.parse(sentBody || '[]')
      return new Response(JSON.stringify(Array.isArray(stored) ? stored : [stored]), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      })
    }) as typeof fetch
    const res = await piiFetch(
      'https://x.supabase.co/rest/v1/attendance_workers?select=*',
      { method: 'POST', body: JSON.stringify({ pesel: '90010112345', first_name: 'Jan' }) },
      fake,
    )
    expect(sentBody).not.toContain('90010112345')
    expect(sentUrl).toContain('attendance_workers')
    expect(await res.json()).toEqual([{ pesel: '90010112345', first_name: 'Jan' }])
  })

  it('fetch: karta AML – numer dokumentu i PESEL szyfrowane przy zapisie', async () => {
    let sentBody = ''
    const fake = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentBody = String(init?.body ?? '')
      return new Response('[]', { status: 201, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    await piiFetch(
      'https://x.supabase.co/rest/v1/aml_persons',
      { method: 'POST', body: JSON.stringify({ id_number: '90010112345', id_document: 'ABC123456', name: 'Jan' }) },
      fake,
    )
    expect(sentBody).not.toContain('90010112345')
    expect(sentBody).not.toContain('ABC123456')
    expect(sentBody).toContain('Jan')
  })

  it('fetch: wniosek „Załóż firmę” – PESEL w JSON-ie szyfrowany, odczyt jawny', async () => {
    let sentBody = ''
    const fake = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentBody = String(init?.body ?? '')
      return new Response(sentBody, { status: 201, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const data = {
      jdg: { firstName: 'Jan', pesel: '90010112345' },
      spolka: {
        board: [{ name: 'A', pesel: '85020212345' }],
        partners: [{ name: 'B', idNumber: '80030312345', shares: 10 }],
      },
    }
    const res = await piiFetch(
      'https://x.supabase.co/rest/v1/company_formations?id=eq.1',
      { method: 'PATCH', body: JSON.stringify({ data, step: 2 }) },
      fake,
    )
    for (const n of ['90010112345', '85020212345', '80030312345']) expect(sentBody).not.toContain(n)
    expect(sentBody).toContain('Jan')
    expect(await res.json()).toEqual({ data, step: 2 })
  })

  it('fetch: odpowiedź bez treści (204) przechodzi', async () => {
    const fake = (async () =>
      new Response(null, { status: 204, headers: { 'content-type': 'application/json' } })) as typeof fetch
    const res = await piiFetch(
      'https://x.supabase.co/rest/v1/employees?id=eq.1',
      { method: 'PATCH', body: JSON.stringify({ pesel: '1' }) },
      fake,
    )
    expect(res.status).toBe(204)
  })

  it('fetch: inne tabele bez zmian', async () => {
    const fake = (async () =>
      new Response('[{"x":1}]', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
    const res = await piiFetch('https://x.supabase.co/rest/v1/companies?select=*', { method: 'GET' }, fake)
    expect(await res.json()).toEqual([{ x: 1 }])
  })
})
