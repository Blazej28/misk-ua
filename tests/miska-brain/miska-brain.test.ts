import { describe, expect, it } from 'vitest'
import { IS_UA } from '@/lib/country'
import {
  GUIDE_CORE,
  GUIDE_SECTIONS,
  INTERNAL_SECTION_TITLES,
  appGuideTools,
  findGuideSections,
  guideFragmentsFor,
} from '@/lib/si-msk/app-guide-sections'
import { GUIDE_QUESTIONS } from './guide-questions'
import { GUIDE_HOLDOUT } from './guide-questions-holdout'

/** Ile pytań zbioru ma oczekiwaną sekcję wśród 5 sekcji, które trafiają do MiSKi. */
function hitsAt5(set: { q: string; expect: string[] }[]): number {
  return set.filter(({ q, expect: want }) => findGuideSections(q, 5).some(s => want.some(w => s.title.startsWith(w))))
    .length
}

// MISK Brain 360 (pkt 8, 18): zbiór referencyjny wiedzy o aplikacji – deterministyczny, bez modelu.
// SK: zbiór referencyjny jest polski (tytuły sekcji PL); opis SK ma tytuły słowackie – własny zbiór SK do zrobienia.
describe.skipIf(IS_UA)('MISK Brain – wyszukiwanie w opisie aplikacji', () => {
  it('każda oczekiwana sekcja istnieje w opisie (zbiór nie wskazuje usuniętych ekranów)', () => {
    for (const { expect: want } of [...GUIDE_QUESTIONS, ...GUIDE_HOLDOUT])
      for (const w of want)
        expect(
          GUIDE_SECTIONS.some(s => s.title.startsWith(w)),
          w,
        ).toBe(true)
  })

  it('trafność na zbiorze referencyjnym nie spada (17.12.2026: 75/80, przed synonimami 72/80)', () => {
    expect(hitsAt5(GUIDE_QUESTIONS)).toBeGreaterThanOrEqual(74)
  })

  it('trafność na zbiorze kontrolnym nie spada (17.12.2026: 18/20, przed synonimami 17/20)', () => {
    expect(hitsAt5(GUIDE_HOLDOUT)).toBeGreaterThanOrEqual(17)
  })

  it('synonimy potoczne prowadzą do właściwej sekcji', () => {
    expect(
      findGuideSections('jak wystawić fakturę korygującą', 5).some(s => s.title.startsWith('Faktury (/invoices)')),
    ).toBe(true)
    expect(findGuideSections('jak dodać nową osobę do firmy', 5).some(s => s.title.startsWith('Nowy użytkownik'))).toBe(
      true,
    )
  })
})

// MISK Brain 360 (pkt 20): opis wewnętrznej obsługi programu tylko dla superadmina.
describe('MISK Brain – sekcje wewnętrzne', () => {
  const internal = GUIDE_SECTIONS.filter(s => s.internal)

  it('każdy tytuł z listy wewnętrznych istnieje w opisie', () => {
    for (const t of INTERNAL_SECTION_TITLES)
      expect(
        internal.some(s => s.title.startsWith(t)),
        t,
      ).toBe(true)
  })

  it('zwykły użytkownik nie dostaje ich ani w stałej części, ani we fragmentach', () => {
    for (const s of internal) {
      expect(GUIDE_CORE).not.toContain(s.title)
      expect(findGuideSections(s.title, 10).some(x => x.id === s.id)).toBe(false)
      expect(findGuideSections(s.title, 10, { internal: true }).some(x => x.id === s.id)).toBe(true)
      expect(guideFragmentsFor(s.title)).not.toContain(s.text.slice(0, 200))
    }
    expect(findGuideSections('gdzie widzę faktury kosztowe', 5).some(s => s.internal)).toBe(false)
  })

  it('narzędzie instrukcja_aplikacji nie zwraca sekcji wewnętrznej po numerze', async () => {
    const s = internal[0]
    const run = (internalOk: boolean) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (appGuideTools({ internal: internalOk }).instrukcja_aplikacji as any).execute(
        { sekcje: [s.id] },
        { toolCallId: 't', messages: [] },
      )
    expect(await run(false)).not.toContain(s.text.slice(0, 200))
    expect(await run(true)).toContain(s.text.slice(0, 200))
  })
})
