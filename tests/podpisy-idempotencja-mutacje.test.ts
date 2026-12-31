import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import crypto from 'crypto'

/**
 * Podpisy webhooków, adres raportu PayU i idempotencja (wyciągi, raporty PayU, zapisy MiSKi) – testy zachowania
 * dopisane po teście mutacyjnym. Każdy z poniższych mutantów przeżywał:
 * brak sekretu Meta / Svix akceptowany, krótki podpis Meta rzucał wyjątkiem, wersja podpisu Svix niesprawdzana,
 * raport PayU z dowolnego adresu (SSRF), ponowne pobranie tego samego raportu, klucze duplikatów wyciągów
 * i drugie wykonanie tego samego zapisu MiSKi.
 */

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => client(),
}))

function client() {
  return {
    from: (t: string) => {
      const f: ((r: Row) => boolean)[] = []
      let patch: Row | null = null
      const run = () => {
        const hit = (db[t] ?? []).filter(r => f.every(x => x(r)))
        if (patch) hit.forEach(r => Object.assign(r, patch))
        return { data: hit, error: null }
      }
      const q: Record<string, unknown> = {
        select: () => q,
        update: (p: Row) => ((patch = p), q),
        eq: (k: string, v: unknown) => (f.push(r => r[k] === v), q),
        gt: (k: string, v: string) => (f.push(r => String(r[k]) > v), q),
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res),
      }
      return q
    },
  }
}

vi.mock('@/lib/payu/secret', () => ({ sealSecret: (v: string) => v, unsealSecret: () => 'drugi-klucz' }))

import { isValidMetaSignature } from '@/lib/whatsapp/meta'
import { verifySvixSignature } from '@/lib/email/inbound-core'
import { handleReportNotify } from '@/lib/payu/server'
import { accountKey, assignKeys, groupKey, pairExisting, previousUpload } from '@/lib/bank/dedupe'
import { claimPendingWrite } from '@/lib/si-msk/pending-writes'
import type { SupabaseClient } from '@supabase/supabase-js'

const hmacHex = (key: string, body: string) => crypto.createHmac('sha256', key).update(body, 'utf8').digest('hex')

describe('podpis webhooka WhatsApp (Meta)', () => {
  const body = '{"entry":[]}'
  it('pusty sekret → odrzuca nawet podpis policzony pustym kluczem', () => {
    expect(isValidMetaSignature(body, `sha256=${hmacHex('', body)}`, '')).toBe(false)
  })
  it('za krótki podpis → false (bez wyjątku z timingSafeEqual)', () => {
    expect(() => isValidMetaSignature(body, 'sha256=abcd', 'sekret')).not.toThrow()
    expect(isValidMetaSignature(body, 'sha256=abcd', 'sekret')).toBe(false)
    expect(isValidMetaSignature(body, `sha256=${hmacHex('sekret', body)}`, 'sekret')).toBe(true)
  })
})

describe('podpis webhooka poczty (Svix)', () => {
  const body = '{"type":"email.received"}'
  const now = 1_800_000_000_000
  const ts = String(now / 1000)
  const sign = (keyB64: string) =>
    crypto.createHmac('sha256', Buffer.from(keyB64, 'base64')).update(`msg_1.${ts}.${body}`).digest('base64')
  const secret = 'whsec_' + Buffer.from('klucz-testowy-32-bajty-xxxxxxxxx').toString('base64')
  const key = secret.slice(6)
  it('poprawny v1 → true; ten sam podpis jako v2 → false', () => {
    expect(verifySvixSignature(body, { id: 'msg_1', timestamp: ts, signature: `v1,${sign(key)}` }, secret, now)).toBe(
      true,
    )
    expect(verifySvixSignature(body, { id: 'msg_1', timestamp: ts, signature: `v2,${sign(key)}` }, secret, now)).toBe(
      false,
    )
  })
  it('pusty sekret → false nawet przy podpisie pustym kluczem', () => {
    expect(verifySvixSignature(body, { id: 'msg_1', timestamp: ts, signature: `v1,${sign('')}` }, '', now)).toBe(false)
  })
})

describe('raport PayU (atrapa fetch, bez sieci)', () => {
  const token = 't'.repeat(24)
  let fetched: string[] = []
  beforeEach(() => {
    fetched = []
    db.payu_settings = [{ notify_token: token, company_id: 'A', pos_id: '1', md5_key_enc: 'x' }]
    db.payu_reports = [{ company_id: 'A', payu_report_id: 'R1' }]
    vi.stubGlobal('fetch', async (u: string) => {
      fetched.push(String(u))
      throw new Error('sieć wyłączona w teście')
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('adres raportu spoza PayU → błąd, nic nie jest pobierane', async () => {
    const body = JSON.stringify({
      reportId: 'R9',
      reportUrl: 'https://169.254.169.254/latest/meta-data',
      status: 'READY',
    })
    const r = await handleReportNotify(token, body)
    expect(r).toMatchObject({ ok: false, status: 502 })
    expect(fetched).toEqual([])
  })
  it('ponowione powiadomienie o pobranym już raporcie → pominięte bez pobierania', async () => {
    const body = JSON.stringify({
      reportId: 'R1',
      reportUrl: 'https://secure.payu.com/api/v2_1/reports/R1',
      status: 'READY',
    })
    expect(await handleReportNotify(token, body)).toMatchObject({ ok: true, ignored: 'raport już pobrany' })
    expect(fetched).toEqual([])
  })
})

describe('klucze duplikatów operacji z wyciągu', () => {
  const tx = (booking_date: string, amount: number, currency = 'PLN', title = 'Opłata za prowadzenie rachunku') => ({
    booking_date,
    amount,
    currency,
    title,
  })
  it('waluta bez względu na wielkość liter, krótki ciąg cyfr nie jest numerem rachunku', () => {
    expect(groupKey('1', tx('2026-12-10', 10, 'eur'))).toBe(groupKey('1', tx('2026-12-10', 10, 'EUR')))
    expect(accountKey('12345', 'PL61 1090 1014 0000 0712 1981 2874')).toBe('61109010140000071219812874')
  })
  it('dwie operacje na tę samą kwotę tego dnia → dwa różne klucze (żadna nie ginie)', () => {
    const k = assignKeys('1', [tx('2026-12-10', -1.1), tx('2026-12-10', -1.1)])
    expect(new Set(k).size).toBe(2)
  })
  it('ta sama operacja z historii rachunku z datą o 3 dni wcześniejszą → rozpoznana jako zapisana', () => {
    const acc = '61109010140000071219812874'
    const stored = [{ ...tx('2026-12-07', -25), dedupe_key: `${groupKey(acc, tx('2026-12-07', -25))}#1` }]
    const r = pairExisting(acc, [tx('2026-12-10', -25)], stored, { near: 'all' })
    expect([...r.dup]).toEqual([0])
  })
})

describe('ten sam plik wyciągu', () => {
  it('plik wgrany w innej firmie nie jest zgłaszany jako już wgrany', async () => {
    db.bank_imports = [{ company_id: 'A', file_hash: 'h1', created_at: '2026-12-01T10:00:00Z' }]
    const sb = client()
    expect(await previousUpload(sb, 'A', 'h1')).toBe('2026-12-01')
    expect(await previousUpload(sb, 'B', 'h1')).toBeNull()
  })
})

describe('zapis MiSKi wykonywany najwyżej raz', () => {
  it('drugie przejęcie tego samego zapisu → null', async () => {
    const id = '00000000-0000-4000-8000-000000000001'
    db.miska_pending_writes = [
      {
        id,
        user_id: 'u1',
        company_id: 'A',
        channel: 'app',
        status: 'pending',
        expires_at: new Date(Date.now() + 600_000).toISOString(),
      },
    ]
    const sb = client() as unknown as SupabaseClient
    expect(await claimPendingWrite(sb, { id, userId: 'u1' })).toMatchObject({ id })
    expect(await claimPendingWrite(sb, { id, userId: 'u1' })).toBeNull()
  })
})
