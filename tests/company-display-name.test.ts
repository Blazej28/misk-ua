import { describe, expect, it } from 'vitest'
import { displayCompanyName } from '@/lib/company/display-name'

describe('displayCompanyName', () => {
  it('skraca formy prawne', () => {
    expect(displayCompanyName('ACCOUNT BIURO RACHUNKOWE SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ')).toBe(
      'ACCOUNT BIURO RACHUNKOWE sp. z o.o.',
    )
    expect(displayCompanyName('Kupcy Spółka z ograniczoną odpowiedzialnością')).toBe('Kupcy sp. z o.o.')
    expect(displayCompanyName('ORLEN SPÓŁKA AKCYJNA')).toBe('ORLEN S.A.')
    expect(displayCompanyName('KOWALSKI I WSPÓLNICY SPÓŁKA JAWNA')).toBe('KOWALSKI I WSPÓLNICY sp.j.')
    expect(displayCompanyName('ABC SPÓŁKA KOMANDYTOWA')).toBe('ABC sp.k.')
    expect(displayCompanyName('ABC SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ SPÓŁKA KOMANDYTOWA')).toBe(
      'ABC sp. z o.o. sp.k.',
    )
    expect(displayCompanyName('ABC SPÓŁKA KOMANDYTOWO-AKCYJNA')).toBe('ABC S.K.A.')
    expect(displayCompanyName('XYZ PROSTA SPÓŁKA AKCYJNA')).toBe('XYZ P.S.A.')
    expect(displayCompanyName('Jan Nowak, Anna Nowak spółka cywilna')).toBe('Jan Nowak, Anna Nowak s.c.')
    expect(displayCompanyName('vTask SP. Z O.O.')).toBe('vTask sp. z o.o.')
  })
  it('zostawia nazwy bez formy prawnej', () => {
    expect(displayCompanyName('Jan Kowalski Usługi Remontowe')).toBe('Jan Kowalski Usługi Remontowe')
    expect(displayCompanyName(null)).toBe('')
  })
})
