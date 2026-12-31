import { describe, expect, it } from 'vitest'
import { booksGroup, formGroup, roleGroup, segmentOf } from '@/lib/activity/segments'

describe('grupy użytkowników w statystykach aktywności', () => {
  it('rola w firmie ma pierwszeństwo przed rodzajem konta', () => {
    expect(roleGroup('accountant', 'company_owner')).toBe('Księgowa')
    expect(roleGroup(null, 'accountant')).toBe('Księgowa')
    expect(roleGroup('company_admin', 'company_owner')).toBe('Administracja firmy')
    expect(roleGroup(undefined, 'cos')).toBe('Inna rola')
  })

  it('forma prawna i księgowość, także wywnioskowane z podatku', () => {
    expect(formGroup({ legal_form: 'jdg', accounting_records: null, tax_form: 'skala' })).toBe('JDG')
    expect(formGroup({ legal_form: 'spolka_jawna', accounting_records: null, tax_form: null })).toBe('Spółka osobowa')
    expect(formGroup({ legal_form: null, accounting_records: null, tax_form: 'estonski_cit' })).toBe(
      'Spółka kapitałowa',
    )
    expect(formGroup(null)).toBe('Bez firmy')
    expect(booksGroup({ legal_form: 'spolka_zoo', accounting_records: null, tax_form: null })).toBe('Pełna księgowość')
    expect(booksGroup({ legal_form: 'jdg', accounting_records: null, tax_form: 'ryczalt' })).toBe('Ryczałt')
    expect(booksGroup({ legal_form: 'jdg', accounting_records: 'kpir', tax_form: 'ryczalt' })).toBe('KPiR')
  })

  it('połączenie roli i formy firmy', () => {
    const c = { legal_form: 'jdg', accounting_records: 'kpir', tax_form: 'liniowy' }
    expect(segmentOf('rola_forma', 'Księgowa', c)).toBe('Księgowa · JDG')
    expect(segmentOf('rola_ksiegowosc', 'Właściciel', c)).toBe('Właściciel · KPiR')
  })
})
