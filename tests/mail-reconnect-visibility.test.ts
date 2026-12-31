/**
 * Ponowne podłączenie skrzynki, która już jest na koncie (16.12.2026): „Skrzynka podłączona” kończyła się pustą listą,
 * bo skrzynka nie była widoczna w tej firmie (podłączona wcześniej w innej) albo była prywatna.
 * Nowa firma (30.12.2026): pokazywała wszystkie skrzynki osoby, a ma pokazywać tylko podpięte do niej.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { listMailAccounts, setMailCompanies, upsertMailAccount } from '@/lib/mail/accounts'

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}

class Q {
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select'
  private filters: ((r: Row) => boolean)[] = []
  private payload: Row | Row[] | null = null
  private head = false
  constructor(private table: string) {
    db[table] ??= []
  }
  select(_c = '*', o?: { head?: boolean }) {
    if (o?.head) this.head = true
    return this
  }
  insert(p: Row | Row[]) {
    this.op = 'insert'
    this.payload = p
    return this
  }
  upsert(p: Row) {
    this.op = 'upsert'
    this.payload = p
    return this
  }
  order() {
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
  ilike(k: string, v: string) {
    this.filters.push(r => String(r[k]).toLowerCase() === v.replace(/\\/g, '').toLowerCase())
    return this
  }
  in(k: string, v: unknown[]) {
    this.filters.push(r => v.includes(r[k]))
    return this
  }
  single() {
    return this
  }
  private run() {
    const t = db[this.table]
    const match = (r: Row) => this.filters.every(f => f(r))
    if (this.op === 'upsert') {
      const p = this.payload as Row
      if (!t.some(r => r.account_id === p.account_id && r.company_id === p.company_id)) t.push(p)
      return { data: null, error: null }
    }
    if (this.op === 'insert') {
      const rows = (Array.isArray(this.payload) ? this.payload : [this.payload]).map(p => ({
        id: `id-${t.length + 1}`,
        ...p,
      }))
      t.push(...rows)
      return { data: rows[0], error: null }
    }
    if (this.op === 'update') {
      t.filter(match).forEach(r => Object.assign(r, this.payload as Row))
      return { data: null, error: null }
    }
    if (this.op === 'delete') {
      db[this.table] = t.filter(r => !match(r))
      return { data: null, error: null }
    }
    const rows = t.filter(match)
    return this.head ? { count: rows.length, error: null } : { data: rows, error: null }
  }
  then<T>(ok: (v: unknown) => T, bad?: (e: unknown) => T) {
    return Promise.resolve(this.run()).then(ok, bad)
  }
}

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({ from: (t: string) => new Q(t) }),
}))

const base = { provider: 'microsoft' as const, secret_sealed: 'x', imap_host: null, smtp_host: null, username: null }

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k]
  db.company_users = [
    { user_id: 'u1', company_id: 'A' },
    { user_id: 'u1', company_id: 'B' },
  ]
  db.mail_accounts = [
    { id: 'm1', user_id: 'u1', email: 'biuro@firma.pl', is_private: false },
    { id: 'm2', user_id: 'u1', email: 'ja@op.pl', is_private: true },
  ]
  db.mail_account_companies = [{ account_id: 'm1', company_id: 'A' }]
})

const firmy = (id: string) =>
  db.mail_account_companies
    .filter(r => r.account_id === id)
    .map(r => r.company_id)
    .sort()
const adresy = async (user: string, company: string | null) =>
  (await listMailAccounts(user, 'company', company)).map(a => a.email).sort()

describe('ponowne podłączenie skrzynki', () => {
  it('staje się widoczna w firmie, w której ją podłączono ponownie, i zostaje w poprzedniej', async () => {
    const id = await upsertMailAccount('u1', { ...base, email: 'Biuro@firma.pl', is_private: false }, 'B')
    expect(id).toBe('m1')
    expect(firmy('m1')).toEqual(['A', 'B'])
    expect(db.mail_accounts).toHaveLength(2)
  })

  it('adres z poczty prywatnej podłączony w firmie: osobna firmowa skrzynka, prywatna zostaje', async () => {
    const id = await upsertMailAccount(
      'u1',
      { ...base, email: 'ja@op.pl', is_private: false, secret_sealed: 'nowy' },
      'A',
    )
    expect(id).not.toBe('m2')
    const rows = db.mail_accounts.filter(r => r.email === 'ja@op.pl')
    expect(rows.map(r => r.is_private).sort()).toEqual([false, true])
    expect(db.mail_accounts.find(r => r.id === 'm2')!.secret_sealed).toBeUndefined()
    expect(firmy(id)).toEqual(['A'])
  })

  it('adres firmowy podłączony w poczcie prywatnej: osobna prywatna skrzynka', async () => {
    const id = await upsertMailAccount('u1', { ...base, email: 'biuro@firma.pl', is_private: true })
    expect(id).not.toBe('m1')
    expect(db.mail_accounts.find(r => r.id === id)!.is_private).toBe(true)
    expect(firmy(id)).toEqual([])
  })

  it('firmowa skrzynka bez wybranej firmy: błąd zamiast skrzynki, której nigdzie nie widać', async () => {
    await expect(upsertMailAccount('u1', { ...base, email: 'x@firma.pl', is_private: false })).rejects.toThrow()
    expect(db.mail_accounts).toHaveLength(2)
  })
})

describe('firma pokazuje tylko skrzynki do niej podpięte', () => {
  it('nowo dodana firma nie pokazuje żadnej skrzynki', async () => {
    db.company_users.push({ user_id: 'u1', company_id: 'NOWA' })
    expect(await adresy('u1', 'NOWA')).toEqual([])
    expect(await adresy('u1', 'A')).toEqual(['biuro@firma.pl'])
    expect(await adresy('u1', null)).toEqual([])
  })

  it('nowa skrzynka: widoczna tylko w firmie, w której ją podłączono', async () => {
    await upsertMailAccount('u1', { ...base, email: 'nowa@firma.pl', is_private: false }, 'B')
    expect(await adresy('u1', 'B')).toEqual(['nowa@firma.pl'])
    expect(await adresy('u1', 'A')).toEqual(['biuro@firma.pl'])
  })

  it('„Pokazuj w firmach”: tylko własne firmy osoby', async () => {
    expect(await setMailCompanies('u1', 'm1', ['B', 'OBCA'])).toEqual(['B'])
    expect(firmy('m1')).toEqual(['B'])
  })

  it('inna osoba z tej samej firmy nie widzi skrzynki; udostępnioną widzi tylko w firmie udostępnienia', async () => {
    db.company_users.push({ user_id: 'u2', company_id: 'A' }, { user_id: 'u2', company_id: 'B' })
    expect(await adresy('u2', 'A')).toEqual([])
    db.mail_account_members = [{ account_id: 'm1', user_id: 'u2' }]
    db.mail_accounts[0].company_id = 'A'
    expect(await adresy('u2', 'A')).toEqual(['biuro@firma.pl'])
    expect(await adresy('u2', 'B')).toEqual([])
  })
})
