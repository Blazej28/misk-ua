import { describe, expect, it } from 'vitest'
import { emailInDetails, parseSignupSource, signupSourceText } from '@/lib/signup-source/core'

describe('Skąd się o nas dowiedziałeś?', () => {
  it('nic nie wybrane i nic nie wpisane = brak odpowiedzi', () => {
    expect(parseSignupSource('', '')).toBeNull()
    expect(parseSignupSource(undefined, '   ')).toBeNull()
  })
  it('nieznane źródło odrzuca, sam tekst = „Inne”', () => {
    expect(parseSignupSource('hack', 'ulotka')).toEqual({ source: 'inne', details: 'ulotka' })
  })
  it('czyści i skraca tekst', () => {
    const r = parseSignupSource('znajomy', '  Anna\n Kowalska ' + 'x'.repeat(400))
    expect(r?.source).toBe('znajomy')
    expect(r?.details?.startsWith('Anna Kowalska')).toBe(true)
    expect(r?.details?.length).toBe(300)
  })
  it('tekst do e-maila i e-mail polecającego', () => {
    expect(signupSourceText('znajomy', 'Anna Kowalska')).toBe('Z polecenia znajomego: Anna Kowalska')
    expect(signupSourceText('google', null)).toBe('Google / wyszukiwarka')
    expect(emailInDetails('Anna, Anna.K@Firma.pl')).toBe('anna.k@firma.pl')
    expect(emailInDetails('Anna Kowalska')).toBeNull()
  })
})
