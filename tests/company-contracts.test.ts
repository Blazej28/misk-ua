import { describe, expect, it } from 'vitest'
import { cleanContractInput } from '@/lib/contracts/server'
import { categoryLabel, daysToEnd, utilityLabel } from '@/lib/contracts/categories'

describe('Umowy firmy', () => {
  it('wymaga kategorii i nazwy przy nowej umowie', () => {
    expect(cleanContractInput({ title: 'Prąd' }, false).error).toBe('Wybierz kategorię umowy')
    expect(cleanContractInput({ category: 'supplier', title: '  ' }, false).error).toBe('Wpisz nazwę umowy')
    expect(cleanContractInput({ category: 'employee', title: 'x' }, false).error).toBe('Wybierz kategorię umowy')
  })

  it('czyści pola: NIP, kwota, daty, rodzaj tylko przy dostawcach', () => {
    const { fields, error } = cleanContractInput(
      { category: 'supplier', utility: 'power', title: ' Prąd biuro ', counterparty_nip: '123-456-32-18', amount: '1 234,50', amount_period: 'month', valid_to: '2027-01-31', contract_date: '31.01.2027' },
      false,
    )
    expect(error).toBeUndefined()
    expect(fields).toMatchObject({ title: 'Prąd biuro', counterparty_nip: '1234563218', amount: 1234.5, amount_period: 'month', valid_to: '2027-01-31', contract_date: null, utility: 'power' })
    expect(cleanContractInput({ category: 'lease', title: 'Najem', utility: 'power' }, false).fields.utility).toBeNull()
  })

  it('przy zmianie zapisuje tylko przesłane pola', () => {
    const { fields } = cleanContractInput({ notes: 'wypowiedzenie 3 mies.' }, true)
    expect(fields).toEqual({ notes: 'wypowiedzenie 3 mies.' })
  })

  it('etykiety i dni do końca', () => {
    expect(categoryLabel('supplier')).toBe('Dostawcy i media')
    expect(utilityLabel('waste')).toBe('Śmieci')
    expect(daysToEnd('2026-12-10', '2026-12-03')).toBe(7)
    expect(daysToEnd(null, '2026-12-03')).toBeNull()
  })
})
