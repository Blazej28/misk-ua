import { describe, expect, it } from 'vitest'
import { registryLegalForm, taxFieldsFromRegistry } from '@/lib/tax-forms'

const jdgRyczalt = { legal_form: 'jdg' as const, tax_form: 'ryczalt' as const, pkd_main: '43.99' }

describe('Pobierz dane: pola z rejestru', () => {
  it('forma prawna: CEIDG = JDG, KRS bez nazwy = sp. z o.o., nazwa spółki rozpoznana', () => {
    expect(registryLegalForm({ source: 'CEIDG', name: 'Jan Kowalski' })).toBe('jdg')
    expect(registryLegalForm({ source: 'VAT_WHITELIST', name: 'FACHOWCY', krs: '0000123456' })).toBe('spolka_zoo')
    expect(registryLegalForm({ source: 'GUS', name: 'ABC SPÓŁKA JAWNA' })).toBe('spolka_jawna')
    expect(registryLegalForm({ source: 'GUS', name: 'X', legalForm: 'osoba fizyczna' })).toBe('jdg')
    expect(registryLegalForm({ source: 'VAT_WHITELIST', name: 'X' })).toBeNull()
  })

  it('inna firma po JDG: forma prawna, PKD i opodatkowanie podmienione', () => {
    const r = taxFieldsFromRegistry(
      jdgRyczalt,
      { source: 'GUS', name: 'FACHOWCY SP. Z O.O.', krs: '0000123456', pkd: '41.00.A' },
      { sameEntity: false },
    )
    expect(r).toEqual({
      legal_form: 'spolka_zoo',
      pkd_main: '41.00',
      tax_form: 'not_set',
      ryczalt_rate: null,
      accounting_records: null,
      ip_box: false,
    })
  })

  it('inna firma bez PKD i formy w rejestrze: nic nie zostaje po poprzedniej', () => {
    const r = taxFieldsFromRegistry(jdgRyczalt, { source: 'VAT_WHITELIST', name: 'X' }, { sameEntity: false })
    expect(r.legal_form).toBeNull()
    expect(r.pkd_main).toBeNull()
    expect(r.tax_form).toBe('not_set')
  })

  it('ten sam podmiot i ta sama forma prawna: opodatkowanie zostaje', () => {
    const r = taxFieldsFromRegistry(jdgRyczalt, { source: 'CEIDG', name: 'Jan', pkd: '4333Z' }, { sameEntity: true })
    expect(r).toEqual({ legal_form: 'jdg', pkd_main: '43.33' })
  })

  it('ten sam podmiot, ale rejestr mówi spółka: opodatkowanie czyszczone', () => {
    const r = taxFieldsFromRegistry(jdgRyczalt, { source: 'GUS', name: 'A SP. Z O.O.' }, { sameEntity: true })
    expect(r.legal_form).toBe('spolka_zoo')
    expect(r.tax_form).toBe('not_set')
    expect(r.pkd_main).toBe('43.99')
  })
})
