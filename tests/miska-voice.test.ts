import { describe, expect, it } from 'vitest'
import { joinDictation, speakableText, speechChunks } from '@/lib/si-msk/voice'

describe('speakableText', () => {
  it('usuwa gwiazdki, linki i adresy', () => {
    expect(speakableText('Masz **3 faktury** po terminie. Zobacz [listę](/invoices) albo https://example.com/x.')).toBe(
      'Masz 3 faktury po terminie. Zobacz listę albo link.',
    )
  })
  it('zdejmuje punktory list', () => {
    expect(speakableText('Kroki:\n- pierwszy\n- drugi')).toBe('Kroki:\npierwszy\ndrugi')
  })
})

describe('speechChunks', () => {
  it('łączy krótkie zdania i dzieli długi tekst', () => {
    const text = Array.from({ length: 20 }, (_, i) => `To jest zdanie numer ${i + 1}.`).join(' ')
    const chunks = speechChunks(text, 80)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every(c => c.length <= 80)).toBe(true)
    expect(chunks.join(' ')).toBe(text)
  })
  it('pusty tekst daje pustą listę', () => {
    expect(speechChunks('')).toEqual([])
  })
})

describe('joinDictation', () => {
  it('dokleja ze spacją', () => {
    expect(joinDictation('Ile mam', ' faktur?')).toBe('Ile mam faktur?')
    expect(joinDictation('', 'Cześć')).toBe('Cześć')
    expect(joinDictation('Tekst ', '')).toBe('Tekst')
  })
})
