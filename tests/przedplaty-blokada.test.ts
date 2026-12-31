/**
 * Audyt architektury 20.12.2026 A-04: jedno rozliczanie konta przedpłatowego naraz – drugi równoległy przebieg
 * nie zapisze tej samej zapłaty drugi raz. Atrapa bazy (bez sieci).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { PrepaidBusyError, settleCompanyPrepaid, settlePrepaidAccount, type PrepaidAccount } from '@/lib/bank/prepaid'

const account = { id: 'A', company_id: 'F', seller_name: 'ORLEN', active: true, auto_settle: true } as PrepaidAccount

beforeEach(() => {
  db = new ChaosDb()
  db.rows('supplier_prepaid_accounts').push({ ...account, settling_at: null })
})

describe('przedpłaty – jedno rozliczanie naraz', () => {
  it('konto zajęte przez trwające rozliczanie → drugie nic nie zapisuje', async () => {
    db.rows('supplier_prepaid_accounts')[0].settling_at = new Date().toISOString()
    await expect(settlePrepaidAccount(account)).rejects.toBeInstanceOf(PrepaidBusyError)
    expect(db.log.some(o => o.table === 'purchase_invoice_payments' && o.op === 'insert')).toBe(false)
  })

  it('automatyczne rozliczanie firmy pomija zajęte konto bez błędu', async () => {
    db.rows('supplier_prepaid_accounts')[0].settling_at = new Date().toISOString()
    await expect(settleCompanyPrepaid('F')).resolves.toMatchObject({ settled: 0 })
  })

  it('zajęcie po przerwanym przebiegu (starsze niż 5 min) nie blokuje, a po rozliczeniu konto jest zwolnione', async () => {
    db.rows('supplier_prepaid_accounts')[0].settling_at = new Date(Date.now() - 10 * 60_000).toISOString()
    await settlePrepaidAccount(account)
    expect(db.rows('supplier_prepaid_accounts')[0].settling_at).toBeNull()
  })

  it('dwa przebiegi naraz → tylko jeden rusza', async () => {
    const r = await Promise.allSettled([settlePrepaidAccount(account), settlePrepaidAccount(account)])
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    expect(r.filter(x => x.status === 'rejected')).toHaveLength(1)
  })
})
