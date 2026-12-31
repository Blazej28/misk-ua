import { describe, expect, it } from 'vitest'
import {
  askDefaultText,
  defaultFirst,
  parseDefaultCommand,
  pickDefaultCompany,
  shouldAskDefault,
} from '@/lib/whatsapp/default-company'

const A = { id: 'a', name: 'Dopieszczanie Wnętrz' }
const B = { id: 'b', name: 'Fachowcy' }
const C = { id: 'c', name: 'V TASK' }

describe('firma domyślna na WhatsAppie', () => {
  it('ustawiona firma wygrywa z firmą z ostatniej rozmowy', () => {
    expect(pickDefaultCompany([A, B, C], 'b', 'a')).toBe(B)
  })
  it('bez ustawienia: firma z ostatniej rozmowy, potem pierwsza', () => {
    expect(pickDefaultCompany([A, B, C], null, 'c')).toBe(C)
    expect(pickDefaultCompany([A, B, C], null, null)).toBe(A)
  })
  it('firma spoza listy osoby jest pomijana', () => {
    expect(pickDefaultCompany([A, C], 'b', 'c')).toBe(C)
  })
  it('jedna firma i brak firm', () => {
    expect(pickDefaultCompany([A], 'b', null)).toBe(A)
    expect(pickDefaultCompany([], 'b', null)).toBeNull()
  })
  it('defaultFirst stawia firmę domyślną na początku listy', () => {
    expect(defaultFirst([A, B, C], 'b').map(c => c.id)).toEqual(['b', 'a', 'c'])
    expect(defaultFirst([A, B, C], 'x').map(c => c.id)).toEqual(['a', 'b', 'c'])
    expect(defaultFirst([A, B, C], null).map(c => c.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('MiSKa pyta o firmę domyślną', () => {
  const now = Date.parse('2026-12-17T12:00:00Z')
  it('pyta tylko osobę z kilkoma firmami bez firmy domyślnej, najwyżej raz na 7 dni', () => {
    expect(shouldAskDefault(1, null, null, now)).toBe(false)
    expect(shouldAskDefault(3, 'c1', null, now)).toBe(false)
    expect(shouldAskDefault(3, null, null, now)).toBe(true)
    expect(shouldAskDefault(3, null, '2026-12-15T12:00:00Z', now)).toBe(false)
    expect(shouldAskDefault(3, null, '2026-12-01T12:00:00Z', now)).toBe(true)
  })
  it('pytanie zawiera ponumerowaną listę firm', () => {
    const t = askDefaultText([{ name: 'Fachowcy' }, { name: 'Dopieszczanie Wnętrz' }])
    expect(t).toContain('1. Fachowcy')
    expect(t).toContain('2. Dopieszczanie Wnętrz')
    expect(t).toContain(' 1»')
  })
  const list = [
    { id: 'a', name: 'Dopieszczanie Wnętrz' },
    { id: 'b', name: 'Fachowcy' },
  ]
  const byName = (text: string, cs: typeof list) =>
    cs.find(c => c.name.toLowerCase().includes(text.toLowerCase())) ?? null
  it('rozpoznaje „DOMYŚLNA 2”, „domyslna fachowcy” i „firma domyślna: 1”', () => {
    expect(parseDefaultCommand('DOMYŚLNA 2', list, byName)).toEqual({ company: list[1] })
    expect(parseDefaultCommand('domyslna fachowcy', list, byName)).toEqual({ company: list[1] })
    expect(parseDefaultCommand('Firma domyślna: 1.', list, byName)).toEqual({ company: list[0] })
  })
  it('zły numer = komenda bez wyboru, zwykła wiadomość = nie komenda', () => {
    expect(parseDefaultCommand('DOMYŚLNA 5', list, byName)).toEqual({ company: null })
    expect(parseDefaultCommand('domyślna', list, byName)).toEqual({ company: null })
    expect(parseDefaultCommand('jaka jest domyślna stawka VAT?', list, byName)).toBeNull()
  })
})
