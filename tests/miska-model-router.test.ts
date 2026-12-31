import { describe, expect, it } from 'vitest'
import { AI_MODELS } from '@/lib/ai/models'
import { isHardLawQuestion, miskaModel } from '@/lib/si-msk/model-router'

describe('MiSKa dobiera model do wagi pytania', () => {
  it.each([
    'Czy mogę odliczyć VAT od samochodu w leasingu?',
    'Co mówi art. 86 ustawy o VAT?',
    'Czy muszę płacić ZUS, jak mam etat?',
    'Jaka jest stawka ryczałtu dla programisty?',
    'Co grozi za spóźniony podatek?',
    'Czy laptop dla żony wrzucę w koszty?',
    'Jak zaksięgować fakturę zaliczkową?',
    'Kiedy przysługuje mi ulga na dziecko',
    'Jak mogę płacić mniej podatków?',
    'jak obniżyć składki ZUS',
    'pomóż mi zoptymalizować podatki, jaka optymalizacja?',
  ])('prawo i podatki → Opus: %s', q => expect(isHardLawQuestion(q)).toBe(true))

  it.each([
    'Cześć, co słychać?',
    'Gdzie znajdę deklaracje VAT?',
    'Jak wystawić fakturę VAT?',
    'Ustaw przypomnienie na jutro',
    'Otwórz ustawienia',
    'Ile wydaliśmy na paliwo w listopadzie?',
    'Pokaż umowy z listopada',
    'Dodaj spotkanie z klientem w piątek o 10',
    'Ile VAT do zapłaty?',
  ])('zwykłe sprawy → Sonnet: %s', q => expect(isHardLawQuestion(q)).toBe(false))

  it('krótkie dopytanie idzie do tego samego modelu co pytanie, nowy temat już nie', () => {
    const history = [
      { role: 'user', content: 'Czy mogę odliczyć VAT od samochodu?' },
      { role: 'assistant', content: 'Tak, 50%.' },
    ]
    expect(miskaModel('a przy leasingu?', history)).toBe(AI_MODELS.expert)
    expect(miskaModel('Pokaż faktury Nowaka', history)).toBe(AI_MODELS.smart)
  })
})
