import { officeClientIds, officeCompanyIds, verifiedOfficeIds } from '@/lib/office-commission/server'
import { MISK_PLATFORM_COMPANY_ID } from '@/lib/platform/misk-company'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { billingCompany } from '@/lib/billing/seller'
import { getPricing, getUsage, usageLines, USAGE_ITEMS, type UsageCounts, type UsageItem } from '@/lib/billing/usage'
import { applyNgoPlan } from '@/lib/billing/ngo-plan'
import { ngoPlanForCompany } from '@/lib/billing/ngo-plan-server'
import { companyFootprint } from '@/lib/billing/company-footprint'
import { unitCostRows, type UnitCostRow } from '@/lib/billing/unit-costs'
import { cleanCostModel, computePrices, DEFAULT_COST_MODEL, type CostModel } from '@/lib/billing/cost-model'
import {
  marginReport,
  companyMailDomain,
  independentAccountants,
  officeClientCounts,
  officeLinks,
  promoAmount,
  packageCharge,
  packageInMonth,
  effectivePackage,
  officeClientPromotion,
  withFreeTrial,
  type CompanyPackage,
  type CompanyPromotion,
  type PackageCharge,
  type MarginReport,
  type MembershipRow,
} from './core'
import { companyPackages, listPackagePrices, listPackages } from './packages'
import { servicePanelRequires2fa } from './access'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Dane panelu „Obsługa programu MiSK”. Zwracamy wyłącznie to, co potrzebne do faktury za program:
 * nazwę, NIP, rodzaj konta, biuro, liczniki zużycia i kwotę. Żadnych faktur, dokumentów ani banku firm.
 */

export interface ServiceClientRow {
  /** Id firmy; dla księgowej bez firmy biura w MiSK: „osoba:<id użytkownika>”. */
  id: string
  name: string
  nip: string | null
  kind: 'firma' | 'biuro' | 'demo'
  since: string | null
  offices: { id: string; name: string }[]
  /** Biuro: ilu ma klientów w MiSK. */
  office_clients: number
  usage: UsageCounts
  amount: number | null
  /** Kwota przed promocją (gdy promocja ją zmienia). */
  amount_before_promo: number | null
  promotion: CompanyPromotion | null
  /** Pakiet MiSK firmy (etap 2); null = nieustawiony. */
  package: (CompanyPackage & { name: string }) | null
  /** Ile Goldfish fakturuje za pakiet w tym miesiącu. */
  package_charge: PackageCharge | null
  /** Pakiet obowiązujący dziś (okres próbny, wybrany albo 0 zł). */
  effective: { code: string; name: string; trial_until: string | null } | null
  schedule: { id: string; active: boolean; next_run: string } | null
  /** Biuro bez konta firmy w MiSK (księgowa zaproszona do firm klientów); domena e-maila, gdy firmowa. */
  person?: { email_domain: string | null }
}

const ZERO_USAGE: UsageCounts = {
  subscription: 0,
  sales_invoices: 0,
  ksef_invoices: 0,
  cost_invoices: 0,
  whatsapp_in: 0,
  whatsapp_out: 0,
  whatsapp_notification: 0,
  whatsapp_marketing: 0,
  ai_input_tokens: 0,
  ai_output_tokens: 0,
  ai_tokens: 0,
  storage_bytes: 0,
}

async function fetchAll<T>(
  page: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await page(offset, offset + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

export async function serviceClients(month: string) {
  const db = createServiceRoleClient()
  const seller = await billingCompany()
  const [companies, members, pricing, schedulesRes, promosRes] = await Promise.all([
    fetchAll<{
      id: string
      name: string
      nip: string | null
      is_demo: boolean | null
      created_at: string | null
      accounting_records?: string | null
    }>((a, b) =>
      db
        .from('companies')
        .select('id, name, nip, is_demo, created_at, accounting_records')
        .is('deleted_at', null)
        .neq('id', MISK_PLATFORM_COMPANY_ID)
        .order('name')
        .order('id')
        .range(a, b),
    ),
    fetchAll<MembershipRow>((a, b) =>
      db.from('company_users').select('user_id, company_id, role').order('id').range(a, b),
    ),
    seller ? getPricing(seller.id) : Promise.resolve(null),
    seller
      ? allRows(
          db
            .from('recurring_invoices')
            .select('id, active, next_run, usage_company_id, usage_items')
            .eq('company_id', seller.id)
            .not('usage_company_id', 'is', null),
        )
      : Promise.resolve({
          data: [] as {
            id: string
            active: boolean
            next_run: string
            usage_company_id: string | null
            usage_items: string[] | null
          }[],
        }),
    db.from('misk_company_promotions').select('company_id, code, free_until, discount_pct, discount_until'),
  ])
  const [pkgList, assigned, prices] = await Promise.all([listPackages(), companyPackages(), listPackagePrices()])
  const today = new Date().toISOString().slice(0, 10)
  const pkgByCode = new Map(pkgList.map(p => [p.code, p]))
  const promos = new Map<string, CompanyPromotion>()
  for (const p of (promosRes.data ?? []) as (CompanyPromotion & { company_id: string })[]) {
    promos.set(p.company_id, {
      code: p.code,
      free_until: p.free_until,
      discount_pct: Number(p.discount_pct) || 0,
      discount_until: p.discount_until,
    })
  }
  const ids = new Set(companies.map(c => c.id))
  const names = new Map(companies.map(c => [c.id, c.name]))
  const links = officeLinks(
    members.map(m => ({ user_id: String(m.user_id), company_id: String(m.company_id), role: String(m.role) })),
  )
  const counts = officeClientCounts(links, ids)
  const officeStatus = await verifiedOfficeIds(db).catch(() => new Map<string, string>())
  // Także biuro świeżo po rejestracji, bez klientów
  const officeClients = await officeClientIds(db, [...ids]).catch(() => new Set<string>())
  const officeAccounts = await officeCompanyIds(db, [...ids]).catch(() => new Set<string>())
  // Księgowe, których biuro nie ma konta firmy w MiSK – też są biurami (np. księgowa z biura zaproszona do klientów).
  const loners = new Map(
    [
      ...independentAccountants(
        members.map(m => ({ user_id: String(m.user_id), company_id: String(m.company_id), role: String(m.role) })),
      ),
    ]
      .map(([u, cs]) => [u, cs.filter(c => ids.has(c))] as const)
      .filter(([, cs]) => cs.length > 0),
  )
  const lonerUsers = new Map<string, { name: string | null; email: string | null; created_at: string | null }>()
  if (loners.size) {
    const { data } = await db
      .from('users')
      .select('id, name, email, created_at')
      .in('id', [...loners.keys()])
    for (const u of data ?? []) lonerUsers.set(String(u.id), u)
  }
  const lonerName = (u: string) => {
    const p = lonerUsers.get(u)
    const dom = companyMailDomain(p?.email)
    return [p?.name?.trim() || p?.email || 'Księgowa', dom && `(${dom})`].filter(Boolean).join(' ')
  }
  const lonerOf = new Map<string, string[]>()
  for (const [u, cs] of loners) for (const c of cs) lonerOf.set(c, [...(lonerOf.get(c) ?? []), u])
  const schedules = new Map<string, { id: string; active: boolean; next_run: string; usage_items: string[] | null }>()
  for (const s of schedulesRes.data ?? []) if (s.usage_company_id) schedules.set(s.usage_company_id, s)

  const rows: ServiceClientRow[] = []
  for (let i = 0; i < companies.length; i += 8) {
    const chunk = await Promise.all(
      companies.slice(i, i + 8).map(async c => {
        const [usage, plan] = await Promise.all([
          getUsage(c.id, month),
          c.accounting_records === 'uepik' ? ngoPlanForCompany(c.id, month) : Promise.resolve(null),
        ])
        const sched = schedules.get(c.id) ?? null
        const items = (sched?.usage_items as UsageItem[] | null) ?? [...USAGE_ITEMS]
        const billed = pricing ? applyNgoPlan(usage, pricing, plan) : null
        const amount = billed
          ? Math.round(
              usageLines(items, billed.usage, billed.pricing, month).reduce(
                (a, l) => a + l.quantity * l.unit_price,
                0,
              ) * 100,
            ) / 100
          : null
        const officeIds = (links.get(c.id) ?? []).filter(o => ids.has(o))
        const st = officeStatus.get(c.id)
        const kind: ServiceClientRow['kind'] = c.is_demo
          ? 'demo'
          : officeAccounts.has(c.id) || ((counts.get(c.id) ?? 0) > 0 && st !== 'own_accountant' && st !== 'rejected')
            ? 'biuro'
            : 'firma'
        // Biuro płaci 11% od swoich faktur bez rabatu – promocja dotyczy tylko pakietu firmy.
        const trial = kind === 'firma' ? withFreeTrial(promos.get(c.id) ?? null, c.created_at) : null
        const promotion = officeClients.has(c.id) ? officeClientPromotion(trial) : trial
        const base = c.is_demo ? 0 : amount
        const after = base == null ? null : promoAmount(base, month, promotion)
        const cp = kind === 'firma' ? assigned.get(c.id) : undefined
        const pkg = cp ? pkgByCode.get(cp.package_code) : undefined
        const pkgRow = cp && pkg ? { ...cp, name: pkg.name } : null
        const charge =
          cp && pkg
            ? packageCharge(month, packageInMonth(pkg, prices, month), cp, promotion, officeClients.has(c.id))
            : null
        const eff = kind === 'firma' ? effectivePackage(today, cp ?? null, promotion) : null
        const effective = eff
          ? { code: eff.code, name: pkgByCode.get(eff.code)?.name ?? eff.code, trial_until: eff.trial_until }
          : null
        const row: ServiceClientRow = {
          id: c.id,
          name: c.name,
          nip: c.nip,
          kind,
          since: c.created_at ? c.created_at.slice(0, 10) : null,
          offices: [
            ...officeIds.map(o => ({ id: o, name: names.get(o) ?? '' })),
            ...(lonerOf.get(c.id) ?? []).map(u => ({ id: `osoba:${u}`, name: lonerName(u) })),
          ],
          office_clients: counts.get(c.id) ?? 0,
          usage,
          amount: after,
          amount_before_promo: after !== base ? base : null,
          promotion,
          package: pkgRow,
          package_charge: charge,
          effective,
          schedule: sched ? { id: sched.id, active: sched.active, next_run: sched.next_run } : null,
        }
        return row
      }),
    )
    rows.push(...chunk)
  }
  for (const [u, cs] of loners) {
    const p = lonerUsers.get(u)
    rows.push({
      id: `osoba:${u}`,
      name: lonerName(u),
      nip: null,
      kind: 'biuro',
      since: p?.created_at ? p.created_at.slice(0, 10) : null,
      offices: [],
      office_clients: cs.length,
      usage: ZERO_USAGE,
      amount: null,
      amount_before_promo: null,
      promotion: null,
      package: null,
      package_charge: null,
      effective: null,
      schedule: null,
      person: { email_domain: companyMailDomain(p?.email) },
    })
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  return { month, seller, rows }
}

const COST_SETTING = 'billing_cost_model'

async function costModel(): Promise<CostModel> {
  const { data } = await createServiceRoleClient()
    .from('system_settings')
    .select('value')
    .eq('key', COST_SETTING)
    .maybeSingle()
  try {
    return data?.value ? cleanCostModel(JSON.parse(data.value)) : DEFAULT_COST_MODEL
  } catch {
    return DEFAULT_COST_MODEL
  }
}

/** Średni koszt pytania do MiSKi z ostatnich 30 dni (faktyczny koszt z AI Gateway zapisany przy pytaniu). */
async function miskaQuestionCost() {
  const { data, error } = await createServiceRoleClient()
    .from('ai_assistant_usage')
    .select('channel, cost_usd')
    .gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
    .not('cost_usd', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1000)
  if (error) throw new Error(error.message)
  const avg = (channel: string) => {
    const costs = (data ?? []).filter(r => r.channel === channel).map(r => Number(r.cost_usd))
    return costs.length ? { avg_usd: costs.reduce((a, c) => a + c, 0) / costs.length, count: costs.length } : null
  }
  return { app: avg('app'), whatsapp: avg('whatsapp') }
}

const ZERO_VOLUMES = { sales_invoice: 0, cost_invoice: 0, whatsapp_in: 0, whatsapp_out: 0, ai_1k_tokens: 0 }

/** Koszty i marże w miesiącu: przychód wg cennika, rzeczywiste koszty dostawców, koszty stałe. */
export async function serviceMargins(month: string): Promise<{
  month: string
  report: MarginReport
  model: CostModel
  unit_costs: UnitCostRow[]
  usd_pln: number
  rate_source: string
  companies: number
  totals: { ai_tokens: number; messages: number; invoices: number; stored_bytes: number; db_available: boolean }
}> {
  const seller = await billingCompany()
  const [fp, model, pricing, question] = await Promise.all([
    companyFootprint(month),
    costModel(),
    seller ? getPricing(seller.id) : Promise.resolve(null),
    miskaQuestionCost(),
  ])
  const rows = fp.rows.filter(r => !r.company.is_demo)
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + (f(r) || 0), 0)
  const qty = {
    subscription: sum(r => r.usage.subscription),
    sales_invoices: sum(r => r.usage.sales_invoices),
    ksef_invoices: sum(r => r.usage.ksef_invoices),
    cost_invoices: sum(r => r.usage.cost_invoices),
    whatsapp_in: sum(r => r.usage.whatsapp_in),
    whatsapp_out: sum(r => r.usage.whatsapp_out),
    whatsapp_notification: sum(r => r.usage.whatsapp_notification),
    whatsapp_marketing: sum(r => r.usage.whatsapp_marketing),
    ai_tokens: sum(r => r.usage.ai_tokens),
    storage_bytes: sum(r => r.usage.storage_bytes),
  }
  const stored = sum(r => r.files.total_bytes + (r.db?.bytes ?? 0))
  const messagesCount = sum(r => r.messages.sms + r.messages.whatsapp)
  // kurs z raportu (NBP) zamiast ręcznego z kalkulatora, żeby koszty były z tego samego dnia
  const m = { ...model, usd_pln: fp.usd_pln || model.usd_pln }
  const fixed = computePrices(m, ZERO_VOLUMES)
  const report = marginReport({
    qty,
    pricing: pricing ?? {
      subscription_price: 0,
      sales_invoice_price: 0,
      ksef_invoice_price: 0,
      cost_invoice_price: 0,
      whatsapp_in_price: 0,
      whatsapp_out_price: 0,
      whatsapp_notification_price: 0,
      whatsapp_marketing_price: 0,
      ai_1k_tokens_price: 0,
      storage_gb_price: 0,
    },
    ai_cost_pln: sum(r => r.ai.pln),
    messages_cost_pln: sum(r => r.messages.provider_cost),
    messages_count: messagesCount,
    stored_bytes: stored,
    model: m,
    fixed_pln: fixed.server_pln + fixed.ai_untracked_pln + fixed.work_pln + fixed.other_pln,
  })
  return {
    month,
    report,
    model: m,
    unit_costs: unitCostRows(m.usd_pln, question),
    usd_pln: fp.usd_pln,
    rate_source: fp.rate_source,
    companies: rows.length,
    totals: {
      ai_tokens: qty.ai_tokens,
      messages: messagesCount + qty.whatsapp_in + qty.whatsapp_out + qty.whatsapp_notification + qty.whatsapp_marketing,
      invoices: qty.sales_invoices + qty.ksef_invoices + qty.cost_invoices,
      stored_bytes: stored,
      db_available: fp.db_available,
    },
  }
}

// ---------------------------------------------------------------- osoby z dostępem

export async function listOperators() {
  const db = createServiceRoleClient()
  const { data, error } = await db.from('misk_service_operators').select('user_id, created_at').order('created_at')
  if (error) throw new Error(error.message)
  const ids = (data ?? []).map(r => String(r.user_id))
  if (!ids.length) return []
  const { data: users } = await db.from('users').select('id, name, email, totp_enabled_at').in('id', ids)
  const byId = new Map((users ?? []).map(u => [String(u.id), u]))
  return (data ?? []).map(r => {
    const u = byId.get(String(r.user_id))
    return {
      user_id: String(r.user_id),
      name: String(u?.name ?? ''),
      email: String(u?.email ?? ''),
      has_2fa: !!u?.totp_enabled_at,
      requires_2fa: servicePanelRequires2fa(),
      since: String(r.created_at ?? '').slice(0, 10),
    }
  })
}
