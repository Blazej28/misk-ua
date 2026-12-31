import { describe, expect, it } from 'vitest'
import { APP_GUIDE } from '@/lib/si-msk/app-guide'
import {
  GUIDE_CORE,
  GUIDE_SECTIONS,
  appGuideTools,
  excerpt,
  findGuideSections,
  guideFragmentsFor,
} from '@/lib/si-msk/app-guide-sections'
import { APP_GUIDE_BLOCK, miskaSystem } from '@/lib/si-msk/scope'

// Przegląd architektury F-01: opis aplikacji w częściach zamiast całości w każdym pytaniu.
describe('opis aplikacji w częściach', () => {
  it('stała część jest wielokrotnie mniejsza od całego opisu i nie ma spisu wszystkich sekcji', () => {
    expect(GUIDE_CORE.length).toBeLessThan(APP_GUIDE.length / 30)
    expect(GUIDE_CORE).toContain('ZASADY PODAWANIA ŚCIEŻEK')
    expect(GUIDE_CORE).toContain('ADRESY EKRANÓW')
    expect(GUIDE_CORE).not.toMatch(/^\[\d+\] /m)
    expect(APP_GUIDE_BLOCK).toContain(GUIDE_CORE)
  })

  it('żadna treść nie ginie: każda sekcja jest w opisie, a sekcje + stała część pokrywają cały opis', () => {
    const covered = GUIDE_SECTIONS.reduce((a, s) => a + s.text.length, 0)
    for (const s of GUIDE_SECTIONS) expect(APP_GUIDE).toContain(s.text)
    expect(covered + GUIDE_CORE.length).toBeGreaterThan(APP_GUIDE.length * 0.95)
  })

  it('wybiera sekcje pasujące do pytania', () => {
    expect(findGuideSections('projekty i budżet', 3).some(s => /projekty/i.test(s.title))).toBe(true)
    expect(findGuideSections('wyciąg bankowy', 4).some(s => /Wyciągi bankowe/.test(s.title))).toBe(true)
    expect(guideFragmentsFor('wyciąg bankowy')).toContain('<wiedza_o_aplikacji_fragmenty>')
    expect(findGuideSections('')).toEqual([])
  })

  it('długa sekcja jest skracana do zdań z pytania, z numerem do doczytania całości', () => {
    const long = GUIDE_SECTIONS.find(s => s.title.startsWith('Uprawnienia osoby'))!
    const short = excerpt(long, 'odbierz dostęp osobie', 2500)
    expect(long.text.length).toBeGreaterThan(2500)
    expect(short.length).toBeLessThan(2700)
    expect(short).toContain('Odbierz dostęp')
    expect(short).toContain(`sekcja ${long.id}]`)
    expect(excerpt(GUIDE_SECTIONS[0], 'x', 1e6)).toBe(GUIDE_SECTIONS[0].text)
  })

  it('zamiast spisu wszystkich sekcji model dostaje nazwy kolejnych podobnych', () => {
    expect(guideFragmentsFor('wyciąg bankowy')).toMatch(/Inne podobne sekcje .*\[\d+\] /)
  })

  it('fragmenty idą w drugim bloku system, pierwszy zostaje stały', () => {
    const a = miskaSystem('reszta', guideFragmentsFor('wyciąg bankowy'))
    const b = miskaSystem('reszta', guideFragmentsFor('Allegro'))
    expect(a[0].content).toBe(b[0].content)
    expect(a[1].content).not.toBe(b[1].content)
  })

  it('narzędzie instrukcja_aplikacji zwraca sekcję po numerze i po frazie', async () => {
    const t = appGuideTools().instrukcja_aplikacji
    const exec = t.execute as (i: unknown, o: unknown) => Promise<string>
    expect(await exec({ sekcje: [1] }, {})).toContain(GUIDE_SECTIONS[0].text.slice(0, 50))
    expect(await exec({ fraza: 'Rozetka' }, {})).toMatch(/Rozetka/)
    expect(await exec({ sekcje: [99999] }, {})).toMatch(/Brak/)
  })
})
