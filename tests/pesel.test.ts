import { describe, expect, it } from 'vitest'
import { birthDateAfterPeselChange, birthDateFromPesel, checkPesel, peselChecksumOk } from '@/lib/hr/pesel'
import { sanitizeEmployeeInput } from '@/lib/hr/employee-fields'

describe('PESEL → data urodzenia', () => {
  it('stulecia z miesiąca', () => {
    expect(birthDateFromPesel('74081807049')).toBe('1974-08-18')
    expect(birthDateFromPesel('02270803624')).toBe('2002-07-08')
    expect(birthDateFromPesel('00892000000')).toBe('1800-09-20')
    expect(birthDateFromPesel('01412000000')).toBe('2101-01-20')
    expect(birthDateFromPesel('01612000000')).toBe('2201-01-20')
  })
  it('odrzuca nieistniejące daty', () => {
    expect(birthDateFromPesel('99023100000')).toBeNull()
    expect(birthDateFromPesel('74131807049')).toBeNull()
    expect(birthDateFromPesel('7408180704')).toBeNull()
  })
  it('cyfra kontrolna', () => {
    expect(peselChecksumOk('74081807049')).toBe(true)
    expect(peselChecksumOk('02270803624')).toBe(true)
    expect(peselChecksumOk('74081807048')).toBe(false)
  })
  it('checkPesel', () => {
    expect(checkPesel('')).toEqual({ status: 'empty' })
    expect(checkPesel('7408').status).toBe('incomplete')
    expect(checkPesel('74081807048').status).toBe('invalid')
    expect(checkPesel('74081807049')).toEqual({ status: 'ok', birthDate: '1974-08-18' })
  })
  it('wypełnia puste pole i podmienia datę z poprzedniego PESEL, ale nie ręczną', () => {
    expect(birthDateAfterPeselChange('', '74081807049', '')).toBe('1974-08-18')
    expect(birthDateAfterPeselChange('74081807049', '02270803624', '1974-08-18')).toBe('2002-07-08')
    expect(birthDateAfterPeselChange('74081807049', '02270803624', '1980-01-01')).toBe('1980-01-01')
    expect(birthDateAfterPeselChange('', '74081807048', '')).toBe('')
  })
})

describe('zapis pracownika bez daty urodzenia', () => {
  it('bierze datę z PESEL', () => {
    const r = sanitizeEmployeeInput({ first_name: 'Anna', last_name: 'Nowak', pesel: '74081807049' })
    expect('data' in r && r.data.birth_date).toBe('1974-08-18')
  })
  it('nie rusza daty przy edycji samego PESEL', () => {
    const r = sanitizeEmployeeInput({ pesel: '74081807049' }, { partial: true })
    expect('data' in r && r.data.birth_date).toBeUndefined()
  })
})
