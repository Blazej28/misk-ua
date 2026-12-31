import { describe, expect, it } from 'vitest'
import { checkRecords } from '@/lib/office/records-check'
import { defaultRecordsFor, mustKeepBooks, parseTaxFields, recordsRuleText } from '@/lib/tax-forms'

describe('форма обліку визначається автоматично', () => {
  it('юридична особа завжди веде бухгалтерський облік', () => {
    for (const form of ['spolka_zoo', 'spolka_akcyjna', 'spolka_jawna', 'spolka_komandytowa', 'inna'] as const) {
      expect(mustKeepBooks(form)).toBe(true)
      expect(defaultRecordsFor(form, 'ryczalt')).toBe('pelna_ksiegowosc')
    }
    expect(mustKeepBooks('jdg')).toBe(false)
    expect(recordsRuleText('spolka_zoo', 'cit_19')).toMatch(/завжди веде/)
    expect(parseTaxFields({ legalForm: 'spolka_zoo', accountingRecords: 'kpir' }).fields.accounting_records).toBe(
      'pelna_ksiegowosc',
    )
  })

  it('ФОП: загальна система – доходи і витрати, єдиний податок – доходи', () => {
    const fop = { legal_form: 'jdg', tax_form: 'skala', accounting_records: 'kpir' }
    expect(checkRecords(fop)).toMatchObject({ required: 'kpir', ok: true })
    expect(checkRecords({ ...fop, accounting_records: 'pelna_ksiegowosc' }).ok).toBe(true)
    expect(checkRecords({ ...fop, tax_form: 'ryczalt' })).toMatchObject({ required: 'ewidencja_przychodow', ok: false })
    expect(checkRecords({ ...fop, tax_form: 'not_set' }).required).toBeNull()
  })

  it('ТОВ без форми обліку: треба встановити', () => {
    expect(checkRecords({ legal_form: 'spolka_zoo', tax_form: 'not_set', accounting_records: null })).toMatchObject({
      required: 'pelna_ksiegowosc',
      ok: false,
    })
  })
})
