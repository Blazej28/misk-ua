import { describe, expect, it } from 'vitest'
import { elixirTitle, invoiceTransferTitle, needsKsefNumber, KSEF_IN_TITLE_FROM } from '@/lib/bank/elixir'

// E2 (16.12.2026): od 1.01.2027 tytuł przelewu za fakturę z KSeF zawiera jej numer KSeF (art. 108g ustawy o VAT;
// odpowiedź MF na interpelację nr 14672 z 8.02.2026).
const KSEF = '5265877635-20261215-0100001AF629-AF' // 35 znaków

describe('numer KSeF w tytule przelewu', () => {
  it('numer KSeF ma 35 znaków i zajmuje cały pierwszy wiersz Elixir', () => {
    expect(KSEF).toHaveLength(35)
    const t = invoiceTransferTitle('FV 12/2026', '5260250995', KSEF)
    expect(t).toBe(`${KSEF} FV 12/2026 NIP 5260250995`)
    const pli = elixirTitle({
      date: '2027-01-05',
      amount: 100,
      fromAccount: '1'.repeat(26),
      fromName: 'A',
      toAccount: '2'.repeat(26),
      toName: 'B',
      title: t,
    })
    expect(pli.split('|')[0]).toBe(KSEF)
    expect(pli.split('|')[1]).toBe('FV 12/2026 NIP 5260250995')
  })

  it('bez numeru KSeF tytuł jak dotąd', () => {
    expect(invoiceTransferTitle('FV 12/2026', '5260250995', null)).toBe('FV 12/2026 NIP 5260250995')
    expect(invoiceTransferTitle('FV 1', null, '  ')).toBe('FV 1')
  })

  it('ostrzeżenie tylko dla płatności od 1.01.2027 bez numeru KSeF', () => {
    expect(KSEF_IN_TITLE_FROM).toBe('2027-01-01')
    expect(needsKsefNumber('2026-12-31', null)).toBe(false)
    expect(needsKsefNumber('2027-01-01', null)).toBe(true)
    expect(needsKsefNumber('2027-01-04', KSEF)).toBe(false)
  })
})
