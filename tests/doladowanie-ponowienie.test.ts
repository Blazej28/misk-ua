/** SEC-32: błąd zapisu salda albo pakietu zostawia prośbę do potwierdzenia, a powtórka niczego nie dubluje. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { confirmTopup } from '@/lib/comm-billing/server'

const req = () => db.rows('comm_topup_requests')[0]
let broken: string | null
beforeEach(() => {
  db = new ChaosDb()
  broken = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db.unique('comm_company_packages', ['id'])
  db.failWhen(o => o.op !== 'select' && o.table === broken)
  db.defineRpc('comm_wallet_apply', a => {
    const ledger = db.rows('comm_ledger')
    if (ledger.some(l => l.key === a.p_key)) return { ok: true, duplicate: true }
    ledger.push({ key: a.p_key, amount: a.p_amount })
    return { ok: true, balance: a.p_amount }
  })
  db.rows('comm_packages').push({ id: 'P', name: '100 SMS', channel: 'sms', quantity: 100, validity_days: 30 })
})
const ask = (kind: string) =>
  db.rows('comm_topup_requests').push({
    id: 'R',
    company_id: 'F',
    kind,
    package_id: kind === 'package' ? 'P' : null,
    amount: 50,
    currency: 'PLN',
    status: 'pending',
  })

describe('potwierdzenie wpłaty', () => {
  it('doładowanie: błąd salda → prośba nadal do potwierdzenia, ponowienie dopisuje raz', async () => {
    ask('topup')
    broken = 'comm_wallet_apply'
    expect((await confirmTopup('R', 'admin', 'paid')).ok).toBe(false)
    expect(req().status).toBe('pending')
    broken = null
    expect((await confirmTopup('R', 'admin', 'paid')).ok).toBe(true)
    expect(req().status).toBe('paid')
    expect(db.rows('comm_ledger')).toHaveLength(1)
    expect((await confirmTopup('R', 'admin', 'paid')).ok).toBe(false)
  })
  it('pakiet: błąd zapisu → prośba nadal do potwierdzenia, ponowienie daje jeden pakiet', async () => {
    ask('package')
    broken = 'comm_company_packages'
    expect((await confirmTopup('R', 'admin', 'paid')).ok).toBe(false)
    expect(req().status).toBe('pending')
    expect(db.rows('comm_company_packages')).toHaveLength(0)
    broken = null
    expect((await confirmTopup('R', 'admin', 'paid')).ok).toBe(true)
    expect(db.rows('comm_company_packages')).toHaveLength(1)
  })
  it('pakiet zapisany przy poprzedniej próbie nie powstaje drugi raz', async () => {
    ask('package')
    expect((await confirmTopup('R', 'admin', 'paid')).ok).toBe(true)
    req().status = 'pending' // odpowiedź bazy nie dotarła, prośba wróciła do potwierdzenia
    expect((await confirmTopup('R', 'admin', 'paid')).ok).toBe(true)
    expect(db.rows('comm_company_packages')).toHaveLength(1)
  })
})
