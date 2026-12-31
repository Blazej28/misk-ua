import { describe, expect, it } from 'vitest'
import {
  COUNTERS,
  COUNTER_KEYS,
  countsByCompany,
  documentsTotal,
  emptyCounts,
  feePerDocument,
  sanitizeHidden,
  sumCounts,
} from '@/lib/office/counters-core'

describe('liczniki dokumentów biura', () => {
  it('każdy klucz ma opis', () => {
    expect(COUNTERS.map(c => c.key)).toEqual([...COUNTER_KEYS])
  })

  it('sanitizeHidden zostawia znane klucze bez powtórzeń', () => {
    expect(sanitizeHidden(['bank', 'bank', 'xxx', 5, 'jpk'])).toEqual(['bank', 'jpk'])
    expect(sanitizeHidden('bank')).toEqual([])
    expect(sanitizeHidden(null)).toEqual([])
  })

  it('countsByCompany: zera dla firm bez dokumentów, pomija obce firmy i nieznane liczniki', () => {
    const out = countsByCompany(
      ['a', 'b'],
      [
        { company_id: 'a', counter: 'sales', n: '12' },
        { company_id: 'a', counter: 'purchases', n: 30 },
        { company_id: 'x', counter: 'sales', n: 5 },
        { company_id: 'b', counter: 'nieznany', n: 5 },
      ],
    )
    expect(out.a.sales).toBe(12)
    expect(out.a.purchases).toBe(30)
    expect(out.b).toEqual(emptyCounts())
    expect(out.x).toBeUndefined()
  })

  it('documentsTotal liczy faktury, inne dokumenty i raporty kasy, bez korekt i pracowników', () => {
    const c = {
      ...emptyCounts(),
      sales: 10,
      purchases: 20,
      corrections: 3,
      other_docs: 2,
      cash_reports: 1,
      employees: 5,
      bank: 40,
    }
    expect(documentsTotal(c)).toBe(33)
    expect(documentsTotal(c, ['purchases'])).toBe(13)
  })

  it('sumCounts i feePerDocument', () => {
    const t = sumCounts([
      { ...emptyCounts(), sales: 1 },
      { ...emptyCounts(), sales: 2, jpk: 1 },
    ])
    expect(t.sales).toBe(3)
    expect(t.jpk).toBe(1)
    expect(feePerDocument(300, 40)).toBe(7.5)
    expect(feePerDocument(null, 40)).toBeNull()
    expect(feePerDocument(300, 0)).toBeNull()
  })
})
