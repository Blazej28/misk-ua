import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// I-05: izolacja demo nie zależy od listy zablokowanych tras – każdy moduł wysyłki na zewnątrz
// sam sprawdza sesję demo / firmę demo, więc nowa trasa korzystająca z niego nic z demo nie wyśle.

const demo = vi.hoisted(() => ({ request: false, companies: new Set<string>() }))
vi.mock('@/lib/demo/guard', () => ({
  isDemoRequest: async () => demo.request,
  isDemoCompany: async (id: string | null | undefined) => !!id && demo.companies.has(id),
}))

import { smsapiDeliver } from '@/lib/comm/sms'
import { demoOutboundBlocked } from '@/lib/demo/outbound'

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8')
const GUARD = /\b(demoOutboundBlocked|isDemoRequest|isDemoCompany|anyDemoEmail|anyDemoPhone|demoCompanySet)\(/

/** Moduły, przez które aplikacja wysyła coś na zewnątrz. Nowy kanał wysyłki – dopisz tutaj i sprawdzaj demo w środku. */
const OUTBOUND_MODULES = [
  'lib/email/send.ts', // e-mail (Resend)
  'lib/whatsapp/send.ts', // WhatsApp (Meta)
  'lib/comm/sms.ts', // SMS (SMSAPI)
  'lib/client-comm/send.ts', // wiadomości firm do ich klientów (SMS / WhatsApp)
  'lib/ksef/send-invoices.ts', // wysyłka faktur do KSeF
  'app/api/poczta/accounts/[id]/send/route.ts', // własna skrzynka (SMTP / Microsoft 365)
  'lib/mailing/run.ts', // lista mailingowa (własna skrzynka, w tle)
]

beforeEach(() => {
  demo.request = false
  demo.companies = new Set()
  vi.unstubAllGlobals()
})

describe('demo nie wysyła niczego na zewnątrz', () => {
  it.each(OUTBOUND_MODULES)('%s sprawdza demo przed wysyłką', f => {
    expect(read(f)).toMatch(GUARD)
  })

  it('sesja demo albo firma demo blokuje, prawdziwa firma nie', async () => {
    expect(await demoOutboundBlocked('c1')).toBe(false)
    demo.companies.add('c1')
    expect(await demoOutboundBlocked('c1')).toBe(true)
    expect(await demoOutboundBlocked(null)).toBe(false)
    demo.request = true
    expect(await demoOutboundBlocked(null)).toBe(true)
  })

  it('SMS z sesji demo nie trafia do bramki', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    demo.request = true
    const r = await smsapiDeliver({ token: 't', digits: '48500000000', body: 'x' })
    expect(r.ok).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('SMS firmy demo (zadanie w tle) nie trafia do bramki, prawdziwej – trafia', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ list: [{ id: 'm1' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    demo.companies.add('demo-co')
    expect((await smsapiDeliver({ token: 't', digits: '48500000000', body: 'x', companyId: 'demo-co' })).ok).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await smsapiDeliver({ token: 't', digits: '48500000000', body: 'x', companyId: 'real' })).toEqual({
      ok: true,
      id: 'm1',
    })
  })
})
