import { describe, it, expect } from 'vitest'
import { applyHardRules, normalizeText } from '@/lib/intent-matcher'

// Wiadomości ZUS / VAT / CIT / PPE muszą trafić do właściwej operacji, nie do powitania
describe('słowa kluczowe podatków w WhatsApp', () => {
  it.each([
    ['ZUS', 'zus_amount_query'],
    ['Ile mam ZUS?', 'zus_amount_query'],
    ['VAT', 'vat_amount_query'],
    ['vat za ten miesiąc', 'vat_amount_query'],
    ['CIT', 'cit_amount_query'],
    ['PPE', 'ppe_ppk_query'],
    ['PPK', 'ppe_ppk_query'],
    ['PIT', 'pit_amount_query'],
  ])('%s → %s', (msg, intent) => {
    expect(applyHardRules(normalizeText(msg))).toBe(intent)
  })
  it('powitanie nie uruchamia reguły podatkowej', () => {
    expect(applyHardRules(normalizeText('Dzień dobry'))).toBeNull()
  })
})

// Pytania o dane firmy idą do MiSKA (faktury), nie do zaległych podatków
describe('pytania o przychody i koszty nie są pytaniem o podatki', () => {
  it.each([
    'ile mam przychody w Dopieszczanie Wnętrz',
    'Jakie mam przychody za październik',
    'ile mam kosztów w listopadzie',
    'co mam z faktur sprzedażowych',
  ])('%s → brak reguły', (msg) => {
    expect(applyHardRules(normalizeText(msg))).toBeNull()
  })
  it('„ile mam podatku dochodowego” zostaje pytaniem o podatki', () => {
    expect(applyHardRules(normalizeText('ile mam podatku dochodowego'))).not.toBeNull()
  })
})

describe('pytania o dane firmy i niewypełnione szablony', () => {
  it('isBusinessDataQuestion', async () => {
    const { isBusinessDataQuestion, normalizeText } = await import('@/lib/intent-matcher')
    expect(isBusinessDataQuestion(normalizeText('Ile w tym roku było przychodu'))).toBe(true)
    expect(isBusinessDataQuestion(normalizeText('Ile mam podatku od przychodu'))).toBe(false)
    expect(isBusinessDataQuestion(normalizeText('Ile mam do zapłaty ZUS'))).toBe(false)
  })
  it('hasUnfilledPlaceholders', async () => {
    const { hasUnfilledPlaceholders } = await import('@/lib/intent-matcher')
    expect(hasUnfilledPlaceholders('Twoje zobowiązania:\n{tax_list}\nŁącznie: {total} zł')).toBe(true)
    expect(hasUnfilledPlaceholders('Masz {{count}} faktur')).toBe(true)
    expect(hasUnfilledPlaceholders('Nie masz zaległych podatków.')).toBe(false)
  })
})

// „Ile mam pozycji w magazynie” dawało odpowiedź o zaległych podatkach (samo „ile mam” uruchamiało regułę)
describe('pytania o inne moduły nie trafiają do reguły podatkowej', () => {
  it.each([
    'Ile mam pozycji w magazynie',
    'Podaj ile pozycji liczy magazyn',
    'ile mam aut',
    'co mam w ofertach',
    'kto mi zalega z płatnościami',
    'jaki mam kapitał zakładowy',
    'serwis Citroena',
    'suma sprzedaży w 2025',
  ])('%s → brak reguły', msg => {
    expect(applyHardRules(normalizeText(msg))).toBeNull()
  })
  it.each([
    ['Vat', 'vat_amount_query'],
    ['ile do zapłaty VAT-u', 'vat_amount_query'],
    ['PIT-4', 'pit_amount_query'],
    ['ile mam do zapłaty', 'tax_obligations_query'],
    ['czy mam zaległości', 'tax_obligations_query'],
    ['jakie składki', 'tax_obligations_query'],
  ])('%s → %s', (msg, intent) => {
    expect(applyHardRules(normalizeText(msg))).toBe(intent)
  })
})
