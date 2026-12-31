import { describe, expect, it } from 'vitest'
import { cleanUiLanguage, splitText, textKey, translateText } from '@/lib/i18n/core'
import {
  groupPrompt,
  looksUntranslated,
  parseGroupTranslations,
  parseTranslations,
  translationPrompt,
} from '@/lib/i18n/server-utils'
import EN from '@/lib/i18n/dict/en'
import DE from '@/lib/i18n/dict/de'
import RU from '@/lib/i18n/dict/ru'
import UK from '@/lib/i18n/dict/uk'
import UK_FILE from '@/lib/i18n/static/uk.json'
import catalog from '@/lib/i18n/catalog.json'

describe('języki interfejsu', () => {
  it('rozpoznaje tylko obsługiwane języki', () => {
    expect(cleanUiLanguage('uk')).toBe('uk')
    expect(cleanUiLanguage('ru')).toBe('ru')
    expect(cleanUiLanguage('en')).toBe('en')
    // MiSK Україна: polski i niemiecki wyłączone, domyślnie ukraiński
    expect(cleanUiLanguage('pl')).toBe('uk')
    expect(cleanUiLanguage('de')).toBe('uk')
    expect(cleanUiLanguage('fr')).toBe('uk')
    expect(cleanUiLanguage(null)).toBe('uk')
  })

  it('tłumaczy napis sklejony z nazwą (wzór z {x})', () => {
    const dict = { 'Zwiń: {x}': 'Згорнути: {x}', 'Do zapłaty': 'До сплати' }
    expect(translateText('Zwiń: Do zapłaty', dict)).toBe('Згорнути: До сплати')
    expect(translateText('Zwiń: ABC', dict)).toBe('Згорнути: ABC')
    expect(translateText('Zwiń: Do zapłaty', { 'Do zapłaty': 'x' })).toBeNull()
  })

  it('cały słownik ukraiński ma tyle samo liczb {n} co napis źródłowy albo żadnej', () => {
    const count = (x: string) => x.split('{n}').length - 1
    const bad = Object.entries(UK_FILE as Record<string, string>).filter(
      ([k, v]) => count(v) > 0 && count(v) !== count(k),
    )
    expect(bad).toEqual([])
  })

  it('dzieli napis na znaki dookoła i rdzeń', () => {
    expect(splitText(' Konta bankowe (')).toEqual([' ', 'Konta bankowe', ' ('])
    expect(splitText('Wczytywanie…')).toEqual(['', 'Wczytywanie', '…'])
    expect(splitText('123,45')).toBeNull()
    expect(textKey('  Zapisz   zmiany. ')).toBe('Zapisz zmiany')
  })

  it('tłumaczy z zachowaniem spacji i interpunkcji', () => {
    const dict = { Zapisz: 'Save', 'Konta bankowe': 'Bank accounts' }
    expect(translateText(' Zapisz ', dict)).toBe(' Save ')
    expect(translateText('Konta bankowe (', dict)).toBe('Bank accounts (')
    const missing: string[] = []
    expect(translateText('Nowy napis:', dict, k => missing.push(k))).toBeNull()
    expect(missing).toEqual(['Nowy napis'])
  })

  it('słowniki mają te same klucze we wszystkich językach', () => {
    expect(Object.keys(DE).sort()).toEqual(Object.keys(EN).sort())
    expect(Object.keys(RU).sort()).toEqual(Object.keys(EN).sort())
    expect(EN['Ustawienia']).toBe('Settings')
    expect(DE['Wyloguj się']).toBe('Abmelden')
    expect(RU['Faktury']).toBe('Счета-фактуры')
    expect(Object.keys(UK).sort()).toEqual(Object.keys(EN).sort())
    expect(UK['Faktury']).toBe('Рахунки')
    expect(UK['Wyloguj się']).toBe('Вийти')
  })

  it('katalog zawiera napisy z menu, ale nie klasy CSS', () => {
    const set = new Set((catalog as { keys: string[] }).keys)
    expect(set.has('Ustawienia faktur')).toBe(true)
    expect(set.has('Wyloguj się')).toBe(true)
    expect([...set].some(s => s.includes('items-center justify-center'))).toBe(false)
  })

  it('tłumaczy napisy z liczbami w środku według szablonu {n}', () => {
    const dict = {
      'Masz {n} nowe wiadomości': 'You have {n} new messages',
      'Dodano wpłatę {n} PLN': 'Payment of {n} PLN added',
    }
    expect(translateText('Masz 3 nowe wiadomości', dict)).toBe('You have 3 new messages')
    expect(translateText(' Dodano wpłatę 1 234,56 PLN.', dict)).toBe(' Payment of 1 234,56 PLN added.')
    const missing: string[] = []
    translateText('Zostało 5 dni do terminu', dict, k => missing.push(k))
    expect(missing).toEqual(['Zostało {n} dni do terminu'])
  })

  it('katalog ma zdania w kawałkach (np. nagłówek logowania z <br/>) i szablony', () => {
    const c = catalog as { keys: string[]; groups: { sentence: string; keys: string[] }[] }
    const g = c.groups.find(x => x.keys.includes('ułożona w jednym panelu'))
    expect(g?.keys).toEqual(['Księgowość Twojej firmy', 'ułożona w jednym panelu'])
    expect(c.keys.some(k => k.includes('{n}'))).toBe(true)
    expect(c.keys.some(k => k.includes('&nbsp;'))).toBe(false)
  })

  it('kontrola jakości wykrywa polskie resztki', () => {
    expect(looksUntranslated('Księgowość Twojej firmy', 'Your company, ułożona', 'en')).toBe(true)
    expect(looksUntranslated('Zapisz', 'Save', 'en')).toBe(false)
    expect(looksUntranslated('Integracja z KSeF', 'KSeF integration', 'de')).toBe(false)
    expect(looksUntranslated('Zapisz zmiany w fakturze', 'Zapisz zmiany w fakturze', 'ru')).toBe(true)
    expect(looksUntranslated('Zapisz', 'Сохранить', 'ru')).toBe(false)
    expect(looksUntranslated('Zapisz zmiany', 'Зберегти зміни', 'uk')).toBe(false)
    expect(looksUntranslated('Wyloguj się', 'Выйти', 'uk')).toBe(true)
    expect(looksUntranslated('Zapisz zmiany w fakturze', 'Zapisz zmiany w fakturze', 'uk')).toBe(true)
  })

  it('odczytuje odpowiedź SI dla zdań w kawałkach', () => {
    expect(parseGroupTranslations('[["Your company\'s accounting,", "organised in one panel."]]', [2])).toEqual([
      ["Your company's accounting,", 'organised in one panel.'],
    ])
    expect(parseGroupTranslations('[["tylko jeden"]]', [2])).toEqual([null])
    expect(groupPrompt('ru', [{ sentence: 'A / B', keys: ['A', 'B'] }])).toContain('Russian')
  })

  it('odczytuje odpowiedź SI tylko przy zgodnej liczbie napisów', () => {
    expect(parseTranslations('Oto: ["Save", "Cancel"]', 2)).toEqual(['Save', 'Cancel'])
    expect(parseTranslations('["Save"]', 2)).toBeNull()
    expect(parseTranslations('brak', 1)).toBeNull()
    expect(translationPrompt('de', ['Zapisz'])).toContain('German')
  })
})

import { looksTranslatable } from '@/lib/i18n/core'

describe('MiSK Україна: napisy po ukraińsku', () => {
  it('nie wysyła cyrylicy do tłumaczenia z polskiego', () => {
    expect(looksTranslatable('Менше ганятися за клієнтами')).toBe(false)
    expect(looksTranslatable('Zapisz zmiany')).toBe(true)
  })
})
