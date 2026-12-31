import { ownerAdminCompanyIds, requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { outOfTime } from '@/lib/cron/partial'
import { demoCompanySet } from '@/lib/demo/guard'
import { demoOutboundBlocked } from '@/lib/demo/outbound'
import { fetchHomeRate } from '@/lib/invoicing/fx-rate'
import { HOME_CURRENCY } from '@/lib/country'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isTeamAdminRole } from '@/lib/team'
import {
  fixedMonths,
  keyHint,
  providerDef,
  providerKeyOf,
  shiftMonth,
  type ProjectServicesData,
  type SecretView,
  type ServiceConfig,
  type ServiceCost,
  type ServiceFields,
  type ServiceView,
} from './core'
import { fetchProviderCosts, ProviderError } from './providers'
import { projectServiceSealer } from './secret'
import { todayInCountry } from '@/lib/today'

/** Projekty informatyczne – część serwerowa: odczyt i zapis usług, kosztów miesięcznych i kluczy, pobieranie z portali. */

export interface ServiceRow extends ServiceFields {
  id: string
  company_id: string
  project_id: string
  api_key_enc: string | null
  api_key_hint: string | null
  last_sync_at: string | null
  last_sync_error: string | null
}

const db = () => createServiceRoleClient()
const currentMonth = () => todayInCountry().slice(0, 7)
const today = () => todayInCountry()

/**
 * Klucze i hasła: tylko Właściciel i Administrator TEJ firmy. Superadmin MiSK widzi je wyłącznie w firmie,
 * w której sam jest Właścicielem albo Administratorem; w „Widoku jako użytkownik” nigdy.
 */
export async function canManageSecrets(companyId: string, access: CompanyAccess): Promise<boolean> {
  if (access.previewBy) return false
  if (!access.isSuperAdmin) return isTeamAdminRole(access.role)
  return (await ownerAdminCompanyIds(access.user.id)).includes(companyId)
}

export async function loadService(projectId: string, serviceId: string): Promise<ServiceRow | null> {
  const { data } = await db()
    .from('project_services')
    .select('*')
    .eq('id', serviceId)
    .eq('project_id', projectId)
    .maybeSingle()
  return (data as ServiceRow | null) ?? null
}

/** Usługa bez zaszyfrowanego klucza – tylko to może wyjść z serwera. */
export function toServiceView(r: ServiceRow): ServiceView {
  return {
    id: r.id,
    provider: providerKeyOf(r.provider),
    name: r.name,
    category: r.category,
    panel_url: r.panel_url,
    account_login: r.account_login,
    notes: r.notes,
    status: r.status,
    cost_mode: r.cost_mode,
    fixed_amount: r.fixed_amount === null ? null : Number(r.fixed_amount),
    fixed_period: r.fixed_period,
    fixed_since: r.fixed_since,
    currency: r.currency,
    renewal_date: r.renewal_date,
    config: r.config ?? {},
    has_key: !!r.api_key_enc,
    api_key_hint: r.api_key_hint,
    last_sync_at: r.last_sync_at,
    last_sync_error: r.last_sync_error,
  }
}

export const toCost = (r: Record<string, unknown>): ServiceCost => ({
  service_id: String(r.service_id),
  month: String(r.month).slice(0, 7),
  amount: Number(r.amount) || 0,
  currency: String(r.currency),
  fx_rate: r.fx_rate === null ? null : Number(r.fx_rate),
  usage_quantity: r.usage_quantity === null ? null : Number(r.usage_quantity),
  usage_unit: (r.usage_unit as string) ?? null,
  note: (r.note as string) ?? null,
  source: r.source as ServiceCost['source'],
})

export async function loadProjectServices(
  projectId: string,
  opts: { canEdit: boolean; secrets: boolean },
): Promise<ProjectServicesData> {
  const { data, error } = await allRows(
    db().from('project_services').select('*').eq('project_id', projectId).order('created_at', { ascending: true }),
  )
  if (error) throw new Error(error.message)
  const services = (data ?? []) as ServiceRow[]
  const ids = services.map(s => s.id)
  const [costs, invoices, secrets] = await Promise.all([
    rowsIn(ids, part => db().from('project_service_costs').select('*').in('service_id', part).order('month')),
    import('./invoice-split').then(m => m.serviceInvoices(projectId, ids)),
    opts.secrets
      ? rowsIn(ids, part =>
          db()
            .from('project_service_secrets')
            .select('id, service_id, label, created_at, last_shown_at')
            .in('service_id', part)
            .order('created_at'),
        )
      : null,
  ])
  if (costs.error) throw new Error(costs.error.message)
  if (secrets?.error) throw new Error(secrets.error.message)
  return {
    services: services.map(toServiceView),
    costs: ((costs.data ?? []) as Record<string, unknown>[]).map(toCost),
    invoices,
    secrets: secrets ? ((secrets.data ?? []) as SecretView[]) : null,
    canEdit: opts.canEdit,
  }
}

/** Czy osoba może zmieniać usługi projektu (te same zasady co zapis w projekcie). */
export async function canEditProject(companyId: string): Promise<boolean> {
  return !(await requireCompanyAccess(companyId, { permission: 'invoices', module: 'projects', write: true })).error
}

/** Kurs z ostatniego dnia miesiąca (w bieżącym: z dziś); null, gdy NBP nie odpowiada – uzupełni nocne zadanie. */
export async function monthRate(currency: string, month: string): Promise<number | null> {
  if (currency === HOME_CURRENCY) return 1
  const end = `${shiftMonth(month, 1)}-01`
  const date = end < today() ? end : today()
  try {
    return (await fetchHomeRate(currency, date)).rate
  } catch {
    return null
  }
}

interface CostInput {
  month: string
  amount: number
  currency: string
  usage_quantity?: number | null
  usage_unit?: string | null
  note?: string | null
}

export async function saveMonthCost(
  s: Pick<ServiceRow, 'id' | 'company_id'>,
  c: CostInput,
  source: ServiceCost['source'],
  userId: string | null,
) {
  const { error } = await db()
    .from('project_service_costs')
    .upsert(
      {
        company_id: s.company_id,
        service_id: s.id,
        month: `${c.month}-01`,
        amount: c.amount,
        currency: c.currency,
        fx_rate: await monthRate(c.currency, c.month),
        usage_quantity: c.usage_quantity ?? null,
        usage_unit: c.usage_unit ?? null,
        note: c.note ?? null,
        source,
        created_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'service_id,month' },
    )
  if (error) throw new Error(error.message)
}

async function savedMonths(serviceId: string) {
  const { data, error } = await db().from('project_service_costs').select('month, source').eq('service_id', serviceId)
  if (error) throw new Error(error.message)
  return new Map(
    ((data ?? []) as { month: string; source: ServiceCost['source'] }[]).map(r => [r.month.slice(0, 7), r.source]),
  )
}

/**
 * Stała kwota: dopisuje brakujące miesiące do bieżącego. Zapisane wcześniej miesiące zostają (zmiana ceny działa od teraz);
 * `refreshCurrent` = po edycji usługi nowa kwota wchodzi też do bieżącego miesiąca.
 */
export async function fillFixedCosts(s: ServiceRow, userId: string | null, refreshCurrent = false): Promise<number> {
  if (s.cost_mode !== 'fixed' || s.status !== 'active' || s.fixed_amount === null || !s.fixed_since) return 0
  const now = currentMonth()
  const saved = await savedMonths(s.id)
  let n = 0
  for (const month of fixedMonths(s.fixed_since, s.fixed_period, now)) {
    const was = saved.get(month)
    if (was && !(refreshCurrent && month === now && was === 'fixed')) continue
    await saveMonthCost(s, { month, amount: Number(s.fixed_amount), currency: s.currency }, 'fixed', userId)
    n++
  }
  return n
}

/** Miesiące do pobrania: pierwszy raz trzy ostatnie, potem bieżący, a do 7. dnia także poprzedni (korekty portali). */
export function syncMonths(firstTime: boolean, now = new Date()): string[] {
  const day = todayInCountry(now)
  const cur = day.slice(0, 7)
  if (firstTime) return [shiftMonth(cur, -2), shiftMonth(cur, -1), cur]
  return Number(day.slice(8)) <= 7 ? [shiftMonth(cur, -1), cur] : [cur]
}

export interface SyncOutcome {
  ok: boolean
  months: number
  error?: string
}

/** Pobiera koszty usługi z portalu. Miesięcy wpisanych ręcznie nie nadpisuje. Wynik i błąd zapisuje przy usłudze.
 * `refetch` = po zmianie konta albo filtra trzy ostatnie miesiące od nowa. */
export async function syncService(s: ServiceRow, refetch = false): Promise<SyncOutcome> {
  let outcome: SyncOutcome
  try {
    if (await demoOutboundBlocked(s.company_id)) throw new ProviderError('W demo nie łączymy się z prawdziwymi kontami')
    if (s.cost_mode !== 'auto' || !s.api_key_enc) throw new ProviderError('Brak klucza do pobierania kosztów')
    const saved = await savedMonths(s.id)
    const months = syncMonths(refetch || ![...saved.values()].includes('auto')).filter(m => saved.get(m) !== 'manual')
    const costs = months.length
      ? await fetchProviderCosts(
          providerKeyOf(s.provider),
          projectServiceSealer.open(s.api_key_enc),
          (s.config ?? {}) as ServiceConfig,
          months,
        )
      : []
    for (const c of costs) await saveMonthCost(s, c, 'auto', null)
    outcome = { ok: true, months: costs.length }
  } catch (e) {
    if (!(e instanceof ProviderError)) console.error('[projekty-it] pobieranie kosztów:', (e as Error)?.message)
    const label = providerDef(s.provider).label
    outcome = {
      ok: false,
      months: 0,
      error: e instanceof ProviderError ? e.message : `${label}: nie udało się pobrać kosztów`,
    }
  }
  const { error } = await db()
    .from('project_services')
    .update({ last_sync_at: new Date().toISOString(), last_sync_error: outcome.error ?? null })
    .eq('id', s.id)
  if (error) console.error('[projekty-it] zapis wyniku pobierania:', error.message)
  return outcome
}

/** Kolumny klucza API do zapisu; pusty klucz = bez zmian. */
export function apiKeyColumns(raw: unknown): { api_key_enc: string; api_key_hint: string } | null {
  const key = typeof raw === 'string' ? raw.trim() : ''
  return key ? { api_key_enc: projectServiceSealer.seal(key), api_key_hint: keyHint(key) } : null
}

/** Koszty w walucie zapisane bez kursu (NBP nie odpowiadał) – uzupełnienie. */
async function fillMissingRates(deadline: number): Promise<number> {
  const { data, error } = await db()
    .from('project_service_costs')
    .select('id, month, currency')
    .is('fx_rate', null)
    .limit(200)
  if (error) throw new Error(error.message)
  let n = 0
  for (const r of (data ?? []) as { id: string; month: string; currency: string }[]) {
    if (Date.now() > deadline) break
    const rate = await monthRate(r.currency, r.month.slice(0, 7))
    if (rate === null) continue
    await db().from('project_service_costs').update({ fx_rate: rate }).eq('id', r.id)
    n++
  }
  return n
}

/** Raz dziennie: stałe opłaty nowego miesiąca i koszty z portali we wszystkich firmach (bez demo i zakończonych projektów). */
export async function runProjectServiceCosts(deadline: number) {
  const { data, error } = await allRows(
    db()
      .from('project_services')
      .select('*, projects!inner(status), companies!inner(deleted_at)')
      .eq('status', 'active')
      .in('cost_mode', ['fixed', 'auto'])
      .eq('projects.status', 'active')
      .is('companies.deleted_at', null)
      .order('last_sync_at', { ascending: true, nullsFirst: true }),
  )
  if (error) throw new Error(error.message)
  const all = (data ?? []) as ServiceRow[]
  const demo = await demoCompanySet(all.map(s => s.company_id))
  const list = all.filter(s => !demo.has(s.company_id))
  const result = { fixed: 0, synced: 0, failed: 0, rates: 0 }
  for (let i = 0; i < list.length; i++) {
    if (outOfTime(deadline, 'koszty projektów informatycznych', list.length - i)) break
    const s = list[i]
    if (s.cost_mode === 'fixed') {
      result.fixed += await fillFixedCosts(s, null).catch(e => {
        console.error('[projekty-it] stała kwota:', (e as Error)?.message)
        result.failed++
        return 0
      })
    } else if (s.api_key_enc) {
      if ((await syncService(s)).ok) result.synced++
      else result.failed++
    }
  }
  result.rates = await fillMissingRates(deadline)
  return result
}
