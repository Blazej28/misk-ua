import { describe, expect, it } from 'vitest'
import { accountTail, checkSupplierAccount, loadPaidAccounts, normAccount } from '@/lib/bank/account-change'

const A = 'PL61 1090 1014 0000 0712 1981 2874'
const B = '27114020040000300201355387'

describe('checkSupplierAccount – ochrona przed podmianą rachunku', () => {
  it('ten sam rachunek w innym zapisie (spacje, PL) to znany rachunek', () => {
    expect(normAccount(A)).toBe('61109010140000071219812874')
    expect(checkSupplierAccount('61109010140000071219812874', [A]).status).toBe('known')
  })
  it('inny rachunek u dostawcy, któremu już płaciliśmy → nowy, z poprzednimi rachunkami', () => {
    const c = checkSupplierAccount(B, [A, A])
    expect(c.status).toBe('new')
    expect(c.previous).toEqual(['61109010140000071219812874'])
  })
  it('dostawca bez historii płatności albo brak rachunku → bez ostrzeżenia', () => {
    expect(checkSupplierAccount(B, []).status).toBe('no_history')
    expect(checkSupplierAccount('', [A]).status).toBe('no_history')
    expect(checkSupplierAccount(B, ['123']).status).toBe('no_history')
  })
  it('zapis do ostrzeżenia pokazuje tylko końcówkę rachunku', () => {
    expect(accountTail(B)).toBe('…0135 5387')
    expect(accountTail(A)).toBe('…1981 2874')
  })
})

type Row = Record<string, unknown>
/** Minimalny klient PostgREST: eq / in / not is null / order / range na tablicach w pamięci. */
function fakeSb(tables: Record<string, Row[]>, opts: { failOn?: string } = {}) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])]
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => ((rows = rows.filter(r => r[c] === v)), q),
        in: (c: string, v: unknown[]) => ((rows = rows.filter(r => v.includes(r[c]))), q),
        not: (c: string, _op: string, _v: null) => ((rows = rows.filter(r => r[c] != null)), q),
        order: () => q,
        range: (f: number, t: number) =>
          Promise.resolve(
            opts.failOn === table
              ? { data: null, error: { message: 'boom' } }
              : { data: rows.slice(f, t + 1), error: null },
          ),
      }
      return q
    },
  } as never
}

const tables = {
  ksef_imported_invoices: [
    { id: 'k1', company_id: 'c1', seller_nip: '111' },
    { id: 'k2', company_id: 'c1', seller_nip: '111' },
    { id: 'k3', company_id: 'c1', seller_nip: '222' },
    { id: 'kx', company_id: 'c2', seller_nip: '111' },
  ],
  purchase_invoice_payments: [
    { id: 'p1', company_id: 'c1', ksef_invoice_id: 'k1', bank_transaction_id: 't1' },
    { id: 'p2', company_id: 'c1', ksef_invoice_id: 'k2', bank_transaction_id: 't2' },
    { id: 'p3', company_id: 'c1', ksef_invoice_id: 'k3', bank_transaction_id: null },
    { id: 'px', company_id: 'c2', ksef_invoice_id: 'kx', bank_transaction_id: 'tx' },
  ],
  bank_transactions: [
    { id: 't1', company_id: 'c1', counterparty_account: A },
    { id: 't2', company_id: 'c1', counterparty_account: '61109010140000071219812874' },
    { id: 'tx', company_id: 'c2', counterparty_account: B },
  ],
}

describe('loadPaidAccounts – historia rachunków z wyciągów', () => {
  it('zbiera rachunki z przelewów połączonych z fakturami dostawcy, tylko w tej firmie', async () => {
    const out = await loadPaidAccounts(fakeSb(tables), 'c1', ['111', '222'])
    expect(out).toEqual({ '111': ['61109010140000071219812874'] })
  })
  it('płatności ręczne (bez transakcji bankowej) nie tworzą historii', async () => {
    expect(await loadPaidAccounts(fakeSb(tables), 'c1', ['222'])).toEqual({})
  })
  it('błąd bazy = null, czyli „nie sprawdzono” (a nie „brak historii”)', async () => {
    expect(await loadPaidAccounts(fakeSb(tables, { failOn: 'bank_transactions' }), 'c1', ['111'])).toBeNull()
  })
})
