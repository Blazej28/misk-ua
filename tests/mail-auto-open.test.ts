import { describe, expect, it } from 'vitest'
import { pickAutoOpen } from '@/components/mail/app/auto-open'

const ok = { done: false, searching: false, splitView: true }

describe('Poczta: najnowsza wiadomość otwiera się sama', () => {
  it('bierze pierwszą od góry', () => expect(pickAutoOpen(['a', 'b'], ok)).toBe('a'))
  it('pusty folder – nic', () => expect(pickAutoOpen([], ok)).toBeNull())
  it('raz na wejście: po zamknięciu albo wyborze innej nie wraca', () =>
    expect(pickAutoOpen(['a'], { ...ok, done: true })).toBeNull())
  it('nie przy szukaniu', () => expect(pickAutoOpen(['a'], { ...ok, searching: true })).toBeNull())
  it('telefon i podgląd wyłączony – zostaje lista', () =>
    expect(pickAutoOpen(['a'], { ...ok, splitView: false })).toBeNull())
})
