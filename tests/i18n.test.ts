import { describe, expect, it } from 'vitest'
import { cleanUiLanguage, splitText, textKey, translateText } from '@/lib/i18n/core'
import { parseTranslations, translationPrompt } from '@/lib/i18n/server-utils'
import EN from '@/lib/i18n/dict/en'
import DE from '@/lib/i18n/dict/de'
import RU from '@/lib/i18n/dict/ru'
import catalog from '@/lib/i18n/catalog.json'

describe('języki interfejsu', () => {
  it('rozpoznaje tylko obsługiwane języki', () => {
    expect(cleanUiLanguage('de')).toBe('de')
    expect(cleanUiLanguage('fr')).toBe('pl')
    expect(cleanUiLanguage(null)).toBe('pl')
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
  })

  it('katalog zawiera napisy z menu, ale nie klasy CSS', () => {
    const set = new Set(catalog as string[])
    expect(set.has('Ustawienia faktur')).toBe(true)
    expect(set.has('Wyloguj się')).toBe(true)
    expect([...set].some(s => s.includes('items-center justify-center'))).toBe(false)
  })

  it('odczytuje odpowiedź SI tylko przy zgodnej liczbie napisów', () => {
    expect(parseTranslations('Oto: ["Save", "Cancel"]', 2)).toEqual(['Save', 'Cancel'])
    expect(parseTranslations('["Save"]', 2)).toBeNull()
    expect(parseTranslations('brak', 1)).toBeNull()
    expect(translationPrompt('de', ['Zapisz'])).toContain('German')
  })
})
