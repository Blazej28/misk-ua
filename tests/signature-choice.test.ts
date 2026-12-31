import { describe, expect, it } from 'vitest'
import { initialSignature, rememberSignature } from '@/lib/email/signature-choice'

describe('stopka w oknie pisania', () => {
  it('na start zawsze własna, nigdy stopka innej osoby', () => {
    expect(initialSignature(null, 'ja')).toBe('ja')
    expect(initialSignature('szef', 'ja')).toBe('ja')
    // Własna stopka wyłączona: podpis ze skrzynki albo bez stopki, nie cudza
    expect(initialSignature('szef', null)).toBe('none')
    expect(initialSignature(null, null, true)).toBe('box')
  })

  it('pamięta „bez stopki” i podpis tekstowy, jeśli skrzynka go ma', () => {
    expect(initialSignature('none', 'ja')).toBe('none')
    expect(initialSignature('box', 'ja', true)).toBe('box')
    expect(initialSignature('box', 'ja', false)).toBe('ja')
  })

  it('stopka innej osoby działa tylko dla jednej wiadomości', () => {
    expect(rememberSignature('szef', 'ja')).toBe(false)
    expect(rememberSignature('ja', 'ja')).toBe(true)
    expect(rememberSignature('none', 'ja')).toBe(true)
  })
})
