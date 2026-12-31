import { describe, expect, it } from 'vitest'
import { caseSpecificHits, personalDataHits } from '@/lib/si-msk/answer-quality-core'

// „Zapamiętaj dla wszystkich firm” nie może wynieść sprawy jednej firmy do wiedzy wszystkich
const names = ['Alfa Bud sp. z o.o.', 'Jan Nowak', 'Beta Trans sp. z o.o.']

describe('filtr wiedzy dla wszystkich firm', () => {
  it('R1: nazwa kontrahenta i kwota w pytaniu są wykrywane', () => {
    const q = 'Czy mogę zapłacić 48 000 zł firmie Beta Trans gotówką za usługę z marca?'
    expect(caseSpecificHits(q, 'Nie, powyżej 15 000 zł tylko przelewem.', names)).toEqual(
      expect.arrayContaining(['name', 'amount']),
    )
    expect(caseSpecificHits('Czy mogę zapłacić 48 000 zł gotówką?', 'Nie.', [])).toContain('amount')
  })
  it('R2: nazwa własnej firmy bez formy prawnej („Alfa Bud”) jest wykrywana', () => {
    expect(personalDataHits('Czy Alfa Bud może odliczyć VAT od auta?', names)).toContain('name')
  })
  it('ogólne pytanie z kwotą tylko w odpowiedzi zostaje dla wszystkich', () => {
    expect(
      caseSpecificHits('Jaki jest limit płatności gotówką?', 'Limit wynosi 15 000 zł na transakcję.', names),
    ).toEqual([])
    expect(caseSpecificHits('Jak wystawić fakturę korygującą?', 'Faktury → Korekta.', names)).toEqual([])
  })
})
