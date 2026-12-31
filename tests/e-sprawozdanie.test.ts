import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import {
  buildESprawozdanie,
  missingEsf,
  plTree,
  balanceTree,
  DEFAULT_INTRO,
  DEFAULT_INTRO_MIKRO,
  microBalanceTree,
  microPlTree,
  type EsfInput,
} from '@/lib/gl/e-sprawozdanie'
import { statements, type LedgerLine, type GlAccountRow } from '@/lib/gl/ledger'
import { DEFAULT_CHART } from '@/lib/gl/chart'
import { FIXTURES, xsdErrors } from './helpers/xsd'

const accounts: GlAccountRow[] = DEFAULT_CHART.map(a => ({
  number: a.number,
  name: a.name,
  type: a.type,
  bs_position: a.bs ?? null,
  bs_position_credit: a.bsCredit ?? null,
  pl_position: a.pl ?? null,
  settlement: !!a.settlement,
}))
let id = 0
const line = (
  account_number: string,
  side: 'Wn' | 'Ma',
  amount: number,
  journal = 'PK',
  date = '2026-03-01',
  nip: string | null = null,
): LedgerLine & { journal: string } => ({
  entry_id: String(++id),
  entry_no: id,
  journal,
  doc_number: 'D' + id,
  booking_date: date,
  description: 'x',
  status: 'posted',
  account_number,
  side,
  amount,
  counterparty_nip: nip,
  counterparty_name: null,
  settlement_doc: null,
  due_date: null,
})
const lines = [
  line('130', 'Wn', 5000, 'BO', '2026-01-01'),
  line('800', 'Ma', 5000, 'BO', '2026-01-01'),
  line('201', 'Wn', 1230, 'SPR', '2026-02-01', '7740001454'),
  line('700', 'Ma', 1000, 'SPR', '2026-02-01'),
  line('222', 'Ma', 230, 'SPR', '2026-02-01'),
  line('402', 'Wn', 400),
  line('130', 'Ma', 400),
  line('731', 'Wn', 100),
  line('330', 'Ma', 100),
]
export const esfSample: EsfInput = {
  subject: { name: 'Przykład sp. z o.o.', nip: '5260250274', krs: '0000123456', legalForm: 'spolka_zoo' },
  address: {
    tax_office_code: '1471',
    voivodeship: 'mazowieckie',
    county: 'Warszawa',
    commune: 'Warszawa',
    street: 'Prosta',
    house_no: '1',
    flat_no: null,
    city: 'Warszawa',
    postal_code: '00-001',
  },
  from: '2026-01-01',
  to: '2026-12-31',
  preparedAt: '2027-03-15',
  current: statements(lines, accounts, '2026-12-31'),
  previous: null,
  intro: { ...DEFAULT_INTRO, employment: 1.5 },
  notes: [],
}

describe('e-Sprawozdanie SFJMAZ(2)', () => {
  it('przenosi bilans i RZiS do układu jednostki małej', () => {
    const bs = balanceTree(esfSample.current, null)
    expect(bs.assets.a).toBe(bs.liabilities.a)
    expect(bs.assets.a).toBe(5730)
    const pl = plTree(esfSample.current, null)
    const get = (k: string) => pl.find(n => n.name === k)!
    expect(get('A').a).toBe(1000)
    expect(get('B').a).toBe(500)
    expect(get('B').children!.find(c => c.name === 'B_VI')!.children![0].a).toBe(100)
    expect(get('C').a).toBe(500)
    expect(get('J').a).toBe(500)
  })
  it('buduje dokument z nagłówkiem SFJMAZ (2)', () => {
    const r = buildESprawozdanie(esfSample)
    expect(xsdErrors(r.xml, join(FIXTURES, 'sprawozdanie', 'sfjmaz_2.xsd'))).toBeNull()
    expect(r.xml).toContain(
      '<jma:KodSprawozdania kodSystemowy="SFJMAZ (2)" wersjaSchemy="1-0E">SprFinJednostkaMalaWZlotych</jma:KodSprawozdania>',
    )
    expect(r.xml).toContain('<FormaPrawna>17</FormaPrawna>')
    expect(r.xml).toContain('<P_7>1.50</P_7>')
    expect(r.warnings.join(' ')).toContain('roku poprzedniego')
  })
  it('wskazuje braki', () => {
    expect(
      missingEsf({
        subject: { name: 'x', nip: '5260250274', legalForm: 'jdg' },
        address: { ...esfSample.address, county: '' },
      }),
    ).toEqual(['powiat'])
  })
})

describe('e-Sprawozdanie SFJMIZ(2) – jednostka mikro', () => {
  it('przenosi bilans i RZiS do układu z załącznika nr 4', () => {
    const bs = microBalanceTree(esfSample.current, null)
    expect(bs.assets.a).toBe(5730)
    expect(bs.liabilities.a).toBe(5730)
    const pl = microPlTree(esfSample.current, null)
    const get = (k: string) => pl.find(n => n.name === k)!
    expect(get('A').a).toBe(1000)
    expect(get('B').a).toBe(500)
    expect(get('F').a).toBe(500)
  })
  it('buduje dokument jednostki mikro z informacjami uzupełniającymi', () => {
    const r = buildESprawozdanie({ ...esfSample, unit: 'mikro', intro: { ...DEFAULT_INTRO_MIKRO } })
    expect(xsdErrors(r.xml, join(FIXTURES, 'sprawozdanie', 'sfjmiz_2.xsd'))).toBeNull()
    expect(r.xml).toContain('xmlns="http://crd.gov.pl/wzor/2025/08/12/13821/"')
    expect(r.xml).toContain(
      '<jmi:KodSprawozdania kodSystemowy="SFJMIZ (2)" wersjaSchemy="1-0E">SprFinJednostkaMikroWZlotych</jmi:KodSprawozdania>',
    )
    expect(r.xml).toContain('<InformacjeOgolneJednostkaMikro>')
    expect(r.xml).toContain('<InformacjeUzupelniajaceDoBilansuJednostkaMikro>')
    expect(r.xml).not.toContain('JednostkaMala')
  })
})
