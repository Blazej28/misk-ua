import { IS_UA } from '@/lib/country'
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
import { MODULES } from '@/lib/modules'
import {
  codeMatches,
  isUpcomingKey,
  proposeUpcoming,
  UPCOMING_MODULES,
  type UpcomingModule,
} from '@/lib/onboarding/upcoming'
import { collectNeeds, upcomingRanking, normalizeNeedGroups, type NeedsRow } from '@/lib/onboarding/needs'
import { detectIndustry, industryFromPkd, ruleProposal } from '@/lib/onboarding/rules'

describe('wywiad: tematy', () => {
  it.skipIf(IS_UA)('reguły rozpoznają czynności i problemy', () => {
    const c = ruleCoverage(
      'Najprv zákazník zavolá, potom robíme cenovú ponuku. Najviac času mi zaberá stráženie platieb, všetko mám v Exceli.',
    )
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
    expect(mergeCoverage({ activities: true }, { problems: true, x: true })).toMatchObject({
      activities: true,
      problems: true,
      customers: false,
    })
  })

  it('długość opisu bez wielokrotnych spacji', () => {
    expect(descriptionLength('  a   b  ')).toBe(3)
    // jedno zdanie wystarcza, żeby zacząć (nowy klient nie może utknąć przed panelem)
    expect(descriptionLength('Prowadzę wulkanizację w Radomiu.')).toBeGreaterThanOrEqual(MIN_DESCRIPTION_CHARS)
    expect(descriptionLength('Firma')).toBeLessThan(MIN_DESCRIPTION_CHARS)
  })
})

// Katalog na potrzeby testów: prawdziwy bywa pusty, gdy wszystkie zapowiedziane moduły już działają
const CATALOG: UpcomingModule[] = [
  { key: 'pralnia', label: 'Pralnia', hint: 'Przyjęcia i odbiory.', codes: ['96.01'], words: /\b(pralni|pranie)/ },
]

describe('moduły „wkrótce”', () => {
  it('z opisu i z kodu PKD; działające moduły nie są już „wkrótce”', () => {
    expect(proposeUpcoming('Prowadzę pralnię', [], {}, CATALOG).map(u => u.key)).toEqual(['pralnia'])
    expect(proposeUpcoming('', ['96.01.Z'], {}, CATALOG).map(u => u.key)).toEqual(['pralnia'])
    expect(proposeUpcoming('Siłownia, sprzedaję karnety', ['93.13.Z'])).toEqual([])
    expect(MODULES.some(m => isUpcomingKey(m.key))).toBe(false)
  })

  it('AI ma pierwszeństwo z własnym powodem', () => {
    expect(proposeUpcoming('pranie', [], { pralnia: 'Pierzesz dywany.' }, CATALOG)).toEqual([
      { key: 'pralnia', reason: 'Pierzesz dywany.' },
    ])
  })

  it('prefiks kodu PKD', () => {
    expect(codeMatches('45.20.Z', '45.20')).toBe(true)
    expect(codeMatches('4532Z', '45.32')).toBe(true)
    expect(codeMatches('46.20.Z', '45')).toBe(false)
  })

  it.skipIf(IS_UA)('branża motoryzacja z PKD i z opisu; moduły branżowe włączone', () => {
    expect(industryFromPkd('45.20.0')).toBe('motoryzacja')
    expect(industryFromPkd('96.02.Z')).toBe('uroda')
    expect(detectIndustry('Prevádzkujem pneuservis a autoservis', '47.91.Z')).toBe('motoryzacja')
    const p = ruleProposal('Pneuservis, uskladňujeme pneumatiky zákazníkov', '45.20.0')
    expect(p.modules.find(m => m.key === 'tire_storage')?.on).toBe(true)
    expect(p.modules.find(m => m.key === 'service_orders')?.on).toBe(true)
    expect(ruleProposal('Siłownia, karnety', '93.13.Z').modules.find(m => m.key === 'passes')?.on).toBe(true)
  })
})

describe('raport potrzeb', () => {
  const rows: NeedsRow[] = [
    {
      company_id: 'c1',
      analysis: {
        industryLabel: 'Motoryzacja',
        missing: ['SMS do klientów'],
        problems: ['Gubię opony klientów'],
      } as NeedsRow['analysis'],
      suggested_modules: {
        upcoming: [{ key: 'passes', reason: '' }],
      } as unknown as NeedsRow['suggested_modules'],
      module_wishes: { keys: ['passes'], other: 'Zdjęcia auta przy przyjęciu' },
    },
    {
      company_id: 'c2',
      analysis: { industryLabel: 'Motoryzacja', missing: [], problems: [] } as unknown as NeedsRow['analysis'],
      suggested_modules: {
        upcoming: [{ key: 'passes', reason: '' }],
      } as unknown as NeedsRow['suggested_modules'],
      module_wishes: null,
    },
  ]

  it('zbiera potrzeby z wywiadu, „Czego brakuje” i ankiety', () => {
    const items = collectNeeds(rows, [{ id: 'u1:m', user: 'u1', text: 'Integracja z bankiem' }])
    expect(items.map(i => i.source)).toEqual(['missing', 'problem', 'other', 'survey'])
    expect(items[0].industry).toBe('Motoryzacja')
  })

  it('ranking modułów „wkrótce”: chcą i polecono', () => {
    const all = upcomingRanking(rows)
    expect(all).toHaveLength(UPCOMING_MODULES.length + 1)
    const r = all[0]
    // Prośby zostają w raporcie także po uruchomieniu modułu
    expect(r).toMatchObject({ key: 'passes', label: 'Karnety i pakiety usług', live: true })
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
    expect(aiModule({ modulesOff: { projects: 'Nevediete projekty.' } }, base)).toEqual({
      key: 'projects',
      on: false,
      reason: 'Nevediete projekty.',
    })
    expect(aiModule({ modulesOn: { projects: 'Vediete projekty.' } }, { ...base, on: false })).toMatchObject({
      on: true,
    })
  })

  it.skipIf(IS_UA)('nové moduly v onboardingu: lízingy, zmluvy, poistky, prehľady, WhatsApp', async () => {
    const { onboardingModuleKeys, proposeModules } = await import('@/lib/onboarding/rules')
    expect(onboardingModuleKeys()).toEqual(
      expect.arrayContaining(['leases', 'contracts', 'insurance', 'reports', 'whatsapp']),
    )
    const m = proposeModules('uslugi', 'Máme auto na lízing')
    expect(m.find(x => x.key === 'leases')?.on).toBe(true)
    expect(m.find(x => x.key === 'reports')?.on).toBe(true)
  })
})
