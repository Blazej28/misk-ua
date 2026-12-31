import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { demoBlockedApi } from '@/lib/demo/api-block'

/**
 * Panel Bomba (nowy klient od starego biura, zaproszenie właściciela) – audyt bezpieczeństwa 16.12.2026:
 * - sesja demo nie może zakładać prawdziwych firm z cudzym NIP (blokada rejestracji prawdziwej firmy),
 * - rolę Właściciel potwierdza księgowa (albo superadmin) i nigdy ta sama osoba, która zgłosiła się z linku,
 * - księgowa firmy nie może sama zostać jej właścicielem z linku,
 * - zaproszenia (e-mail/WhatsApp z MiSK) i nowe firmy mają dzienny limit na osobę.
 */

type Row = Record<string, unknown>
const writes: { table: string; op: string; payload?: unknown; filters: Row }[] = []
let tables: Record<string, Row[]> = {}
let access: {
  role: string | null
  roles?: string[]
  isSuperAdmin: boolean
  user: { id: string; name: string; email: string }
}
let limited = false
let demo = false
let afterRead: Record<string, () => void> = {}
let sessionUser: { id: string; name: string; email: string; phone?: string } | null = null

vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({ access }),
  requireAccountantPanel: async () => ({ user: access.user }),
  canAccessCompany: async () => false,
  officeWriteBlocked: async () => null,
  accountantCompanyIds: async (userId: string) =>
    (tables.company_users ?? []).filter(r => r.user_id === userId && r.role === 'accountant').map(r => r.company_id),
}))
vi.mock('@/lib/session', () => ({ getSessionUser: async () => sessionUser }))
vi.mock('@/lib/demo/guard', () => ({ isDemoRequest: async () => demo }))
vi.mock('@/lib/security/ip-rate-limit', () => ({
  keyRateLimited: async () => limited,
  ipRateLimited: async () => limited,
}))
let emailConfirmed: boolean | 'blad' = true
const requestCode = vi.fn(async (..._a: unknown[]) => ({ ok: true }))
vi.mock('@/lib/auth/email-code', () => ({
  emailConfirmedByCode: async () => {
    if (emailConfirmed === 'blad') throw new Error('baza')
    return emailConfirmed
  },
  requestEmailCode: (...a: unknown[]) => requestCode(...a),
  verifyEmailCode: async (_p: string, _e: string, code: string) =>
    code === '123456' ? { ok: true, id: 'k' } : { ok: false, error: 'zły kod' },
}))
const push = vi.fn(async (..._a: unknown[]) => 1)
vi.mock('@/lib/push/send', () => ({ sendPushToUser: (...a: unknown[]) => push(...a) }))
vi.mock('@/lib/access-history', () => ({ logAccessEvent: async () => {} }))
vi.mock('@/lib/join-request', () => ({ findCompanyByNip: async () => null }))
vi.mock('@/lib/team-server', () => ({
  newCompanyUserId: () => 'cu-new',
  trySendEmail: vi.fn(async () => true),
  appUrl: () => 'https://x',
}))
let waResult: { ok: boolean; error?: string; queued: boolean } = { ok: true, queued: true }
const waSend = vi.fn(async (_o: { to: string; body: string }) => waResult)
vi.mock('@/lib/whatsapp/send', () => ({ sendOrQueueWhatsApp: (o: { to: string; body: string }) => waSend(o) }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const filters: Row = {}
      let op = 'select'
      let payload: unknown
      const q: Record<string, unknown> = {}
      const chain = () => q
      q.select = chain
      q.order = chain
      q.limit = chain
      q.in = (k: string, v: unknown[]) => {
        filters[k] = { in: v }
        return q
      }
      q.is = chain
      q.eq = (k: string, v: unknown) => {
        filters[k] = v
        return q
      }
      q.update = (p: unknown) => {
        op = 'update'
        payload = p
        return q
      }
      q.insert = (p: unknown) => {
        op = 'insert'
        payload = p
        return q
      }
      q.delete = () => {
        op = 'delete'
        return q
      }
      const rows = () =>
        (tables[table] ?? []).filter(r =>
          Object.entries(filters).every(([k, v]) =>
            v && typeof v === 'object' && 'in' in v ? (v.in as unknown[]).includes(r[k]) : r[k] === v,
          ),
        )
      const result = () => {
        if (op !== 'select') {
          writes.push({ table, op, payload, filters: { ...filters } })
          if (op === 'update') {
            const hit = rows()
            hit.forEach(r => Object.assign(r, payload as Row))
            return { data: hit.map(r => ({ id: r.id })), error: null }
          }
          return { data: Array.isArray(payload) ? payload : [payload], error: null }
        }
        return { data: rows().map(r => ({ ...r })), error: null, count: rows().length }
      }
      q.maybeSingle = async () => {
        const r = result()
        if (op === 'select') afterRead[table]?.()
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error }
      }
      q.single = q.maybeSingle
      q.then = (res: (v: unknown) => void) => res(result())
      return q
    },
  }),
}))

const req = (url: string, method: string, body: unknown) =>
  new NextRequest(new URL(url, 'https://x'), { method, body: JSON.stringify(body) })

const acc = { id: 'acc', name: 'Księgowa', email: 'k@x.pl' }

beforeEach(() => {
  writes.length = 0
  vi.clearAllMocks()
  limited = false
  demo = false
  emailConfirmed = true
  afterRead = {}
  access = { role: 'accountant', isSuperAdmin: false, user: acc }
  tables = {
    client_owner_invites: [
      {
        id: 'inv1',
        company_id: 'C',
        status: 'claimed',
        claimed_by: 'own',
        created_by: 'acc0',
        email: 'J@x.pl',
        claimed_name: 'Jan',
        claimed_email: 'j@x.pl',
      },
    ],
    // acc0 wysłała zaproszenie, acc (inna księgowa z tego samego biura) je potwierdza – cztery oczy
    company_users: [
      { id: 'cu0', company_id: 'C', user_id: 'acc0', role: 'accountant' },
      { id: 'cu1', company_id: 'C', user_id: 'acc', role: 'accountant' },
    ],
    companies: [{ id: 'C', name: 'Firma C' }],
  }
})

const ownerGrant = () =>
  writes.find(
    w =>
      w.table === 'company_users' &&
      (w.op === 'insert' || w.op === 'update') &&
      (w.payload as Row | undefined)?.role === 'company_owner',
  )

describe('sesja demo: Panel Bomba nie zakłada prawdziwych firm', () => {
  it('proxy blokuje zapisy do trasy nowego klienta, zaproszeń i linku właściciela', () => {
    expect(demoBlockedApi('POST', '/api/przeniesienie/klient')).toBe(true)
    expect(demoBlockedApi('POST', '/api/przeniesienie/zaproszenia')).toBe(true)
    expect(demoBlockedApi('PATCH', '/api/przeniesienie/zaproszenia')).toBe(true)
    expect(demoBlockedApi('POST', '/api/join-klient/abcdefghijklmnopqrstu')).toBe(true)
    // przenoszenie dokumentów w firmie demo działa jak dotąd
    expect(demoBlockedApi('GET', '/api/przeniesienie/zaproszenia')).toBe(false)
    expect(demoBlockedApi('POST', '/api/przeniesienie')).toBe(false)
  })
  it('trasa nowego klienta sama też odmawia w sesji demo (bez zapisu firmy)', async () => {
    demo = true
    const { POST } = await import('@/app/api/przeniesienie/klient/route')
    const res = await POST(req('/api/przeniesienie/klient', 'POST', { nip: '5260250996', name: 'X' }))
    expect(res.status).toBe(403)
    expect(writes.find(w => w.table === 'companies')).toBeUndefined()
  })
  it('dzienny limit nowych firm na osobę', async () => {
    limited = true
    const { POST } = await import('@/app/api/przeniesienie/klient/route')
    const res = await POST(req('/api/przeniesienie/klient', 'POST', { nip: '5260250996', name: 'X' }))
    expect(res.status).toBe(429)
    expect(writes.find(w => w.table === 'companies')).toBeUndefined()
  })
})

describe('potwierdzenie właściciela (PATCH /api/przeniesienie/zaproszenia)', () => {
  const confirm = async () => {
    const { PATCH } = await import('@/app/api/przeniesienie/zaproszenia/route')
    return PATCH(req('/api/przeniesienie/zaproszenia', 'PATCH', { company_id: 'C', id: 'inv1', action: 'confirm' }))
  }

  it('inna księgowa z biura (nie autor zaproszenia) potwierdza osobę z linku: dostaje rolę Właściciel', async () => {
    const res = await confirm()
    expect(res.status).toBe(200)
    expect(ownerGrant()).toBeDefined()
  })
  it('osoba, która zgłosiła się z linku, nie potwierdza sama siebie', async () => {
    tables.client_owner_invites[0].claimed_by = 'acc'
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(ownerGrant()).toBeUndefined()
  })
  it('autor zaproszenia nie zostaje właścicielem z własnego linku (nawet gdy potwierdza ktoś inny)', async () => {
    access = { role: 'accountant', isSuperAdmin: false, user: { id: 'acc2', name: 'B', email: 'b@x.pl' } }
    tables.client_owner_invites[0] = { ...tables.client_owner_invites[0], claimed_by: 'acc', created_by: 'acc' }
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(ownerGrant()).toBeUndefined()
  })
  it('księgowa tej firmy nie zostaje jej właścicielem z linku', async () => {
    access = { role: 'accountant', isSuperAdmin: false, user: { id: 'acc2', name: 'B', email: 'b@x.pl' } }
    tables.client_owner_invites[0] = { ...tables.client_owner_invites[0], claimed_by: 'acc3' }
    tables.company_users.push({ id: 'cu3', company_id: 'C', user_id: 'acc3', role: 'accountant' })
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(ownerGrant()).toBeUndefined()
  })
  it('Administrator firmy nie potwierdza właściciela (potwierdza księgowa albo superadmin)', async () => {
    access = { role: 'company_admin', isSuperAdmin: false, user: { id: 'adm', name: 'A', email: 'a@x.pl' } }
    tables.company_users.push({ id: 'cu4', company_id: 'C', user_id: 'own', role: 'company_admin' })
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(ownerGrant()).toBeUndefined()
  })
  it('wyścig: „To nie ta osoba” zapisane w trakcie potwierdzania – rola Właściciel NIE jest nadawana', async () => {
    afterRead.client_owner_invites = () => {
      tables.client_owner_invites[0].status = 'rejected'
    }
    const res = await confirm()
    expect(res.status).toBe(409)
    expect(ownerGrant()).toBeUndefined()
  })
  it('księgowa-administrator biura (accountant_admin) potwierdza jak księgowa, ale sama nie zostaje właścicielem', async () => {
    access = { role: 'accountant_admin', isSuperAdmin: false, user: { id: 'acc2', name: 'B', email: 'b@x.pl' } }
    expect((await confirm()).status).toBe(200)
    writes.length = 0
    tables.client_owner_invites[0] = { ...tables.client_owner_invites[0], status: 'claimed', claimed_by: 'acc4' }
    tables.company_users.push({ id: 'cu5', company_id: 'C', user_id: 'acc4', role: 'accountant_admin' })
    tables.company_users = tables.company_users.filter(r => r.role !== 'company_owner')
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(ownerGrant()).toBeUndefined()
  })
  it('konto z linku ma inny e-mail i telefon niż zaproszenie: księgowa nie nadaje roli, superadmin tak', async () => {
    tables.client_owner_invites[0] = { ...tables.client_owner_invites[0], email: 'inny@x.pl', phone: '600100200' }
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(((await res.json()) as { code?: string }).code).toBe('owner_contact_mismatch')
    expect(ownerGrant()).toBeUndefined()
    access = { role: null as unknown as string, isSuperAdmin: true, user: { id: 'sa', name: 'S', email: 's@x.pl' } }
    expect((await confirm()).status).toBe(200)
    expect(ownerGrant()).toBeDefined()
  })
  it('zgodny telefon (inny zapis numeru) wystarcza zamiast e-maila', async () => {
    tables.client_owner_invites[0] = {
      ...tables.client_owner_invites[0],
      email: null,
      phone: '060 010 02 00',
      claimed_phone: '+380600100200',
    }
    expect((await confirm()).status).toBe(200)
  })
  it('konto z linku to księgowa z tego samego biura (wspólny klient) – rola nie jest nadawana', async () => {
    tables.company_users.push(
      { id: 'cu6', company_id: 'D', user_id: 'acc', role: 'accountant' },
      { id: 'cu7', company_id: 'D', user_id: 'own', role: 'accountant' },
    )
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(ownerGrant()).toBeUndefined()
  })
  it('A-01: autor zaproszenia nie potwierdza zgłoszenia z własnego linku (cztery oczy), superadmin tak', async () => {
    tables.client_owner_invites[0].created_by = 'acc'
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(((await res.json()) as { code?: string }).code).toBe('owner_four_eyes')
    expect(ownerGrant()).toBeUndefined()
    expect(tables.client_owner_invites[0].status).toBe('claimed')
    // jednoosobowe biuro: zgłoszenie potwierdza administrator MiSK tą samą trasą
    access = { role: null as unknown as string, isSuperAdmin: true, user: { id: 'sa', name: 'S', email: 's@x.pl' } }
    expect((await confirm()).status).toBe(200)
    expect(ownerGrant()).toBeDefined()
  })
  it('A-01: konto z linku to księgowa z biura autora zaproszenia (wspólny klient z autorem) – rola nie jest nadawana', async () => {
    tables.company_users.push(
      { id: 'cu8', company_id: 'E', user_id: 'acc0', role: 'accountant' },
      { id: 'cu9', company_id: 'E', user_id: 'own', role: 'accountant' },
    )
    const res = await confirm()
    expect(res.status).toBe(403)
    expect(ownerGrant()).toBeUndefined()
  })
  it('odrzucenie zgłoszenia nadal może zrobić Administrator', async () => {
    access = { role: 'company_admin', isSuperAdmin: false, user: { id: 'adm', name: 'A', email: 'a@x.pl' } }
    const { PATCH } = await import('@/app/api/przeniesienie/zaproszenia/route')
    const res = await PATCH(
      req('/api/przeniesienie/zaproszenia', 'PATCH', { company_id: 'C', id: 'inv1', action: 'reject' }),
    )
    expect(res.status).toBe(200)
  })
})

describe('zaproszenie właściciela: limit wysyłek', () => {
  it('po przekroczeniu dziennego limitu: 429 i nic nie wychodzi', async () => {
    limited = true
    tables.company_users = []
    const { trySendEmail } = await import('@/lib/team-server')
    const { POST } = await import('@/app/api/przeniesienie/zaproszenia/route')
    const res = await POST(req('/api/przeniesienie/zaproszenia', 'POST', { company_id: 'C', email: 'o@x.pl' }))
    expect(res.status).toBe(429)
    expect(trySendEmail).not.toHaveBeenCalled()
    expect(writes.find(w => w.table === 'client_owner_invites' && w.op === 'insert')).toBeUndefined()
  })
})

describe('zaproszenie właściciela na WhatsApp (zamiast SMS)', () => {
  const send = async (body: Record<string, unknown>) => {
    tables.company_users = []
    const { POST } = await import('@/app/api/przeniesienie/zaproszenia/route')
    return POST(req('/api/przeniesienie/zaproszenia', 'POST', { company_id: 'C', ...body }))
  }
  it('sam telefon (bez e-maila): zaproszenie z linkiem idzie na WhatsApp z numeru MiSK', async () => {
    waSend.mockClear()
    waResult = { ok: true, queued: true }
    const res = await send({ phone: '060 010 02 00', owner_name: 'Jan Nowak' })
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.whatsappSent).toBe(true)
    expect(j.whatsappLink).toBeNull()
    expect(waSend).toHaveBeenCalledTimes(1)
    expect(waSend.mock.calls[0][0].to).toBe('+380600100200')
    expect(waSend.mock.calls[0][0].body).toMatch(/\/join-klient\//)
  })
  it('gdy WhatsApp MiSK nie zadziała: link wa.me z gotową treścią do wysłania z telefonu', async () => {
    waSend.mockClear()
    waResult = { ok: false, error: 'brak konfiguracji', queued: false }
    const res = await send({ phone: '+48 600-100-200' })
    const j = await res.json()
    expect(j.whatsappSent).toBe(false)
    expect(j.whatsappLink).toMatch(/^https:\/\/wa\.me\/48600100200\?text=/)
  })
  it('sam e-mail: bez WhatsAppa', async () => {
    waSend.mockClear()
    await send({ email: 'o@x.pl' })
    expect(waSend).not.toHaveBeenCalled()
  })
})

describe('link właściciela (POST /api/join-klient/[token])', () => {
  it('księgowa tej firmy nie może zgłosić się jako właściciel', async () => {
    sessionUser = acc
    tables.client_owner_invites[0] = {
      ...tables.client_owner_invites[0],
      status: 'pending',
      claimed_by: null,
      token: 'abcdefghijklmnopqrstuvwxyz',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      companies: { name: 'Firma C', deleted_at: null },
    }
    const { POST } = await import('@/app/api/join-klient/[token]/route')
    const res = await POST(req('/api/join-klient/x', 'POST', {}), {
      params: Promise.resolve({ token: 'abcdefghijklmnopqrstuvwxyz' }),
    })
    expect(res.status).toBe(403)
    expect(writes.find(w => w.table === 'client_owner_invites' && w.op === 'update')).toBeUndefined()
  })
})

describe('podgląd linku właściciela bez logowania', () => {
  it('GET /api/join-klient/<token> jest publiczny (klient jeszcze nie ma konta), POST wymaga logowania', async () => {
    const { isPublicApi } = await import('@/lib/auth/api-access')
    expect(isPublicApi('GET', '/api/join-klient/abcdefghijklmnopqrstu')).toBe(true)
    expect(isPublicApi('POST', '/api/join-klient/abcdefghijklmnopqrstu')).toBe(false)
  })
})

/**
 * Decyzja właściciela MiSK z 29.12.2026: konto z e-mailem z zaproszenia zostaje Właścicielem od razu. Od 30.12.2026
 * (audyt 360, SEC-07: księgowa może podać własny drugi adres) adres musi być potwierdzony kodem, a superadmin dostaje
 * powiadomienie o każdym takim wejściu; każde inne zgłoszenie dalej czeka na potwierdzenie, a autor zaproszenia nie
 * potwierdza go sam.
 */
describe('właściciel z linku: od razu tylko z e-mailem z zaproszenia', () => {
  const post = async (inv: Row, user: { id: string; name: string; email: string; phone?: string }, body: Row = {}) => {
    tables.client_owner_invites[0] = {
      id: 'inv1',
      company_id: 'C',
      status: 'pending',
      created_by: 'acc',
      email: null,
      phone: null,
      claimed_by: null,
      token: 'abcdefghijklmnopqrstuvwxyz',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      companies: { name: 'Firma C', deleted_at: null },
      ...inv,
    }
    sessionUser = user
    const join = await import('@/app/api/join-klient/[token]/route')
    return join.POST(req('/api/join-klient/x', 'POST', body), {
      params: Promise.resolve({ token: 'abcdefghijklmnopqrstuvwxyz' }),
    })
  }
  const claim = async (...a: Parameters<typeof post>) => {
    const res = await post(...a)
    expect(res.status).toBe(200)
    return ((await res.json()) as { status: string }).status
  }
  const jan = { id: 'jan', name: 'Jan Klient', email: 'jan@klient.pl' }

  it('ten sam e-mail (wielkość liter bez znaczenia): rola Właściciel od razu', async () => {
    expect(await claim({ email: 'Jan@Klient.pl' }, jan)).toBe('confirmed')
    expect(ownerGrant()).toBeDefined()
    expect(tables.client_owner_invites[0].status).toBe('confirmed')
  })
  it('inny e-mail: czeka, a autor zaproszenia nie potwierdzi go sam', async () => {
    expect(await claim({ email: 'jan@klient.pl' }, { ...jan, email: 'inny@klient.pl' })).toBe('claimed')
    access = { role: 'accountant', isSuperAdmin: false, user: acc }
    const { PATCH } = await import('@/app/api/przeniesienie/zaproszenia/route')
    const res = await PATCH(
      req('/api/przeniesienie/zaproszenia', 'PATCH', { company_id: 'C', id: 'inv1', action: 'confirm' }),
    )
    expect(res.status).toBe(403)
    expect(ownerGrant()).toBeUndefined()
  })
  it('zaproszenie tylko na telefon czeka na potwierdzenie (numeru konta nie sprawdzamy)', async () => {
    expect(await claim({ phone: '+380600100200' }, { ...jan, phone: '+380600100200' })).toBe('claimed')
    expect(ownerGrant()).toBeUndefined()
  })
  it('księgowa z tego samego biura nie wchodzi od razu jako właściciel', async () => {
    tables.company_users.push(
      { id: 'cu8', company_id: 'D', user_id: 'acc', role: 'accountant' },
      { id: 'cu9', company_id: 'D', user_id: 'jan', role: 'accountant' },
    )
    expect(await claim({ email: 'jan@klient.pl' }, jan)).toBe('claimed')
    expect(ownerGrant()).toBeUndefined()
  })
  it('firma ma już właściciela: drugi nie wchodzi z linku', async () => {
    tables.company_users.push({ id: 'cu10', company_id: 'C', user_id: 'szef', role: 'company_owner' })
    expect(await claim({ email: 'jan@klient.pl' }, jan)).toBe('claimed')
    expect(ownerGrant()).toBeUndefined()
  })

  describe('adres niepotwierdzony kodem i powiadomienie superadmina (SEC-07)', () => {
    const inv = { email: 'jan@klient.pl' }

    it('bez kodu: kod idzie na e-mail, a rola i zaproszenie zostają bez zmian', async () => {
      emailConfirmed = false
      const res = await post(inv, jan)
      expect(res.status).toBe(202)
      expect(await res.json()).toMatchObject({ needsEmailCode: true })
      expect(requestCode.mock.calls[0].slice(0, 2)).toEqual(['register', 'jan@klient.pl'])
      expect(ownerGrant()).toBeUndefined()
      expect(tables.client_owner_invites[0].status).toBe('pending')
    })
    it('błąd odczytu potwierdzenia też wymaga kodu', async () => {
      emailConfirmed = 'blad'
      expect((await post(inv, jan)).status).toBe(202)
      expect(ownerGrant()).toBeUndefined()
    })
    it('zły kod: odmowa, zaproszenie dalej ważne', async () => {
      emailConfirmed = false
      expect((await post(inv, jan, { emailCode: '000000' })).status).toBe(400)
      expect(ownerGrant()).toBeUndefined()
      expect(tables.client_owner_invites[0].status).toBe('pending')
    })
    it('za dużo sprawdzeń kodu: 429', async () => {
      emailConfirmed = false
      limited = true
      expect((await post(inv, jan, { emailCode: '123456' })).status).toBe(429)
      expect(ownerGrant()).toBeUndefined()
    })
    it('dobry kod: rola Właściciel, a superadmin dostaje e-mail i push z tym, kto zaprosił', async () => {
      emailConfirmed = false
      tables.users = [
        { id: 'sa', role: 'super_admin', email: 'sa@x.pl' },
        { id: 'acc', role: 'accountant', name: 'Księgowa', email: 'k@x.pl' },
      ]
      expect(await claim(inv, jan, { emailCode: '123456' })).toBe('confirmed')
      expect(ownerGrant()).toBeDefined()
      const { trySendEmail } = await import('@/lib/team-server')
      expect(trySendEmail).toHaveBeenCalledTimes(1)
      const [to, title, text] = vi.mocked(trySendEmail).mock.calls[0]
      expect(to).toEqual(['sa@x.pl'])
      expect(title).toContain('Firma C')
      expect(text).toContain('jan@klient.pl')
      expect(text).toContain('Księgowa (k@x.pl)')
      expect(push).toHaveBeenCalledTimes(1)
      expect(push.mock.calls[0][0]).toBe('sa')
    })
    it('konto z innym e-mailem nie dostaje kodu, tylko czeka na potwierdzenie', async () => {
      emailConfirmed = false
      expect(await claim(inv, { ...jan, email: 'inny@klient.pl' })).toBe('claimed')
      expect(requestCode).not.toHaveBeenCalled()
      expect(push).not.toHaveBeenCalled()
    })
  })
})
