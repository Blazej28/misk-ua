/**
 * Skrzynki e-mail w Dostępach firmy (30.12.2026): udostępnienie bez hasła, „Tylko podgląd” / „Pełny dostęp”,
 * skrzynki w zaproszeniu. Dostęp zmienia tylko osoba, która podłączyła skrzynkę.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}

class Q {
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'
  private filters: ((r: Row) => boolean)[] = []
  private payload: Row | Row[] = {}
  private conflict: string[] = []
  private one = false
  constructor(private table: string) {
    db[table] ??= []
  }
  select() {
    return this
  }
  order() {
    return this
  }
  insert(p: Row | Row[]) {
    this.op = 'insert'
    this.payload = p
    return this
  }
  upsert(p: Row, o: { onConflict: string }) {
    this.op = 'upsert'
    this.payload = p
    this.conflict = o.onConflict.split(',')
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
    this.filters.push(r => r[k] === v)
    return this
  }
  in(k: string, v: unknown[]) {
    this.filters.push(r => v.includes(r[k]))
    return this
  }
  maybeSingle() {
    this.one = true
    return this
  }
  private run() {
    const t = db[this.table]
    const match = (r: Row) => this.filters.every(f => f(r))
    const list = Array.isArray(this.payload) ? this.payload : [this.payload]
    if (this.op === 'insert') t.push(...list)
    else if (this.op === 'upsert') {
      const hit = t.find(r => this.conflict.every(k => r[k] === list[0][k]))
      if (hit) Object.assign(hit, list[0])
      else t.push({ ...list[0] })
    } else if (this.op === 'update') t.filter(match).forEach(r => Object.assign(r, list[0]))
    else if (this.op === 'delete') db[this.table] = t.filter(r => !match(r))
    else {
      const rows = t.filter(match)
      return { data: this.one ? (rows[0] ?? null) : rows, error: null }
    }
    return { data: null, error: null }
  }
  then<T>(ok: (v: unknown) => T, bad?: (e: unknown) => T) {
    return Promise.resolve(this.run()).then(ok, bad)
  }
}
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => new Q(t) }) }))
let user: { id: string; email: string; name: string } = { id: '', email: '', name: '' }
vi.mock('@/lib/auth/company-access', async orig => ({
  ...(await orig<object>()),
  requireUser: async () => ({ user }),
}))

import {
  applyInvitationMailboxes,
  checkMailGrants,
  saveInvitationMailboxes,
  setMemberMailboxes,
  teamMailboxes,
} from '@/lib/mail/team-access'
import { nextMailLevel, parseMailGrants } from '@/lib/mail/team-access-core'
import { getMailAccess, listMailAccounts } from '@/lib/mail/accounts'
import { requireMailAccount } from '@/lib/mail/api'

const M1 = '11111111-1111-4111-8111-111111111111'
const M2 = '22222222-2222-4222-8222-222222222222'
const PRIV = '33333333-3333-4333-8333-333333333333'

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k]
  db.users = ['wlasciciel', 'anna', 'jan', 'obcy'].map(id => ({ id, name: id, email: `${id}@x.pl` }))
  db.companies = [
    { id: 'A', name: 'Firma A' },
    { id: 'B', name: 'Firma B' },
  ]
  db.company_users = [
    { user_id: 'wlasciciel', company_id: 'A' },
    { user_id: 'wlasciciel', company_id: 'B' },
    { user_id: 'anna', company_id: 'A' },
    { user_id: 'jan', company_id: 'A' },
    { user_id: 'jan', company_id: 'B' },
  ]
  db.mail_accounts = [
    { id: M1, user_id: 'wlasciciel', email: 'biuro@a.pl', is_private: false, company_id: null, secret_sealed: 'tajne' },
    { id: M2, user_id: 'anna', email: 'anna@a.pl', is_private: false, company_id: null },
    { id: PRIV, user_id: 'wlasciciel', email: 'prywatny@op.pl', is_private: true, company_id: null },
  ]
  db.mail_account_members = []
  db.mail_account_companies = [
    { account_id: M1, company_id: 'A' },
    { account_id: M1, company_id: 'B' },
    { account_id: M2, company_id: 'A' },
  ]
  db.company_invitations = [{ id: 'inv', company_id: 'A', created_by: 'wlasciciel' }]
})

describe('kto widzi którą skrzynkę', () => {
  it('na liście są własne skrzynki firmowe; prywatnej i cudzej nieudostępnionej nie ma, hasła też nie', async () => {
    const boxes = await teamMailboxes('A', 'wlasciciel')
    expect(boxes.map(b => b.email)).toEqual(['biuro@a.pl'])
    expect(JSON.stringify(boxes)).not.toContain('tajne')
  })

  it('cudza skrzynka udostępniona w firmie jest widoczna, ale nie do zmiany', async () => {
    await setMemberMailboxes('anna', 'A', 'jan', [{ id: M2, level: 'full' }])
    const box = (await teamMailboxes('A', 'wlasciciel')).find(b => b.id === M2)
    expect(box).toMatchObject({ mine: false, owner_name: 'anna', members: [{ user_id: 'jan', level: 'full' }] })
    await expect(setMemberMailboxes('wlasciciel', 'A', 'jan', [{ id: M2, level: 'none' }])).rejects.toMatchObject({
      status: 403,
    })
    expect(db.mail_account_members).toHaveLength(1)
  })

  it('osoba spoza firmy (superadmin) nie dostaje na liście własnych skrzynek', async () => {
    db.mail_accounts[0].user_id = 'obcy'
    expect(await teamMailboxes('A', 'obcy')).toEqual([])
  })
})

describe('nadanie, zmiana i odebranie dostępu', () => {
  it('podgląd → pełny → brak; pozostałe osoby bez zmian', async () => {
    await setMemberMailboxes('wlasciciel', 'A', 'anna', [{ id: M1, level: 'full' }])
    const c1 = await setMemberMailboxes('wlasciciel', 'A', 'jan', [{ id: M1, level: 'view' }])
    expect(c1).toEqual([{ email: 'biuro@a.pl', from: 'none', to: 'view' }])
    expect(await getMailAccess('jan', M1)).toMatchObject({ role: 'member', readOnly: true })
    await setMemberMailboxes('wlasciciel', 'A', 'jan', [{ id: M1, level: 'full' }])
    expect((await getMailAccess('jan', M1)).readOnly).toBe(false)
    expect(await setMemberMailboxes('wlasciciel', 'A', 'jan', [{ id: M1, level: 'full' }])).toEqual([])
    await setMemberMailboxes('wlasciciel', 'A', 'jan', [{ id: M1, level: 'none' }])
    await expect(getMailAccess('jan', M1)).rejects.toMatchObject({ status: 404 })
    expect((await getMailAccess('anna', M1)).readOnly).toBe(false)
  })

  it('nie udostępnia prywatnej skrzynki ani osobie spoza firmy', async () => {
    await expect(setMemberMailboxes('wlasciciel', 'A', 'jan', [{ id: PRIV, level: 'view' }])).rejects.toMatchObject({
      status: 403,
    })
    await expect(setMemberMailboxes('wlasciciel', 'A', 'obcy', [{ id: M1, level: 'view' }])).rejects.toMatchObject({
      status: 404,
    })
    expect(db.mail_account_members).toEqual([])
  })

  it('skrzynka udostępniona w jednej firmie nie przechodzi po cichu do drugiej', async () => {
    await setMemberMailboxes('wlasciciel', 'A', 'anna', [{ id: M1, level: 'full' }])
    expect((await teamMailboxes('B', 'wlasciciel'))[0]).toMatchObject({ elsewhere: 'Firma A', members: [] })
    await expect(setMemberMailboxes('wlasciciel', 'B', 'jan', [{ id: M1, level: 'view' }])).rejects.toMatchObject({
      status: 409,
    })
    expect((await getMailAccess('anna', M1)).role).toBe('member')
  })
})

describe('właściciel skrzynki odchodzi z firmy', () => {
  it('dawni współpracownicy nie czytają już jego poczty, bo sam nie mógłby im odebrać dostępu', async () => {
    await setMemberMailboxes('anna', 'A', 'jan', [{ id: M2, level: 'full' }])
    expect((await listMailAccounts('jan', 'company', 'A')).map(a => a.id)).toEqual([M2])
    db.company_users = db.company_users.filter(r => r.user_id !== 'anna')
    await expect(getMailAccess('jan', M2)).rejects.toMatchObject({ status: 404 })
    expect(await listMailAccounts('jan', 'company', 'A')).toEqual([])
    // Własna skrzynka zostaje u właściciela
    expect((await getMailAccess('anna', M2)).role).toBe('owner')
  })

  it('skrzynka udostępniona przez superadmina (bez wpisu w firmie) działa dalej', async () => {
    db.users.push({ id: 'szef', name: 'szef', email: 's@x.pl', role: 'super_admin' })
    db.mail_accounts.push({
      id: PRIV.replace('3', '4'),
      user_id: 'szef',
      email: 'k@x.pl',
      is_private: false,
      company_id: 'A',
    })
    db.mail_account_members.push({ account_id: PRIV.replace('3', '4'), user_id: 'jan', read_only: true })
    expect((await getMailAccess('jan', PRIV.replace('3', '4'))).readOnly).toBe(true)
  })
})

describe('sam podgląd', () => {
  it('czytanie działa, zapis (wysyłka, usuwanie, oznaczanie) kończy się 403', async () => {
    await setMemberMailboxes('wlasciciel', 'A', 'jan', [{ id: M1, level: 'view' }])
    user = { id: 'jan', email: 'jan@x.pl', name: 'jan' }
    expect((await requireMailAccount(M1)).error).toBeUndefined()
    expect((await requireMailAccount(M1, { write: true })).error?.status).toBe(403)
    user = { id: 'wlasciciel', email: 'w@x.pl', name: 'w' }
    expect((await requireMailAccount(M1, { write: true })).error).toBeUndefined()
  })
})

describe('skrzynki w zaproszeniu', () => {
  const accept = () => {
    db.company_users.push({ user_id: 'obcy', company_id: 'A' })
    return applyInvitationMailboxes('inv', 'A', 'obcy')
  }

  it('po przyjęciu zaproszenia osoba ma wybraną skrzynkę z wybranym prawem', async () => {
    await checkMailGrants('wlasciciel', 'A', [{ id: M1, level: 'view' }])
    await saveInvitationMailboxes('inv', [{ id: M1, level: 'view' }])
    await accept()
    expect((await getMailAccess('obcy', M1)).readOnly).toBe(true)
  })

  it('bez skrzynki, gdy zapraszający odszedł z firmy albo skrzynka nie jest jego', async () => {
    await saveInvitationMailboxes('inv', [
      { id: M1, level: 'full' },
      { id: M2, level: 'full' },
    ])
    db.company_users = db.company_users.filter(r => r.user_id !== 'wlasciciel')
    await accept()
    expect(db.mail_account_members).toEqual([])
  })

  it('powrót do firmy nie przywraca dawnego dostępu do skrzynki', async () => {
    db.mail_accounts[0].company_id = 'A'
    db.mail_account_members = [{ account_id: M1, user_id: 'obcy', read_only: false }]
    await accept()
    expect(db.mail_account_members).toEqual([])
  })

  it('cudzej skrzynki nie da się dodać do zaproszenia', async () => {
    await expect(checkMailGrants('wlasciciel', 'A', [{ id: M2, level: 'view' }])).rejects.toMatchObject({ status: 403 })
  })
})

it('lista z żądania i kolejność poziomów', () => {
  expect(
    parseMailGrants([{ id: M1, level: 'view' }, { id: 'x', level: 'full' }, { id: M2, level: 'admin' }, null]),
  ).toEqual([{ id: M1, level: 'view' }])
  expect(parseMailGrants('x')).toEqual([])
  expect([nextMailLevel('none'), nextMailLevel('view'), nextMailLevel('full')]).toEqual(['view', 'full', 'none'])
})
