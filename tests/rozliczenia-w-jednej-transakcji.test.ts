/**
 * Domknięcie audytu przed MiSK 1.0: przerwanie w połowie i dwa zapisy naraz. Aplikacja woła funkcje z migracji 540,
 * a bez nich (kod wszedł przed migracją) działa krok po kroku. Same funkcje: tests/db/rozliczenia-w-jednej-transakcji.
 */
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'
import { withBankRpc } from './helpers/bank-rpc'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/gl/db', () => ({ glClient: () => db }))
vi.mock('@/lib/gl/periods-server', () => ({ periodClosedError: async () => null }))

import { applyPurchaseMatch } from '@/lib/bank/purchase'
import { TxTakenError, unmarkTopUp } from '@/lib/bank/prepaid'
import type { BankTx } from '@/lib/bank/matching'
import { linkPayment, unlinkPayment } from '@/lib/tax/payments'
import { saveDocumentTx } from '@/lib/documents/payment'
import { deleteFinancing, pinTxs } from '@/lib/financing/store'
import { bookPayrollList } from '@/lib/gl/payroll-booking'
import { saveResource, saveService, saveSettings } from '@/lib/bookings/server'

beforeEach(() => {
  db = withBankRpc(new ChaosDb())
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

/** Zapisane bezpośrednio do tabel, z pominięciem funkcji bazy. */
const writes = () => db.log.filter(o => ['insert', 'update', 'delete', 'upsert'].includes(o.op)).map(o => o.table)
const bankTx = (over: Record<string, unknown> = {}) => {
  const row = {
    id: 'T',
    company_id: 'F',
    booking_date: '2026-12-10',
    amount: -100,
    currency: 'PLN',
    status: 'new',
    matched_amount: 0,
    prepaid_account_id: null,
    financing_id: null,
    ...over,
  }
  db.rows('bank_transactions').push(row)
  return { ...row } as unknown as BankTx & { prepaid_account_id: string | null }
}
const op = () => db.rows('bank_transactions')[0]

describe('zgodność z migracją 540', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../scripts/285-synchronizatsiia-pl-skhema.sql'), 'utf8')
  const declared = new Map(
    [...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(misk_\w+)\(([^)]*)\)/g)].map(m => [
      m[1],
      [...m[2].matchAll(/\bp_\w+/g)].map(x => x[0]).sort(),
    ]),
  )
  const files = (dir: string): string[] =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap(e =>
        e.isDirectory() ? files(path.join(dir, e.name)) : /\.ts$/.test(e.name) ? [path.join(dir, e.name)] : [],
      )
  /** Obiekt argumentów od `{` do pasującego `}`. */
  const argsAt = (code: string, from: number) => {
    let i = from
    for (let depth = 0; i < code.length; i++) {
      if (code[i] === '{') depth++
      if (code[i] === '}' && !--depth) break
    }
    return [...new Set([...code.slice(from, i).matchAll(/\bp_\w+(?=:)/g)].map(x => x[0]))].sort()
  }
  const used = ['lib', 'app/api']
    .flatMap(d => files(path.join(__dirname, '..', d)))
    .map(f => fs.readFileSync(f, 'utf8'))
    .flatMap(code =>
      [...code.matchAll(/txRpc<[^(]*\(\s*'(misk_\w+)',\s*/g)].map(m => ({
        name: m[1],
        args: argsAt(code, m.index + m[0].length),
      })),
    )

  it('każda funkcja jest wołana z dokładnie tymi parametrami, które ma w bazie', () => {
    expect([...new Set(used.map(u => u.name))].sort()).toEqual(expect.arrayContaining([]))
    for (const u of used) expect(declared.has(u.name), u.name).toBe(true)
    for (const u of used) expect(u).toEqual({ name: u.name, args: declared.get(u.name) })
  })
})

describe('„To nie przedpłata”', () => {
  const invoice = () => {
    db.rows('ksef_imported_invoices').push({
      id: 'I',
      company_id: 'F',
      gross_amount: 100,
      paid_amount: null,
      payment_status: 'unpaid',
    })
    return db.rows('ksef_imported_invoices')[0]
  }

  it('operacja rozliczona w międzyczasie z fakturą zostaje przy niej', async () => {
    const inv = invoice()
    const stale = { ...bankTx(), status: 'matched' as const, prepaid_account_id: 'A' } // tak widziało ją pierwsze okno
    await applyPurchaseMatch({ ...stale, status: 'new' }, [{ id: 'I', amount: 100 }], 'U')
    await expect(unmarkTopUp(stale)).rejects.toBeInstanceOf(TxTakenError)
    expect(op()).toMatchObject({ status: 'matched', matched_amount: 100 })
    expect(inv).toMatchObject({ paid_amount: 100, payment_status: 'paid' })
  })

  it('zasilenie bez faktur wraca do nierozliczonych', async () => {
    await unmarkTopUp(bankTx({ status: 'matched' as const, prepaid_account_id: 'A' }))
    expect(op()).toMatchObject({ status: 'new', matched_amount: 0, prepaid_account_id: null })
  })

  it('błąd cofnięcia faktur: operacja nadal jest zasileniem', async () => {
    const tx = bankTx({ status: 'matched' as const, prepaid_account_id: 'A' })
    db.failWhen(o => o.table === 'misk_bank_unmatch')
    await expect(unmarkTopUp(tx)).rejects.toThrow()
    expect(op()).toMatchObject({ status: 'matched' as const, prepaid_account_id: 'A' })
  })
})

describe('jedna funkcja bazy zamiast kilku zapisów', () => {
  it('przelew → podatek i odpięcie nie zapisują nic osobno', async () => {
    bankTx()
    db.rows('tax_obligations').push({ id: 'O', company_id: 'F', month: '2026-11', tax_type: 'VAT', amount: 100 })
    const link = vi.fn(() => true)
    db.defineRpc('misk_tax_link', link)
      .defineRpc('misk_tax_unlink', () => 'O')
      .defineRpc('misk_tax_recalc', () => null)
    expect(await linkPayment('F', 'T', 'O', 'U')).toEqual({ ok: true })
    expect(link).toHaveBeenCalledWith(
      expect.objectContaining({ p_tx: 'T', p_obligation: 'O', p_expected: 0, p_amount: 100, p_from: null }),
      expect.anything(),
    )
    db.rows('tax_obligation_payments').push({ id: 'P', company_id: 'F', obligation_id: 'O', bank_transaction_id: 'T' })
    expect(await unlinkPayment('F', 'T')).toEqual({ ok: true })
    expect(writes()).toEqual([])
  })

  it('przelew rozliczony w międzyczasie → komunikat, bez zapisu', async () => {
    bankTx()
    db.rows('tax_obligations').push({ id: 'O', company_id: 'F' })
    db.defineRpc('misk_tax_link', () => false)
    expect(await linkPayment('F', 'T', 'O', 'U')).toEqual({ error: expect.stringMatching(/właśnie rozliczony/) })
  })

  it('dokument, przypięcie i usunięcie pożyczki', async () => {
    bankTx()
    db.defineRpc('misk_save_document_tx', () => ({ id: 'D' }))
      .defineRpc('misk_financing_pin', a => (a.p_txs as string[]).length)
      .defineRpc('misk_financing_delete', () => 1)
    expect((await saveDocumentTx('D', 'F', { bank_transaction_id: 'T' }, [null, 'T'])).data).toEqual({ id: 'D' })
    expect(await pinTxs(db as never, 'F', 'K', ['T'])).toBe(1)
    await deleteFinancing(db as never, 'F', 'K')
    expect(writes()).toEqual([])
  })
})

describe('bez migracji 540', () => {
  it('przypisanie i odpięcie podatku działa jak dotąd', async () => {
    bankTx()
    db.rows('tax_obligations').push({
      id: 'O',
      company_id: 'F',
      month: '2026-11',
      tax_type: 'VAT',
      amount: 100,
      due_date: '2099-12-28',
    })
    expect(await linkPayment('F', 'T', 'O', 'U')).toEqual({ ok: true })
    expect(op()).toMatchObject({ status: 'matched', matched_amount: 100 })
    expect(db.rows('tax_obligations')[0]).toMatchObject({ status: 'paid', paid_amount: 100 })
    expect(await unlinkPayment('F', 'T')).toEqual({ ok: true })
    expect(op()).toMatchObject({ status: 'new', matched_amount: 0 })
  })

  it('dokument i pożyczka działają jak dotąd', async () => {
    bankTx()
    db.rows('documents').push({ id: 'D', company_id: 'F', amount: 40, bank_transaction_id: null })
    await saveDocumentTx('D', 'F', { bank_transaction_id: 'T' }, [null, 'T'])
    expect(op()).toMatchObject({ status: 'matched', matched_amount: 40 })
    Object.assign(op(), { status: 'new', matched_amount: 0 })
    db.rows('company_financing').push({ id: 'K', company_id: 'F', deleted_at: null })
    expect(await pinTxs(db as never, 'F', 'K', ['T'])).toBe(1)
    await deleteFinancing(db as never, 'F', 'K')
    expect(op()).toMatchObject({ status: 'new', financing_id: null })
    expect(db.rows('company_financing')[0].deleted_at).toBeTruthy()
  })
})

describe('dowód listy płac w buforze', () => {
  const list = (gross: number) => ({
    id: 'L',
    name: 'LP 11/2026',
    period_end: '2026-11-30',
    totals: { gross, net: gross, zusEmployer: 0, zusEmployee: 0, health: 0, pit: 0, ppk: 0, ppkEmployer: 0 } as never,
  })
  const entries = () => db.rows('gl_entries')

  it('błąd zapisu nowego dowodu nie zostawia dziury: stary dowód zostaje', async () => {
    await bookPayrollList('F', list(5000), 'U')
    const old = entries()[0].id
    db.failWhen(o => o.table === 'gl_lines' && o.op === 'insert')
    expect(await bookPayrollList('F', list(6000), 'U')).toHaveProperty('error')
    expect(entries()).toMatchObject([{ id: old, source_key: 'pay:L' }])
    expect(db.rows('gl_lines').some(l => l.entry_id === old)).toBe(true)
  })

  it('dowód zaksięgowany w tej samej chwili zostaje jedynym', async () => {
    await bookPayrollList('F', list(5000), 'U')
    db.before(o => {
      if (o.table === 'gl_entries' && o.op === 'delete' && entries()[0]) entries()[0].status = 'posted'
    })
    expect(await bookPayrollList('F', list(6000), 'U')).toHaveProperty('error')
    expect(entries()).toMatchObject([{ source_key: 'pay:L', status: 'posted' }])
  })

  it('z migracją 540 podmiana to jedno wywołanie, bez osobnego kasowania', async () => {
    await bookPayrollList('F', list(5000), 'U')
    const old = entries()[0].id
    const before = writes().length
    const replace = vi.fn(() => 'NOWY')
    db.defineRpc('misk_gl_replace_entry', replace)
    expect(await bookPayrollList('F', list(6000), 'U')).toMatchObject({ entryId: 'NOWY', change: 'replaced' })
    expect(replace).toHaveBeenCalledWith(
      expect.objectContaining({
        p_replace: old,
        p_entries: [
          {
            entry: expect.objectContaining({ source_key: 'pay:L', year: 2026 }),
            lines: expect.arrayContaining([expect.objectContaining({ side: 'Wn', amount: 6000 })]),
          },
        ],
      }),
      expect.anything(),
    )
    expect(writes()).toHaveLength(before)
  })
})

describe('Wizyty: identyfikatory z żądania należą do firmy', () => {
  const MINE = '00000000-0000-4000-8000-0000000000b1'
  const FOREIGN = '00000000-0000-4000-8000-0000000000b2'
  beforeEach(() => {
    db.rows('booking_resources').push({ id: MINE, company_id: 'F' }, { id: FOREIGN, company_id: 'G' })
    db.rows('employees').push({ id: 'E1', company_id: 'F' }, { id: 'E2', company_id: 'G' })
  })

  it('usługa zapisuje tylko stanowiska tej firmy', async () => {
    await saveService('F', { name: 'Strzyżenie', resource_ids: [MINE, FOREIGN] })
    expect(db.rows('booking_services')[0].resource_ids).toEqual([MINE])
  })
  it('błąd odczytu stanowisk nie czyści usługi', async () => {
    db.failWhen(o => o.table === 'booking_resources')
    expect(await saveService('F', { name: 'Strzyżenie', resource_ids: [MINE] })).toHaveProperty('error')
    expect(db.rows('booking_services')).toHaveLength(0)
  })
  it('stanowisko Przechowalni opon', async () => {
    expect(await saveSettings('F', { tire_resource_id: FOREIGN })).toMatchObject({ tire_resource_id: null })
    expect(await saveSettings('F', { tire_resource_id: MINE })).toMatchObject({ tire_resource_id: MINE })
  })
  it('pracownik przypięty do stanowiska', async () => {
    await saveResource('F', { name: 'Fotel', employee_id: 'E2' })
    await saveResource('F', { name: 'Fotel 2', employee_id: 'E1' })
    const saved = db.rows('booking_resources').filter(r => r.name)
    expect(saved.map(r => r.employee_id)).toEqual([null, 'E1'])
  })
})
