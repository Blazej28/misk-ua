import { describe, expect, it } from 'vitest'
import { currentScreen, currentScreenNote, screenQuery } from '@/lib/si-msk/current-screen-core'
import { guideFragmentsFor } from '@/lib/si-msk/app-guide-sections'

const screens = [
  { title: 'Faktury', href: '/invoices' },
  { title: 'Wyciągi bankowe', href: '/invoices/bank' },
  { title: 'Panel klienta', href: '/client' },
]

// MISK Brain 360, pkt 13: MiSKa wie, na jakim ekranie jest osoba (tylko ścieżka, nazwa z jej menu).
describe('MISK Brain – ekran otwarty teraz', () => {
  it('dopasowuje najdłuższy pasujący ekran z menu osoby', () => {
    expect(currentScreen('/invoices/bank', screens)).toEqual({ path: '/invoices/bank', title: 'Wyciągi bankowe' })
    expect(currentScreen('/invoices/123/edit?x=1', screens)).toEqual({ path: '/invoices/123/edit', title: 'Faktury' })
  })

  it('ekran spoza menu: tylko ścieżka, bez nazwy', () => {
    expect(currentScreen('/nimda/firmy', screens)).toEqual({ path: '/nimda/firmy', title: null })
  })

  it('odrzuca adresy zewnętrzne, API i wstrzyknięcia', () => {
    for (const bad of ['//evil.com', '/api/si-msk/chat', 'javascript:alert(1)', '/a b', '/x<script>', 42, null])
      expect(currentScreen(bad, screens)).toBeNull()
  })

  it('zdanie do instrukcji i słowa do wyszukiwania', () => {
    const s = currentScreen('/invoices/bank', screens)
    expect(currentScreenNote(s)).toContain('„Wyciągi bankowe” (/invoices/bank)')
    expect(currentScreenNote(null)).toBe('')
    expect(screenQuery(s)).toContain('Wyciągi bankowe')
  })

  it('opis otwartego ekranu trafia do fragmentów przy pytaniu „co tutaj wpisać?”', () => {
    const s = currentScreen('/invoices/bank', screens)
    expect(guideFragmentsFor('co tutaj wpisać?', [], 5, {}, screenQuery(s))).toContain('Wyciągi bankowe')
  })
})
