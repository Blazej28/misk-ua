import { describe, it, expect } from 'vitest'
import { parsePkoHistory } from '@/lib/bank/pko-history'
import type { PdfItem } from '@/lib/pdf/text'

const i = (x: number, y: number, s: string): PdfItem => ({ x, y, s })

// Uproszczona strona „Historii rachunku” PKO: podsumowanie, nagłówek tabeli, blokada kartowa między dwiema operacjami
const page: PdfItem[] = [
  i(250, 900, 'HISTORIA RACHUNKU'),
  i(60, 890, 'numer rachunku: 11222233334444555566667777'),
  i(200, 860, 'Liczba uznań'),
  i(300, 860, 'Suma uznań'),
  i(100, 850, '2026-11-26'),
  i(200, 850, '1'),
  i(300, 850, '2000,00'),
  i(200, 840, 'Liczba obciążeń'),
  i(300, 840, 'Suma obciążeń'),
  i(100, 830, '2026-11-26'),
  i(200, 830, '2'),
  i(300, 830, '-168,45'),
  i(30, 790, 'Data'),
  i(116, 790, 'Data waluty'),
  i(171, 790, 'Typ transakcji'),
  i(255, 790, 'Opis'),
  i(463, 790, 'Kwota w PLN'),
  i(509, 790, 'Saldo po'),
  // blokada: tylko data waluty, „W rozliczeniu” zamiast salda
  i(116, 746, '2026-11-26'),
  i(171, 746, 'Blokada'),
  i(255, 746, 'Tytuł :'),
  i(255, 736, 'P456991000452673232215445'),
  i(255, 726, 'Lokalizacja :'),
  i(255, 716, 'Adres : LIDL'),
  i(463, 746, '-101,50'),
  i(522, 746, 'W rozliczeniu'),
  i(65, 681, '2026-11-26'),
  i(116, 681, '2026-11-25'),
  i(171, 681, 'Płatność web - kod'),
  i(171, 671, 'mobilny'),
  i(255, 681, 'Tytuł :'),
  i(255, 671, '00000012345678901'),
  i(467, 681, '-66,95'),
  i(536, 681, '+2365,59'),
  i(65, 529, '2026-11-24'),
  i(116, 529, '2026-11-24'),
  i(171, 529, 'Przelew na konto'),
  i(255, 529, 'Nazwa nadawcy :'),
  i(255, 519, 'FIRMA'),
  i(255, 509, 'Tytuł :'),
  i(255, 499, 'ZASILENIE'),
  i(457, 529, '+2000,00'),
  i(536, 529, '+3371,54'),
  i(20, 40, 'Dokument elektroniczny sporządzony'),
]

describe('historia rachunku PKO — blokady kartowe', () => {
  const h = parsePkoHistory([page])
  it('blokady „W rozliczeniu” nie są zapisywane jako operacje', () => {
    expect(h.transactions.map(t => t.amount)).toEqual([-66.95, 2000])
  })
  it('opis blokady nie dokleja się do sąsiedniej operacji', () => {
    expect(h.transactions[0].title).toBe('Płatność web - kod mobilny 00000012345678901')
    expect(h.transactions[0].title).not.toMatch(/Blokada|LIDL/)
  })
  it('podsumowanie banku zgadza się po doliczeniu blokad, a użytkownik dostaje informację o nich', () => {
    expect(h.warnings.some(w => w.includes('nie zgadzają się'))).toBe(false)
    expect(h.warnings.some(w => w.startsWith('1 blokada kartowa'))).toBe(true)
  })
})
