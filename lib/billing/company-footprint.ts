import { createServiceRoleClient } from '@/lib/supabase/server'
import { miskaCostReport } from '@/lib/si-msk/cost-report'
import { costUsd } from '@/lib/si-msk/pricing'
import { billingCompany } from '@/lib/billing/seller'
import {
  countedPeriod,
  getPricing,
  getUsage,
  periodOf,
  usageLines,
  USAGE_ITEMS,
  type UsageCounts,
} from '@/lib/billing/usage'
import { applyNgoPlan } from '@/lib/billing/ngo-plan'
import { ngoPlanForCompany } from '@/lib/billing/ngo-plan-server'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Zużycie zasobów per firma w miesiącu (superadmin → /nimda/zuzycie-firm), w jednej tabeli:
 * - AI: tokeny MiSKi (ai_assistant_usage) i innych funkcji AI (ai_token_usage) z kosztem wg lib/si-msk/pricing.ts,
 * - pliki: ile bajtów firma dodała w miesiącu i ile trzyma łącznie (company_storage_bytes),
 * - transfer plików: pełne pliki i lekkie podglądy oddane przez /api/files w miesiącu (company_file_transfer),
 * - baza danych: wiersze i bajty firmy we wszystkich tabelach z company_id (company_data_size, stan na dziś),
 * - WhatsApp z MiSKą (whatsapp_messages) oraz wiadomości firmy do jej klientów (customer_messages: SMS/WhatsApp/e-mail),
 * - szacowana kwota zużycia wg cennika z /nimda/rozliczenia.
 * Liczniki dokumentów i WhatsAppa biorą się z tego samego getUsage, co faktury cykliczne – nic się nie dubluje.
 */

export interface TableSize {
  table: string
  rows: number
  bytes: number
}

export interface CompanyFootprint {
  company: { id: string; name: string; nip: string | null; is_demo: boolean }
  usage: UsageCounts
  ai: { questions: number; tokens: number; pln: number; unpriced: boolean }
  files: { month_bytes: number; total_bytes: number }
  /** Transfer plików w miesiącu (otwarcia przez /api/files); null, gdy migracja licznika jeszcze nie weszła */
  transfer: { original_bytes: number; original_count: number; preview_bytes: number; preview_count: number } | null
  db: { rows: number; bytes: number; top: TableSize[] } | null
  messages: { sms: number; whatsapp: number; email: number; price: number; provider_cost: number }
  amount: number | null
}

export interface FootprintReport {
  month: string
  usd_pln: number
  rate_source: 'nbp' | 'fallback'
  db_available: boolean
  transfer_available: boolean
  rows: CompanyFootprint[]
}

const missing = (m: string) => /does not exist|Could not find the (table|function)|schema cache/i.test(m)

async function fetchAll<T>(
  page: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const out: T[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await page(offset, offset + 999)
    if (error) {
      if (missing(error.message)) return out
      throw new Error(error.message)
    }
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

async function storageUntil(companyId: string, until: string): Promise<number> {
  const { data, error } = await createServiceRoleClient().rpc('company_storage_bytes', {
    p_company: companyId,
    p_until: `${until}T00:00:00Z`,
  })
  if (error) {
    if (missing(error.message)) return 0
    throw new Error(error.message)
  }
  return Number(data ?? 0)
}

/** Rozmiar danych firm w bazie; null, gdy funkcja jeszcze nie istnieje (migracja nie weszła) albo nie zdążyła. */
async function dataSizes(): Promise<Map<string, { rows: number; bytes: number; top: TableSize[] }> | null> {
  const { data, error } = await createServiceRoleClient().rpc('company_data_size')
  if (error) {
    // Bardzo duża baza: liczenie wszystkich tabel nie mieści się w limicie czasu zapytania – raport bez tej kolumny
    if (missing(error.message) || /statement timeout/i.test(error.message)) return null
    throw new Error(error.message)
  }
  const out = new Map<string, { rows: number; bytes: number; top: TableSize[] }>()
  for (const r of (data ?? []) as {
    company_id: string
    row_count: number
    row_bytes: number
    top_tables: TableSize[] | null
  }[]) {
    out.set(r.company_id, {
      rows: Number(r.row_count ?? 0),
      bytes: Number(r.row_bytes ?? 0),
      top: (r.top_tables ?? []).map(t => ({ table: t.table, rows: Number(t.rows ?? 0), bytes: Number(t.bytes ?? 0) })),
    })
  }
  return out
}

type Transfer = NonNullable<CompanyFootprint['transfer']>

/** Transfer plików firm w miesiącu; null, gdy tabeli jeszcze nie ma (migracja nie weszła). */
async function fileTransfers(month: string): Promise<Map<string, Transfer> | null> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('company_file_transfer')
      .select('company_id, original_bytes, original_count, preview_bytes, preview_count')
      .eq('month', `${month}-01`),
    { key: ['company_id', 'month'] },
  )
  if (error) {
    if (missing(error.message)) return null
    throw new Error(error.message)
  }
  const out = new Map<string, Transfer>()
  for (const r of (data ?? []) as ({ company_id: string } & Transfer)[]) {
    out.set(r.company_id, {
      original_bytes: Number(r.original_bytes ?? 0),
      original_count: Number(r.original_count ?? 0),
      preview_bytes: Number(r.preview_bytes ?? 0),
      preview_count: Number(r.preview_count ?? 0),
    })
  }
  return out
}

export async function companyFootprint(month: string): Promise<FootprintReport> {
  const supabase = createServiceRoleClient()
  const p = periodOf(month)

  const [companiesRes, seller, cost, otherAi, msgs, sizes, transfers] = await Promise.all([
    allRows(
      supabase
        .from('companies')
        .select('id, name, nip, is_demo, accounting_records')
        .is('deleted_at', null)
        .order('name'),
    ),
    billingCompany(),
    miskaCostReport(month),
    fetchAll<{
      company_id: string | null
      model: string | null
      input_tokens: number | null
      output_tokens: number | null
    }>((a, b) =>
      supabase
        .from('ai_token_usage')
        .select('company_id, model, input_tokens, output_tokens')
        .gte('created_at', countedPeriod(p).from)
        .lt('created_at', p.to)
        .order('created_at')
        .order('id')
        .range(a, b),
    ),
    fetchAll<{ company_id: string; channel: string; bill_price: number | null; provider_cost: number | null }>((a, b) =>
      supabase
        .from('customer_messages')
        .select('company_id, channel, bill_price, provider_cost')
        .eq('direction', 'out')
        .gte('created_at', p.from)
        .lt('created_at', p.to)
        .order('created_at')
        .order('id')
        .range(a, b),
    ).catch(async () =>
      // starsza baza bez kolumn rozliczeniowych (migracja komunikacji) – liczymy same wiadomości
      fetchAll<{ company_id: string; channel: string; bill_price: number | null; provider_cost: number | null }>(
        (a, b) =>
          supabase
            .from('customer_messages')
            .select('company_id, channel')
            .eq('direction', 'out')
            .gte('created_at', p.from)
            .lt('created_at', p.to)
            .order('created_at')
            .order('id')
            .range(a, b) as never,
      ),
    ),
    dataSizes(),
    fileTransfers(month),
  ])
  if (companiesRes.error) throw new Error(companiesRes.error.message)
  const pricing = seller ? await getPricing(seller.id) : null
  const rate = cost.rate.usd_pln

  const miska = new Map(cost.companies.map(c => [c.company_id, c]))
  const other = new Map<string, { tokens: number; usd: number; unpriced: boolean }>()
  for (const r of otherAi) {
    if (!r.company_id) continue
    const inp = Number(r.input_tokens ?? 0)
    const out = Number(r.output_tokens ?? 0)
    const o = other.get(r.company_id) ?? { tokens: 0, usd: 0, unpriced: false }
    const usd = costUsd(r.model, inp, out)
    o.tokens += inp + out
    if (usd === null) o.unpriced = o.unpriced || inp + out > 0
    else o.usd += usd
    other.set(r.company_id, o)
  }
  const messages = new Map<string, CompanyFootprint['messages']>()
  for (const m of msgs) {
    const o = messages.get(m.company_id) ?? { sms: 0, whatsapp: 0, email: 0, price: 0, provider_cost: 0 }
    if (m.channel === 'sms') o.sms++
    else if (m.channel === 'whatsapp') o.whatsapp++
    else if (m.channel === 'email') o.email++
    o.price += Number(m.bill_price ?? 0)
    o.provider_cost += Number(m.provider_cost ?? 0)
    messages.set(m.company_id, o)
  }

  const list = companiesRes.data ?? []
  const rows: CompanyFootprint[] = []
  for (let i = 0; i < list.length; i += 8) {
    const chunk = await Promise.all(
      list.slice(i, i + 8).map(async c => {
        const [usage, before, plan] = await Promise.all([
          getUsage(c.id, month),
          storageUntil(c.id, p.from),
          c.accounting_records === 'uepik' ? ngoPlanForCompany(c.id, month) : Promise.resolve(null),
        ])
        const m = miska.get(c.id)
        const o = other.get(c.id)
        const usd = (m?.usd ?? 0) + (o?.usd ?? 0)
        const billed = pricing ? applyNgoPlan(usage, pricing, plan) : null
        const amount = billed
          ? Math.round(
              usageLines([...USAGE_ITEMS], billed.usage, billed.pricing, month).reduce(
                (a, l) => a + l.quantity * l.unit_price,
                0,
              ) * 100,
            ) / 100
          : null
        const msg = messages.get(c.id) ?? { sms: 0, whatsapp: 0, email: 0, price: 0, provider_cost: 0 }
        return {
          company: { id: c.id, name: c.name, nip: c.nip, is_demo: !!c.is_demo },
          usage,
          ai: {
            questions: m?.questions ?? 0,
            tokens: usage.ai_tokens,
            pln: Math.round(usd * rate * 100) / 100,
            unpriced: !!(m?.unpriced || o?.unpriced),
          },
          files: { month_bytes: Math.max(0, usage.storage_bytes - before), total_bytes: usage.storage_bytes },
          transfer: transfers
            ? (transfers.get(c.id) ?? { original_bytes: 0, original_count: 0, preview_bytes: 0, preview_count: 0 })
            : null,
          db: sizes ? (sizes.get(c.id) ?? { rows: 0, bytes: 0, top: [] }) : null,
          messages: {
            ...msg,
            price: Math.round(msg.price * 100) / 100,
            provider_cost: Math.round(msg.provider_cost * 100) / 100,
          },
          amount,
        } satisfies CompanyFootprint
      }),
    )
    rows.push(...chunk)
  }
  return {
    month,
    usd_pln: rate,
    rate_source: cost.rate.source,
    db_available: sizes !== null,
    transfer_available: transfers !== null,
    rows,
  }
}
