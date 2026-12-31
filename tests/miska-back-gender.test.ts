import { describe, expect, it } from 'vitest'
import { isBackCommand } from '@/lib/si-msk/commands-core'
import { normalizeText } from '@/lib/whatsapp/router'
import { addressForm } from '@/lib/si-msk/address-form'
import { buildSystemPrompt } from '@/lib/si-msk/scope'

const back = (t: string) => isBackCommand(normalizeText(t))

describe('MiSKa: „cofnij jedną stronę”', () => {
  it('rozpoznaje prośby o powrót do poprzedniej strony', () => {
    for (const t of [
      'Cofnij jedną stronę.',
      'cofnij stronę',
      'wróć',
      'Wstecz',
      'wróć do poprzedniej strony',
      'wróć na poprzednią stronę',
      'cofnij się',
      'przejdź do poprzedniego ekranu',
      'możesz cofnąć się o stronę?'.replace('cofnąć się', 'cofnij sie'),
    ])
      expect(back(t), t).toBe(true)
  })
  it('nie myli z cofnięciem zmiany ani z pytaniem', () => {
    for (const t of ['cofnij', 'cofnij ostatnie', 'cofnij fakturę', 'jak wrócić do faktur?', 'wróć do faktur'])
      expect(back(t), t).toBe(false)
  })
})

describe('MiSKa: rodzaj gramatyczny z imienia', () => {
  const prompt = (name: string | null) =>
    buildSystemPrompt({
      companyName: 'Firma',
      role: 'company_owner',
      isSuperAdmin: false,
      sections: [],
      dataBlock: '',
      today: '17 grudnia 2026',
      userName: name,
      addressForm: addressForm(name),
    } as Parameters<typeof buildSystemPrompt>[0])
  it('Błażej → Pan i rodzaj męski, Zosia → Pani i żeński, e-mail → bezosobowo', () => {
    expect(prompt('Błażej Dąbrowski')).toMatch(/rodzaju męskim/)
    expect(prompt('Zosia Nowak')).toMatch(/rodzaju żeńskim/)
    expect(prompt('Kamil Homontek')).toMatch(/formą „Pan”/)
    expect(prompt('jan@firma.pl')).toMatch(/Nie znasz płci/)
    expect(prompt('Kuba Nowak')).toMatch(/formą „Pan”/)
  })
})
