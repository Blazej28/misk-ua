import { CURRENCIES } from '@/lib/invoicing/nbu'
import { HOME_CURRENCY } from '@/lib/country'
import { round2 } from '@/lib/utils'

/**
 * Projekty informatyczne: usługi projektu (serwer, domena, AI, repozytorium…) i ich koszty po miesiącach.
 * Czyste funkcje i katalog portali – bez bazy i sieci. Pobieranie kosztów: providers.ts, zapis: server.ts.
 */

export const SERVICE_CATEGORIES = {
  domain: 'Domena',
  hosting: 'Serwer i hosting',
  database: 'Baza danych',
  code: 'Kod i repozytorium',
  ai: 'AI i tokeny',
  messaging: 'E-mail, SMS, wiadomości',
  tools: 'Narzędzia i licencje',
  other: 'Inne',
} as const
export type ServiceCategory = keyof typeof SERVICE_CATEGORIES

export type CostMode = 'manual' | 'fixed' | 'auto'
export const COST_MODE_LABEL: Record<CostMode, string> = {
  manual: 'Wpisuję co miesiąc',
  fixed: 'Stała kwota',
  auto: 'Pobieraj automatycznie',
}

export interface ProviderField {
  key: 'account' | 'filter'
  label: string
  placeholder: string
  required?: boolean
}

export interface ProviderDef {
  label: string
  category: ServiceCategory
  panel: string | null
  /** Tylko portale, które udostępniają koszty przez API; reszta: kwota ręcznie albo stała. */
  auto?: { keyLabel: string; keyHelp: string; keyUrl: string; fields: ProviderField[]; usage?: string }
}

/** Portale do wyboru. Każdy inny: „Inny portal” z własną nazwą i linkiem. */
export const PROVIDERS = {
  vercel: {
    label: 'Vercel',
    category: 'hosting',
    panel: 'https://vercel.com/dashboard',
    auto: {
      keyLabel: 'Token Vercel',
      keyHelp: 'Vercel → Account Settings → Tokens → Create. Konto musi mieć dostęp do rozliczeń zespołu.',
      keyUrl: 'https://vercel.com/account/tokens',
      fields: [
        {
          key: 'account',
          label: 'Zespół (ID albo nazwa z adresu)',
          placeholder: 'np. team_… albo moja-firma',
          required: true,
        },
        { key: 'filter', label: 'Tylko projekty Vercel (po przecinku)', placeholder: 'puste = cały zespół' },
      ],
    },
  },
  github: {
    label: 'GitHub',
    category: 'code',
    panel: 'https://github.com/settings/billing',
    auto: {
      keyLabel: 'Token GitHub (fine-grained)',
      keyHelp:
        'GitHub → Settings → Developer settings → Fine-grained tokens. Uprawnienie do odczytu: „Plan” (konto osobiste) albo „Administration” (organizacja).',
      keyUrl: 'https://github.com/settings/personal-access-tokens/new',
      fields: [
        { key: 'account', label: 'Konto albo organizacja', placeholder: 'np. moja-firma', required: true },
        { key: 'filter', label: 'Tylko repozytoria (po przecinku)', placeholder: 'puste = wszystkie' },
      ],
      usage: 'minuty',
    },
  },
  aws: {
    label: 'Amazon Web Services (AWS)',
    category: 'hosting',
    panel: 'https://console.aws.amazon.com/costmanagement/home',
    auto: {
      keyLabel: 'Secret access key',
      keyHelp:
        'AWS → IAM → użytkownik z uprawnieniem ce:GetCostAndUsage → Access keys. Amazon dolicza 0,01 USD za każde pobranie (raz dziennie to ok. 0,30 USD miesięcznie).',
      keyUrl: 'https://console.aws.amazon.com/iam/home#/users',
      fields: [
        { key: 'account', label: 'Access key ID', placeholder: 'np. AKIA…', required: true },
        { key: 'filter', label: 'Tylko tag (Klucz=Wartość)', placeholder: 'np. Projekt=Aplikacja; puste = całe konto' },
      ],
    },
  },
  openai: {
    label: 'OpenAI',
    category: 'ai',
    panel: 'https://platform.openai.com/usage',
    auto: {
      keyLabel: 'Admin key',
      keyHelp: 'OpenAI → Organization settings → Admin keys (zwykły klucz API nie ma dostępu do kosztów).',
      keyUrl: 'https://platform.openai.com/settings/organization/admin-keys',
      fields: [
        {
          key: 'filter',
          label: 'Tylko projekty OpenAI (ID po przecinku)',
          placeholder: 'np. proj_…; puste = wszystkie',
        },
      ],
      usage: 'tokeny',
    },
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    category: 'ai',
    panel: 'https://platform.claude.com/cost',
    auto: {
      keyLabel: 'Admin API key',
      keyHelp:
        'Claude Console → Settings → Admin keys (sk-ant-admin…). Wymaga konta organizacji; zwykły klucz API nie wystarczy.',
      keyUrl: 'https://platform.claude.com/settings/admin-keys',
      fields: [
        {
          key: 'filter',
          label: 'Tylko obszary robocze (ID po przecinku)',
          placeholder: 'np. wrkspc_…; puste = wszystkie',
        },
      ],
      usage: 'tokeny',
    },
  },
  digitalocean: {
    label: 'DigitalOcean',
    category: 'hosting',
    panel: 'https://cloud.digitalocean.com/account/billing',
    auto: {
      keyLabel: 'Personal access token',
      keyHelp: 'DigitalOcean → API → Tokens, zakres billing:read. Koszt dotyczy całego konta.',
      keyUrl: 'https://cloud.digitalocean.com/account/api/tokens',
      fields: [],
    },
  },
  supabase: { label: 'Supabase', category: 'database', panel: 'https://supabase.com/dashboard' },
  google_cloud: { label: 'Google Cloud', category: 'hosting', panel: 'https://console.cloud.google.com/billing' },
  azure: { label: 'Microsoft Azure', category: 'hosting', panel: 'https://portal.azure.com' },
  hetzner: { label: 'Hetzner', category: 'hosting', panel: 'https://console.hetzner.cloud' },
  cloudflare: { label: 'Cloudflare', category: 'hosting', panel: 'https://dash.cloudflare.com' },
  ovh: { label: 'OVHcloud', category: 'hosting', panel: 'https://www.ovh.com/manager/' },
  godaddy: { label: 'GoDaddy', category: 'domain', panel: 'https://dcc.godaddy.com' },
  home_pl: { label: 'home.pl', category: 'domain', panel: 'https://panel.home.pl' },
  apple: { label: 'Apple Developer', category: 'tools', panel: 'https://developer.apple.com/account' },
  google_play: { label: 'Google Play Console', category: 'tools', panel: 'https://play.google.com/console' },
  other: { label: 'Inny portal', category: 'other', panel: null },
} as const satisfies Record<string, ProviderDef>
export type ProviderKey = keyof typeof PROVIDERS

export const providerKeyOf = (v: unknown): ProviderKey =>
  typeof v === 'string' && Object.hasOwn(PROVIDERS, v) ? (v as ProviderKey) : 'other'
export const providerDef = (v: unknown): ProviderDef => PROVIDERS[providerKeyOf(v)]

export interface ServiceConfig {
  account?: string
  filter?: string
}

export interface ServiceFields {
  provider: ProviderKey
  name: string
  category: ServiceCategory
  panel_url: string | null
  account_login: string | null
  notes: string | null
  status: 'active' | 'ended'
  cost_mode: CostMode
  fixed_amount: number | null
  fixed_period: 'month' | 'year'
  fixed_since: string | null
  currency: string
  renewal_date: string | null
  config: ServiceConfig
}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const isoDate = (v: unknown) =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null

/** Kwota z formularza („1 234,50”): null = puste, NaN = błędna. */
export function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined || String(v).trim() === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n < 1e13 ? round2(n) : NaN
}

/** Tylko http(s); adres bez protokołu dostaje https://. undefined = błędny adres. */
export function cleanUrl(v: unknown): string | null | undefined {
  const s = text(v, 500)
  if (!s) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined
  } catch {
    return undefined
  }
}

export const currencyOf = (v: unknown) => {
  const c = String(v ?? '').toUpperCase()
  return CURRENCIES.includes(c) ? c : HOME_CURRENCY
}

/** Pola usługi z formularza albo komunikat, co poprawić. */
export function serviceFields(body: Record<string, unknown>): { fields: ServiceFields } | { error: string } {
  const provider = providerKeyOf(body.provider)
  const def = providerDef(provider)
  const name = text(body.name, 200) ?? (provider === 'other' ? null : def.label)
  if (!name) return { error: 'Podaj nazwę usługi albo portalu' }
  const panel_url = cleanUrl(body.panel_url)
  if (panel_url === undefined) return { error: 'Nieprawidłowy link do panelu' }
  const cost_mode: CostMode = body.cost_mode === 'fixed' || body.cost_mode === 'auto' ? body.cost_mode : 'manual'
  if (cost_mode === 'auto' && !def.auto)
    return { error: `${def.label}: koszt wpisz ręcznie albo jako stałą kwotę, ten portal nie ma jeszcze pobierania` }
  const fixed_amount = parseNumber(body.fixed_amount)
  if (Number.isNaN(fixed_amount)) return { error: 'Nieprawidłowa kwota' }
  const fixed_since = isoDate(body.fixed_since)
  if (cost_mode === 'fixed' && (fixed_amount === null || !fixed_since))
    return { error: 'Podaj stałą kwotę i datę pierwszej opłaty' }
  const raw = (body.config && typeof body.config === 'object' ? body.config : {}) as Record<string, unknown>
  const config: ServiceConfig = {}
  for (const f of def.auto?.fields ?? []) {
    const val = text(raw[f.key], 500)
    if (val) config[f.key] = val
    else if (cost_mode === 'auto' && f.required) return { error: `Uzupełnij pole „${f.label}”` }
  }
  if (provider === 'aws' && config.filter && !/^[^=]+=.+$/.test(config.filter))
    return { error: 'Tag Amazona wpisz jako Klucz=Wartość' }
  return {
    fields: {
      provider,
      name,
      category: Object.hasOwn(SERVICE_CATEGORIES, String(body.category))
        ? (body.category as ServiceCategory)
        : def.category,
      panel_url,
      account_login: text(body.account_login, 200),
      notes: text(body.notes, 2000),
      status: body.status === 'ended' ? 'ended' : 'active',
      cost_mode,
      fixed_amount: cost_mode === 'fixed' ? fixed_amount : null,
      fixed_period: body.fixed_period === 'year' ? 'year' : 'month',
      fixed_since: cost_mode === 'fixed' ? fixed_since : null,
      currency: currencyOf(body.currency),
      renewal_date: isoDate(body.renewal_date),
      config,
    },
  }
}

/** Miesiąc „RRRR-MM” z żądania. */
export const monthOf = (v: unknown): string | null =>
  typeof v === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v) ? v : null

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const t = y * 12 + (m - 1) + by
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

/** Najdalej tyle miesięcy wstecz uzupełniamy stałą kwotę. */
export const FIXED_BACKFILL_MONTHS = 36

/** Miesiące, w których wypada stała opłata: co miesiąc albo raz w roku w miesiącu pierwszej opłaty. */
export function fixedMonths(since: string, period: 'month' | 'year', current: string): string[] {
  const start = since.slice(0, 7)
  const oldest = shiftMonth(current, -(FIXED_BACKFILL_MONTHS - 1))
  const out: string[] = []
  for (let m = start; m <= current; m = shiftMonth(m, period === 'year' ? 12 : 1)) if (m >= oldest) out.push(m)
  return out
}

export interface ServiceCost {
  service_id: string
  /** RRRR-MM */
  month: string
  amount: number
  currency: string
  /** Kurs do waluty firmy; null = jeszcze nie pobrany */
  fx_rate: number | null
  usage_quantity: number | null
  usage_unit: string | null
  note: string | null
  source: CostMode
}

/** Kwota w walucie wersji (zł); null, gdy brakuje kursu. */
export function homeAmount(c: Pick<ServiceCost, 'amount' | 'currency' | 'fx_rate'>): number | null {
  if (c.currency === HOME_CURRENCY) return c.amount
  return c.fx_rate ? round2(c.amount * c.fx_rate) : null
}

/** Suma w zł za miesiące od–do (włącznie); `missing` = ile kosztów bez kursu nie weszło do sumy. */
export function sumCosts(costs: ServiceCost[], from: string, to: string) {
  let total = 0
  let missing = 0
  for (const c of costs) {
    if (c.month < from || c.month > to) continue
    const h = homeAmount(c)
    if (h === null) missing++
    else total += h
  }
  return { total: round2(total), missing }
}

/** Miesiące od–do, w których był koszt, od najnowszego: pokazują, z czego jest suma z 12 miesięcy. */
export function costMonths(costs: ServiceCost[], from: string, to: string) {
  const months = [...new Set(costs.filter(c => c.amount && c.month >= from && c.month <= to).map(c => c.month))]
  return months
    .sort()
    .reverse()
    .map(month => ({ month, ...sumCosts(costs, month, month) }))
}

/** Zużycie z miesiąca wg jednostki, np. { tokeny: 1200000, minuty: 340 }. */
export function sumUsage(costs: ServiceCost[], month: string): { unit: string; quantity: number }[] {
  const map = new Map<string, number>()
  for (const c of costs)
    if (c.month === month && c.usage_quantity && c.usage_unit)
      map.set(c.usage_unit, (map.get(c.usage_unit) ?? 0) + c.usage_quantity)
  return [...map].map(([unit, quantity]) => ({ unit, quantity: round2(quantity) }))
}

/** Podpowiedź klucza bez ujawniania: 4 ostatnie znaki, tylko przy dłuższych. */
export const keyHint = (key: string) => (key.length >= 12 ? `…${key.slice(-4)}` : '…')

/** Usługa w odpowiedzi API: bez zaszyfrowanego klucza, tylko informacja, czy jest. */
export interface ServiceView extends ServiceFields {
  id: string
  has_key: boolean
  api_key_hint: string | null
  last_sync_at: string | null
  last_sync_error: string | null
}
export interface SecretView {
  id: string
  service_id: string
  label: string
  created_at: string
  last_shown_at: string | null
}
/** Faktura z Zakupów połączona z usługą w miesiącu. */
export interface ServiceInvoice {
  service_id: string
  /** RRRR-MM */
  month: string
  invoice_id: string
  number: string | null
  seller: string | null
  /** Część faktury w tym projekcie: netto, w walucie wersji */
  net: number
  /** Faktura podzielona na kilka projektów */
  split: boolean
}
export interface ProjectServicesData {
  services: ServiceView[]
  costs: ServiceCost[]
  invoices: ServiceInvoice[]
  /** null = ta osoba nie zarządza kluczami */
  secrets: SecretView[] | null
  canEdit: boolean
}
