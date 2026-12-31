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
      {
        category: 'supplier',
        utility: 'power',
        title: ' Prąd biuro ',
        counterparty_nip: '123-456-32-18',
        amount: '1 234,50',
        amount_period: 'month',
        valid_to: '2027-01-31',
        contract_date: '31.01.2027',
      },
      false,
    )
    expect(error).toBeUndefined()
    expect(fields).toMatchObject({
      title: 'Prąd biuro',
      counterparty_nip: '1234563218',
      amount: 1234.5,
      amount_period: 'month',
      valid_to: '2027-01-31',
      contract_date: null,
      utility: 'power',
    })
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

import { effectiveFolder, folderLabel, isContractsFolder, validFolderKey } from '@/lib/contracts/folders'

describe('Teczki dokumentów', () => {
  it('teczka ręczna wygrywa, a bez niej wyliczona z rodzaju', () => {
    expect(effectiveFolder({ folderKey: 'lease', type: 'invoice' })).toEqual({ key: 'lease', auto: false })
    expect(effectiveFolder({ type: 'invoice' })).toEqual({ key: 'invoices', auto: true })
    expect(effectiveFolder({ type: 'other', policyId: 'x' })).toEqual({ key: 'policy', auto: true })
    expect(effectiveFolder({ type: 'other', taxAuthority: 'zus' })).toEqual({ key: 'taxes', auto: true })
    expect(effectiveFolder({ bank: true })).toEqual({ key: 'bank', auto: true })
    expect(effectiveFolder({ type: 'contract' })).toBeNull()
  })

  it('sprawdza klucze teczek i nazwy', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    expect(validFolderKey('supplier')).toBe(true)
    expect(validFolderKey(`f:${id}`)).toBe(true)
    expect(validFolderKey('f:../x')).toBe(false)
    expect(folderLabel(`f:${id}`, [{ id, name: 'Sprawy sądowe' }])).toBe('Sprawy sądowe')
    expect(isContractsFolder('invoices')).toBe(false)
    expect(isContractsFolder('policy')).toBe(true)
  })
})
