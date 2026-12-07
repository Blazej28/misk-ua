import { describe, expect, it } from 'vitest'
import {
  MAX_QUESTIONS,
  MIN_DESCRIPTION_CHARS,
  SKIP_AFTER_QUESTIONS,
  canSkip,
  descriptionLength,
  emptyCoverage,
  mergeCoverage,
  mustAskMore,
  nextTopic,
  ruleCoverage,
} from '@/lib/onboarding/interview'
import { codeMatches, proposeUpcoming } from '@/lib/onboarding/upcoming'
import { collectNeeds, upcomingRanking, normalizeNeedGroups, type NeedsRow } from '@/lib/onboarding/needs'
import { detectIndustry, industryFromPkd, ruleProposal } from '@/lib/onboarding/rules'

describe('wywiad: tematy', () => {
  it('reguły rozpoznają czynności i problemy', () => {
    const c = ruleCoverage('Спочатку клієнт телефонує, потім робимо прорахунок. Найбільше часу забирає контроль оплат, усе веду в Excel.')
    expect(c.activities).toBe(true)
    expect(c.problems).toBe(true)
  })

  it('pominięcie pytań dopiero po opisaniu tematów wymaganych albo po kilku pytaniach', () => {
    const c = emptyCoverage()
    expect(canSkip(c, 0)).toBe(false)
    expect(canSkip({ ...c, activities: true, problems: true }, 0)).toBe(true)
    expect(canSkip(c, SKIP_AFTER_QUESTIONS)).toBe(true)
  })

  it('najpierw pyta o temat wymagany', () => {
    expect(nextTopic({ ...emptyCoverage(), activities: true })?.key).toBe('problems')
    expect(nextTopic({ ...emptyCoverage(), activities: true, problems: true })?.key).toBe('customers')
  })

  it('dopytuje mimo „wystarczy” od AI, aż do limitu albo „Pomiń”', () => {
    const c = { ...emptyCoverage(), activities: true }
    expect(mustAskMore(c, 1, false)).toBe(true)
    expect(mustAskMore(c, 1, true)).toBe(false)
    expect(mustAskMore(c, MAX_QUESTIONS, false)).toBe(false)
  })

  it('pokrycie łączy zapisany stan i nowe odpowiedzi (nic nie znika)', () => {
    expect(mergeCoverage({ activities: true }, { problems: true, x: true })).toMatchObject({ activities: true, problems: true, customers: false })
  })

  it('długość opisu bez wielokrotnych spacji', () => {
    expect(descriptionLength('  a   b  ')).toBe(3)
    expect(MIN_DESCRIPTION_CHARS).toBeGreaterThanOrEqual(150)
  })
})

describe('moduły „wkrótce”', () => {
  it('СТО → zlecenia serwisowe (зберігання шин – вже звичайний модуль)', () => {
    const keys = proposeUpcoming('Маю автосервіс і ремонт авто', []).map(u => u.key)
    expect(keys).toContain('service_orders')
    expect(keys).not.toContain('tire_storage')
    expect(proposeUpcoming('', ['45.20.Z']).map(u => u.key)).toContain('service_orders')
  })

  it('AI ma pierwszeństwo z własnym powodem', () => {
    const u = proposeUpcoming('', [], { rentals: 'Здаєте приміщення.' })
    expect(u).toEqual([{ key: 'rentals', reason: 'Здаєте приміщення.' }])
  })

  it('prefiks kodu PKD', () => {
    expect(codeMatches('45.20.Z', '45.20')).toBe(true)
    expect(codeMatches('4532Z', '45.32')).toBe(true)
    expect(codeMatches('46.20.Z', '45')).toBe(false)
  })

  it('branża motoryzacja z PKD i z opisu; reguły dokładają moduły „wkrótce”', () => {
    expect(industryFromPkd('45.20')).toBe('motoryzacja')
    expect(industryFromPkd('96.02.Z')).toBe('uroda')
    expect(detectIndustry('Маю шиномонтаж і автосервіс', '47.91.Z')).toBe('motoryzacja')
    const p = ruleProposal('Шиномонтаж, зберігаємо шини клієнтів', '45.20')
    expect(p.modules.find(m => m.key === 'tire_storage')?.on).toBe(true)
    expect(p.upcoming?.map(u => u.key)).toContain('service_orders')
  })
})

describe('raport potrzeb', () => {
  const rows: NeedsRow[] = [
    {
      company_id: 'c1',
      analysis: { industryLabel: 'Motoryzacja', missing: ['SMS do klientów'], problems: ['Gubię opony klientów'] } as NeedsRow['analysis'],
      suggested_modules: { upcoming: [{ key: 'service_orders', reason: '' }] } as unknown as NeedsRow['suggested_modules'],
      module_wishes: { keys: ['service_orders'], other: 'Zdjęcia auta przy przyjęciu' },
    },
    {
      company_id: 'c2',
      analysis: { industryLabel: 'Motoryzacja', missing: [], problems: [] } as unknown as NeedsRow['analysis'],
      suggested_modules: { upcoming: [{ key: 'service_orders', reason: '' }] } as unknown as NeedsRow['suggested_modules'],
      module_wishes: null,
    },
  ]

  it('zbiera potrzeby z wywiadu, „Czego brakuje” i ankiety', () => {
    const items = collectNeeds(rows, [{ id: 'u1:m', user: 'u1', text: 'Integracja z bankiem' }])
    expect(items.map(i => i.source)).toEqual(['missing', 'problem', 'other', 'survey'])
    expect(items[0].industry).toBe('Motoryzacja')
  })

  it('ranking modułów „wkrótce”: chcą i polecono', () => {
    const r = upcomingRanking(rows)[0]
    expect(r.key).toBe('service_orders')
    expect(r.wanted).toBe(1)
    expect(r.proposed).toBe(2)
    expect(r.industries).toEqual([{ label: 'Motoryzacja', count: 1 }])
  })

  it('grupy liczą firmy, nieprzypisane trafiają do „Pozostałe”', () => {
    const items = collectNeeds(rows)
    const g = normalizeNeedGroups([{ label: 'Opony', summary: '', ids: [items[1].id, items[2].id] }], items)
    expect(g[0]).toMatchObject({ label: 'Opony', users: 1 })
    expect(g[g.length - 1].label).toBe('Pozostałe')
  })
})

describe('moduly: prepínač zodpovedá dôvodu', () => {
  it('modulesOn / modulesOff rozhodujú o prepínači', async () => {
    const { aiModule } = await import('@/lib/onboarding/ai')
    const base = { key: 'projects', on: true, reason: 'Typické.' }
    expect(aiModule({ modulesOff: { projects: 'Не ведете проєктів.' } }, base)).toEqual({ key: 'projects', on: false, reason: 'Не ведете проєктів.' })
    expect(aiModule({ modulesOn: { projects: 'Vediete projekty.' } }, { ...base, on: false })).toMatchObject({ on: true })
  })

  it('nové moduly v onboardingu: lízingy, zmluvy, poistky, prehľady, WhatsApp', async () => {
    const { onboardingModuleKeys, proposeModules } = await import('@/lib/onboarding/rules')
    expect(onboardingModuleKeys()).toEqual(expect.arrayContaining(['leases', 'contracts', 'insurance', 'reports', 'whatsapp']))
    const m = proposeModules('uslugi', 'Маємо авто в лізинг')
    expect(m.find(x => x.key === 'leases')?.on).toBe(true)
    expect(m.find(x => x.key === 'reports')?.on).toBe(true)
  })
})
