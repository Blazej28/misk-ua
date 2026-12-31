/** Lista mailingowa: przebieg crona na bazie w pamięci i udawanej skrzynce – kto dostaje mail, a kto nigdy. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeDb } from './helpers/fake-supabase'

const h = vi.hoisted(() => ({
  db: null as unknown as FakeDb,
  sent: [] as { to: string; subject: string; text: string; source: unknown }[],
  inbox: [] as { id: string; from: string; subject: string; text: string; date: string }[],
  failSend: false,
  demo: false,
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/demo/guard', () => ({ isDemoCompany: async () => h.demo }))
vi.mock('@/lib/mail/accounts', () => ({
  getMailAccess: async () => ({ account: { email: 'ja@nasza.pl' }, readOnly: false, senderName: 'Jan Nowak' }),
  listMailAccounts: async () => [],
}))
vi.mock('@/lib/mail/session', () => ({
  withMailSession: async (_a: unknown, fn: (s: unknown) => Promise<unknown>) =>
    fn({
      folders: async () => [{ id: 'INBOX', role: 'inbox' }],
      list: async () => ({
        items: [...h.inbox].reverse().map(m => ({ ...m, from: { address: m.from } })),
        total: h.inbox.length,
        hasMore: false,
      }),
      get: async (_f: string, id: string) => h.inbox.find(m => m.id === id),
      send: async (m: { to: { address: string }[]; subject: string; text: string; source: unknown }) => {
        if (h.failSend) throw new Error('serwer odmówił')
        h.sent.push({ to: m.to[0].address, subject: m.subject, text: m.text, source: m.source })
      },
    }),
}))

import { replyToContact, runMailing } from '@/lib/mailing/run'
import {
  blockContacts,
  importContacts,
  mailingHistory,
  mailingState,
  queueContacts,
  removeContacts,
  type SettingsRow,
} from '@/lib/mailing/server'

const NOW = new Date('2026-12-30T10:00:00Z')
const st = () => h.db.rows('mailing_settings')[0] as unknown as SettingsRow
const contact = (email: string) => h.db.rows('mailing_contacts').find(c => c.email === email)!
const add = (email: string, status: string, extra = {}) =>
  h.db.rows('mailing_contacts').push({
    id: `id-${email}`,
    company_id: 'c1',
    email,
    name: 'Agencja',
    source: 'agencja.pl',
    status,
    last_sent_at: null,
    ...extra,
  })
const asked = (email: string) => add(email, 'asked', { last_sent_at: '2026-12-30T08:00:00Z' })
const mail = (id: string, from: string, text: string, subject = 'Re: Pytanie o zgodę') =>
  h.inbox.push({ id, from, text, subject, date: '2026-12-30T09:00:00Z' })
const run = async () => {
  st().last_run_at = null
  return runMailing(st(), 'Nasza Firma', NOW)
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  h.db = new FakeDb()
  h.db.clock = NOW.getTime()
  h.sent = []
  h.inbox = []
  h.failSend = false
  h.demo = false
  h.db.tables = {
    mailing_settings: [
      {
        company_id: 'c1',
        active: true,
        account_id: 'a1',
        user_id: 'u1',
        daily_limit: 20,
        ask_template_id: 'ask',
        offer_template_id: 'offer',
        inbox_checked_at: null,
        last_run_at: null,
      },
    ],
    mailing_templates: [
      { id: 'ask', company_id: 'c1', kind: 'ask', name: 'P', subject: 'Pytanie', body: 'Adres mam {{zrodlo}}. TAK?' },
      { id: 'offer', company_id: 'c1', kind: 'offer', name: 'O', subject: 'Oferta', body: 'Szczegóły oferty' },
    ],
    company_users: [{ company_id: 'c1', user_id: 'u1', role: 'company_owner' }],
    users: [{ id: 'u1', role: 'user' }],
  }
})

describe('przebieg listy mailingowej', () => {
  it('pyta o zgodę po jednym mailu na przebieg i nie pisze drugi raz', async () => {
    add('a@a.pl', 'queued')
    add('b@b.pl', 'queued')
    add('nowy@c.pl', 'new')
    await run()
    expect(h.sent.map(m => m.to)).toEqual(['a@a.pl'])
    expect(h.sent[0].text).toContain('Adres mam ze strony agencja.pl')
    await run()
    await run()
    expect(h.sent.map(m => m.to)).toEqual(['a@a.pl', 'b@b.pl'])
    expect(contact('a@a.pl').status).toBe('asked')
  })

  it('TAK → jedna oferta w odpowiedzi, NIE i cisza → nic', async () => {
    asked('tak@a.pl')
    asked('nie@b.pl')
    asked('cisza@c.pl')
    mail('1', 'tak@a.pl', 'Tak')
    mail('2', 'nie@b.pl', 'Nie, dziękujemy')
    await run()
    await run()
    expect(h.sent.map(m => m.to)).toEqual(['tak@a.pl'])
    expect(h.sent[0].source).toEqual({ folder: 'INBOX', id: '1', mode: 'reply' })
    expect(contact('tak@a.pl')).toMatchObject({ status: 'offered', consent_text: 'Tak' })
    expect(contact('nie@b.pl').status).toBe('refused')
    expect(contact('cisza@c.pl').status).toBe('asked')
    expect(h.db.rows('mailing_messages').filter(m => m.direction === 'in')).toHaveLength(2)
  })

  it('NIE po ofercie albo po TAK blokuje adres', async () => {
    asked('x@a.pl')
    mail('1', 'x@a.pl', 'Tak')
    mail('2', 'x@a.pl', 'Jednak nie, rezygnujemy. Proszę nie pisać')
    await run()
    expect(h.sent).toEqual([])
    expect(contact('x@a.pl').status).toBe('refused')
  })

  it('TAK od innej osoby z firmy i niejasna odpowiedź czekają na człowieka', async () => {
    asked('biuro@a.pl')
    asked('biuro@b.pl')
    mail('1', 'anna@a.pl', 'Tak')
    mail('2', 'biuro@b.pl', 'Kim Państwo są?')
    mail('3', 'obcy@gmail.com', 'Tak')
    await run()
    expect(h.sent).toEqual([])
    expect(contact('biuro@a.pl').status).toBe('replied')
    expect(contact('biuro@b.pl').status).toBe('replied')
  })

  it('zwrot oznacza błędny adres, trzy zwroty wstrzymują wysyłkę', async () => {
    for (const e of ['a@a.pl', 'b@b.pl', 'c@c.pl']) {
      asked(e)
      mail(e, 'mailer-daemon@serwer.pl', `550 5.1.1 ${e}`, 'Undelivered')
    }
    add('d@d.pl', 'queued')
    await run()
    expect(contact('a@a.pl').status).toBe('bounced')
    expect(h.sent).toEqual([])
    expect(st().active).toBe(false)
  })

  it('wstrzymana lista czyta odpowiedzi, ale nic nie wysyła', async () => {
    st().active = false
    asked('tak@a.pl')
    add('b@b.pl', 'queued')
    mail('1', 'tak@a.pl', 'Tak')
    await run()
    expect(h.sent).toEqual([])
    expect(contact('tak@a.pl').status).toBe('agreed')
  })

  it('błąd serwera: adres z błędem, przebieg przerwany', async () => {
    h.failSend = true
    add('a@a.pl', 'queued')
    await run()
    expect(contact('a@a.pl').status).toBe('failed')
    expect(h.db.rows('mailing_messages')[0].status).toBe('failed')
  })

  it('demo i osoba, która nie zarządza już firmą, nic nie wysyłają', async () => {
    add('a@a.pl', 'queued')
    h.demo = true
    await run()
    h.demo = false
    h.db.rows('company_users')[0].role = 'employee'
    await run()
    expect(h.sent).toEqual([])
    expect(st().last_error).toMatch(/nie zarządza/)
  })
})

describe('blokada na prośbę firmy', () => {
  const state = () => mailingState('u1', 'c1')
  const row = (email: string) => ({ email, name: 'Agencja', source: 'agencja.pl' })

  it('prośba o usunięcie → „Zablokowane” z treścią, a ponowne dodanie niczego nie zmienia', async () => {
    asked('x@a.pl')
    mail('1', 'x@a.pl', 'Prosimy o usunięcie nas z listy')
    await run()
    expect((await state()).blocked).toMatchObject([
      { email: 'x@a.pl', name: 'Agencja', text: 'Prosimy o usunięcie nas z listy', byHand: false },
    ])
    await removeContacts('c1', ['id-x@a.pl'])
    expect(contact('x@a.pl').status).toBe('refused')
    expect(await importContacts('u1', 'c1', [row('x@a.pl'), row('n@n.pl')])).toMatchObject({ added: 1, blocked: 1 })
    expect(await queueContacts('u1', 'c1', ['id-x@a.pl'], true)).toEqual({ queued: 0, blocked: 1 })
  })

  it('prośba po usunięciu z listy też blokuje, także adres dodany w międzyczasie', async () => {
    for (const e of ['x@a.pl', 'y@b.pl']) {
      asked(e)
      h.db.rows('mailing_messages').push({
        id: `m-${e}`,
        company_id: 'c1',
        contact_id: null,
        email: e,
        direction: 'out',
        kind: 'ask',
        status: 'sent',
        created_at: '2026-12-30T08:00:00Z',
      })
    }
    await removeContacts('c1', ['id-x@a.pl', 'id-y@b.pl'])
    expect(h.db.rows('mailing_contacts')).toHaveLength(0)
    add('y@b.pl', 'new')
    mail('1', 'x@a.pl', 'Proszę o usunięcie')
    mail('2', 'y@b.pl', 'Nie')
    await run()
    expect(contact('y@b.pl').status).toBe('refused')
    expect((await state()).blocked.map(b => b.email).sort()).toEqual(['x@a.pl', 'y@b.pl'])
    expect(await importContacts('u1', 'c1', [row('x@a.pl')])).toMatchObject({ added: 0, blocked: 1 })
    expect(contact('x@a.pl').status).toBe('refused')
  })

  it('wiele adresów naraz: kolejka i ręczna blokada ze śladem w historii', async () => {
    for (const e of ['a@a.pl', 'b@b.pl', 'c@c.pl']) add(e, 'new')
    const ids = ['a@a.pl', 'b@b.pl', 'c@c.pl'].map(e => `id-${e}`)
    expect(await queueContacts('u1', 'c1', ids, false)).toEqual({ queued: 3, blocked: 0 })
    expect(await blockContacts('u1', 'c1', ids.slice(0, 2))).toEqual({ blocked: 2 })
    expect(contact('c@c.pl').status).toBe('queued')
    expect((await state()).blocked).toHaveLength(2)
    expect((await state()).blocked[0]).toMatchObject({ byHand: true, text: null })
    expect(await mailingHistory('c1', 'a@a.pl')).toMatchObject([{ kind: 'no', user_id: 'u1' }])
  })
})

describe('odpowiedź w rozmowie', () => {
  const lastIn = (email: string) =>
    h.db
      .rows('mailing_messages')
      .filter(m => m.email === email && m.direction === 'in')
      .at(-1)!.id
  const reply = (email: string, seen: unknown) => replyToContact('u1', 'c1', `id-${email}`, 'Już odpowiadam', seen)

  it('wychodzi w tym samym wątku, a późniejsze TAK dalej uruchamia ofertę', async () => {
    asked('x@a.pl')
    mail('1', 'x@a.pl', 'Kim Państwo są?')
    await run()
    await reply('x@a.pl', lastIn('x@a.pl'))
    expect(h.sent).toMatchObject([
      { to: 'x@a.pl', subject: 'Re: Pytanie o zgodę', source: { folder: 'INBOX', id: '1', mode: 'reply' } },
    ])
    expect(contact('x@a.pl').status).toBe('asked')
    h.inbox.push({ id: '2', from: 'x@a.pl', text: 'Tak', subject: 'Re: Pytanie', date: '2026-12-30T10:00:00Z' })
    await run()
    expect(h.sent).toHaveLength(2)
    expect(contact('x@a.pl').status).toBe('offered')
  })

  it('nie wychodzi, gdy firma właśnie poprosiła o usunięcie albo napisała coś nowego', async () => {
    asked('x@a.pl')
    asked('y@b.pl')
    mail('1', 'x@a.pl', 'Kim Państwo są?')
    mail('2', 'y@b.pl', 'Kim Państwo są?')
    await run()
    const [x, y] = [lastIn('x@a.pl'), lastIn('y@b.pl')]
    const later = { subject: 'Re: Pytanie', date: '2026-12-30T09:30:00Z' }
    h.inbox.push({ id: '3', from: 'x@a.pl', text: 'Proszę o usunięcie', ...later })
    h.inbox.push({ id: '4', from: 'y@b.pl', text: 'Halo, kto pisze?', ...later })
    await expect(reply('x@a.pl', x)).rejects.toThrow(/zablokowany/)
    await expect(reply('y@b.pl', y)).rejects.toThrow(/coś nowego/)
    expect(h.sent).toEqual([])
  })

  it('bez odpowiedzi firmy nie da się dopisać kolejnego maila', async () => {
    asked('x@a.pl')
    await expect(reply('x@a.pl', undefined)).rejects.toThrow(/nie odpowiedziała/)
    expect(h.sent).toEqual([])
  })
})
