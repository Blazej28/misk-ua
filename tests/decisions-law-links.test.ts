import { describe, expect, it } from 'vitest'
import { changeAffects, normUnit, reviewsToFlag, type LawChangeRow } from '@/lib/decisions/law-links-core'
import { verifiedKnowledgeBlock } from '@/lib/decisions/knowledge-rag'

const VAT = 'DU/2004/535'
const ch = (o: Partial<LawChangeRow>): LawChangeRow => ({
  id: 'c1',
  act_eli: VAT,
  kind: 'tekst',
  effective_from: '2027-01-01',
  units: [{ unit: 'art. 86 (cz. 2)', change: 'zmieniony' }],
  ...o,
})

describe('wiedza a zmiany przepisów', () => {
  it('nowe brzmienie dotyczy tylko powiązanego artykułu (także jego części)', () => {
    expect(normUnit('Art.  86 (cz. 3)')).toBe('art. 86')
    expect(changeAffects(ch({}), { id: 'l', act_eli: VAT, unit: 'art. 86' })).toBe(true)
    expect(changeAffects(ch({}), { id: 'l', act_eli: VAT, unit: 'art. 88' })).toBe(false)
    expect(changeAffects(ch({}), { id: 'l', act_eli: 'DU/1991/350', unit: 'art. 86' })).toBe(false)
  })

  it('nowelizacja i powiązanie z całym aktem – każda zmiana aktu', () => {
    expect(changeAffects(ch({ kind: 'nowelizacja', units: [] }), { id: 'l', act_eli: VAT, unit: 'art. 88' })).toBe(true)
    expect(
      changeAffects(ch({ units: [{ unit: 'art. 1', change: 'nowy' }] }), { id: 'l', act_eli: VAT, unit: null }),
    ).toBe(true)
    expect(
      reviewsToFlag(
        [ch({})],
        [
          { id: 'a', act_eli: VAT, unit: 'art. 86' },
          { id: 'b', act_eli: VAT, unit: 'art. 5' },
        ],
      ),
    ).toEqual([{ law_change_id: 'c1', link_id: 'a' }])
  })

  it('MiSKa dostaje ostrzeżenie przy regule ze zmienionym przepisem', () => {
    const block = verifiedKnowledgeBlock(
      [
        {
          id: 'k1',
          area: 'vat',
          kind: 'przepis',
          company_id: null,
          title: 'Odliczenie VAT',
          statement: 'Treść',
          level: 'zatwierdzona_specjalista',
        },
      ],
      [],
      { companyId: 'A', onDate: '2027-02-01', lawWarnings: { k1: 'przepis zmienił się, reguła czeka na przegląd' } },
    )
    expect(block).toContain('Uwaga: przepis zmienił się, reguła czeka na przegląd')
  })
})
