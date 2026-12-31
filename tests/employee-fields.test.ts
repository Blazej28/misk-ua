import { describe, it, expect } from 'vitest'
import { sanitizeEmployeeInput } from '@/lib/hr/employee-fields'

describe('sanitizeEmployeeInput', () => {
  it('przepuszcza tylko dozwolone pola i zamienia puste na null', () => {
    const r = sanitizeEmployeeInput({
      first_name: ' Jan ',
      last_name: 'Kowalski',
      email: '',
      company_id: 'obca-firma',
      created_by: 'ktoś',
      id: 'x',
      status: 'active',
    })
    expect('data' in r && r.data).toEqual({ first_name: 'Jan', last_name: 'Kowalski', email: null, status: 'active' })
  })

  it('wymaga imienia i nazwiska przy dodawaniu', () => {
    expect(sanitizeEmployeeInput({ first_name: 'Jan' })).toEqual({ error: 'Podaj nazwisko' })
  })

  it('przy edycji nie wymaga pól, których nie wysłano', () => {
    expect(sanitizeEmployeeInput({ city: 'Kraków' }, { partial: true })).toEqual({ data: { city: 'Kraków' } })
  })

  it('odrzuca zły PESEL, status i datę', () => {
    expect(sanitizeEmployeeInput({ first_name: 'A', last_name: 'B', pesel: '123' })).toEqual({
      error: 'PESEL musi mieć 11 cyfr',
    })
    expect(sanitizeEmployeeInput({ status: 'boss' }, { partial: true })).toEqual({ error: 'Nieprawidłowy status' })
    expect(sanitizeEmployeeInput({ hire_date: '1.1.2026' }, { partial: true })).toEqual({ error: 'Nieprawidłowa data' })
  })
})
