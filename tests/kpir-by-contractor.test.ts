import { describe, expect, it } from 'vitest'
import { groupRevenueByContractor, contractorKey } from '@/lib/kpir/by-contractor'
import { bookPrintName } from '@/lib/kpir/print-name'
import type { KpirRow } from '@/lib/kpir/book'

const row = (p: Partial<KpirRow>): KpirRow => ({
  key: Math.random().toString(),
  lp: 1,
  date: '2026-01-10',
  doc: 'FV/1',
  ksef: null,
  nip: null,
  country: null,
  name: 'X',
  address: '',
  description: '',
  k7: 0,
  k8: 0,
  k10: 0,
  k11: 0,
  k12: 0,
  k13: 0,
  k15: 0,
  k16: 0,
  k16desc: null,
  notes: null,
  source: 'sprzedaz',
  rate: 8.5,
  excluded: false,
  warnings: [],
  ...p,
})

describe('przychody wg kontrahenta', () => {
  it('grupuje po NIP, rozbija na miesiące i sortuje malejąco', () => {
    const g = groupRevenueByContractor([
      row({ nip: '123-456-78-90', name: 'ABC', k7: 100, date: '2026-01-05' }),
      row({ nip: '1234567890', name: 'ABC sp. z o.o.', k7: 50, date: '2026-02-05' }),
      row({ name: 'Jan Kowalski', k7: 300, date: '2026-02-07' }),
      row({ source: 'kasa', name: 'Raport kasy', k7: 20 }),
      row({ nip: '1234567890', k7: 999, excluded: true }),
      row({ nip: '1234567890', k13: 40 }),
    ])
    expect(g.map(x => x.name)).toEqual(['Jan Kowalski', 'ABC', 'Sprzedaż z kasy (osoby prywatne)'])
    expect(g[1]).toMatchObject({ nip: '1234567890', count: 2, total: 150, months: { 1: 100, 2: 50 } })
  })
  it('liczy tylko miesiące okresu', () => {
    const g = groupRevenueByContractor(
      [row({ nip: '1', k7: 10, date: '2026-01-01' }), row({ nip: '1', k8: 5, date: '2026-03-01' })],
      2,
      3,
    )
    expect(g[0].total).toBe(5)
  })
  it('klucz bez NIP po nazwie bez wielkości liter', () => {
    expect(contractorKey(row({ name: ' Jan  Kowalski ' }))).toBe(contractorKey(row({ name: 'jan kowalski' })))
  })
  it('nazwa wydruku z kontrahentem', () => {
    expect(bookPrintName('ewidencja', 'Firma', 2026, 1, 10, 'ABC sp. z o.o.')).toBe(
      'Ewidencja przychodów Firma kontrahent ABC sp. z o.o. січень-жовтень 26',
    )
    expect(bookPrintName('ewidencja', 'Firma', 2026, 1, 1, 'all')).toBe(
      'Ewidencja przychodów Firma wg kontrahentów січень 26',
    )
  })
})
