import { describe, expect, it } from 'vitest'
import {
  cleanOwnCostSettings,
  computeOwnCost,
  DEFAULT_OWN_COST_SETTINGS,
  focusDaily,
  parseFocusRecords,
  vercelKind,
  type OwnCostCompanyInput,
} from '@/lib/billing/own-cost-core'
import { gatewayCostUsd, usageCostUsd } from '@/lib/si-msk/pricing'

const company = (o: Partial<OwnCostCompanyInput> & { id: string }): OwnCostCompanyInput => ({
  name: o.id,
  nip: null,
  is_demo: false,
  ai_usd: 0,
  miska_questions: 0,
  messages_pln: 0,
  messages_count: 0,
  documents: 0,
  storage_bytes: 0,
  transfer_bytes: 0,
  db_bytes: 0,
  revenue_pln: 0,
  ...o,
})

describe('koszt własny – ustawienia', () => {
  it('braki i błędy = domyślne, tekst JSON z bazy', () => {
    expect(cleanOwnCostSettings(null)).toEqual(DEFAULT_OWN_COST_SETTINGS)
    expect(cleanOwnCostSettings('{"supabase_usd":"40,5","other_pln":-3,"company_nip":"771-292-85-29"}')).toMatchObject({
      supabase_usd: 40.5,
      other_pln: 0,
      company_nip: '7712928529',
    })
    expect(cleanOwnCostSettings({ company_nip: '123' }).company_nip).toBe(DEFAULT_OWN_COST_SETTINGS.company_nip)
  })
})

describe('koszt własny – rodzaje kosztów Vercel', () => {
  it('budowanie i v0 = rozwój, licencje = stałe, reszta = działanie', () => {
    expect(vercelKind('Build CPU Minutes')).toBe('dev')
    expect(vercelKind('v0 Seats')).toBe('dev')
    expect(vercelKind('Deployment Storage')).toBe('dev')
    expect(vercelKind('Pro')).toBe('fixed')
    expect(vercelKind('Speed Insights Plus')).toBe('fixed')
    expect(vercelKind('Fluid Active CPU')).toBe('run')
    expect(vercelKind('Blob Data Transfer')).toBe('run')
  })
})

describe('koszt własny – rekordy FOCUS', () => {
  it('JSON Lines i tablica, suma per dzień i usługa, filtr projektów', () => {
    const lines = [
      {
        ServiceName: 'Fluid Active CPU',
        BilledCost: '0.5',
        ChargePeriodStart: '2026-12-14T08:00:00Z',
        Tags: { ProjectName: 'misk-pl' },
      },
      {
        ServiceName: 'Fluid Active CPU',
        BilledCost: 0.25,
        ChargePeriodStart: '2026-12-14T08:00:00Z',
        Tags: { ProjectName: 'misk-pl' },
      },
      {
        ServiceName: 'Fluid Active CPU',
        BilledCost: 9,
        ChargePeriodStart: '2026-12-14T08:00:00Z',
        Tags: { ProjectName: 'inny' },
      },
      { ServiceName: 'Pro', BilledCost: 0.66, ChargePeriodStart: '2026-12-14T08:00:00Z' },
    ]
      .map(x => JSON.stringify(x))
      .join('\n')
    const recs = parseFocusRecords(lines + '\n{zepsuty')
    expect(recs).toHaveLength(4)
    expect(parseFocusRecords(JSON.stringify({ records: [{ a: 1 }] }))).toHaveLength(1)
    const daily = focusDaily(recs, ['misk-pl'])
    const cpu = daily.find(d => d.service === 'Fluid Active CPU')!
    expect(cpu.amount_usd).toBeCloseTo(0.75)
    expect(cpu.day).toBe('2026-12-14')
    expect(daily.find(d => d.service === 'Pro')?.kind).toBe('fixed')
    expect(focusDaily(recs).find(d => d.service === 'Fluid Active CPU')!.amount_usd).toBeCloseTo(9.75)
  })
})

describe('koszt własny – wyliczenie', () => {
  it('koszt bezpośredni + równy udział w kosztach stałych aktywnych firm; rozwój osobno', () => {
    const res = computeOwnCost({
      settings: { ...DEFAULT_OWN_COST_SETTINGS, supabase_usd: 10, other_pln: 0 },
      usd_pln: 4,
      infra: [
        { day: '2026-12-01', provider: 'vercel', service: 'Pro', kind: 'fixed', amount_usd: 5 },
        { day: '2026-12-01', provider: 'vercel', service: 'Fluid Active CPU', kind: 'run', amount_usd: 5 },
        { day: '2026-12-02', provider: 'vercel', service: 'Build CPU Minutes', kind: 'dev', amount_usd: 20 },
        {
          day: '2026-12-02',
          provider: 'ai_gateway',
          service: 'anthropic/claude-sonnet-5.5',
          kind: 'run',
          amount_usd: 3,
        },
      ],
      companies: [
        company({ id: 'a', ai_usd: 1, miska_questions: 2, revenue_pln: 250, messages_pln: 1.6, messages_count: 10 }),
        company({ id: 'b', documents: 100, storage_bytes: 1024 ** 3 }),
        company({ id: 'demo', is_demo: true, ai_usd: 0.5 }),
        company({ id: 'pusta' }),
      ],
    })
    // pula: (5 + 5 + 10) USD × 4 = 80 zł na 2 aktywne firmy
    expect(res.totals.pool_pln).toBe(80)
    expect(res.active_companies).toBe(2)
    const a = res.rows.find(r => r.id === 'a')!
    expect(a.ai_pln).toBe(4)
    expect(a.shared_pln).toBe(40)
    expect(a.total_pln).toBeCloseTo(45.6)
    expect(a.result_pln).toBeCloseTo(204.4)
    const b = res.rows.find(r => r.id === 'b')!
    expect(b.files_pln).toBeCloseTo(0.1) // 1 GB × 0,025 USD × 4
    expect(res.rows.find(r => r.id === 'demo')!.shared_pln).toBe(0)
    expect(res.rows.find(r => r.id === 'pusta')!.total_pln).toBe(0)
    // AI: bramka 12 zł, firmy 4 + 2 (demo) = 6 → 6 zł poza firmami, do rozwoju razem z budowaniem 80 zł
    expect(res.totals.ai_gateway_pln).toBe(12)
    expect(res.totals.ai_untracked_pln).toBe(6)
    expect(res.totals.dev_pln).toBe(86)
    expect(res.days_with_data).toBe(2)
    expect(res.rows[0].id).toBe('a')
  })

  it('bez aktywnych firm koszty stałe dzielą się na wszystkie poza demo; brak danych z bramki = null', () => {
    const res = computeOwnCost({
      settings: { ...DEFAULT_OWN_COST_SETTINGS, supabase_usd: 0, other_pln: 30 },
      usd_pln: 3.65,
      infra: [],
      companies: [company({ id: 'a' }), company({ id: 'b' }), company({ id: 'd', is_demo: true })],
    })
    expect(res.rows.find(r => r.id === 'a')!.shared_pln).toBe(15)
    expect(res.rows.find(r => r.id === 'd')!.shared_pln).toBe(0)
    expect(res.totals.ai_gateway_pln).toBeNull()
    expect(res.totals.ai_untracked_pln).toBeNull()
  })
})

describe('koszt z AI Gateway', () => {
  it('suma kosztów kroków; brak kosztu = null', () => {
    expect(
      gatewayCostUsd({
        steps: [
          { providerMetadata: { gateway: { cost: '0.012' } } },
          { providerMetadata: { gateway: { cost: 0.003 } } },
          { providerMetadata: {} },
        ],
      }),
    ).toBeCloseTo(0.015)
    expect(gatewayCostUsd({ steps: [], providerMetadata: { gateway: { cost: '0.5' } } })).toBe(0.5)
    expect(gatewayCostUsd({ steps: [{ providerMetadata: { gateway: {} } }] })).toBeNull()
    // jeden krok wprost z Anthropic, drugi przez bramkę: koszt bramki nie jest całością
    expect(
      gatewayCostUsd({
        steps: [
          { providerMetadata: { anthropic: {} } },
          { providerMetadata: { anthropic: {}, gateway: { cost: '1' } } },
        ],
      }),
    ).toBeNull()
  })
})

describe('koszt pytania do zapisu w cost_usd (SEC-05, audyt 29.12.2026)', () => {
  const totalUsage = { inputTokens: 100_000, outputTokens: 2_000 }
  const gateway = (cost: string) => ({ providerMetadata: { gateway: { cost } } })

  it('model wprost u Anthropic (bez kosztu z bramki): koszt policzony z tokenów, więc liczy się do limitu dziennego', () => {
    const usd = usageCostUsd('claude-sonnet-5', {
      steps: [{ providerMetadata: { anthropic: {} } }],
      totalUsage,
    } as never)
    expect(usd).toBeGreaterThan(0)
  })
  it('koszt podany przez bramkę ma pierwszeństwo', () => {
    expect(usageCostUsd('claude-sonnet-5', { steps: [gateway('0.0123')], totalUsage } as never)).toBe(0.0123)
  })
  it('część kroków poza bramką: koszt całości z tokenów, nie tylko z części', () => {
    const steps = [gateway('0.000001'), { providerMetadata: { anthropic: {} } }]
    expect(usageCostUsd('claude-sonnet-5', { steps, totalUsage } as never)).toBeGreaterThan(0.01)
  })
  it('bez zużycia w odpowiedzi: brak kosztu', () => {
    expect(usageCostUsd('claude-sonnet-5', { steps: [] } as never)).toBeNull()
  })
})
