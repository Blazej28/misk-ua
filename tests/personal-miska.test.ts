import { describe, expect, it } from 'vitest'
import { effectivePlan, normalizeQuestion, questionLimit, PLAN_INFO } from '@/lib/personal/plans'
import { alternatives, buildPersonalBlock } from '@/lib/personal/advisor'
import { computeAnnual, type AnnualInput } from '@/lib/pit/annual'

describe('pakiety konta prywatnego', () => {
  it('pakiet po terminie wraca do Start', () => {
    const now = new Date('2026-11-26T10:00:00Z')
    expect(effectivePlan(null, now)).toBe('free')
    expect(effectivePlan({ plan: 'plus', valid_until: '2027-04-30' }, now)).toBe('plus')
    expect(effectivePlan({ plan: 'plus', valid_until: '2026-01-01' }, now)).toBe('free')
    expect(effectivePlan({ plan: 'bzdura' }, now)).toBe('free')
  })
  it('limit = pakiet + dodatkowe pytania', () => {
    expect(questionLimit('pit', 10)).toBe(PLAN_INFO.pit.questions + 10)
  })
  it('powtórzone pytanie rozpoznane mimo innej pisowni', () => {
    expect(normalizeQuestion('Czy opłaca mi się  rozliczenie z małżonkiem?')).toBe(normalizeQuestion('czy oplaca mi sie rozliczenie z malzonkiem'))
  })
})

describe('dane dla MiSKI', () => {
  const input: AnnualInput = { form: 'PIT-37', year: 2025, employment: [{ payer: 'ACME', revenue: 200000, costs: 3000, social: 20000, advance: 30000 }] }
  const result = computeAnnual(input)
  const row = { year: 2025, form: 'PIT-37', status: 'draft', input, result }
  it('liczy, ile dałoby wspólne rozliczenie', () => {
    const alt = alternatives(row)
    expect(alt.length).toBe(1)
    expect(alt[0]).toMatch(/Wspólnie z małżonkiem/)
  })
  it('blok danych zawiera zeznanie i dokumenty, bez danych firmy', () => {
    const block = buildPersonalBlock({ name: 'Jan Kowalski', returns: [row], documents: [{ year: 2025, kind: 'PIT-11', payer_name: 'ACME', extracted: { incomes: [{ label: 'Umowa o pracę', revenue: 200000, advance: 30000 }] } }] })
    expect(block).toContain('PIT-37 za 2025')
    expect(block).toContain('PIT-11 2025, ACME')
  })
})

import { collectSources } from '@/lib/personal/advisor'
describe('źródła wyszukiwania', () => {
  it('zostawia tylko oficjalne strony i usuwa powtórki', () => {
    const s = collectSources({
      sources: [{ url: 'https://www.podatki.gov.pl/pit/ulgi' , title: 'Ulgi' }, { url: 'https://blog.example.com/x' }],
      steps: [{ toolResults: [{ output: { results: [{ url: 'https://eureka.mf.gov.pl/informacje/podglad/1', title: 'Interpretacja' }, { url: 'https://www.podatki.gov.pl/pit/ulgi' }] } }] }],
    })
    expect(s.map(x => x.url)).toEqual(['https://www.podatki.gov.pl/pit/ulgi', 'https://eureka.mf.gov.pl/informacje/podglad/1'])
  })
})
