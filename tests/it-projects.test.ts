import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanUrl,
  fixedMonths,
  keyHint,
  parseNumber,
  serviceFields,
  shiftMonth,
  costMonths,
  sumCosts,
  sumUsage,
  type ServiceCost,
} from '@/lib/it-projects/core'
import {
  awsHeaders,
  claudeTokens,
  digitalOceanMonth,
  fetchProviderCosts,
  githubMonth,
  vercelCost,
} from '@/lib/it-projects/providers'
import { syncMonths, toServiceView, type ServiceRow } from '@/lib/it-projects/server'

const cost = (o: Partial<ServiceCost>): ServiceCost => ({
  service_id: 's',
  month: '2026-12',
  amount: 10,
  currency: 'PLN',
  fx_rate: 1,
  usage_quantity: null,
  usage_unit: null,
  note: null,
  source: 'manual',
  ...o,
})

describe('projekty informatyczne – pola usługi', () => {
  it('nazwa z portalu, „Inny portal” wymaga własnej', () => {
    expect(serviceFields({ provider: 'vercel' })).toMatchObject({ fields: { name: 'Vercel', category: 'hosting' } })
    expect(serviceFields({ provider: 'other' })).toHaveProperty('error')
    expect(serviceFields({ provider: 'constructor', name: 'X' })).toMatchObject({ fields: { provider: 'other' } })
  })
  it('automat tylko przy portalu, który udostępnia koszty, i z wymaganym kontem', () => {
    expect(serviceFields({ provider: 'hetzner', cost_mode: 'auto' })).toHaveProperty('error')
    expect(serviceFields({ provider: 'github', cost_mode: 'auto' })).toHaveProperty('error')
    expect(serviceFields({ provider: 'github', cost_mode: 'auto', config: { account: 'acme', x: 1 } })).toMatchObject({
      fields: { config: { account: 'acme' } },
    })
  })
  it('link tylko http(s), kwota po polsku', () => {
    expect(cleanUrl('panel.home.pl')).toBe('https://panel.home.pl/')
    expect(cleanUrl('javascript:alert(1)')).toBeUndefined()
    expect(parseNumber('1 234,50')).toBe(1234.5)
    expect(parseNumber('')).toBeNull()
    expect(parseNumber('-5')).toBeNaN()
  })
  it('podpowiedź klucza nie zdradza krótkiego klucza', () => {
    expect(keyHint('abc')).toBe('…')
    expect(keyHint('sk-1234567890abcd')).toBe('…abcd')
  })
  it('odpowiedź API nie zawiera zaszyfrowanego klucza', () => {
    const r = serviceFields({ provider: 'openai', cost_mode: 'auto' })
    if ('error' in r) throw new Error(r.error)
    const view = toServiceView({
      ...r.fields,
      id: 'a',
      company_id: 'c',
      project_id: 'p',
      api_key_enc: 'v1.tajne',
      api_key_hint: '…abcd',
      last_sync_at: null,
      last_sync_error: null,
    } as ServiceRow)
    expect(view.has_key).toBe(true)
    expect(JSON.stringify(view)).not.toContain('tajne')
  })
})

describe('projekty informatyczne – miesiące i sumy', () => {
  it('przesuwanie miesięcy przez rok', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  })
  it('stała kwota co miesiąc i raz w roku', () => {
    expect(fixedMonths('2026-10-15', 'month', '2026-12')).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(fixedMonths('2024-03-01', 'year', '2026-12')).toEqual(['2024-03', '2025-03', '2026-03'])
    expect(fixedMonths('2027-02-01', 'month', '2026-12')).toEqual([])
    expect(fixedMonths('2010-01-01', 'month', '2026-12')).toHaveLength(36)
  })
  it('suma w zł, koszt bez kursu osobno; zużycie wg jednostki', () => {
    const list = [
      cost({ amount: 100 }),
      cost({ amount: 10, currency: 'USD', fx_rate: 3.65, usage_quantity: 1000, usage_unit: 'tokeny' }),
      cost({ amount: 7, currency: 'USD', fx_rate: null, usage_quantity: 500, usage_unit: 'tokeny' }),
      cost({ month: '2026-11', amount: 999 }),
    ]
    expect(sumCosts(list, '2026-12', '2026-12')).toEqual({ total: 136.5, missing: 1 })
    expect(sumUsage(list, '2026-12')).toEqual([{ unit: 'tokeny', quantity: 1500 }])
  })
  it('miesiące, z których jest suma z 12 miesięcy: jednorazowa opłata z czerwca, nic z przyszłości', () => {
    const list = [
      cost({ month: '2026-06', amount: 118.8, currency: 'PLN' }),
      cost({ month: '2026-12', amount: 302.62, currency: 'PLN' }),
      cost({ month: '2026-12', amount: 122.32, currency: 'PLN' }),
      cost({ month: '2025-10', amount: 50, currency: 'PLN' }),
    ]
    expect(sumCosts(list, shiftMonth('2026-11', -11), '2026-11').total).toBe(118.8)
    expect(costMonths(list, shiftMonth('2026-11', -11), '2026-11')).toEqual([
      { month: '2026-06', total: 118.8, missing: 0 },
    ])
    expect(costMonths(list, shiftMonth('2026-12', -11), '2026-12').map(m => [m.month, m.total])).toEqual([
      ['2026-12', 424.94],
      ['2026-06', 118.8],
    ])
  })
  it('pobieranie: pierwszy raz trzy miesiące, na początku miesiąca też poprzedni', () => {
    expect(syncMonths(true, new Date('2026-01-20T00:00:00Z'))).toEqual(['2025-11', '2025-12', '2026-01'])
    expect(syncMonths(false, new Date('2026-01-05T00:00:00Z'))).toEqual(['2025-12', '2026-01'])
    expect(syncMonths(false, new Date('2026-01-20T00:00:00Z'))).toEqual(['2026-01'])
  })
})

describe('projekty informatyczne – portale', () => {
  afterEach(() => vi.unstubAllGlobals())
  const stub = (answer: (url: string) => Response) => {
    const f = vi.fn(async (url: string, _init?: RequestInit) => answer(String(url)))
    vi.stubGlobal('fetch', f)
    return f
  }

  it('Vercel: rekord z granicy tygodni liczy się raz, filtr po projekcie', async () => {
    const rec = (day: string, cost: number, name: string) => ({
      ChargePeriodStart: `${day}T08:00:00.000Z`,
      BilledCost: cost,
      Tags: { ProjectName: name },
    })
    const all = [
      rec('2026-10-31', 100, 'a'),
      rec('2026-11-01', 1, 'a'),
      rec('2026-11-07', 2, 'a'),
      rec('2026-11-08', 4, 'b'),
      rec('2026-11-30', 8, 'a'),
      rec('2026-12-01', 100, 'a'),
    ]
    expect(vercelCost(all, '2026-11-01', '2026-12-01', 'A')).toBe(11)
    // Portal zwraca za każdym razem wszystko (najgorszy przypadek nakładania się zapytań)
    const f = stub(() => new Response(all.map(r => JSON.stringify(r)).join('\n')))
    expect(await fetchProviderCosts('vercel', 'k', { account: 'team_1' }, ['2026-11'])).toMatchObject([
      { month: '2026-11', amount: 15, currency: 'USD' },
    ])
    expect(f.mock.calls.every(c => c[1]?.redirect === 'manual')).toBe(true)
  })
  it('GitHub: kwota po rabatach i minuty wybranego repozytorium', () => {
    const items = [
      { repositoryName: 'acme/app', netAmount: 3.5, unitType: 'Minutes', quantity: 100 },
      { repositoryName: 'app', netAmount: 0.5, unitType: 'GigabyteHours', quantity: 9 },
      { repositoryName: 'inne', netAmount: 50, unitType: 'Minutes', quantity: 1 },
    ]
    expect(githubMonth(items, '2026-12', 'acme/App')).toMatchObject({
      amount: 4,
      usage_quantity: 100,
      usage_unit: 'minuty',
    })
  })
  it('Amazon: jedno zapytanie na wszystkie miesiące, podpis bez sekretu', async () => {
    const h = awsHeaders('AKIDEXAMPLE', 'tajny', 'T.Op', '{}', new Date('2026-12-29T10:11:12.345Z'))
    expect(h['X-Amz-Date']).toBe('20261229T101112Z')
    // Wzorzec z oficjalnej biblioteki AWS (botocore SigV4Auth) dla tych samych danych
    expect(h.Authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261229/us-east-1/ce/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-target, Signature=b5ac5e03e769cbc5de7c1120dfae19f49f1bf50459b9a8c4dd5d46c399c2f050',
    )
    expect(JSON.stringify(h)).not.toContain('tajny')
    const f = stub(() =>
      Response.json({
        ResultsByTime: [
          { TimePeriod: { Start: '2026-12-01' }, Total: { UnblendedCost: { Amount: '12.345', Unit: 'USD' } } },
        ],
      }),
    )
    const r = await fetchProviderCosts('aws', 'tajny', { account: 'AK', filter: 'Projekt=App' }, ['2026-11', '2026-12'])
    expect(f).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(f.mock.calls[0][1]?.body))).toMatchObject({
      TimePeriod: { Start: '2026-11-01', End: '2027-01-01' },
      Filter: { Tags: { Key: 'Projekt', Values: ['App'] } },
    })
    expect(r.map(x => x.amount)).toEqual([0, 12.35])
  })
  it('Claude: kwoty w centach, tokeny z pamięcią podręczną, kolejne strony', async () => {
    expect(
      claudeTokens({
        uncached_input_tokens: 1,
        cache_read_input_tokens: 2,
        cache_creation: { ephemeral_1h_input_tokens: 3, ephemeral_5m_input_tokens: 4 },
        output_tokens: 5,
      }),
    ).toBe(15)
    stub(url =>
      url.includes('cost_report')
        ? url.includes('page=2')
          ? Response.json({ data: [{ results: [{ amount: '50.0', workspace_id: 'w' }] }], has_more: false })
          : Response.json({
              data: [{ results: [{ amount: '100.0', workspace_id: 'w' }] }],
              has_more: true,
              next_page: '2',
            })
        : Response.json({ data: [{ results: [{ output_tokens: 7, workspace_id: 'w' }] }], has_more: false }),
    )
    expect(await fetchProviderCosts('anthropic', 'k', {}, ['2026-12'])).toMatchObject([
      { amount: 1.5, usage_quantity: 7, usage_unit: 'tokeny' },
    ])
  })
  it('OpenAI: koszt w dolarach i tokeny tylko wybranego projektu', async () => {
    stub(url =>
      url.includes('/costs')
        ? Response.json({
            data: [
              {
                results: [
                  { amount: { value: 2.5 }, project_id: 'proj_a' },
                  { amount: { value: 9 }, project_id: 'proj_b' },
                ],
              },
            ],
          })
        : Response.json({ data: [{ results: [{ input_tokens: 10, output_tokens: 5, project_id: 'proj_a' }] }] }),
    )
    expect(await fetchProviderCosts('openai', 'k', { filter: 'proj_a' }, ['2026-12'])).toMatchObject([
      { amount: 2.5, usage_quantity: 15 },
    ])
  })
  it('DigitalOcean: faktura albo podgląd bieżącego miesiąca', () => {
    const d = {
      invoices: [{ invoice_period: '2026-11', amount: '20.00' }],
      invoice_preview: { invoice_period: '2026-12', amount: '7.10' },
    }
    expect(digitalOceanMonth(d, '2026-11').amount).toBe(20)
    expect(digitalOceanMonth(d, '2026-12').amount).toBe(7.1)
  })
  it('błąd portalu po polsku, bez klucza i treści odpowiedzi', async () => {
    stub(() => new Response('sekret-w-odpowiedzi', { status: 401 }))
    const e = await fetchProviderCosts('digitalocean', 'moj-klucz', {}, ['2026-12']).catch(x => x as Error)
    expect((e as Error).message).toContain('odrzucił klucz')
    expect((e as Error).message).not.toMatch(/sekret|moj-klucz/)
  })
})
