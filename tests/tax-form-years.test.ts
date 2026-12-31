import { describe, expect, it } from 'vitest'
import { entriesAfterChange, formForYear, type TaxFormYear } from '@/lib/tax-form-years/core'

const row = (year: number, tax_form: TaxFormYear['tax_form'], rec: TaxFormYear['accounting_records'] = 'kpir') => ({
  year,
  tax_form,
  accounting_records: rec,
  ryczalt_rate: tax_form === 'ryczalt' ? 8.5 : null,
})

describe('formForYear', () => {
  const rows = [row(2023, 'skala'), row(2025, 'liniowy')]
  it('bierze ostatni wpis do danego roku', () => {
    expect(formForYear(rows, 2024)?.tax_form).toBe('skala')
    expect(formForYear(rows, 2025)?.tax_form).toBe('liniowy')
    expect(formForYear(rows, 2030)?.tax_form).toBe('liniowy')
  })
  it('rok przed pierwszym wpisem = pierwszy wpis', () => {
    expect(formForYear(rows, 2020)?.tax_form).toBe('skala')
  })
  it('bez wpisów = null', () => {
    expect(formForYear([], 2026)).toBeNull()
  })
})

describe('entriesAfterChange', () => {
  it('pierwsza zmiana zapisuje też zeszłoroczną formę', () => {
    const out = entriesAfterChange({
      before: row(0, 'skala'),
      after: row(0, 'liniowy'),
      history: [],
      year: 2026,
      companyCreatedYear: 2024,
    })
    expect(out.map(o => [o.year, o.tax_form])).toEqual([
      [2025, 'skala'],
      [2026, 'liniowy'],
    ])
  })
  it('nowa firma w tym roku: tylko bieżący rok', () => {
    const out = entriesAfterChange({
      before: null,
      after: row(0, 'ryczalt', 'ewidencja_przychodow'),
      history: [],
      year: 2026,
      companyCreatedYear: 2026,
    })
    expect(out.map(o => o.year)).toEqual([2026])
  })
  it('bez zmiany formy nic nie zapisuje', () => {
    const out = entriesAfterChange({
      before: row(0, 'liniowy'),
      after: row(0, 'liniowy'),
      history: [row(2024, 'liniowy')],
      year: 2026,
      companyCreatedYear: 2024,
    })
    expect(out).toEqual([])
  })
  it('przy istniejącej historii nie dopisuje zeszłego roku', () => {
    const out = entriesAfterChange({
      before: row(0, 'skala'),
      after: row(0, 'liniowy'),
      history: [row(2023, 'skala')],
      year: 2026,
      companyCreatedYear: 2023,
    })
    expect(out.map(o => o.year)).toEqual([2026])
  })
})
