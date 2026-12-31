import { describe, expect, it } from 'vitest'
import { levelFor, limitChecks } from '@/lib/office/limits'

describe('річні ліміти (UA)', () => {
  it('ФОП 2 групи: лише ліміт доходу групи', () => {
    const c = limitChecks({ legal_form: 'jdg', tax_form: 'ryczalt', vat_payer: false }, 6_000_000, 2026, '2026-12-04')
    expect(c.map(x => x.key)).toEqual(['ryczalt'])
    expect(c[0].limit).toBe(7_210_000)
    expect(c[0].level).toBe('near')
  })

  it('ФОП 3 групи без ПДВ: лише ліміт групи (поріг реєстрації не стосується єдиного податку)', () => {
    const c = limitChecks(
      { legal_form: 'jdg', tax_form: 'ryczalt', ryczalt_rate: 5, vat_payer: false },
      1_200_000,
      2026,
      '2026-12-04',
    )
    expect(c.map(x => [x.key, x.limit, x.level])).toEqual([['ryczalt', 10_090_000, 'ok']])
  })

  it('ТОВ – платник ПДВ на загальній системі не має цих лімітів', () => {
    expect(
      limitChecks({ legal_form: 'spolka_zoo', tax_form: 'cit_19', vat_payer: true }, 5_000_000, 2026, '2026-06-30'),
    ).toEqual([])
  })

  it('прогноз: половина року і понад половина ліміту = близько до ліміту; власна сума з налаштувань', () => {
    const co = { legal_form: 'spolka_zoo', tax_form: 'cit_19', vat_payer: false }
    const [vat] = limitChecks(co, 550_000, 2026, '2026-07-02')
    expect(vat.level).toBe('near')
    const [own] = limitChecks({ ...co, limit_settings: { vat: { amount: 500_000 } } }, 550_000, 2026, '2026-07-02')
    expect([own.limit, own.level, own.custom]).toEqual([500_000, 'over', true])
    expect(levelFor(10, 10, 100)).toBe('ok')
  })
})
