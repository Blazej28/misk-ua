/**
 * �� cron /api/cron/te-same-osoby przy wielu firmach i dużej firmie.
 *
 * dopasowanie osób z Kadr do sprzedawców faktur i odbiorców przelewów normalizowało tę samą nazwę
 *   przy każdym porównaniu (faktury × osoby). Pomiar prawdziwym kodem na danych syntetycznych: firma ze 100 osobami
 *   i 10 tys. faktur 16 s, z 300 osobami i 40 tys. faktur ponad 97 s; cały cron dla 100 firm 180 s (limit 120 s).
 * lista firm do sprawdzenia z wierszy osób z `.limit(20000)` – Supabase oddaje najwyżej 1000, więc
 *   firmy spoza pierwszego tysiąca osób nigdy nie były sprawdzane.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { detectInvoiceOverlaps, nameMatches, type HrPerson } from '@/lib/hr/person-overlap/core'

type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
const MAX_ROWS = 1000

// Atrapa bazy: max-rows 1000 jak Supabase, bez .order() kolejność wstawienia
function query(table: string) {
  const f: ((r: Row) => boolean)[] = []
  let ord: string | null = null
  let lim = MAX_ROWS
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (f.push(r => r[c] === v), q),
    gt: (c: string, v: string) => (f.push(r => String(r[c]) > v), q),
    in: (c: string, vs: unknown[]) => (f.push(r => vs.includes(r[c])), q),
    order: (c: string) => ((ord = c), q),
    limit: (n: number) => ((lim = n), q),
    upsert: () => Promise.resolve({ data: null, error: null }),
    then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
      let rows = (tables[table] ?? []).filter(r => f.every(fn => fn(r)))
      if (ord) rows = [...rows].sort((a, b) => (String(a[ord!]) < String(b[ord!]) ? -1 : 1))
      return Promise.resolve({ data: rows.slice(0, Math.min(lim, MAX_ROWS)), error: null }).then(ok, ko)
    },
  }
  return q
}
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: query }) }))

afterEach(() => {
  for (const k of Object.keys(tables)) delete tables[k]
  vi.restoreAllMocks()
})

const person = (i: number, first: string, last: string, extra: Partial<HrPerson> = {}): HrPerson =>
  ({
    kind: 'employee',
    id: `e${i}`,
    first_name: first,
    last_name: last,
    pesel: null,
    nip: null,
    bank_account: null,
    contract_type: 'employment_contract',
    ...extra,
  }) as HrPerson

describe('te-same-osoby przy dużej skali', () => {
  it('cron sprawdza wszystkie firmy z osobami, nie tylko pierwsze 1000 wierszy', async () => {
    tables.employees = []
    for (let c = 0; c < 1200; c++)
      for (let k = 0; k < 3; k++)
        tables.employees.push({ company_id: `co-${String(c).padStart(4, '0')}`, id: `${c}-${k}` })
    tables.attendance_workers = [{ company_id: 'co-budowa', id: 'w1' }]
    const { runPersonOverlapScan } = await import('@/lib/hr/person-overlap/server')
    // Termin już minął: tylko lista firm, bez sprawdzania (to inny test)
    const out = await runPersonOverlapScan(Date.now() - 1)
    expect(out).toMatchObject({ companies: 1201, scanned: 0 })
  })

  it('dopasowanie: każda nazwa normalizowana raz, wynik jak wcześniej', () => {
    const people: HrPerson[] = []
    for (let i = 0; i < 40; i++) people.push(person(i, `Imię${i}`, `Nazwisko${i}`))
    people.push(person(100, 'Olena', 'Kovalenko'))
    people.push(person(101, 'Jan', 'Kowalski-Nowak', { nip: '5260250274' }))
    const invoices = []
    for (let i = 0; i < 2000; i++)
      invoices.push({
        id: `f${i}`,
        seller_nip: `11100${String(i).padStart(5, '0')}`,
        seller_name: `Hurtownia ${i} sp. z o.o.`,
        gross_amount: 100,
        issue_date: '2026-11-02',
      })
    invoices.push({
      id: 'f-olena',
      seller_nip: '',
      seller_name: 'KOWALENKO OŁENA USŁUGI',
      gross_amount: 300,
      issue_date: '2026-11-05',
    })
    invoices.push({
      id: 'f-jan',
      seller_nip: 'PL5260250274',
      seller_name: 'JK Serwis',
      gross_amount: 200,
      issue_date: '2026-11-06',
    })
    const outgoing = []
    for (let i = 0; i < 1000; i++)
      outgoing.push({
        id: `t${i}`,
        counterparty_name: `Odbiorca ${i % 300}`,
        counterparty_account: `PL61109010140000071219${String(i).padStart(6, '0')}`,
        title: 'Zapłata',
      })

    // Niezależnie: oczekiwane pary z danych (imię i nazwisko w nazwie sprzedawcy, NIP osoby = NIP sprzedawcy)
    expect(nameMatches('KOWALENKO OŁENA USŁUGI', 'Olena', 'Kovalenko')).toBe(true)
    const spy = vi.spyOn(String.prototype, 'normalize')
    const pairs = detectInvoiceOverlaps({ people, invoices, outgoing })
    const calls = spy.mock.calls.length
    spy.mockRestore()

    expect(pairs.map(p => [p.person.id, p.invoiceIds, [...p.kinds].sort()])).toEqual(
      expect.arrayContaining([
        ['e100', ['f-olena'], ['name']],
        ['e101', ['f-jan'], ['nip']],
      ]),
    )
    expect(pairs).toHaveLength(2)
    // Przed poprawką: każda para faktura × osoba i przelew × osoba normalizowała nazwy od nowa (ok. 970 tys. wywołań)
    expect(calls).toBeLessThan(20_000)
  })
})
