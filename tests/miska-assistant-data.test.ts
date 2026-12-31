import { describe, expect, it } from 'vitest'
import { amountOf, confirmReply, pickActions, recordMatches } from '@/lib/si-msk/assistant-actions-core'
import { AT, CONFIRM_NO, CONFIRM_YES } from '@/lib/si-msk/assistant-actions-texts'
import { normalizeText } from '@/lib/whatsapp/router'
import { contractorHref } from '@/lib/invoicing/contractors-list'

describe('MiSKa etap 2 – szukanie faktur i kontrahentów', () => {
  it('kwota z frazy', () => {
    expect(amountOf('1 230,50')).toBe(1230.5)
    expect(amountOf('1230.5 zł')).toBe(1230.5)
    expect(amountOf('368,49')).toBe(368.49)
    expect(amountOf('12/2026')).toBeNull()
    expect(amountOf('Kowalski')).toBeNull()
  })

  it('numer faktury bez spacji i ukośników', () => {
    const r = { number: 'FV 12/12/2026', name: 'Jan Kowalski Usługi', ids: ['5213000000'], amount: 1230.5 }
    expect(recordMatches('12/12/2026', r)).toBe(true)
    expect(recordMatches('fv 12/12', r)).toBe(true)
    expect(recordMatches('13/12/2026', r)).toBe(false)
  })

  it('nazwa, NIP i kwota', () => {
    const r = {
      number: 'FV 1/2026',
      name: 'Łódzka Spółka Budowlana sp. z o.o.',
      ids: ['725-000-11-22'],
      amount: -368.49,
    }
    expect(recordMatches('lodzka', r)).toBe(true)
    expect(recordMatches('łódzka budowlana', r)).toBe(true)
    expect(recordMatches('7250001122', r)).toBe(true)
    expect(recordMatches('368,49', r)).toBe(true)
    expect(recordMatches('kowalski', r)).toBe(false)
    expect(recordMatches('', r)).toBe(true)
  })

  it('cyrylica w nazwie', () => {
    expect(recordMatches('альфа', { name: 'ТОВ «Альфа Буд»' })).toBe(true)
    expect(recordMatches('бета', { name: 'ТОВ «Альфа Буд»' })).toBe(false)
  })

  it('e-mail kontrahenta', () => {
    expect(recordMatches('Jan@Firma.pl', { name: 'X', email: 'jan@firma.pl' })).toBe(true)
  })

  it('link do kartoteki koduje klucz', () => {
    expect(contractorHref('name:jan kowalski')).toBe('/invoices/contractors/name%3Ajan%20kowalski')
  })
})

describe('MiSKa etap 2 – potwierdzenie', () => {
  const yes = (t: string) => confirmReply(normalizeText(t), CONFIRM_YES, CONFIRM_NO)

  it('słowa kraju: tak / nie', () => {
    expect(yes(CONFIRM_YES[0])).toBe('yes')
    expect(yes(`${CONFIRM_YES[0]}!`)).toBe('yes')
    expect(yes(CONFIRM_NO[0])).toBe('no')
  })

  it('dłuższe zdanie to nie potwierdzenie (idzie do modelu)', () => {
    expect(yes('ile mam faktur po terminie w tym miesiącu')).toBeNull()
    expect(yes('')).toBeNull()
  })

  it('akcja potwierdzenia przechodzi przez pickActions', () => {
    const a = pickActions([
      { type: 'navigate', href: '/invoices', title: 'Faktury' },
      { type: 'confirm', op: 'invoice-paid', invoiceId: 'x', number: 'FV 1', paid: true, href: '/invoices/sales/x' },
    ])
    expect(a.map(x => x.type)).toEqual(['navigate', 'confirm'])
  })

  it('teksty karty', () => {
    expect(AT.confirmEmail('reminder', 'FV 1', 'a@b.pl')).toContain('a@b.pl')
    expect(AT.confirmPaid('FV 1', true)).toContain('FV 1')
    expect(AT.confirmSent('invoice', 'FV 1', 'a@b.pl')).toContain('FV 1')
  })
})
