import { describe, it, expect } from 'vitest'
import { parseForwardCommand } from '@/lib/whatsapp/forward-core'

describe('polecenie przekazania pliku', () => {
  it('wiadomość z WhatsAppa (RCA dla Andrii)', () => {
    expect(parseForwardCommand('wyślij do Andrii kowalczuk i napisz podpisany tak jak chciałeś')).toMatchObject({
      recipient: 'Andrii kowalczuk',
      note: 'Podpisany tak jak chciałeś.',
    })
  })
  it.each([
    ['Prześlij to do Jana Kowalskiego', 'Jana Kowalskiego', null],
    [
      'przekaż dla Oleksii Kowalczuk z dopiskiem: proszę podpisać i odesłać',
      'Oleksii Kowalczuk',
      'Proszę podpisać i odesłać.',
    ],
    ['wyslij plik do Anny, napisz że to umowa na grudzień', 'Anny', 'Że to umowa na grudzień.'],
  ])('%s', (msg, recipient, note) => {
    expect(parseForwardCommand(msg)).toMatchObject({ recipient, note })
  })
  it.each([
    'faktura za paliwo',
    'wystaw fakturę dla KDM',
    'do księgowej: proszę zaksięgować',
    'wyślij do księgowej',
    'protokół do faktury FV/1/2026',
  ])('%s → to nie przekazanie', msg => expect(parseForwardCommand(msg)).toBeNull())
})

import { personMatches } from '@/lib/whatsapp/forward-core'
describe('dopasowanie osoby', () => {
  it.each([
    ['Andrii kowalczuk', 'ANDRII KOWALCZUK', true],
    ['Jana Kowalskiego', 'Jan Kowalski', true],
    ['Andrii', 'ANDRII KOWALCZUK', true],
    ['Andrii Kowalczuk', 'Oleksii Kowalczuk', false],
    ['Anny', 'Anna Nowak', false],
  ])('%s ~ %s → %s', (q, n, ok) => expect(personMatches(q, n)).toBe(ok))
})
