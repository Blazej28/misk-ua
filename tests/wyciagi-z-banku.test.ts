import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
let tables: Record<string, Row[]> = {}
const pushes: { user: string; title: string }[] = []
const emails: { to: string[]; subject: string }[] = []

/** Atrapa Supabase: filtry eq/in/is, insert, update i upsert z ignoreDuplicates (klucz z onConflict). */
function query(table: string) {
  const rows = () => (tables[table] ??= [])
  const f: ((r: Row) => boolean)[] = []
  const get = (r: Row, c: string) =>
    c.includes('->>')
      ? (r[c.split('->>')[0]] as Row | undefined)?.[c.split('->>')[1]]
      : c.split('.').reduce<unknown>((o, k) => (o as Row | undefined)?.[k], r)
  let range: [number, number] = [0, 999]
  let patch: Row | null = null
  let returned: Row[] | null = null
  const q: Record<string, unknown> = {
    select: () => q,
    order: () => q,
    eq: (c: string, v: unknown) => (f.push(r => get(r, c) === v), q),
    is: (c: string, v: unknown) => (f.push(r => (get(r, c) ?? null) === v), q),
    in: (c: string, v: unknown[]) => (f.push(r => v.includes(get(r, c))), q),
    range: (a: number, b: number) => ((range = [a, b]), q),
    insert: (r: Row | Row[]) => (rows().push(...[r].flat()), (returned = []), q),
    update: (p: Row) => ((patch = p), q),
    upsert: (list: Row[], o: { onConflict: string }) => {
      const key = (r: Row) =>
        o.onConflict
          .split(',')
          .map(c => r[c])
          .join('|')
      const have = new Set(rows().map(key))
      returned = list.filter(r => !have.has(key(r)))
      rows().push(...returned)
      return q
    },
    then: (res: (v: unknown) => unknown) => {
      let data = returned ?? rows().filter(r => f.every(x => x(r)))
      if (patch) data.forEach(r => Object.assign(r, patch))
      data = data.slice(range[0], range[1] + 1)
      return Promise.resolve({ data, error: null }).then(res)
    },
  }
  return q
}
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: query }) }))
vi.mock('@/lib/push/send', () => ({
  sendPushToUser: async (user: string, p: { title: string }) => (pushes.push({ user, title: p.title }), 1),
}))
vi.mock('@/lib/email/send', () => ({
  emailConfigured: () => true,
  textToHtml: (t: string) => t,
  sendEmail: async (m: { to: string[]; subject: string }) => (emails.push(m), { id: 'x' }),
}))

import { remindCompany, runStatementReminders } from '@/lib/bank/statement-files'
import {
  accountShort,
  fullMonthOf,
  monthToRemind,
  remindsFor,
  statementReminder,
  type StatementAccount,
} from '@/lib/bank/statement-files-core'

const account = (id: string, company: string, extra: Row = {}) => ({
  id,
  company_id: company,
  name: `Konto ${id}`,
  bank_name: null,
  account_number: '12345678901234567890121234',
  status: 'active',
  accountant_access: null,
  statement_reminder: true,
  created_at: '2026-05-01T00:00:00Z',
  ...extra,
})
const member = (user: string, company: string, role: string, extra: Row = {}) => ({
  user_id: user,
  company_id: company,
  role,
  permissions: null,
  notification_email: null,
  users: { email: `${user}@test.pl`, is_demo: false },
  companies: { name: `Firma ${company}`, deleted_at: null, is_demo: false },
  ...extra,
})
const run = (today: string) => runStatementReminders(Date.now() + 10_000, today)

beforeEach(() => {
  pushes.length = 0
  emails.length = 0
  tables = {
    company_users: [
      member('ania', 'a', 'company_owner'),
      member('ksiegowa', 'a', 'accountant'),
      member('podglad', 'a', 'viewer'),
      member('kadry', 'a', 'hr'),
      member('bez', 'b', 'company_owner'),
    ],
    company_bank_accounts: [account('a1', 'a'), account('a2', 'a'), account('b1', 'b')],
    bank_statement_files: [],
    bank_statement_reminders: [],
    client_notifications: [],
  }
})

describe('wyciągi z banku: reguły', () => {
  it('przypomina od 2. dnia miesiąca o poprzednim miesiącu, pierwszy raz o grudniu 2026', () => {
    expect(monthToRemind('2026-12-23')).toBeNull()
    expect(monthToRemind('2027-01-01')).toBeNull()
    expect(monthToRemind('2027-01-02')).toBe('2026-12')
    expect(monthToRemind('2027-01-31')).toBe('2026-12')
    expect(monthToRemind('2027-02-02')).toBe('2027-01')
  })

  it('pomija rachunek ukryty przed księgową, odrzucony, z wyłączonym przypominaniem i dodany po miesiącu', () => {
    const on = (extra: Row) => remindsFor(account('x', 'a', extra) as unknown as StatementAccount, '2026-12')
    expect(on({})).toBe(true)
    expect(on({ accountant_access: false })).toBe(false)
    expect(on({ status: 'rejected' })).toBe(false)
    expect(on({ statement_reminder: false })).toBe(false)
    expect(on({ created_at: '2027-01-04T10:00:00Z' })).toBe(false)
  })

  it('treść: tylko końcówka numeru, termin 15., po terminie bez daty', () => {
    const a = account('x', 'a', { name: 'mBank' }) as unknown as StatementAccount
    expect(accountShort(a)).toBe('mBank …1234')
    const m = statementReminder([a], '2026-12', '2027-01-02')
    expect(m.title).toBe('Завантажте виписку з банку за грудень 2026')
    expect(m.body).toContain('до 15.01.2027')
    expect(m.body).not.toContain('12345678901234')
    expect(statementReminder([a], '2026-12', '2027-01-16').body).not.toContain('15.01.2027')
  })

  it('PDF z importu dołącza się sam tylko za dokładnie jeden pełny miesiąc', () => {
    expect(fullMonthOf({ from: '2027-02-01', to: '2027-02-28' })).toBe('2027-02')
    expect(fullMonthOf({ from: '2027-02-01', to: '2027-02-27' })).toBeNull()
    expect(fullMonthOf({ from: '2027-01-01', to: '2027-02-28' })).toBeNull()
    expect(fullMonthOf(null)).toBeNull()
  })
})

describe('wyciągi z banku: codzienne przypomnienie', () => {
  it('jedno powiadomienie na firmę z księgową, tylko dla osób klienta z dostępem do banku', async () => {
    const r = await run('2027-01-02')
    expect(r).toMatchObject({ companies: 1, reminded: 1, failed: 0, left: 0 })
    expect(pushes.map(p => p.user)).toEqual(['ania'])
    expect(emails).toHaveLength(1)
    expect(emails[0].to).toEqual(['ania@test.pl'])
    expect(tables.client_notifications).toHaveLength(1)
    expect(tables.client_notifications[0]).toMatchObject({ company_id: 'a', assigned_to: 'ania' })
  })

  it('drugi przebieg tego samego dnia nic nie wysyła, następnego dnia przypomina znowu (bez e-maila) i zamyka stare', async () => {
    await run('2027-01-02')
    await run('2027-01-02')
    expect(pushes).toHaveLength(1)
    await run('2027-01-03')
    expect(pushes).toHaveLength(2)
    expect(emails).toHaveLength(1)
    expect(tables.client_notifications.map(n => n.status)).toEqual(['resolved', 'unread'])
  })

  it('po wgraniu wyciągu przypomina tylko o drugim rachunku, a po komplecie wcale', async () => {
    const file = (id: string) => ({
      bank_account_id: id,
      company_id: 'a',
      month: '2026-12',
      documents: { company_id: 'a' },
    })
    tables.bank_statement_files.push(file('a1'))
    await run('2027-01-04')
    expect(tables.client_notifications[0].body).toContain('Konto a2')
    expect(tables.client_notifications[0].body).not.toContain('Konto a1')
    tables.bank_statement_files.push(file('a2'))
    expect((await run('2027-01-05')).companies).toBe(0)
    expect(pushes).toHaveLength(1)
  })

  it('firma demo i usunięta nie dostają przypomnień', async () => {
    tables.company_users[1].companies = { name: 'A', deleted_at: '2026-12-01', is_demo: false }
    expect((await run('2027-01-02')).companies).toBe(0)
    tables.company_users[1].companies = { name: 'A', deleted_at: null, is_demo: true }
    expect((await run('2027-01-02')).companies).toBe(0)
  })

  it('„Przypomnij” działa także po automacie tego dnia, ale drugi raz już nie; bez odbiorcy nic nie zapisuje', async () => {
    await run('2027-01-03')
    const manual = (companyId: string, id: string) =>
      remindCompany({
        companyId,
        companyName: 'A',
        accounts: [account(id, companyId) as unknown as StatementAccount],
        month: '2026-12',
        today: '2027-01-03',
        source: 'manual',
        actorId: 'ksiegowa',
        email: true,
      })
    expect(await manual('a', 'a1')).toEqual({ sent: 1 })
    expect(emails).toHaveLength(1)
    expect(await manual('a', 'a1')).toEqual({ sent: 0, reason: 'already_today' })
    const before = tables.bank_statement_reminders.length
    expect(await manual('nikt', 'z1')).toEqual({ sent: 0, reason: 'no_recipients' })
    expect(tables.bank_statement_reminders).toHaveLength(before)
  })
})
