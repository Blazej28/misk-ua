import { hasCompanyCodeLength } from '@/lib/country/ua/ids'
import { UNIT_COSTS } from '@/lib/billing/unit-costs'

/**
 * Koszt własny MiSK (strona „Koszt MiSK”): ile naprawdę kosztuje nas każda firma, bez marży.
 * Czyste funkcje – liczą z gotowych danych (bez bazy), żeby dało się je testować.
 *
 * Koszt firmy = koszt bezpośredni (AI, SMS/WhatsApp, pliki, baza) + równy udział w kosztach stałych
 * (Vercel: działanie aplikacji i licencje, Supabase, inne). Koszty rozwoju (budowanie zmian, AI poza firmami)
 * pokazujemy osobno i nie dzielimy na firmy – zależą od tempa prac, a nie od klientów.
 */

export const OWN_COST_SETTING = 'own_cost'
/** Domyślnie zakładka „Koszt MiSK” jest w firmie THE GOLDFISH (decyzja użytkownika 15.12.2026). */
export const DEFAULT_OWN_COST_NIP = '7712928529'

export interface OwnCostSettings {
  /** NIP firmy, w której widać zakładkę „Koszt MiSK” */
  company_nip: string
  /** Rachunek Supabase (wszystkie bazy) w USD na miesiąc – Supabase nie daje API rozliczeń */
  supabase_usd: number
  /** Inne koszty stałe w zł na miesiąc (domena, SMSAPI abonament, księgowość…) */
  other_pln: number
  /** Cena przechowania plików: USD za GB na miesiąc (Vercel Blob) */
  storage_usd_gb: number
  /** Cena transferu plików: USD za GB (Blob Data Transfer + Fast Data Transfer) */
  transfer_usd_gb: number
  /** Cena miejsca w bazie: USD za GB na miesiąc (dysk Supabase ponad pakiet) */
  db_usd_gb: number
}

export const DEFAULT_OWN_COST_SETTINGS: OwnCostSettings = {
  company_nip: DEFAULT_OWN_COST_NIP,
  supabase_usd: 85,
  other_pln: 0,
  storage_usd_gb: UNIT_COSTS.file_gb_month_usd,
  transfer_usd_gb: UNIT_COSTS.file_gb_download_usd,
  db_usd_gb: UNIT_COSTS.db_gb_month_usd,
}

const num = (raw: unknown, def: number, max = 1_000_000) => {
  const n = typeof raw === 'string' ? Number(raw.replace(',', '.')) : Number(raw)
  if (raw === undefined || raw === null || raw === '' || !Number.isFinite(n)) return def
  return Math.min(max, Math.max(0, n))
}

/** Ustawienia z bazy albo formularza; braki i błędne wartości = domyślne. */
export function cleanOwnCostSettings(raw: unknown): OwnCostSettings {
  let b: Record<string, unknown> = {}
  if (typeof raw === 'string') {
    try {
      b = JSON.parse(raw) as Record<string, unknown>
    } catch {
      b = {}
    }
  } else if (raw && typeof raw === 'object') b = raw as Record<string, unknown>
  const d = DEFAULT_OWN_COST_SETTINGS
  const nip = typeof b.company_nip === 'string' ? b.company_nip.replace(/\D/g, '') : ''
  return {
    company_nip: hasCompanyCodeLength(nip) ? nip : d.company_nip,
    supabase_usd: num(b.supabase_usd, d.supabase_usd),
    other_pln: num(b.other_pln, d.other_pln),
    storage_usd_gb: num(b.storage_usd_gb, d.storage_usd_gb, 100),
    transfer_usd_gb: num(b.transfer_usd_gb, d.transfer_usd_gb, 100),
    db_usd_gb: num(b.db_usd_gb, d.db_usd_gb, 100),
  }
}

export type InfraKind = 'run' | 'fixed' | 'dev'

/** Rodzaj pozycji z rozliczenia Vercel: budowanie i v0 = rozwój, licencje = stałe, reszta = działanie aplikacji. */
export function vercelKind(service: string): InfraKind {
  const s = service.toLowerCase()
  if (/build|v0|sandbox|preview|deployment storage/.test(s)) return 'dev'
  if (/^pro$|seat|plus$|license|subscription/.test(s)) return 'fixed'
  return 'run'
}

export interface InfraRow {
  day: string
  provider: string
  service: string
  kind: InfraKind
  amount_usd: number
}

export interface OwnCostCompanyInput {
  id: string
  name: string
  nip: string | null
  is_demo: boolean
  /** Koszt AI firmy w USD (MiSKa wg AI Gateway, inne funkcje AI wg tokenów) */
  ai_usd: number
  miska_questions: number
  /** Koszt operatora SMS/WhatsApp za wiadomości firmy do jej klientów, zł */
  messages_pln: number
  messages_count: number
  /** Faktury i dokumenty w miesiącu (sprzedaż, KSeF, koszty) */
  documents: number
  storage_bytes: number
  transfer_bytes: number
  db_bytes: number
  /** Przychód: faktury MiSK wystawione tej firmie w miesiącu, netto zł */
  revenue_pln: number
}

export interface OwnCostCompanyRow {
  id: string
  name: string
  nip: string | null
  is_demo: boolean
  active: boolean
  miska_questions: number
  documents: number
  messages_count: number
  ai_pln: number
  messages_pln: number
  files_pln: number
  db_pln: number
  direct_pln: number
  shared_pln: number
  total_pln: number
  revenue_pln: number
  result_pln: number
}

export interface OwnCostServiceRow {
  provider: string
  service: string
  kind: InfraKind
  usd: number
  pln: number
}

export interface OwnCostResult {
  usd_pln: number
  days_with_data: number
  services: OwnCostServiceRow[]
  totals: {
    run_pln: number
    fixed_pln: number
    supabase_pln: number
    /** WhatsApp MiSKi wg Meta (część kosztów wspólnych) */
    meta_whatsapp_pln: number
    other_pln: number
    /** Koszty stałe dzielone na firmy */
    pool_pln: number
    /** Budowanie zmian i AI poza firmami – niedzielone */
    dev_pln: number
    /** Cały koszt AI wg AI Gateway (null, gdy brak danych z bramki) */
    ai_gateway_pln: number | null
    ai_companies_pln: number
    ai_untracked_pln: number | null
    direct_pln: number
    revenue_pln: number
    /** Wszystkie koszty miesiąca łącznie z rozwojem */
    all_costs_pln: number
    /** Przychód − koszty firm (bez rozwoju) */
    result_pln: number
  }
  active_companies: number
  rows: OwnCostCompanyRow[]
}

const GB = 1024 ** 3
const r2 = (n: number) => Math.round(n * 100) / 100

export function computeOwnCost(input: {
  settings: OwnCostSettings
  usd_pln: number
  infra: InfraRow[]
  companies: OwnCostCompanyInput[]
}): OwnCostResult {
  const { settings: s, usd_pln: rate } = input
  const days = new Set(input.infra.map(r => r.day))

  // Serwisy: suma miesiąca per dostawca i usługa
  const svc = new Map<string, OwnCostServiceRow>()
  for (const r of input.infra) {
    const key = `${r.provider}|${r.service}`
    const o = svc.get(key) ?? { provider: r.provider, service: r.service, kind: r.kind, usd: 0, pln: 0 }
    o.usd += Number(r.amount_usd) || 0
    svc.set(key, o)
  }
  const services = [...svc.values()]
    .map(o => ({ ...o, usd: Math.round(o.usd * 10000) / 10000, pln: r2(o.usd * rate) }))
    .sort((a, b) => b.usd - a.usd)

  const vercel = services.filter(x => x.provider === 'vercel')
  const sumKind = (k: InfraKind) => vercel.filter(x => x.kind === k).reduce((a, x) => a + x.usd, 0)
  const aiGatewayRows = services.filter(x => x.provider === 'ai_gateway')
  const aiGatewayUsd = aiGatewayRows.length ? aiGatewayRows.reduce((a, x) => a + x.usd, 0) : null

  const run_pln = sumKind('run') * rate
  const fixed_pln = sumKind('fixed') * rate
  const supabase_pln = s.supabase_usd * rate
  // WhatsApp MiSKi (Meta): rozmowy z MiSKą i powiadomienia – koszt wspólny, dzielony na aktywne firmy
  const meta_whatsapp_pln = services.filter(x => x.provider === 'meta_whatsapp').reduce((a, x) => a + x.usd, 0) * rate
  const pool_pln = run_pln + fixed_pln + supabase_pln + meta_whatsapp_pln + s.other_pln

  const base = input.companies.map(c => {
    const ai_pln = c.ai_usd * rate
    const files_pln = ((c.storage_bytes / GB) * s.storage_usd_gb + (c.transfer_bytes / GB) * s.transfer_usd_gb) * rate
    const db_pln = (c.db_bytes / GB) * s.db_usd_gb * rate
    const direct = ai_pln + c.messages_pln + files_pln + db_pln
    const active = !c.is_demo && (c.ai_usd > 0 || c.documents > 0 || c.messages_count > 0 || c.revenue_pln > 0)
    return { c, ai_pln, files_pln, db_pln, direct, active }
  })
  let sharers = base.filter(b => b.active)
  if (!sharers.length) sharers = base.filter(b => !b.c.is_demo)
  const share = sharers.length ? pool_pln / sharers.length : 0
  const sharerIds = new Set(sharers.map(b => b.c.id))

  const rows: OwnCostCompanyRow[] = base
    .map(b => {
      const shared = sharerIds.has(b.c.id) ? share : 0
      const total = b.direct + shared
      return {
        id: b.c.id,
        name: b.c.name,
        nip: b.c.nip,
        is_demo: b.c.is_demo,
        active: b.active,
        miska_questions: b.c.miska_questions,
        documents: b.c.documents,
        messages_count: b.c.messages_count,
        ai_pln: r2(b.ai_pln),
        messages_pln: r2(b.c.messages_pln),
        files_pln: r2(b.files_pln),
        db_pln: r2(b.db_pln),
        direct_pln: r2(b.direct),
        shared_pln: r2(shared),
        total_pln: r2(total),
        revenue_pln: r2(b.c.revenue_pln),
        result_pln: r2(b.c.revenue_pln - total),
      }
    })
    .sort((a, b) => b.total_pln - a.total_pln || a.name.localeCompare(b.name, 'pl'))

  const ai_companies_pln = base.reduce((a, b) => a + b.ai_pln, 0)
  const ai_gateway_pln = aiGatewayUsd === null ? null : aiGatewayUsd * rate
  const ai_untracked_pln = ai_gateway_pln === null ? null : Math.max(0, ai_gateway_pln - ai_companies_pln)
  const dev_pln = sumKind('dev') * rate + (ai_untracked_pln ?? 0)
  const direct_pln = base.reduce((a, b) => a + b.direct, 0)
  const revenue_pln = input.companies.reduce((a, c) => a + c.revenue_pln, 0)
  const companiesCost = direct_pln + (sharers.length ? pool_pln : 0)

  return {
    usd_pln: rate,
    days_with_data: days.size,
    services,
    totals: {
      run_pln: r2(run_pln),
      fixed_pln: r2(fixed_pln),
      supabase_pln: r2(supabase_pln),
      meta_whatsapp_pln: r2(meta_whatsapp_pln),
      other_pln: r2(s.other_pln),
      pool_pln: r2(pool_pln),
      dev_pln: r2(dev_pln),
      ai_gateway_pln: ai_gateway_pln === null ? null : r2(ai_gateway_pln),
      ai_companies_pln: r2(ai_companies_pln),
      ai_untracked_pln: ai_untracked_pln === null ? null : r2(ai_untracked_pln),
      direct_pln: r2(direct_pln),
      revenue_pln: r2(revenue_pln),
      all_costs_pln: r2(companiesCost + dev_pln),
      result_pln: r2(revenue_pln - companiesCost),
    },
    active_companies: sharers.length,
    rows,
  }
}

/** Rekordy rozliczeń Vercel (FOCUS) z odpowiedzi API: JSON (tablica / obiekt) albo JSON Lines. */
export function parseFocusRecords(text: string): Record<string, unknown>[] {
  const t = text.trim()
  if (!t) return []
  try {
    const j = JSON.parse(t) as unknown
    if (Array.isArray(j)) return j as Record<string, unknown>[]
    if (j && typeof j === 'object') {
      const o = j as Record<string, unknown>
      for (const k of ['records', 'charges', 'data', 'items'])
        if (Array.isArray(o[k])) return o[k] as Record<string, unknown>[]
      return [o]
    }
  } catch {
    /* JSON Lines */
  }
  const out: Record<string, unknown>[] = []
  for (const line of t.split('\n')) {
    const l = line.trim()
    if (!l) continue
    try {
      out.push(JSON.parse(l) as Record<string, unknown>)
    } catch {
      /* pomijamy uszkodzony wiersz */
    }
  }
  return out
}

const pick = (r: Record<string, unknown>, keys: string[]) => {
  for (const k of keys) if (r[k] !== undefined && r[k] !== null) return r[k]
  return undefined
}

/**
 * Suma dzienna per usługa z rekordów FOCUS. `projects` (nazwy albo id projektów Vercel): gdy podane,
 * rekordy innych projektów zespołu są pomijane; rekordy bez projektu (licencje zespołu) zostają.
 */
export function focusDaily(records: Record<string, unknown>[], projects: string[] = []): InfraRow[] {
  const keep = new Set(projects.map(p => p.trim().toLowerCase()).filter(Boolean))
  const map = new Map<string, InfraRow>()
  for (const r of records) {
    const service = String(pick(r, ['ServiceName', 'serviceName', 'ChargeDescription']) ?? '').trim()
    const startRaw = pick(r, ['ChargePeriodStart', 'chargePeriodStart', 'BillingPeriodStart'])
    const amount = Number(pick(r, ['BilledCost', 'billedCost', 'EffectiveCost', 'effectiveCost']) ?? 0)
    if (!service || !startRaw || !Number.isFinite(amount)) continue
    const day = String(startRaw).slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    if (keep.size) {
      const tags = (pick(r, ['Tags', 'tags']) ?? {}) as Record<string, unknown>
      const proj = [tags.ProjectName, tags.ProjectId, tags.projectName, tags.projectId, r.ResourceName, r.ResourceId]
        .filter(v => typeof v === 'string' && v)
        .map(v => String(v).toLowerCase())
      if (proj.length && !proj.some(p => keep.has(p))) continue
    }
    const key = `${day}|${service}`
    const o = map.get(key) ?? { day, provider: 'vercel', service, kind: vercelKind(service), amount_usd: 0 }
    o.amount_usd += amount
    map.set(key, o)
  }
  return [...map.values()]
}
