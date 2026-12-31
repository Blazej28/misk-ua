import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeDb } from './helpers/fake-supabase'

/**
 * Zadanie 23: dwustronna komunikacja klienta z księgową – pełny przebieg w obu kierunkach
 * (WhatsApp → MiSKa → księgowa → WhatsApp, panel → księgowa → panel) na bazie w pamięci.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as import('./helpers/fake-supabase').FakeDb,
  wa: [] as { to: string; body: string }[],
  waResult: { ok: true, sid: 'wamid', queued: false } as {
    ok: boolean
    sid?: string | null
    queued: boolean
    error?: string
  },
  push: [] as string[],
}))

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('next/server', () => ({
  after: (fn: () => unknown) => fn(),
  NextResponse: { json: (b: unknown, i?: unknown) => ({ b, i }) },
}))
vi.mock('@/lib/storage/private-blob', () => ({ putPrivateFile: vi.fn(), fileRouteUrl: (p: string) => p }))
vi.mock('@/lib/push/send', () => ({
  notifyThreadMessage: async (i: { senderId: string }) => void h.push.push(`thread:${i.senderId}`),
  sendPushToUser: async (id: string) => (h.push.push(`user:${id}`), 1),
}))
vi.mock('@/lib/whatsapp/send', () => ({
  whatsappConfigured: () => true,
  sendOrQueueWhatsApp: async (o: { to: string; body: string }) => {
    h.wa.push({ to: o.to, body: o.body })
    return h.waResult
  },
}))

import { addMessage } from '@/lib/messages/service'
import {
  escalationToCase,
  loadCase,
  mirrorAiTurn,
  openWhatsAppCase,
  remindOverdueCases,
  routeToTakenOverCase,
  runCaseAction,
} from '@/lib/messages/cases'
import { accountantThreadFor } from '@/lib/whatsapp/actions/message'
import {
  aiMayAnswer,
  caseAfterMessage,
  conflictingSince,
  deliveryFromSend,
  formatWaiting,
  isCaseStaff,
  manualStatusChange,
  needsReminder,
  whatsappWindowOpen,
} from '@/lib/messages/case-core'

const CO = 'co-1'
const CLIENT = { id: 'u-client', name: 'Jan Klient' }
const A1 = { id: 'u-acc1', name: 'Anna Księgowa' }
const A2 = { id: 'u-acc2', name: 'Ewa Druga' }

beforeEach(() => {
  h.db = new FakeDb()
  h.wa = []
  h.push = []
  h.waResult = { ok: true, sid: 'wamid', queued: false }
  h.db.tables = {
    companies: [
      { id: CO, name: 'Kupcy', deleted_at: null },
      { id: 'co-2', name: 'Druga firma', deleted_at: null },
    ],
    users: [
      { id: CLIENT.id, name: CLIENT.name, email: 'jan@x.pl', phone: '+48600111222' },
      { id: A1.id, name: A1.name, email: 'anna@x.pl', phone: '+48600999888' },
      { id: A2.id, name: A2.name, email: 'ewa@x.pl', phone: null },
    ],
    company_users: [
      { company_id: CO, user_id: CLIENT.id, role: 'company_owner', shared_by: null },
      { company_id: CO, user_id: A2.id, role: 'accountant', shared_by: A1.id },
      { company_id: CO, user_id: A1.id, role: 'accountant', shared_by: null },
      { company_id: 'co-2', user_id: CLIENT.id, role: 'company_owner', shared_by: null },
      { company_id: 'co-2', user_id: A1.id, role: 'accountant', shared_by: null },
    ],
    ai_assistant_answers: [
      {
        id: 'ans-1',
        company_id: CO,
        user_id: CLIENT.id,
        forwarded_at: '2026-12-08T09:59:00Z',
        accountant_replied_at: null,
      },
    ],
  }
})

const msgs = (threadId: string) => h.db.rows('messages').filter(m => m.thread_id === threadId)

describe('sprawy: reguły', () => {
  it('statusy po wiadomości klienta i księgowej, licznik czasu', () => {
    const base = { case_status: 'new' as const, taken_over_by: null, waiting_since: null, first_response_at: null }
    expect(caseAfterMessage(base, 'client', 't1')).toMatchObject({
      case_status: 'waiting_accountant',
      waiting_since: 't1',
    })
    expect(caseAfterMessage({ ...base, taken_over_by: 'a' }, 'client', 't1').case_status).toBe('in_progress')
    expect(
      caseAfterMessage({ ...base, case_status: 'waiting_accountant', waiting_since: 't0' }, 'client', 't1')
        .waiting_since,
    ).toBeUndefined()
    expect(
      caseAfterMessage({ ...base, case_status: 'waiting_accountant', waiting_since: 't0' }, 'accountant', 't2'),
    ).toMatchObject({ case_status: 'answered', waiting_since: null, first_response_at: 't2' })
    expect(caseAfterMessage({ ...base, case_status: 'waiting_accountant' }, 'ai', 't2')).toEqual({})
    expect(caseAfterMessage({ ...base, case_status: 'closed' }, 'client', 't3')).toMatchObject({
      case_status: 'waiting_accountant',
      closed_at: null,
    })
    expect(formatWaiting(5)).toBe('5 min')
    expect(formatWaiting(125)).toBe('2 h 05 min')
    expect(formatWaiting(60 * 27)).toBe('1 d 3 h')
  })

  it('zamknięcie czyści przejęcie, „w trakcie” przypisuje księgową', () => {
    const c = {
      case_status: 'waiting_accountant' as const,
      taken_over_by: 'a1',
      waiting_since: 't0',
      first_response_at: null,
    }
    expect(manualStatusChange(c, 'closed', 'a1', 't9')).toMatchObject({
      case_status: 'closed',
      taken_over_by: null,
      waiting_since: null,
      closed_at: 't9',
    })
    expect(manualStatusChange({ ...c, taken_over_by: null }, 'in_progress', 'a2', 't9')).toMatchObject({
      taken_over_by: 'a2',
      assigned_to: 'a2',
    })
    expect(manualStatusChange(c, 'waiting_accountant', 'a1', 't9')).toBeNull()
  })

  it('MiSKa nie odpowiada, gdy księgowa przejęła rozmowę', () => {
    expect(aiMayAnswer(null)).toBe(true)
    expect(aiMayAnswer({ case_status: 'waiting_accountant', taken_over_by: null })).toBe(true)
    expect(aiMayAnswer({ case_status: 'in_progress', taken_over_by: 'a1' })).toBe(false)
    expect(aiMayAnswer({ case_status: 'closed', taken_over_by: 'a1' })).toBe(true)
  })

  it('uprawnienia: sprawami zarządza tylko księgowa (albo superadmin)', () => {
    expect(isCaseStaff(['accountant'])).toBe(true)
    expect(isCaseStaff(['company_owner', 'accountant_admin'])).toBe(true)
    expect(isCaseStaff(['company_owner', 'hr'])).toBe(false)
    expect(isCaseStaff([], true)).toBe(true)
  })

  it('okno 24 h WhatsApp i wynik wysyłki', () => {
    const now = Date.parse('2026-12-08T12:00:00Z')
    expect(whatsappWindowOpen('2026-12-08T00:00:00Z', now)).toBe(true)
    expect(whatsappWindowOpen('2026-12-07T11:00:00Z', now)).toBe(false)
    expect(whatsappWindowOpen(null, now)).toBe(false)
    expect(deliveryFromSend({ ok: true, queued: false })).toBe('sent')
    expect(deliveryFromSend({ ok: true, queued: true })).toBe('queued')
    expect(deliveryFromSend({ ok: false, queued: false })).toBe('failed')
  })

  it('przypomnienie po 4 h, najwyżej raz na dobę', () => {
    const now = Date.parse('2026-12-08T15:00:00Z')
    const c = { case_status: 'waiting_accountant' as const, waiting_since: '2026-12-08T10:00:00Z', reminded_at: null }
    expect(needsReminder(c, now)).toBe(true)
    expect(needsReminder({ ...c, waiting_since: '2026-12-08T12:00:00Z' }, now)).toBe(false)
    expect(needsReminder({ ...c, reminded_at: '2026-12-08T14:30:00Z' }, now)).toBe(false)
    expect(needsReminder({ ...c, case_status: 'answered' }, now)).toBe(false)
  })

  it('konflikt: nowa wiadomość klienta lub MiSKi po otwarciu rozmowy przez księgową', () => {
    const list = [
      { id: 'm1', created_at: '1', author_kind: 'client' as const, sender_id: 'c' },
      { id: 'm2', created_at: '2', author_kind: 'system' as const, sender_id: null },
      { id: 'm3', created_at: '3', author_kind: 'ai' as const, sender_id: null },
      { id: 'm4', created_at: '4', author_kind: 'accountant' as const, sender_id: 'a1' },
    ]
    expect(conflictingSince(list, 'm4', 'a1')).toEqual([])
    expect(conflictingSince(list, 'm1', 'a1').map(m => m.id)).toEqual(['m3'])
    expect(conflictingSince(list, 'm1', 'a2').map(m => m.id)).toEqual(['m3', 'm4'])
  })
})

describe('sprawy: pełny przebieg w obu kierunkach', () => {
  it('WhatsApp → MiSKa przekazuje → księgowa przejmuje → odpowiedź wraca na WhatsApp → zamknięcie', async () => {
    // 1–4. Klient pisze na WhatsAppie, MiSKa nie zna odpowiedzi i przekazuje sprawę księgowej
    await escalationToCase({
      companyId: CO,
      user: CLIENT,
      question: 'Czy mogę odliczyć VAT od auta w leasingu?',
      proposal: '50% VAT, gdy auto jest używane też prywatnie.',
      answerId: 'ans-1',
    })
    const c0 = await openWhatsAppCase(CO, CLIENT.id)
    expect(c0).toBeTruthy()
    const threadId = c0!.id
    expect(c0).toMatchObject({
      case_status: 'waiting_accountant',
      case_channel: 'whatsapp',
      client_user_id: CLIENT.id,
      assigned_to: A1.id,
    })
    expect(c0!.waiting_since).toBeTruthy()
    // księgowe firmy są uczestniczkami (dostęp wg uprawnień)
    const members = h.db
      .rows('message_thread_members')
      .filter(m => m.thread_id === threadId)
      .map(m => m.user_id)
    expect(members).toEqual(expect.arrayContaining([CLIENT.id, A1.id, A2.id]))
    // historia: klient, system, propozycja MiSKi jako notatka wewnętrzna
    expect(msgs(threadId).map(m => [m.author_kind, !!m.internal])).toEqual([
      ['client', false],
      ['system', false],
      ['ai', true],
    ])
    // 5. księgowe dostają push o wiadomości (dzwonek i e-mail wysyła już Centrum AI – bez dubla); nic nie poszło na WhatsApp
    expect(h.push).toContain(`thread:${CLIENT.id}`)
    expect(
      h.db.rows('client_notifications').filter(n => (n.metadata as { kind: string }).kind === 'message_case_new'),
    ).toEqual([])
    expect(h.wa).toEqual([])

    // Klient dopytuje, MiSKa odpowiada – trafia do historii sprawy, status bez zmian
    await mirrorAiTurn({
      companyId: CO,
      userId: CLIENT.id,
      question: 'A ile to będzie miesięcznie?',
      answer: 'Zależy od raty – sprawdzę dane.',
    })
    expect(
      msgs(threadId)
        .slice(-2)
        .map(m => m.author_kind),
    ).toEqual(['client', 'ai'])
    expect((await loadCase(threadId))!.case_status).toBe('waiting_accountant')

    // Księgowa przejmuje rozmowę; druga księgowa ze starym stanem dostaje konflikt
    const stale = (await loadCase(threadId))!
    expect(await runCaseAction(stale, { action: 'take_over' }, A1)).toEqual({ ok: true })
    expect(await runCaseAction(stale, { action: 'take_over' }, A2)).toMatchObject({ ok: false, status: 409 })
    const c1 = (await loadCase(threadId))!
    expect(c1).toMatchObject({ case_status: 'in_progress', taken_over_by: A1.id })
    expect(aiMayAnswer(c1)).toBe(false)

    // Klient pisze na WhatsAppie – trafia do księgowej, nie do MiSKi
    const held = await routeToTakenOverCase({ companyId: CO, userId: CLIENT.id, body: 'Halo, jest odpowiedź?' })
    expect(held?.id).toBe(threadId)
    const lastSeen = msgs(threadId).at(-1)!.id as string
    expect(msgs(threadId).at(-1)).toMatchObject({ author_kind: 'client', channel: 'whatsapp' })

    // 6–7. Księgowa odpowiada z panelu → WhatsApp do klienta (tylko do klienta), status „odpowiedziana”
    const r = await addMessage({
      companyId: CO,
      threadId,
      senderId: A1.id,
      body: 'Tak, 50% VAT. Szczegóły w aplikacji.',
      files: [],
      needsSignature: false,
      authorKind: 'accountant',
    })
    expect('id' in r).toBe(true)
    expect(h.wa).toHaveLength(1)
    expect(h.wa[0].to).toBe('+48600111222')
    expect(h.wa[0].body).toContain('Anna Księgowa (Kupcy):')
    expect(h.wa[0].body).toContain('Tak, 50% VAT.')
    expect(msgs(threadId).at(-1)).toMatchObject({ author_kind: 'accountant', delivery: 'sent' })
    const c2 = (await loadCase(threadId))!
    expect(c2).toMatchObject({ case_status: 'answered', waiting_since: null })
    expect(c2.first_response_at).toBeTruthy()
    // pytanie w Centrum AI też zamknięte (bez drugiej odpowiedzi)
    expect(h.db.rows('ai_assistant_answers')[0].accountant_replied_at).toBeTruthy()
    // konflikt: księgowa widziała stan sprzed swojej odpowiedzi – nowa jest tylko jej własna
    expect(conflictingSince(msgs(threadId) as never, lastSeen, A1.id)).toEqual([])

    // Klient odpisuje z panelu (WWW) – nie wraca na jego WhatsApp, sprawa znowu czeka (w trakcie)
    await addMessage({
      companyId: CO,
      threadId,
      senderId: CLIENT.id,
      body: 'Dziękuję, a co z ubezpieczeniem?',
      files: [],
      needsSignature: false,
    })
    expect(h.wa).toHaveLength(1)
    expect(msgs(threadId).at(-1)).toMatchObject({ author_kind: 'client', channel: 'app' })
    expect((await loadCase(threadId))!).toMatchObject({ case_status: 'in_progress' })
    expect(conflictingSince(msgs(threadId) as never, lastSeen, A1.id).map(m => m.author_kind)).toEqual(['client'])

    // Okno 24 h zamknięte: Meta wymaga szablonu – odpowiedź czeka w kolejce
    h.waResult = { ok: true, sid: null, queued: true }
    await addMessage({
      companyId: CO,
      threadId,
      senderId: A1.id,
      body: 'Ubezpieczenie też w koszty.',
      files: [],
      needsSignature: false,
      authorKind: 'accountant',
    })
    expect(msgs(threadId).at(-1)).toMatchObject({ delivery: 'queued' })

    // Zamknięcie: MiSKa znowu odpowiada sama
    expect(await runCaseAction((await loadCase(threadId))!, { action: 'status', status: 'closed' }, A1)).toEqual({
      ok: true,
    })
    const c3 = (await loadCase(threadId))!
    expect(c3).toMatchObject({ case_status: 'closed', taken_over_by: null })
    expect(await routeToTakenOverCase({ companyId: CO, userId: CLIENT.id, body: 'test' })).toBeNull()
    // 8. cała rozmowa w historii, systemowe wpisy o przejęciu i zamknięciu
    const kinds = msgs(threadId).map(m => m.author_kind)
    expect(kinds.filter(k => k === 'system').length).toBe(3)
    expect(kinds.filter(k => k === 'accountant').length).toBe(2)
  })

  it('panel → księgowa → panel (bez WhatsAppa), przypomnienie o nieobsłużonej sprawie, przeniesienie do firmy', async () => {
    const threadId = (await accountantThreadFor(CO, CLIENT, 'MiSKa'))!
    await addMessage({
      companyId: CO,
      threadId,
      senderId: CLIENT.id,
      body: 'Proszę o zaświadczenie z US.',
      files: [],
      needsSignature: false,
      authorKind: 'client',
      channel: 'app',
    })
    const c = (await loadCase(threadId))!
    expect(c).toMatchObject({ case_status: 'waiting_accountant', case_channel: 'app' })
    // nowa sprawa → dzwonek u głównej księgowej
    expect(
      h.db
        .rows('client_notifications')
        .filter(n => (n.metadata as { kind: string }).kind === 'message_case_new')
        .map(n => n.user_id),
    ).toEqual([A1.id])

    // 4 h bez odpowiedzi → przypomnienie (dzwonek + push) raz
    const later = Date.parse(c.waiting_since!) + 5 * 3600_000
    expect(await remindOverdueCases(later)).toMatchObject({ reminded: 1 })
    expect(await remindOverdueCases(later + 3600_000)).toMatchObject({ reminded: 0 })
    expect(
      h.db
        .rows('client_notifications')
        .some(n => (n.metadata as { kind: string }).kind === 'message_case_overdue' && n.user_id === A1.id),
    ).toBe(true)
    expect(h.push).toContain(`user:${A1.id}`)

    await addMessage({
      companyId: CO,
      threadId,
      senderId: A1.id,
      body: 'Wysłałam wniosek, zaświadczenie będzie w Dokumentach.',
      files: [],
      needsSignature: false,
    })
    expect(h.wa).toEqual([])
    expect((await loadCase(threadId))!.case_status).toBe('answered')
    expect(msgs(threadId).at(-1)).toMatchObject({ author_kind: 'accountant' })

    // Przeniesienie do innej firmy klienta, którą księgowa też obsługuje
    expect(await runCaseAction((await loadCase(threadId))!, { action: 'move', companyId: 'co-2' }, A1)).toEqual({
      ok: true,
    })
    expect((await loadCase(threadId))!.company_id).toBe('co-2')
    expect(msgs(threadId).every(m => m.company_id === 'co-2')).toBe(true)
    expect(await runCaseAction((await loadCase(threadId))!, { action: 'move', companyId: 'co-x' }, A1)).toMatchObject({
      ok: false,
      status: 403,
    })
  })
})
