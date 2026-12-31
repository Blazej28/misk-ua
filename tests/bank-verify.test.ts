import { beforeEach, describe, expect, it, vi } from 'vitest'
import { balanceChecks, diagnoseBalance, type DiagTx } from '@/lib/bank/balance-check'
import { lastAgreed, needsDeepCheck, pickOlder, toSyncChecks } from '@/lib/enable-banking/verify'
import { translateText } from '@/lib/i18n/core'
import en from '@/lib/i18n/dict/en'

/** Przelew zlecony w czasie pobierania: bank zmienił saldo, a operację oddał później („Zweryfikuj z bankiem”). */

const A = 'acc-1'
const H = 3_600_000
const NOW = Date.parse('2026-12-21T19:48:00Z')
const ev = (hoursAgo: number, diff: number, verified?: string[]) => ({
  created_at: new Date(NOW - hoursAgo * H).toISOString(),
  details: { balance: { [A]: diff }, ...(verified ? { verified } : {}) },
})

describe('kiedy sprawdzać operacje dalej wstecz', () => {
  it('świeża różnica – nie, trwająca dobę – tak', () => {
    expect(needsDeepCheck(toSyncChecks([ev(1, -253.38), ev(7, 0)]), A, NOW)).toBe(false)
    expect(needsDeepCheck(toSyncChecks([ev(1, -253.38), ev(13, -253.38), ev(25, -253.38), ev(31, 0)]), A, NOW)).toBe(
      true,
    )
  })
  it('różnica, która po drodze zniknęła, liczy się od nowa', () => {
    expect(needsDeepCheck(toSyncChecks([ev(1, -5), ev(6, 0), ev(48, -5)]), A, NOW)).toBe(false)
  })
  it('najwyżej raz na tydzień i bez zgadywania przy braku danych', () => {
    expect(needsDeepCheck(toSyncChecks([ev(1, -5), ev(30, -5, [A])]), A, NOW)).toBe(false)
    expect(needsDeepCheck(toSyncChecks([{ created_at: ev(30, 0).created_at, details: null }]), A, NOW)).toBe(false)
  })
  it('ostatnia zgodność salda', () => {
    expect(lastAgreed(toSyncChecks([ev(1, -5), ev(6, 0), ev(9, 0)]), A)).toBe(ev(6, 0).created_at)
    expect(lastAgreed(toSyncChecks([ev(1, -5)]), A)).toBeNull()
  })
})

describe('które starsze operacje dopisać', () => {
  it('tylko te, które wyjaśniają różnicę', () => {
    expect(pickOlder(-253.38, [-253.38])).toEqual([0])
    expect(pickOlder(-300, [-100, -200])).toEqual([0, 1])
    expect(pickOlder(-253.38, [-80, -253.38, 40])).toEqual([1])
    expect(pickOlder(-300, [-100])).toEqual([0])
  })
  it('zgodne saldo albo operacje powiększające różnicę – nic (byłyby duble)', () => {
    expect(pickOlder(0, [-10])).toEqual([])
    expect(pickOlder(-10, [500])).toEqual([])
  })
})

describe('podpowiedź przy różnicy salda', () => {
  const txs: DiagTx[] = [{ id: '1', bank_account_id: A, booking_date: '2026-12-01', amount: 5823.08 }]
  const c = balanceChecks(txs, [
    { bank_account_id: A, balance_amount: 5569.7, balance_currency: 'PLN', balance_at: '2026-12-21T19:48:44Z' },
  ]).get(A)!
  it('saldo zgadzało się przed chwilą → bank nie oddał jeszcze operacji, bez rad o wyciągu', () => {
    const h = diagnoseBalance(txs, c, A, '2026-12-21T18:15:18Z').hints
    expect(h.map(x => x.kind)).toEqual(['awaiting'])
    expect(h[0].text).toContain('wydatku na 253,38')
    expect(translateText(h[0].text, en)).toContain('an outgoing payment of 253,38 PLN')
  })
  it('zgodność sprzed ponad 3 dni albo nieznana → jak dawniej', () => {
    expect(diagnoseBalance(txs, c, A, '2026-12-10T18:15:18Z').hints.map(x => x.kind)).not.toContain('awaiting')
    expect(diagnoseBalance(txs, c, A).hints.map(x => x.kind)).toEqual(['not_synced', 'before_first'])
  })
})

// --- cała synchronizacja z atrapą banku i bazy ---
const m = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  bank: [] as Record<string, unknown>[],
  from: [] as string[],
  saved: [] as { date: string; amount: number }[],
  diff: 0,
  saveError: null as string | null,
  opening: 0,
}))
vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => {
      const f: ((r: Record<string, unknown>) => boolean)[] = []
      let patch: Record<string, unknown> | null = null
      const run = () => {
        const rs = (m.tables[t] ?? []).filter(r => f.every(x => x(r)))
        if (patch) rs.forEach(r => Object.assign(r, patch))
        return rs
      }
      const q: Record<string, unknown> = {}
      for (const k of ['select', 'gte', 'order', 'limit', 'in']) q[k] = () => q
      q.eq = (k: string, v: unknown) => (f.push(r => r[k] === v), q)
      q.update = (p: Record<string, unknown>) => ((patch = p), q)
      q.insert = async (r: Record<string, unknown>) => (
        (m.tables[t] ??= []).push({ created_at: new Date().toISOString(), ...r }),
        { error: null }
      )
      q.maybeSingle = async () => ({ data: run()[0] ?? null, error: null })
      q.then = (res: (v: unknown) => void) => res({ data: run(), error: null })
      return q
    },
  }),
}))
vi.mock('@/lib/bank/own-accounts', () => ({ companyAccounts: async () => [] }))
vi.mock('@/lib/enable-banking/client', () => ({
  EbApiError: class extends Error {},
  eb: {
    balances: async () => [{ balance_type: 'ITAV', balance_amount: { currency: 'PLN', amount: '100' } }],
  },
  transactionsLongest: async () => ({ transactions: [], complete: true }),
  transactionsByWindows: async (_u: string, from: string) => {
    m.from.push(from)
    return {
      transactions: m.bank.filter(t => String(t.booking_date) >= from),
      complete: true,
      syncedTo: null,
    }
  },
}))
vi.mock('@/lib/bank/dedupe', async orig => ({
  ...(await orig<typeof import('@/lib/bank/dedupe')>()),
  findExisting: async (_d: unknown, _c: string, _a: string, txs: unknown[]) => ({
    dup: new Set(),
    otherDate: new Set(),
    keys: txs.map((_, i) => `k${i}`),
  }),
}))
vi.mock('@/lib/bank/save', () => ({
  saveStatement: async (o: { transactions: { booking_date: string; amount: number }[]; exclude: Set<number> }) => {
    if (m.saveError) return { error: m.saveError }
    const kept = o.transactions.filter((_, i) => !o.exclude.has(i))
    m.saved.push(...kept.map(t => ({ date: t.booking_date, amount: t.amount })))
    m.diff -= kept.reduce((s, t) => s + t.amount, 0)
    return { result: { new: kept.length, matched: 0 } }
  },
}))
vi.mock('@/lib/bank/balance-check', async orig => ({
  ...(await orig<typeof import('@/lib/bank/balance-check')>()),
  ensureOpeningBalance: async () => (m.opening++, null),
  balanceReport: async () => ({ diff: m.diff, warning: null }),
  loadBalanceCheck: async () => ({ check: { diff: m.diff, at: new Date().toISOString(), opening: null }, txs: [] }),
}))

import { syncConnection } from '@/lib/enable-banking/server'

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
const bankTx = (n: number, amount: number) => ({
  status: 'BOOK',
  booking_date: daysAgo(n),
  credit_debit_indicator: amount < 0 ? 'DBIT' : 'CRDT',
  transaction_amount: { currency: 'PLN', amount: String(Math.abs(amount)) },
})

describe('syncConnection', () => {
  beforeEach(() => {
    Object.assign(m, { bank: [bankTx(40, -253.38)], from: [], saved: [], diff: -253.38, saveError: null, opening: 0 })
    m.tables = {
      bank_connections: [{ id: 'c', company_id: 'co', status: 'active', session_id_enc: 'x', valid_until: null }],
      bank_connection_accounts: [
        {
          id: 'l',
          connection_id: 'c',
          sync_enabled: true,
          bank_account_id: A,
          eb_account_uid: 'u',
          last_tx_date: daysAgo(0),
        },
      ],
      bank_connection_events: [],
    }
  })
  it('nieudany zapis operacji: data postępu stoi, a kolejny przebieg pobiera ten sam zakres (audyt PERF-09)', async () => {
    const acc = m.tables.bank_connection_accounts[0]
    acc.last_tx_date = daysAgo(50)
    m.bank = [bankTx(40, -253.38), bankTx(1, -10)]
    m.saveError = 'baza niedostępna'
    const r = await syncConnection('c', 'u1', 'manual', {})
    expect(acc.last_tx_date).toBe(daysAgo(50))
    expect(m.opening).toBe(0)
    expect(r.warnings).toContain('baza niedostępna')
    expect(m.tables.bank_connections[0].last_sync_status).toBe('partial')

    m.saveError = null
    await syncConnection('c', 'u1', 'manual', {})
    expect(m.from).toEqual([daysAgo(60), daysAgo(60)])
    expect(m.saved).toHaveLength(2)
    expect(acc.last_tx_date).toBe(daysAgo(1))
  })
  it('zwykłe odświeżenie sięga 10 dni wstecz', async () => {
    await syncConnection('c', 'u1', 'manual', {})
    expect(m.from).toEqual([daysAgo(10)])
    expect(m.saved).toEqual([])
  })
  it('weryfikacja sięga 89 dni i dopisuje brakującą operację', async () => {
    const r = await syncConnection('c', 'u1', 'verify', {}, undefined, A)
    expect(m.from).toEqual([daysAgo(89)])
    expect(r.found.map(f => f.amount)).toEqual([-253.38])
    expect(r.balance[A]).toBe(0)
    expect(m.tables.bank_connection_events[0]).toMatchObject({ action: 'sync_verify', details: { verified: [A] } })
  })
  it('weryfikacja nie dopisuje starszej operacji, która nie wyjaśnia różnicy', async () => {
    m.bank = [bankTx(40, 900)]
    const r = await syncConnection('c', 'u1', 'verify', {}, undefined, A)
    expect(m.saved).toEqual([])
    expect(r.new).toBe(0)
  })
  it('różnica trwająca ponad dobę – zwykłe pobranie samo sprawdza 89 dni', async () => {
    m.tables.bank_connection_events = [2, 26].map(h => ({
      company_id: 'co',
      created_at: new Date(Date.now() - h * H).toISOString(),
      details: { balance: { [A]: -253.38 } },
    }))
    await syncConnection('c', null, 'auto')
    expect(m.from).toEqual([daysAgo(89)])
    expect(m.saved).toHaveLength(1)
  })
})
