import { createHash, createHmac } from 'crypto'
import { parseFocusRecords } from '@/lib/billing/own-cost-core'
import { round2 } from '@/lib/utils'
import { shiftMonth, type ProviderKey, type ServiceConfig } from './core'

/**
 * Pobieranie kosztów z portali (tylko odczyt, stałe adresy API). Każdy portal zwraca koszt całych miesięcy
 * („RRRR-MM”) w USD, opcjonalnie ze zużyciem (tokeny, minuty).
 */

export interface MonthCost {
  month: string
  amount: number
  currency: string
  usage_quantity: number | null
  usage_unit: string | null
}

/** Błąd do pokazania użytkownikowi (bez treści odpowiedzi portalu i bez klucza). */
export class ProviderError extends Error {}

type Json = Record<string, unknown>
const TIMEOUT = 25_000

async function call(label: string, url: string, init: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(url, {
      ...init,
      cache: 'no-store',
      // Klucz nie może pójść za przekierowaniem na inny adres
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
  } catch {
    throw new ProviderError(`${label} nie odpowiada. Spróbujemy ponownie jutro.`)
  }
  if (res.ok) return res
  if (res.status === 401 || res.status === 403)
    throw new ProviderError(`${label} odrzucił klucz albo klucz nie ma dostępu do rozliczeń (${res.status})`)
  if (res.status === 404) throw new ProviderError(`${label}: nie znaleziono konta o tej nazwie (404)`)
  if (res.status === 429) throw new ProviderError(`${label}: za dużo zapytań, spróbuj później (429)`)
  throw new ProviderError(`${label} odpowiedział błędem ${res.status}`)
}

const json = async (r: Response) => (await r.json()) as Json
const rows = (v: unknown) => (Array.isArray(v) ? (v as Json[]) : [])
const num = (v: unknown) => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}
export const listOf = (v?: string) =>
  (v ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)

const usd = (month: string, amount: number, quantity = 0, unit: string | null = null): MonthCost => ({
  month,
  amount: round2(Math.max(0, amount)),
  currency: 'USD',
  usage_quantity: quantity > 0 ? round2(quantity) : null,
  usage_unit: quantity > 0 ? unit : null,
})

const DAY = 86_400_000
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10)
const monthStart = (m: string) => Date.parse(`${m}-01T00:00:00Z`)

/**
 * Koszt z rekordów Vercel (FOCUS), których dzień początku jest w zakresie od–do (bez „do”). Doba Vercela zaczyna się
 * o 7–8 UTC, więc rekord z granicy zakresu może wrócić w dwóch zapytaniach – liczy się tylko w swoim dniu.
 */
export function vercelCost(records: Json[], from: string, to: string, filter?: string): number {
  const keep = new Set(listOf(filter))
  let sum = 0
  for (const r of records) {
    const day = String(r.ChargePeriodStart ?? '').slice(0, 10)
    if (day < from || day >= to) continue
    if (keep.size) {
      const tags = (r.Tags ?? {}) as Json
      if (![tags.ProjectName, tags.ProjectId].some(t => keep.has(String(t ?? '').toLowerCase()))) continue
    }
    sum += num(r.BilledCost)
  }
  return sum
}

async function vercel(key: string, cfg: ServiceConfig, months: string[]): Promise<MonthCost[]> {
  const team = cfg.account ?? ''
  const who = team.startsWith('team_') ? `teamId=${encodeURIComponent(team)}` : `slug=${encodeURIComponent(team)}`
  const out: MonthCost[] = []
  for (const month of months) {
    const end = Math.min(monthStart(shiftMonth(month, 1)), Date.now())
    let sum = 0
    // Po tygodniu: cały miesiąc dużego zespołu to dziesiątki MB
    for (let t = monthStart(month); t < end; t += 7 * DAY) {
      const to = Math.min(t + 7 * DAY, monthStart(shiftMonth(month, 1)))
      // Dzień zapasu z obu stron: zapytanie o same granice mogłoby zgubić dobę przesuniętą o 8 godzin
      const until = Math.min(to + DAY, Date.now() + DAY)
      const res = await call(
        'Vercel',
        `https://api.vercel.com/v1/billing/charges?${who}&from=${isoDay(t - DAY)}T00:00:00.000Z&to=${isoDay(until)}T00:00:00.000Z`,
        { headers: { Authorization: `Bearer ${key}` } },
      )
      sum += vercelCost(parseFocusRecords(await res.text()), isoDay(t), isoDay(to), cfg.filter)
    }
    out.push(usd(month, sum))
  }
  return out
}

/** Koszt (po rabatach) i minuty Actions z raportu GitHub; filtr po nazwie repozytorium z właścicielem albo bez. */
export function githubMonth(items: Json[], month: string, filter?: string): MonthCost {
  const keep = new Set(listOf(filter).map(r => r.split('/').pop()!))
  let sum = 0
  let minutes = 0
  for (const i of items) {
    const repo = String(i.repositoryName ?? '')
      .toLowerCase()
      .split('/')
      .pop()!
    if (keep.size && !keep.has(repo)) continue
    sum += num(i.netAmount)
    if (/^minutes?$/i.test(String(i.unitType ?? ''))) minutes += num(i.quantity)
  }
  return usd(month, sum, minutes, 'minuty')
}

async function github(key: string, cfg: ServiceConfig, months: string[]): Promise<MonthCost[]> {
  const acc = encodeURIComponent(cfg.account ?? '')
  const headers = {
    Authorization: `Bearer ${key}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2026-03-10',
    'User-Agent': 'MiSK',
  }
  const kind = await json(await call('GitHub', `https://api.github.com/users/${acc}`, { headers }))
  const base = kind.type === 'Organization' ? `organizations/${acc}` : `users/${acc}`
  const out: MonthCost[] = []
  for (const month of months) {
    const [y, m] = month.split('-').map(Number)
    const d = await json(
      await call('GitHub', `https://api.github.com/${base}/settings/billing/usage?year=${y}&month=${m}`, { headers }),
    )
    out.push(githubMonth(rows(d.usageItems), month, cfg.filter))
  }
  return out
}

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex')
const hmac = (k: string | Buffer, s: string) => createHmac('sha256', k).update(s, 'utf8').digest()

/** Podpis AWS Signature V4 dla zapytania POST / (tylko Cost Explorer, region us-east-1). */
export function awsHeaders(
  id: string,
  secret: string,
  target: string,
  body: string,
  now: Date,
): Record<string, string> {
  const host = 'ce.us-east-1.amazonaws.com'
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = stamp.slice(0, 8)
  const type = 'application/x-amz-json-1.1'
  const signed = 'content-type;host;x-amz-date;x-amz-target'
  const canonical = `POST\n/\n\ncontent-type:${type}\nhost:${host}\nx-amz-date:${stamp}\nx-amz-target:${target}\n\n${signed}\n${sha(body)}`
  const scope = `${day}/us-east-1/ce/aws4_request`
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secret}`, day), 'us-east-1'), 'ce'), 'aws4_request')
  const signature = hmac(signingKey, `AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${sha(canonical)}`).toString('hex')
  return {
    'Content-Type': type,
    'X-Amz-Date': stamp,
    'X-Amz-Target': target,
    Authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${signed}, Signature=${signature}`,
  }
}

async function aws(key: string, cfg: ServiceConfig, months: string[]): Promise<MonthCost[]> {
  const sorted = [...months].sort()
  const [tagKey, ...tagValue] = (cfg.filter ?? '').split('=')
  // Jedno (płatne) zapytanie na wszystkie miesiące naraz
  const body = JSON.stringify({
    TimePeriod: { Start: `${sorted[0]}-01`, End: `${shiftMonth(sorted[sorted.length - 1], 1)}-01` },
    Granularity: 'MONTHLY',
    Metrics: ['UnblendedCost'],
    ...(cfg.filter ? { Filter: { Tags: { Key: tagKey.trim(), Values: [tagValue.join('=').trim()] } } } : {}),
  })
  const headers = awsHeaders(cfg.account ?? '', key, 'AWSInsightsIndexService.GetCostAndUsage', body, new Date())
  const d = await json(
    await call('Amazon AWS', 'https://ce.us-east-1.amazonaws.com/', { method: 'POST', headers, body }),
  )
  const byMonth = new Map<string, MonthCost>()
  for (const r of rows(d.ResultsByTime)) {
    const month = String((r.TimePeriod as Json)?.Start ?? '').slice(0, 7)
    const cost = (r.Total as Record<string, Json>)?.UnblendedCost
    byMonth.set(month, { ...usd(month, num(cost?.Amount)), currency: String(cost?.Unit ?? 'USD') })
  }
  return months.map(m => byMonth.get(m) ?? usd(m, 0))
}

/** Wszystkie strony raportu dziennego (OpenAI i Anthropic mają tę samą zasadę: has_more + next_page). */
async function pages(label: string, url: string, headers: Record<string, string>): Promise<Json[]> {
  const out: Json[] = []
  let page: string | null = null
  for (let i = 0; i < 40; i++) {
    const d: Json = await json(await call(label, page ? `${url}&page=${encodeURIComponent(page)}` : url, { headers }))
    for (const b of rows(d.data)) out.push(...rows(b.results))
    page = d.has_more && typeof d.next_page === 'string' ? d.next_page : null
    if (!page) return out
  }
  throw new ProviderError(`${label}: raport jest za długi, zawęź go w polu filtra`)
}

/** Suma pól z wyników raportu; z filtrem tylko wskazane projekty / obszary robocze (`idKey`). */
export function sumResults(results: Json[], idKey: string, filter: string | undefined, value: (r: Json) => number) {
  const keep = new Set(listOf(filter))
  return results.reduce(
    (s, r) => (keep.size && !keep.has(String(r[idKey] ?? 'default').toLowerCase()) ? s : s + value(r)),
    0,
  )
}

async function openai(key: string, cfg: ServiceConfig, months: string[]): Promise<MonthCost[]> {
  const headers = { Authorization: `Bearer ${key}` }
  const out: MonthCost[] = []
  for (const month of months) {
    const q = `start_time=${monthStart(month) / 1000}&end_time=${monthStart(shiftMonth(month, 1)) / 1000}&bucket_width=1d&limit=31&group_by=project_id`
    const base = 'https://api.openai.com/v1/organization'
    const costs = await pages('OpenAI', `${base}/costs?${q}`, headers)
    const usage = await pages('OpenAI', `${base}/usage/completions?${q}`, headers)
    if (cfg.filter && costs.length && costs.every(r => !r.project_id))
      throw new ProviderError('OpenAI nie podał podziału kosztów na projekty. Usuń filtr albo wpisz kwotę ręcznie.')
    out.push(
      usd(
        month,
        sumResults(costs, 'project_id', cfg.filter, r => num((r.amount as Json)?.value)),
        sumResults(usage, 'project_id', cfg.filter, r => num(r.input_tokens) + num(r.output_tokens)),
        'tokeny',
      ),
    )
  }
  return out
}

/** Tokeny z wiersza raportu Claude: wejście (także z pamięci podręcznej) + wyjście. */
export function claudeTokens(r: Json): number {
  const created = (r.cache_creation ?? {}) as Json
  return (
    num(r.uncached_input_tokens) +
    num(r.cache_read_input_tokens) +
    num(created.ephemeral_1h_input_tokens) +
    num(created.ephemeral_5m_input_tokens) +
    num(r.output_tokens)
  )
}

async function anthropic(key: string, cfg: ServiceConfig, months: string[]): Promise<MonthCost[]> {
  const headers = { 'x-api-key': key, 'anthropic-version': '2026-10-21' }
  const out: MonthCost[] = []
  for (const month of months) {
    const q = `starting_at=${month}-01T00:00:00Z&ending_at=${shiftMonth(month, 1)}-01T00:00:00Z&bucket_width=1d&limit=31&group_by%5B%5D=workspace_id`
    const base = 'https://api.anthropic.com/v1/organizations'
    const costs = await pages('Anthropic', `${base}/cost_report?${q}`, headers)
    const usage = await pages('Anthropic', `${base}/usage_report/messages?${q}`, headers)
    out.push(
      usd(
        month,
        // Kwoty są w centach
        sumResults(costs, 'workspace_id', cfg.filter, r => num(r.amount)) / 100,
        sumResults(usage, 'workspace_id', cfg.filter, claudeTokens),
        'tokeny',
      ),
    )
  }
  return out
}

/** Faktura DigitalOcean za miesiąc, a dla bieżącego podgląd „od początku miesiąca”. */
export function digitalOceanMonth(d: Json, month: string): MonthCost {
  const all = [...rows(d.invoices), (d.invoice_preview ?? {}) as Json]
  return usd(month, num(all.find(i => i.invoice_period === month)?.amount))
}

async function digitalocean(key: string, _cfg: ServiceConfig, months: string[]): Promise<MonthCost[]> {
  const d = await json(
    await call('DigitalOcean', 'https://api.digitalocean.com/v2/customers/my/invoices?per_page=200', {
      headers: { Authorization: `Bearer ${key}` },
    }),
  )
  return months.map(m => digitalOceanMonth(d, m))
}

const FETCHERS: Partial<
  Record<ProviderKey, (key: string, cfg: ServiceConfig, months: string[]) => Promise<MonthCost[]>>
> = { vercel, github, aws, openai, anthropic, digitalocean }

export async function fetchProviderCosts(
  provider: ProviderKey,
  key: string,
  cfg: ServiceConfig,
  months: string[],
): Promise<MonthCost[]> {
  const f = FETCHERS[provider]
  if (!f) throw new ProviderError('Ten portal nie ma jeszcze automatycznego pobierania')
  return f(key, cfg, months)
}
