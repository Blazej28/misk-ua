import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/ai/private', () => ({ generateText: vi.fn() }))
vi.mock('@/lib/billing/usage', () => ({ recordAiTokens: vi.fn() }))

import { draftPrompt, parseDraft, similarExamples } from '@/lib/invoicing/item-draft-ai'

const ctx = { materialIds: new Set(['m1', 'm2']), kitIds: new Set(['k1']), departments: ['Płytki', 'Sucha zabudowa'] }

describe('parseDraft', () => {
  it('bierze tylko znane materiały, zestawy i działy', () => {
    const d = parseDraft(
      'Oto propozycja: {"catalog_name":"Układanie płytek ściennych","department":"płytki","kit_id":"zzz","materials":[{"material_id":"m1","consumption":"5,5","reserve_pct":10,"role":"aux","note":"klej 5 kg/m²"},{"material_id":"m1","consumption":1},{"material_id":"obcy","consumption":2},{"material_id":"m2","consumption":0}],"missing":["krzyżyki"],"labor":85.456,"labor_note":"70–100 грн","base_note":"płytki od klienta"}',
      ctx,
    )!
    expect(d.catalog_name).toBe('Układanie płytek ściennych')
    expect(d.department).toBe('Płytki')
    expect(d.kit_id).toBeNull()
    expect(d.materials).toEqual([
      { material_id: 'm1', consumption: 5.5, reserve_pct: 10, role: 'aux', note: 'klej 5 kg/m²' },
    ])
    expect(d.missing).toEqual(['krzyżyki'])
    expect(d.labor).toBe(85.46)
  })

  it('odrzuca odpowiedź bez JSON-a i nieznany dział', () => {
    expect(parseDraft('brak', ctx)).toBeNull()
    const d = parseDraft('{"department":"Dachy","kit_id":"k1","labor":-3}', ctx)!
    expect(d.department).toBeNull()
    expect(d.kit_id).toBe('k1')
    expect(d.labor).toBeNull()
  })
})

describe('similarExamples', () => {
  it('wybiera pozycje o podobnej nazwie, najpierw z robocizną', () => {
    const list = [
      { name: 'Malowanie ścian', cost_labor: 10 },
      { name: 'Układanie płytek na ścianie', cost_labor: null },
      { name: 'Układanie płytek ściennych', cost_labor: 80 },
    ]
    const out = similarExamples('Płytki na ścianach Paradyż - układanie', list)
    expect(out[0].name).toBe('Układanie płytek ściennych')
    expect(out.map(p => p.name)).toContain('Układanie płytek na ścianie')
  })
})

describe('draftPrompt', () => {
  it('zawiera pozycję, materiały i działy', () => {
    const p = draftPrompt(
      { name: 'Płytki 30x60', unit: 'm²' },
      {
        materials: [{ id: 'm1', name: 'Klej', unit: 'kg', unit_price: 2.1 }],
        kits: [],
        examples: [],
        departments: ['Płytki'],
      },
    )
    expect(p).toContain('Płytki 30x60 [m²]')
    expect(p).toContain('m1 | Klej | 2.1 грн/kg')
    expect(p).toContain('- Płytki')
  })
})
