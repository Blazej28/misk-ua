/**
 * Audyt „Zapraszanie własnej księgowej” (zadanie 21): scenariusze end-to-end na prawdziwych trasach API
 * z bazą w pamięci (PostgREST-owe filtry, złączenia companies/users). Sprawdza zaproszenie, przyjęcie,
 * kolejną firmę, izolację firm, zmianę i odebranie uprawnień, panel księgowej i historię dostępów.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}
let seq = 0
let sessionUser: { id: string; role: string; email: string; name: string } | null = null

const FK_TABLE: Record<string, string> = {
  company_id: 'companies',
  user_id: 'users',
  created_by: 'users',
  project_id: 'projects',
}
const TABLE_FK: Record<string, string> = { companies: 'company_id', users: 'user_id', projects: 'project_id' }
// Domyślne wartości kolumn jak w bazie
const DEFAULTS: Record<string, Row> = {
  company_invitations: { status: 'pending', shared_by: null },
  company_users: { shared_by: null },
}

function get(r: Row, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Row)[k] : undefined), r)
}
function likeToRe(p: string) {
  let re = ''
  for (let i = 0; i < p.length; i++) {
    const c = p[i]
    if (c === '\\') re += (p[++i] ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    else if (c === '%') re += '.*'
    else if (c === '_') re += '.'
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, 'i')
}

class Q {
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private filters: ((r: Row) => boolean)[] = []
  private payload: Row | Row[] | null = null
  private cols = '*'
  private countHead = false
  private one: 'single' | 'maybe' | null = null
  private lim = Infinity
  constructor(private table: string) {
    db[table] ??= []
  }
  select(cols = '*', opts?: { count?: string; head?: boolean }) {
    this.cols = cols
    if (opts?.head) this.countHead = true
    return this
  }
  insert(p: Row | Row[]) {
    this.op = 'insert'
    this.payload = p
    return this
  }
  update(p: Row) {
    this.op = 'update'
    this.payload = p
    return this
  }
  delete() {
    this.op = 'delete'
    return this
  }
  eq(k: string, v: unknown) {
    this.filters.push(r => get(r, k) === v)
    return this
  }
  neq(k: string, v: unknown) {
    this.filters.push(r => get(r, k) !== v)
    return this
  }
  in(k: string, vs: unknown[]) {
    this.filters.push(r => vs.includes(get(r, k)))
    return this
  }
  is(k: string, v: unknown) {
    this.filters.push(r => (get(r, k) ?? null) === v)
    return this
  }
  ilike(k: string, p: string) {
    this.filters.push(r => likeToRe(p).test(String(get(r, k) ?? '')))
    return this
  }
  gte(k: string, v: string) {
    this.filters.push(r => String(get(r, k)) >= v)
    return this
  }
  lt(k: string, v: string) {
    this.filters.push(r => String(get(r, k)) < v)
    return this
  }
  or() {
    return this
  }
  order() {
    return this
  }
  range() {
    return this
  }
  limit(n: number) {
    this.lim = n
    return this
  }
  maybeSingle() {
    this.one = 'maybe'
    return this
  }
  single() {
    this.one = 'single'
    return this
  }
  private embed(rows: Row[]): Row[] {
    const re = /(\w+)(?::(\w+))?(!inner)?\s*\(/g
    let m: RegExpExecArray | null
    let out = rows.map(r => ({ ...r }))
    while ((m = re.exec(this.cols))) {
      const [, name, fkGiven, inner] = m
      const fk = fkGiven ?? TABLE_FK[name]
      const target = fkGiven ? FK_TABLE[fkGiven] : name
      if (!fk || !target) continue
      out = out
        .map(r => ({ ...r, [name]: (db[target] ?? []).find(t => t.id === r[fk]) ?? null }))
        .filter(r => !inner || r[name] !== null)
    }
    return out
  }
  private run(): { data: unknown; error: null; count?: number } {
    const all = db[this.table]
    if (this.op === 'insert') {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map(p => ({
        id: p.id ?? `${this.table}-${++seq}`,
        created_at: p.created_at ?? new Date(Date.now() + seq).toISOString(),
        ...DEFAULTS[this.table],
        ...p,
      }))
      all.push(...list)
      return { data: this.one ? list[0] : list, error: null }
    }
    const matched = this.embed(all).filter(r => this.filters.every(f => f(r)))
    const ids = new Set(matched.map(r => r.id))
    if (this.op === 'update') {
      for (const r of all) if (ids.has(r.id)) Object.assign(r, this.payload)
      return { data: matched, error: null }
    }
    if (this.op === 'delete') {
      db[this.table] = all.filter(r => !ids.has(r.id))
      return { data: matched, error: null }
    }
    const rows = matched.slice(0, this.lim)
    if (this.countHead) return { data: null, error: null, count: matched.length }
    if (this.one) return { data: rows[0] ?? null, error: null }
    return { data: rows, error: null, count: matched.length }
  }
  then<T>(res: (v: { data: unknown; error: null; count?: number }) => T, rej?: (e: unknown) => T) {
    try {
      return Promise.resolve(res(this.run()))
    } catch (e) {
      return rej ? Promise.resolve(rej(e)) : Promise.reject(e)
    }
  }
}

vi.mock('@/lib/session', () => ({
  getSessionUser: async () => sessionUser,
  getRealSessionUser: async () => sessionUser,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => new Q(t) }) }))
const mails: { to: string[]; subject: string; html: string }[] = []
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  sendEmail: async (m: { to: string[]; subject: string; html: string }) => (mails.push(m), { ok: true }),
  textToHtml: (t: string, b?: { url: string }) => `${t} ${b?.url ?? ''}`,
}))
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => undefined }))
vi.mock('@/lib/whatsapp/send', () => ({
  whatsappConfigured: () => false,
  sessionOpen: async () => false,
  sendWhatsAppText: async () => ({ ok: false }),
}))
vi.mock('@/lib/modules/server', () => ({ moduleDisabledMessage: async () => null }))

import { POST as invite } from '@/app/api/team/invitations/route'
import { POST as acceptInApp } from '@/app/api/me/invitations/[id]/route'
import { POST as acceptByLink } from '@/app/api/join/[token]/route'
import { PATCH as changeMember, DELETE as removeMember } from '@/app/api/team/members/[id]/route'
import { GET as teamList } from '@/app/api/team/route'
import { GET as documentsList } from '@/app/api/documents/route'
import { GET as accessHistory } from '@/app/api/team/access-history/route'
import { POST as assignAccountant } from '@/app/api/user-accountants/route'
import { POST as joinApi } from '@/app/api/join/route'
import { POST as decideRequest } from '@/app/api/team/requests/[id]/route'
import {
  requireCompanyAccess,
  requireRowCompanyAccess,
  companyIdsForUser,
  hasClientCompanies,
  accountantCompanyIds,
} from '@/lib/auth/company-access'
import { landingPath } from '@/lib/auth/landing'
import { acceptInvitation, DEMO_CANNOT_JOIN, INVITE_LINK_REQUIRED } from '@/lib/team-server'

const T0 = '2026-12-01T10:00:00.000Z'
const as = (id: string) => {
  const u = db.users.find(x => x.id === id)!
  sessionUser = { id, role: String(u.role), email: String(u.email), name: String(u.name) }
}
const req = (url: string, body?: unknown, method = body ? 'POST' : 'GET') =>
  new NextRequest(`https://misk.test${url}`, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: { 'content-type': 'application/json' },
  })
const p = <T extends Record<string, string>>(o: T) => ({ params: Promise.resolve(o) })
const join = (inv: Row) => acceptByLink(req(`/api/join/${inv.token}`, {}), p({ token: String(inv.token) }))
const memberRow = (company: string, user: string) =>
  db.company_users.find(r => r.company_id === company && r.user_id === user)

beforeEach(() => {
  seq = 0
  for (const k of Object.keys(db)) delete db[k]
  db.users = [
    { id: 'owner-a', email: 'wlasciciel@firma-a.test', name: 'Właściciel A', role: 'client', created_at: T0 },
    { id: 'owner-c', email: 'wlasciciel@firma-c.test', name: 'Właściciel C', role: 'client', created_at: T0 },
    { id: 'owner-b', email: 'wlasciciel@firma-b.test', name: 'Właściciel B', role: 'client', created_at: T0 },
    // księgowa z kontem klienta (users.role client) – jak w bazie produkcyjnej
    { id: 'acc', email: 'ksiegowa@biuro.test', name: 'Księgowa Testowa', role: 'client', created_at: T0 },
    { id: 'demo', email: 'demo@biuro.test', name: 'Demo', role: 'company_owner', is_demo: true, created_at: T0 },
  ]
  // Firmy potwierdzone (jak firmy sprzed potwierdzania – 'legacy'); niepotwierdzone: bezp-company-verify-soft-block
  const verified = { owner_verified_at: T0, owner_verified_method: 'legacy' }
  db.companies = [
    { id: 'A', name: 'Firma A', nip: '1111111111', deleted_at: null, ...verified },
    { id: 'B', name: 'Firma B (nieprzypisana)', nip: '2222222222', deleted_at: null, ...verified },
    { id: 'C', name: 'Firma C', nip: '3333333333', deleted_at: null, ...verified },
  ]
  db.company_users = [
    { id: 'cu-oa', company_id: 'A', user_id: 'owner-a', role: 'company_owner', permissions: null },
    { id: 'cu-ob', company_id: 'B', user_id: 'owner-b', role: 'company_owner', permissions: null },
    { id: 'cu-oc', company_id: 'C', user_id: 'owner-c', role: 'company_owner', permissions: null },
  ]
  db.company_invitations = []
  db.whatsapp_messages = [
    { id: 'wa-b', company_id: 'B', direction: 'incoming', num_media: 1, user_phone: '+48600000000' },
  ]
  db.documents = [{ id: 'doc-b', company_id: 'B' }]
  db.company_access_events = []
  sessionUser = null
  mails.length = 0
})

async function inviteAccountant(
  owner: string,
  company: string,
  email: string,
  permissions = ['invoices', 'documents', 'ksef', 'finance'],
) {
  as(owner)
  const r = await invite(req('/api/team/invitations', { companyId: company, email, role: 'accountant', permissions }))
  const j = await r.json()
  expect(r.status, JSON.stringify(j)).toBe(200)
  return db.company_invitations.find(i => i.id === j.id)!
}

describe('Zapraszanie własnej księgowej – audyt', () => {
  it('1–2. klient zaprasza księgową; nowa osoba zakłada konto z linku i dostaje dostęp', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'nowa@biuro.test')
    expect(inv.status).toBe('pending')
    // rejestracja z linku = konto nowsze niż zaproszenie, ale z tokenem (link z e-maila)
    db.users.push({
      id: 'nowa',
      email: 'nowa@biuro.test',
      name: 'Nowa Księgowa',
      role: 'client',
      created_at: new Date(Date.now() + 60_000).toISOString(),
    })
    as('nowa')
    const r = await acceptByLink(req(`/api/join/${inv.token}`, {}), p({ token: String(inv.token) }))
    expect(r.status).toBe(200)
    expect(memberRow('A', 'nowa')?.role).toBe('accountant')
    expect((await requireCompanyAccess('A')).error).toBeUndefined()
  })

  it('konto założone PO zaproszeniu na cudzy adres nie przejmie zaproszenia bez linku z e-maila', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'ofiara@biuro.test')
    db.users.push({
      id: 'intruz',
      email: 'ofiara@biuro.test',
      name: 'Intruz',
      role: 'client',
      created_at: new Date(Date.now() + 60_000).toISOString(),
    })
    as('intruz')
    // „Wyślij link” w oknie: link idzie tylko na zaproszony adres, intruz nie dostaje dostępu
    const r = await acceptInApp(req(`/api/me/invitations/${inv.id}`, {}), p({ id: String(inv.id) }))
    expect(r.status).toBe(200)
    expect((await r.json()).linkSent).toBe(true)
    expect(mails.at(-1)?.to).toEqual(['ofiara@biuro.test'])
    expect(memberRow('A', 'intruz')).toBeUndefined()
    // bez linku (sesja) nie da się przyjąć wprost
    const direct = await acceptInvitation(inv as never, sessionUser as never)
    expect(direct).toMatchObject({ success: false, status: 403, error: INVITE_LINK_REQUIRED })
    expect(memberRow('A', 'intruz')).toBeUndefined()
    expect((await requireCompanyAccess('A')).error?.status).toBe(403)
  })

  it('konto demo nie przyjmie zaproszenia w oknie „Masz dostęp”', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'demo@biuro.test')
    as('demo')
    const r = await acceptInApp(req(`/api/me/invitations/${inv.id}`, {}), p({ id: String(inv.id) }))
    expect(r.status).toBe(403)
    // nawet z linku z e-maila konto demo nie dołącza do firmy
    const viaLink = await join(inv)
    expect(viaLink.status).toBe(403)
    expect((await viaLink.json()).error).toBe(DEMO_CANNOT_JOIN)
    expect(memberRow('A', 'demo')).toBeUndefined()
  })

  it('zaproszenia na inny adres nie da się przyjąć', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'ktos@inny.test')
    as('acc')
    const r = await acceptInApp(req(`/api/me/invitations/${inv.id}`, {}), p({ id: String(inv.id) }))
    expect(r.status).toBe(403)
    expect(memberRow('A', 'acc')).toBeUndefined()
  })

  it('3, 7. istniejąca księgowa dostaje kolejną firmę i obsługuje niezależnych klientów', async () => {
    const invA = await inviteAccountant('owner-a', 'A', 'ksiegowa@biuro.test')
    const invC = await inviteAccountant('owner-c', 'C', 'KSIEGOWA@biuro.test', ['documents'])
    as('acc')
    // konto sprzed zaproszenia też dołącza wyłącznie linkiem: „Wyślij link” nie dodaje do firmy
    expect((await acceptInApp(req(`/api/me/invitations/${invA.id}`, {}), p({ id: String(invA.id) }))).status).toBe(200)
    expect(memberRow('A', 'acc')).toBeUndefined()
    expect(mails.at(-1)?.html).toContain(`/join/${invA.token}`)
    expect((await join(invA)).status).toBe(200)
    expect((await join(invC)).status).toBe(200)
    expect((await companyIdsForUser(sessionUser as never))?.sort()).toEqual(['A', 'C'])
    expect((await accountantCompanyIds('acc')).sort()).toEqual(['A', 'C'])
    // różne uprawnienia w różnych firmach
    expect((await requireCompanyAccess('A', { permission: 'finance' })).error).toBeUndefined()
    expect((await requireCompanyAccess('C', { permission: 'finance' })).error?.status).toBe(403)
    // właściciel A nie widzi firmy C (niezależni klienci)
    as('owner-a')
    expect((await requireCompanyAccess('C')).error?.status).toBe(403)
  })

  it('4. księgowa widzi wyłącznie przypisane firmy – próba wejścia do nieprzypisanej firmy B', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'ksiegowa@biuro.test')
    as('acc')
    await join(inv)
    expect((await requireCompanyAccess('B')).error?.status).toBe(403)
    expect((await requireCompanyAccess('B', { view: 'documents' })).error?.status).toBe(403)
    expect((await teamList(req('/api/team?companyId=B'))).status).toBe(403)
    expect((await documentsList(req('/api/documents?companyId=B'))).status).toBe(403)
    // lista wielu firm: B jest po cichu odfiltrowana
    const many = await (await documentsList(req('/api/documents?companyIds=A,B'))).json()
    expect(many.documents.every((d: { company_id: string }) => d.company_id !== 'B')).toBe(true)
    // rekord cudzej firmy po id
    expect((await requireRowCompanyAccess('documents', 'doc-b')).error?.status).toBe(403)
    expect((await requireRowCompanyAccess('documents', 'nie-ma')).error?.status).toBe(404)
    // historia dostępów cudzej firmy
    expect((await accessHistory(req('/api/team/access-history?companyId=B'))).status).toBe(403)
    // dopisanie się (albo kogoś) jako księgowa do cudzej firmy
    const r = await assignAccountant(
      req('/api/user-accountants', { action: 'assign_accountant_to_company', companyId: 'B', accountantUserId: 'acc' }),
    )
    expect(r.status).toBe(403)
    expect(memberRow('B', 'acc')).toBeUndefined()
  })

  it('„Przypisz do mnie” nie dopisuje innego konta jako księgowej (z pominięciem zaproszenia)', async () => {
    db.company_users.push({
      id: 'cu-inv',
      company_id: 'A',
      user_id: 'owner-c',
      role: 'invoicer',
      permissions: ['invoices', 'team'],
    })
    as('owner-c') // fakturzysta firmy A z zaznaczonym „team”
    const r = await assignAccountant(
      req('/api/user-accountants', { action: 'assign_accountant_to_company', companyId: 'A', accountantUserId: 'acc' }),
    )
    expect(r.status).toBe(403)
    expect(memberRow('A', 'acc')).toBeUndefined()
  })

  it('5. właściciel zmienia zakres uprawnień; księgowa nie może sama ich zmienić', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'ksiegowa@biuro.test')
    as('acc')
    await join(inv)
    const m = memberRow('A', 'acc')!
    // próba podniesienia sobie uprawnień
    const self = await changeMember(
      req(`/api/team/members/${m.id}`, { role: 'company_admin', permissions: ['team'] }, 'PATCH'),
      p({ id: String(m.id) }),
    )
    expect(self.status).toBe(403)
    expect(memberRow('A', 'acc')?.role).toBe('accountant')
    // właściciel odbiera „Podatki”
    as('owner-a')
    const r = await changeMember(
      req(`/api/team/members/${m.id}`, { role: 'accountant', permissions: ['invoices', 'documents', 'ksef'] }, 'PATCH'),
      p({ id: String(m.id) }),
    )
    expect(r.status).toBe(200)
    as('acc')
    expect((await requireCompanyAccess('A', { permission: 'finance' })).error?.status).toBe(403)
    expect((await requireCompanyAccess('A', { permission: 'documents' })).error).toBeUndefined()
  })

  it('6. właściciel odbiera dostęp – backend od razu odmawia', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'ksiegowa@biuro.test')
    const invC = await inviteAccountant('owner-c', 'C', 'ksiegowa@biuro.test')
    as('acc')
    await join(inv)
    await join(invC)
    const m = memberRow('A', 'acc')!
    // księgowa nie usunie właściciela
    expect((await removeMember(req(`/api/team/members/cu-oa`, undefined, 'DELETE'), p({ id: 'cu-oa' }))).status).toBe(
      403,
    )
    as('owner-a')
    expect(
      (await removeMember(req(`/api/team/members/${m.id}`, undefined, 'DELETE'), p({ id: String(m.id) }))).status,
    ).toBe(200)
    as('acc')
    expect((await requireCompanyAccess('A')).error?.status).toBe(403)
    expect((await requireCompanyAccess('C')).error).toBeUndefined() // inny klient bez zmian
  })

  it('8. księgowa ma Panel księgowej, nie panel klienta', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'ksiegowa@biuro.test')
    as('acc')
    await join(inv)
    const client = await hasClientCompanies('acc')
    expect(client).toBe(false)
    expect(
      landingPath(
        { role: 'client', has_companies: true, company_accountant: true, client_companies: client },
        'client',
      ),
    ).toBe('/')
    // właściciel firmy zostaje w Panelu klienta
    expect(
      landingPath({ role: 'client', has_companies: true, company_accountant: false, client_companies: true }, null),
    ).toBe('/client')
  })

  it('11. historia nadawania i odbierania dostępu', async () => {
    const inv = await inviteAccountant('owner-a', 'A', 'ksiegowa@biuro.test')
    as('acc')
    await join(inv)
    const m = memberRow('A', 'acc')!
    as('owner-a')
    await changeMember(
      req(`/api/team/members/${m.id}`, { role: 'accountant', permissions: ['documents'] }, 'PATCH'),
      p({ id: String(m.id) }),
    )
    await removeMember(req(`/api/team/members/${m.id}`, undefined, 'DELETE'), p({ id: String(m.id) }))
    const ev = db.company_access_events.filter(e => e.company_id === 'A')
    expect(ev.map(e => e.action)).toEqual(['invited', 'granted', 'changed', 'removed'])
    expect(ev[0]).toMatchObject({ actor_id: 'owner-a', target_email: 'ksiegowa@biuro.test', role: 'accountant' })
    expect(ev[1]).toMatchObject({ actor_id: 'acc', target_user_id: 'acc' })
    expect(ev[2]).toMatchObject({ actor_id: 'owner-a', target_user_id: 'acc', permissions: ['documents'] })
    expect((ev[2].details as Row).permissions_before).toEqual(['invoices', 'documents', 'ksef', 'finance'])
    expect(ev[3]).toMatchObject({ actor_id: 'owner-a', target_user_id: 'acc', role: 'accountant' })
    // karta „Historia dostępów” – tylko właściciel / administrator
    const h = await (await accessHistory(req('/api/team/access-history?companyId=A'))).json()
    expect(h.entries).toHaveLength(4)
    // zaproszenie i przyjęcie mają ten sam invitation_id – karta łączy je w jeden wpis
    const invE = h.entries.find((e: Row) => e.action === 'invited')
    const grE = h.entries.find((e: Row) => e.action === 'granted')
    expect(invE.invitationId).toBeTruthy()
    expect(grE.invitationId).toBe(invE.invitationId)
    expect(invE.inviteStatus).toBe('accepted')
    as('acc')
    expect((await accessHistory(req('/api/team/access-history?companyId=A'))).status).toBe(403)
  })

  it('prośba o dostęp: zatwierdzenie przez właściciela wysyła link na e-mail, dostęp dopiero po kliknięciu', async () => {
    as('acc')
    const r = await joinApi(req('/api/join', { action: 'request', nip: '2222222222', message: 'Jestem księgową' }))
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(200)
    expect(memberRow('B', 'acc')).toBeUndefined()
    const request = db.company_invitations.find(i => i.kind === 'request' && i.company_id === 'B')!
    as('owner-b')
    const d = await decideRequest(
      req(`/api/team/requests/${request.id}`, { action: 'approve', role: 'accountant', permissions: ['documents'] }),
      p({ id: String(request.id) }),
    )
    expect(d.status).toBe(200)
    expect(memberRow('B', 'acc')).toBeUndefined()
    const inv = db.company_invitations.find(
      i => i.kind === 'invite' && i.company_id === 'B' && i.email === 'ksiegowa@biuro.test',
    )!
    expect(inv.status).toBe('pending')
    expect(mails.at(-1)?.to).toEqual(['ksiegowa@biuro.test'])
    expect(mails.at(-1)?.html).toContain(`/join/${inv.token}`)
    as('acc')
    expect((await join(inv)).status).toBe(200)
    expect(memberRow('B', 'acc')).toMatchObject({ role: 'accountant', permissions: ['documents'] })
  })
})
