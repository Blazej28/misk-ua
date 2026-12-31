import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/lib/ai/private', () => ({ generateText: vi.fn() }))
vi.mock('@/lib/billing/usage', () => ({ recordAiTokens: vi.fn() }))

import {
  categoriesForIndustry,
  industryForCompany,
  industryForPkd,
  INDUSTRY_TEMPLATES,
} from '@/lib/invoicing/industry-categories'
import { buildPrompt, parseAnswer } from '@/lib/invoicing/ai-categorize'

describe('branża z PKD', () => {
  it.each([
    ['47.11.Z', 'sklep_spozywczy'],
    ['4724Z', 'sklep_spozywczy'],
    ['47.76.Z', 'handel'],
    ['43.35.Z', 'budowlanka'],
    ['41.20.Z', 'budowlanka'],
    ['62.10.B', 'it'],
    ['56.10.A', 'gastronomia'],
    ['10.71.Z', 'produkcja_spozywcza'],
    ['45.20.Z', 'serwis_aut'],
    ['96.02.Z', 'uroda_zdrowie'],
    ['49.41.Z', 'transport'],
    ['69.20.Z', 'uslugi_profesjonalne'],
    ['68.20.Z', 'nieruchomosci'],
    ['01.11.Z', 'rolnictwo'],
    ['79.11.A', 'turystyka'],
    ['79.12.Z', 'turystyka'],
    ['25.11.Z', 'produkcja'],
  ])('%s → %s', (pkd, key) => expect(industryForPkd(pkd)).toBe(key))

  it('nieznane PKD → brak', () => {
    expect(industryForPkd('99.00.Z')).toBeNull()
    expect(industryForPkd(null)).toBeNull()
  })

  it('firma: główne PKD, potem kody z rejestru, potem ogólna', () => {
    expect(industryForCompany({ pkd_main: '47.11.Z' })).toBe('sklep_spozywczy')
    expect(
      industryForCompany({ pkd_main: null, pkd_codes: [{ code: '99.00.Z', main: true }, { code: '62.01.Z' }] }),
    ).toBe('it')
    expect(industryForCompany({ pkd_main: null, pkd_codes: [] })).toBe('ogolna')
  })
})

describe('zestawy kategorii', () => {
  it('każdy zestaw: bez duplikatów, ze wspólnymi kategoriami, nazwy ≤ 80 znaków', () => {
    for (const t of INDUSTRY_TEMPLATES) {
      const list = categoriesForIndustry(t.key)
      const names = list.map(c => c.name.toLowerCase())
      expect(new Set(names).size).toBe(names.length)
      expect(names).toContain('inne koszty')
      expect(names).toContain('zus')
      for (const c of list) expect(c.name.length).toBeLessThanOrEqual(80)
    }
  })

  it('sklep spożywczy ma kategorie jak SMAKOL, budowlanka nie ma spożywczych', () => {
    const shop = categoriesForIndustry('sklep_spozywczy').map(c => c.name)
    expect(shop).toContain('Nabiał')
    expect(shop).toContain('Energia elektryczna i gaz')
    expect(categoriesForIndustry('budowlanka').map(c => c.name)).not.toContain('Nabiał')
  })

  it('transport ma własne „Paliwo” zamiast wspólnego „Paliwo i transport”', () => {
    const names = categoriesForIndustry('transport').map(c => c.name)
    expect(names).toContain('Paliwo')
    expect(names).not.toContain('Paliwo i transport')
  })
})

describe('odpowiedź AI', () => {
  const cats = ['Nabiał', 'Warzywa i owoce', 'ZUS', 'Inne koszty']

  it('przyjmuje tylko nazwy z listy (bez względu na wielkość liter), odrzuca ZUS i null', () => {
    const m = parseAnswer(
      'Oto wynik: [{"i":1,"category":"nabiał"},{"i":2,"category":"Pieczywo"},{"i":3,"category":null},{"i":4,"category":"ZUS"},{"i":5,"category":"Warzywa i owoce"}]',
      cats,
    )
    expect([...m]).toEqual([
      [1, 'Nabiał'],
      [5, 'Warzywa i owoce'],
    ])
  })

  it('zły JSON → pusto', () => {
    expect(parseAnswer('nie wiem', cats).size).toBe(0)
    expect(parseAnswer('[{"i":1,', cats).size).toBe(0)
  })

  it('prompt zawiera branżę, kategorie, przykłady i pozycje', () => {
    const p = buildPrompt({
      industry: 'sklep spożywczy',
      companyName: 'Sklep',
      categories: cats,
      examples: [{ seller: 'Mlekovita', category: 'Nabiał' }],
      invoices: [{ i: 1, seller: 'OSM', nip: '1234567890', net: 100, lines: ['Mleko 3,2%'] }],
    })
    expect(p).toContain('sklep spożywczy')
    expect(p).toContain('- Warzywa i owoce')
    expect(p).toContain('Mlekovita → Nabiał')
    expect(p).toContain('Mleko 3,2%')
  })
})
