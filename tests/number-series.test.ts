import { describe, it, expect } from 'vitest'
import { detectAllSeries, detectNumbering, patternOfNumber } from '@/lib/invoicing/ksef-numbering'
import { counterKey, looksLikeCorrectionPattern, seriesKeyOf } from '@/lib/invoicing/number-series'

// Historia jak w Dopieszczanie Wnętrz: FMPP (główna), …/MM/RRRR (bez MPP), OBE (odwrotne obciążenie), FKK (korekty)
const rows = [
  ...Array.from({ length: 12 }, (_, i) => ({ invoice_number: `FMPP/${85 + i}/10/2026`, issue_date: '2026-10-30' })),
  { invoice_number: 'FMPP/75/09/2026', issue_date: '2026-09-08' },
  { invoice_number: '02/07/2026', issue_date: '2026-07-31' },
  { invoice_number: '03/08/2026', issue_date: '2026-08-11' },
  { invoice_number: 'OBE/02/04/2026', issue_date: '2026-04-30' },
  { invoice_number: 'OBE/03/07/2026', issue_date: '2026-07-31' },
  { invoice_number: 'OBE/04/09/2026', issue_date: '2026-09-17' },
  { invoice_number: 'OBE/05/10/2026', issue_date: '2026-10-14' },
  { invoice_number: 'FKK/01/09/2026', issue_date: '2026-09-09' },
  { invoice_number: 'FKK/02/09/2026', issue_date: '2026-09-09' },
]

describe('serie numeracji z historii KSeF', () => {
  it('wykrywa wszystkie serie, główna pierwsza', () => {
    const all = detectAllSeries(rows)
    expect(all.map(s => s.pattern)).toEqual(['FMPP/{NR}/{MM}/{RRRR}', 'OBE/{NR2}/{MM}/{RRRR}', 'FKK/{NR2}/{MM}/{RRRR}', '{NR2}/{MM}/{RRRR}'])
    expect(all[0]).toMatchObject({ reset: 'yearly', last_full_number: 'FMPP/96/10/2026' })
    expect(all[1]).toMatchObject({ reset: 'yearly', last_full_number: 'OBE/05/10/2026', last_number: 5 })
    expect(detectNumbering(rows)?.pattern).toBe('FMPP/{NR}/{MM}/{RRRR}')
  })
  it('rozpoznaje serię numeru', () => {
    expect(patternOfNumber('OBE/05/10/2026', '2026-10-14')).toBe('OBE/{NR2}/{MM}/{RRRR}')
    expect(seriesKeyOf('OBE/{NR2}/{MM}/{RRRR}')).toBe(seriesKeyOf('OBE/{NR}/{MM}/{RRRR}'))
  })
  it('każda seria ma własny licznik, główna zostaje przy „VAT”', () => {
    expect(counterKey('FMPP/{NR}/{MM}/{RRRR}', 'FMPP/{NR}/{MM}/{RRRR}')).toBe('VAT')
    expect(counterKey('OBE/{NR2}/{MM}/{RRRR}', 'FMPP/{NR}/{MM}/{RRRR}')).toBe('VAT:OBE/{NR}/{MM}/{RRRR}')
  })
  it('seria korekt nie jest do wyboru dla zwykłych faktur', () => {
    expect(looksLikeCorrectionPattern('FKK/{NR2}/{MM}/{RRRR}')).toBe(true)
    expect(looksLikeCorrectionPattern('KOR/{NR}/{MM}/{RRRR}')).toBe(true)
    expect(looksLikeCorrectionPattern('FMPP/{NR}/{MM}/{RRRR}')).toBe(false)
    expect(looksLikeCorrectionPattern('{NR2}/{MM}/{RRRR}')).toBe(false)
  })
})
