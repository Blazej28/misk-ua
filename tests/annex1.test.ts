import { describe, expect, it } from 'vitest'
import {
  buildAnnex1,
  legalBasis,
  salaryText,
  workingTime,
  dutyTemplateFor,
  annex1PlainText,
} from '@/lib/hr/legalization/annex1'

const worker = {
  first_name: 'Evgheni',
  last_name: 'Novac',
  position: 'Pomocniczy robotnik budowlany',
  contract_type: 'civil_law',
  contract_start: '2026-04-01',
  contract_end: '2029-03-31',
  hourly_rate: 31.4,
  default_hours: 160,
}
const company = {
  name: 'Malowanie Wnętrz',
  nip: '1234567890',
  regon: '100519390',
  street: 'Wola Rokszycka 33',
  postal_code: '97-371',
  city: 'Wola Krzysztoporska',
  legal_form: 'jdg',
  pkd_main: '43.39.Z',
}

describe('Załącznik nr 1', () => {
  it('stawka brutto słownie', () => {
    expect(salaryText(31.4)).toEqual({
      amount: '31,40 zł brutto za godzinę',
      words: 'trzydzieści jeden złotych 40/100 brutto za godzinę',
    })
    expect(salaryText(32).words).toBe('trzydzieści dwa złote brutto za godzinę')
    expect(salaryText(0).amount).toBe('')
  })
  it('podstawa prawna wg formy', () => {
    expect(legalBasis(company)).toContain('CEIDG')
    expect(legalBasis({ name: 'X', legal_form: 'spolka_zoo', krs: '0000123456' })).toBe(
      'Krajowy Rejestr Sądowy, KRS nr 0000123456',
    )
  })
  it('wymiar czasu', () => {
    expect(workingTime(worker)).toBe('ok. 40 godzin tygodniowo (160 godzin miesięcznie)')
    expect(workingTime({ ...worker, contract_type: 'employment_contract' })).toContain('pełny etat')
  })
  it('wypełnia pola z firmy i kartoteki', () => {
    const s = buildAnnex1(company, worker)
    const v = Object.fromEntries(s.flatMap(x => x.fields).map(f => [f.key, f.value]))
    expect(v.name).toBe('Malowanie Wnętrz')
    expect(v.address).toBe('Wola Rokszycka 33, 97-371 Wola Krzysztoporska, Polska')
    expect(v.code).toBe('931301')
    expect(v.contract).toBe('Umowa zlecenie')
    expect(v.from).toBe('01.04.2026')
    expect(v.to).toBe('31.03.2029')
    expect(v.duties).toContain('noszenie cegieł')
    expect(dutyTemplateFor('Kierownik budowy')).toBeNull()
    expect(annex1PlainText(s, 'Evgheni Novac')).toContain('Cudzoziemiec: Evgheni Novac')
  })
})
