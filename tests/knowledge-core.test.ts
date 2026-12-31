import { describe, expect, it } from 'vitest'
import { canProposeFromDecisions, knowledgeFor, nextLevels, type KnowledgeItem } from '@/lib/decisions/knowledge-core'

const k = (p: Partial<KnowledgeItem>): KnowledgeItem => ({
  id: p.id ?? 'x',
  area: 'vat',
  kind: 'przepis',
  company_id: null,
  title: 't',
  statement: 's',
  level: 'zatwierdzona_specjalista',
  ...p,
})

describe('wiedza księgowa – co działa automatycznie', () => {
  const items = [
    k({ id: 'ai', kind: 'robocza_interpretacja_ai', level: 'propozycja_ogolna' }),
    k({ id: 'law', kind: 'przepis' }),
    k({ id: 'interp-a', kind: 'interpretacja_indywidualna', company_id: 'A', level: 'regula_firmy' }),
    k({ id: 'interp-b', kind: 'interpretacja_indywidualna', company_id: 'B', level: 'regula_firmy' }),
    k({ id: 'old', level: 'wycofana' }),
    k({ id: 'future', valid_from: '2028-01-01' }),
    k({ id: 'cit', area: 'cit' }),
  ]

  it('interpretacja indywidualna innej firmy nigdy nie trafia do wyniku', () => {
    const r = knowledgeFor(items, { companyId: 'A', area: 'vat', onDate: '2027-03-01' })
    expect(r.apply.map(i => i.id)).toEqual(['law', 'interp-a'])
    expect(r.hints.map(i => i.id)).toEqual(['ai'])
  })

  it('wycofana i nieobowiązująca w dniu – pominięte; kolejność wg mocy źródła', () => {
    const r = knowledgeFor(items, { companyId: 'C', area: 'vat', onDate: '2028-02-01' })
    expect(r.apply.map(i => i.id)).toEqual(['law', 'future'])
  })

  it('poziomy: wiedza firmy kończy na regule firmy, ogólna przechodzi weryfikację i zatwierdzenie', () => {
    expect(nextLevels({ level: 'do_ustalenia', company_id: 'A' })).toEqual(['regula_firmy', 'wycofana'])
    expect(nextLevels({ level: 'do_ustalenia', company_id: null })).toEqual(['propozycja_ogolna', 'wycofana'])
    expect(nextLevels({ level: 'propozycja_ogolna', company_id: null })).toEqual([
      'zweryfikowana_niezaleznie',
      'wycofana',
    ])
    expect(nextLevels({ level: 'regula_firmy', company_id: 'A' })).toEqual(['wycofana'])
    expect(nextLevels({ level: 'wycofana', company_id: null })).toEqual([])
  })

  it('propozycja z decyzji: min. 2 firmy, bez zgłoszonych błędów', () => {
    expect(
      canProposeFromDecisions([
        { company_id: 'A', decision: 'zatwierdz' },
        { company_id: 'A', decision: 'zatwierdz' },
      ]).ok,
    ).toBe(false)
    expect(
      canProposeFromDecisions([
        { company_id: 'A', decision: 'zatwierdz' },
        { company_id: 'B', decision: 'popraw' },
      ]).ok,
    ).toBe(true)
    expect(
      canProposeFromDecisions([
        { company_id: 'A', decision: 'zatwierdz', outcomes: [{ kind: 'blad_po_zatwierdzeniu' }] },
        { company_id: 'B', decision: 'zatwierdz' },
      ]).ok,
    ).toBe(false)
  })
})
