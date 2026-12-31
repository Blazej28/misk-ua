import { describe, it, expect } from 'vitest'
import { matchCompanyInText } from '@/lib/whatsapp/company-match'
import { siModulesFor } from '@/lib/si-msk/modules-core'
import { effectivePermissions } from '@/lib/team'

const companies = [
  { id: 'f', name: 'FACHOWCY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ' },
  { id: 'd', name: 'DOPIESZCZANIE WNĘTRZ BŁAŻEJ DĄBROWSKI' },
  { id: 'a', name: '"ADBAL" P. BALCZUKIEWICZ D. BALCZUKIEWICZ SPÓŁKA JAWNA' },
]

describe('firma wymieniona w wiadomości (z odmianą)', () => {
  it.each([
    ['jakie mam polisy w fachowcach', 'f'],
    ['Dla fachowcy sp zok', 'f'],
    ['kadry w Dopieszczaniu', 'd'],
    ['ile sprzedaży ma Adbal', 'a'],
  ])('%s → %s', (msg, id) => expect(matchCompanyInText(msg, companies)?.id).toBe(id))
  it('słowo „spółka” nie wskazuje firmy', () => {
    expect(matchCompanyInText('ile faktur wystawiła spółka w październiku', companies)).toBeNull()
  })
  it('obca firma (nabywca) nie jest dopasowana', () => {
    expect(matchCompanyInText('faktura dla GRUPA KDM sp. z o.o.', companies)).toBeNull()
  })
})

describe('moduły MiSKI według uprawnień', () => {
  it('właściciel widzi wszystkie moduły', () => {
    expect(siModulesFor('company_owner', effectivePermissions('company_owner'))).toEqual([
      'polisy',
      'pojazdy',
      'projekty',
      'naleznosci',
      'zobowiazania',
      'magazyn',
      'sprzedaz',
      'oferty',
      'zuzycie',
      'kaucje',
      'cykliczne',
      'bank',
      'licencje',
      'badania_sprzetu',
    ])
  })
  it('kadry nie widzą polis ani należności', () => {
    expect(siModulesFor('hr', ['hr'])).toEqual([])
  })
  it('wystawiający faktury widzi należności, nie polisy', () => {
    const m = siModulesFor('invoicer', ['invoices', 'ksef'])
    expect(m).toContain('naleznosci')
    expect(m).not.toContain('polisy')
  })
})
