import { describe, it, expect } from 'vitest'
import { deadlinesFor, deadlinesIcs, nextWorkingDay, type DeadlineProfile } from '@/lib/tax/deadlines'
import { badDebts, splitVatId, vatUe, vat27 } from '@/lib/vat/informacje'
import type { VatRegister, VatRow } from '@/lib/jpk/vat-register'

describe('dni robocze (UA)', () => {
  it('weekend przechodzi na poniedziałek, święta w stanie wojennym nie są wolne', () => {
    expect(nextWorkingDay('2026-06-20')).toBe('2026-06-22') // sobota
    expect(nextWorkingDay('2026-12-25')).toBe('2026-12-25') // piątek, Різдво
    expect(nextWorkingDay('2026-11-20')).toBe('2026-11-20')
  })
})

describe('kalendarz terminów (UA)', () => {
  const fop: DeadlineProfile = { id: 'a', name: 'ФОП', legal_form: 'jdg', tax_form: 'ryczalt', ryczalt_rate: 5, vat_payer: false, hasEmployees: false, citQuarterly: false }
  const tov: DeadlineProfile = { id: 'b', name: 'ТОВ', legal_form: 'spolka_zoo', tax_form: 'cit_19', vat_payer: true, hasEmployees: true, citQuarterly: false }
  const has = (d: ReturnType<typeof deadlinesFor>, label: string, date: string) => d.some(x => x.label === label && x.date === date)
  it('ПДВ: deklaracja do 20., zapłata do 30. (za kwiecień przechodzi z soboty na 1.06), rejestracja ПН do 5. i 18.', () => {
    const d = deadlinesFor(tov, '2026-06-01', '2026-06-30').filter(x => x.kind === 'vat')
    expect(d.map(x => x.date)).toEqual(['2026-06-01', '2026-06-05', '2026-06-18', '2026-06-22', '2026-06-30'])
  })
  it('ФОП 3 група: deklaracja 40 dni, zapłata 50 dni po kwartale, ЄСВ do 20., bez podatku na прибуток', () => {
    const d = deadlinesFor(fop, '2026-04-01', '2026-06-30')
    expect(d.map(x => [x.code, x.date])).toEqual([['ЄСВ', '2026-04-20'], ['ЄП', '2026-05-11'], ['ЄП', '2026-05-20']])
  })
  it('ФОП bez znanej grupy: oba warianty z dopiskiem', () => {
    const l = deadlinesFor({ ...fop, ryczalt_rate: null }, '2026-05-01', '2026-05-31').map(x => x.label)
    expect(l.some(x => x.includes('якщо 1–2 група'))).toBe(true)
    expect(l.some(x => x.includes('якщо 3 група'))).toBe(true)
  })
  it('ТОВ: податок на прибуток za rok, розрахунок za pracowników co miesiąc, ФОП co kwartał', () => {
    const d = deadlinesFor(tov, '2026-01-01', '2026-03-31')
    expect(has(d, 'Річна декларація з податку на прибуток і фінансова звітність', '2026-03-02')).toBe(true)
    expect(has(d, 'Сплата податку на прибуток за рік', '2026-03-11')).toBe(true)
    expect(d.filter(x => x.code === 'Розрахунок')).toHaveLength(3)
    expect(deadlinesFor({ ...fop, hasEmployees: true }, '2026-04-01', '2026-06-30').filter(x => x.code === 'Розрахунок').map(x => x.date)).toEqual(['2026-05-11'])
  })
  it('nie ma polskich terminów', () => {
    const codes = [fop, tov].flatMap(p => deadlinesFor(p, '2026-01-01', '2026-12-31')).map(x => `${x.code} ${x.label}`).join('|')
    expect(codes).not.toMatch(/PIT|CIT|JPK|ZUS|PPK|VAT/)
  })
  it('eksport ICS', () => {
    const ics = deadlinesIcs(deadlinesFor(tov, '2026-03-01', '2026-03-31'))
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('ТОВ')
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
