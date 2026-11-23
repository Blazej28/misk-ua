import { describe, it, expect } from 'vitest'
import { deadlinesFor, deadlinesIcs, holidays, nextWorkingDay, type DeadlineProfile } from '@/lib/tax/deadlines'
import { badDebts, splitVatId, vatUe, vat27 } from '@/lib/vat/informacje'
import type { VatRegister, VatRow } from '@/lib/jpk/vat-register'

describe('dni robocze', () => {
  it('święta ruchome i Wigilia od 2025', () => {
    const h = holidays(2026)
    expect(h.has('2026-04-05')).toBe(true) // Wielkanoc
    expect(h.has('2026-04-06')).toBe(true)
    expect(h.has('2026-06-04')).toBe(true) // Boże Ciało
    expect(h.has('2026-12-24')).toBe(true)
  })
  it('przesuwa termin z weekendu i święta', () => {
    expect(nextWorkingDay('2026-04-25')).toBe('2026-04-27') // sobota
    expect(nextWorkingDay('2026-12-24')).toBe('2026-12-28')
    expect(nextWorkingDay('2026-11-20')).toBe('2026-11-20')
  })
})

describe('kalendarz terminów', () => {
  const jdg: DeadlineProfile = { id: 'a', name: 'JDG', legal_form: 'jdg', tax_form: 'liniowy', vat_payer: true, jpk_period: 'K', accounting_records: 'kpir', hasEmployees: false, pitQuarterly: true, citQuarterly: false }
  const zoo: DeadlineProfile = { id: 'b', name: 'Spółka', legal_form: 'spolka_zoo', tax_form: 'cit_9', vat_payer: true, jpk_period: 'M', accounting_records: 'pelna_ksiegowosc', hasEmployees: true, pitQuarterly: false, citQuarterly: false }
  it('JDG kwartalnie: zaliczka PIT tylko po kwartale, PIT-36L i JPK_PKPIR do 30 kwietnia', () => {
    const d = deadlinesFor(jdg, '2026-01-01', '2026-12-31')
    expect(d.filter(x => x.code === 'PIT').map(x => x.period)).toEqual(['4 kw. 2025', '1 kw. 2026', '2 kw. 2026', '3 kw. 2026'])
    expect(d.find(x => x.code === 'PIT-36L')!.date).toBe('2026-04-30')
    expect(d.some(x => x.code === 'JPK_PKPIR')).toBe(true)
    expect(d.filter(x => x.code === 'JPK_V7K')).toHaveLength(12)
  })
  it('spółka: CIT co miesiąc, CIT-8, PIT-4R, sprawozdanie', () => {
    const d = deadlinesFor(zoo, '2026-01-01', '2026-07-31')
    expect(d.filter(x => x.code === 'CIT').length).toBe(7)
    expect(d.find(x => x.code === 'CIT-8')!.date).toBe('2026-03-31')
    expect(d.find(x => x.code === 'PIT-4R')!.date).toBe('2026-02-02') // 31.01.2026 to sobota
    expect(d.find(x => x.code === 'SF-KRS')!.date).toBe('2026-07-15')
    expect(d.some(x => x.code === 'PIT')).toBe(false)
  })
  it('eksport ICS', () => {
    const ics = deadlinesIcs(deadlinesFor(zoo, '2026-03-01', '2026-03-31'))
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('SUMMARY:CIT-8: Spółka')
  })
})

const row = (k: Record<string, number>, id: string, country: string | null, warnings: string[] = []): VatRow => ({ lp: 1, source: 'app', id, doc_number: `FV/${id}`, issue_date: '2026-03-01', other_date: null, ksef_number: null, mark: 'BFK', country, counterparty_id: id, counterparty_name: `K ${id}`, doc_type: null, gtu: [], k, warnings })
const reg = (sales: VatRow[]): VatRegister => ({ year: 2026, month: 3, sales, purchases: [], salesTotals: {}, purchaseTotals: {}, taxDue: 0, taxDeductible: 0, warnings: [] })

describe('VAT-UE i VAT-27', () => {
  it('sumuje WDT i usługi per numer VAT, w pełnych złotych', () => {
    const r = vatUe([reg([row({ K_21: 1000.4 }, 'DE123456789', 'DE'), row({ K_21: 500.3 }, 'DE123456789', 'DE'), row({ K_11: 300, K_12: 300 }, 'CZ12345678', 'CZ'), row({ K_19: 100, K_20: 23 }, '5260001246', null)])])
    expect(r.rows).toEqual([
      { part: 'C', country: 'DE', vatId: '123456789', name: 'K DE123456789', amount: 1501 },
      { part: 'E', country: 'CZ', vatId: '12345678', name: 'K CZ12345678', amount: 300 },
    ])
    expect(splitVatId('GR 123', null)).toEqual({ country: 'EL', number: '123' })
  })
  it('VAT-27 z wierszy z odwrotnym obciążeniem', () => {
    const r = vat27([reg([row({ K_11: 2000 }, '5260001246', null, ['Odwrotne obciążenie: wykazano jako poza krajem (K_11) — sprawdź z księgową']), row({ K_11: 999 }, 'X', 'US')])])
    expect(r).toEqual([{ nip: '5260001246', name: 'K 5260001246', goods: 2000, services: 0 }])
  })
})

describe('ulga na złe długi', () => {
  const inv = { id: '1', number: 'FV/1', issue_date: '2026-01-10', due_date: '2026-01-24', buyer_nip: '1', buyer_name: 'A', net: 1000, vat: 230, gross: 1230, paid: 0 }
  it('wykazuje w miesiącu, w którym minęło 90 dni, proporcjonalnie do niezapłaconej części', () => {
    expect(badDebts([inv], '2026-04')).toHaveLength(1) // 24.01 + 90 dni = 24.04
    expect(badDebts([inv], '2026-03')).toHaveLength(0)
    expect(badDebts([inv], '2026-05')).toHaveLength(0)
    expect(badDebts([inv], '2026-05', { includeEarlier: true })).toHaveLength(1)
    const part = badDebts([{ ...inv, paid: 615 }], '2026-04')[0]
    expect(part.vatCorr).toBe(115)
    expect(badDebts([{ ...inv, paid: 1230 }], '2026-04')).toHaveLength(0)
  })
})
