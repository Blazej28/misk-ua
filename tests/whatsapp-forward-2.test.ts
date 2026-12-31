import { describe, it, expect } from 'vitest'
import { parseForwardCommand, splitRecipientCompany, isPersonAnswer, personMatches } from '@/lib/whatsapp/forward-core'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'

const companies = [
  { id: 'd', name: 'DOPIESZCZANIE WNĘTRZ BŁAŻEJ DĄBROWSKI' },
  { id: 'f', name: 'FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ' },
  { id: 'v', name: 'V TASK SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ' },
]
const isCompanyWord = (w: string) => !!matchCompanyInText(w, companies)

const MSG =
  'wyślij ten plik do Andrii demchuk fachowcy i napisz "Podpisane tak jak prosiłeś, kopia jest załączona do twojej kartoteki w kadrach, pozdrawiam Piotr"  i dołącz kopię do jego kartoteki w kadrach'

describe('przekazanie pliku: firma w poleceniu i kopia w Kadrach', () => {
  it('rozdziela osobę, firmę, dopisek i prośbę o Kadry', () => {
    const c = parseForwardCommand(MSG)!
    expect(c.hrCopy).toBe(true)
    expect(c.note).toBe(
      'Podpisane tak jak prosiłeś, kopia jest załączona do twojej kartoteki w kadrach, pozdrawiam Piotr.',
    )
    const r = splitRecipientCompany(c.recipient, isCompanyWord)
    expect(r.person).toBe('Andrii demchuk')
    expect(matchCompanyInText(r.companyWords.join(' '), companies)?.id).toBe('f')
    expect(personMatches(r.person, 'ANDRII DEMCHUK')).toBe(true)
  })
  it('„w firmie fachowcy” i „z Fachowców”', () => {
    expect(splitRecipientCompany('Andrii demchuk w firmie fachowcy', isCompanyWord)).toEqual({
      person: 'Andrii demchuk',
      companyWords: ['fachowcy'],
    })
    expect(splitRecipientCompany('Andrii z Fachowców', isCompanyWord).person).toBe('Andrii')
    expect(splitRecipientCompany('Jan Kowalski', isCompanyWord)).toEqual({ person: 'Jan Kowalski', companyWords: [] })
  })
  it('imię nadawcy w dopisku nie wybiera jego jednoosobowej firmy', () => {
    expect(matchCompanyInText(MSG, companies, ['Piotr Zieliński'])?.id).toBe('f')
  })
  it('bez prośby o Kadry', () => {
    expect(parseForwardCommand('wyślij do Andrii i napisz podpisany')!.hrCopy).toBe(false)
  })
  it('odpowiedź z samą osobą', () => {
    expect(isPersonAnswer('Andrii demchuk w firmie fachowcy')).toBe(true)
    expect(isPersonAnswer('ile mam VAT do zapłaty?')).toBe(false)
    expect(isPersonAnswer('Halo')).toBe(false)
  })
})
