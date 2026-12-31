import { round2 } from '@/lib/utils'
import { homeAmount, providerDef, type ServiceConfig, type ServiceCost } from './core'

/**
 * Jedna faktura portalu (np. Vercel) na kilka projektów: propozycja podziału według kosztów usług z miesiąca
 * i dokładny podział netto/brutto. Czyste funkcje – odczyt i zapis: invoice-split.ts.
 */

/** Części faktury mają numery pozycji od tego progu, żeby nie udawały prawdziwych pozycji z faktury (magazyn, wyszukiwanie). */
export const SPLIT_LINE_BASE = 20_000

export interface GroupService {
  provider: string
  name: string
  config?: ServiceConfig | null
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()

/** Konto w portalu. W AWS to identyfikator klucza, a jedno konto może mieć ich wiele – nie rozróżnia faktur. */
const accountOf = (s: GroupService) => (s.provider === 'aws' ? '' : norm(s.config?.account ?? ''))

/** Czy usługi przychodzą na jednej fakturze: ten sam portal i konto (konto niewpisane pasuje do każdego). */
export function sameBill(a: GroupService, b: GroupService): boolean {
  if (a.provider !== b.provider) return false
  if (a.provider === 'other') return norm(a.name) === norm(b.name)
  const [x, y] = [accountOf(a), accountOf(b)]
  return !x || !y || x === y
}

/** Portale firmy do wyboru: po jednej usłudze-przedstawicielu na każde konto. */
export function billGroups<T extends GroupService & { id: string }>(services: T[]): { id: string; label: string }[] {
  const reps: T[] = []
  // Najpierw usługi z wpisanym kontem, żeby te bez konta dołączyły do nich
  for (const s of [...services].sort((a, b) => Number(!accountOf(a)) - Number(!accountOf(b))))
    if (!reps.some(r => sameBill(r, s))) reps.push(s)
  return reps.map(r => {
    const base = r.provider === 'other' ? r.name : providerDef(r.provider).label
    const account = accountOf(r) ? r.config?.account : ''
    return { id: r.id, label: account ? `${base} · ${account}` : base }
  })
}

const SELLER_WORDS: Record<string, string[]> = {
  aws: ['amazon', 'aws'],
  anthropic: ['anthropic'],
  google_cloud: ['google'],
  google_play: ['google'],
  azure: ['microsoft'],
  ovh: ['ovh'],
  home_pl: ['home.pl', 'home pl'],
  apple: ['apple'],
}

/** Czy sprzedawca z faktury wygląda na ten portal. */
export function sellerIsProvider(seller: string | null | undefined, s: GroupService): boolean {
  const name = norm(seller ?? '')
  if (!name) return false
  const words =
    s.provider === 'other'
      ? norm(s.name)
          .split(/[^a-z0-9]+/)
          .filter(w => w.length >= 4 && !['domena', 'serwer', 'hosting', 'usluga'].includes(w))
      : (SELLER_WORDS[s.provider] ?? [norm(providerDef(s.provider).label)])
  return words.some(w => name.includes(w))
}

/** Koszt usługi w walucie faktury; null = brak kursu. */
export function costInCurrency(
  c: Pick<ServiceCost, 'amount' | 'currency' | 'fx_rate'>,
  currency: string,
  rate: number | null,
): number | null {
  if (c.currency === currency) return c.amount
  const home = homeAmount(c)
  return home === null || !rate ? null : round2(home / rate)
}

export interface PlanRow {
  project_id: string
  /** Koszt z usług w walucie faktury; null = brak kosztu w tym miesiącu */
  cost: number | null
  /** Proponowana część netto faktury */
  net: number
}

/** Różnica do 5% to zwykle kurs waluty albo zaokrąglenia: wtedy dzielimy całą fakturę. */
const CLOSE = 0.05

/** Rozdziela kwotę proporcjonalnie do wag, co do grosza. */
export function proportional(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) return weights.map(() => 0)
  let acc = 0
  let given = 0
  return weights.map(w => {
    acc += w
    const upTo = round2((total * acc) / sum)
    const part = round2(upTo - given)
    given = upTo
    return part
  })
}

/**
 * Propozycja: jeden projekt = cała faktura. Kilka = każdy dostaje swój koszt, a niepokryta część zostaje kosztem
 * ogólnym; gdy koszty przekraczają fakturę albo są prawie równe, faktura dzieli się w całości proporcjonalnie.
 */
export function planSplit(invoiceNet: number, costs: { project_id: string; cost: number | null }[]): PlanRow[] {
  if (costs.length === 1) return [{ ...costs[0], net: invoiceNet }]
  const weights = costs.map(c => Math.max(0, c.cost ?? 0))
  const sum = weights.reduce((a, b) => a + b, 0)
  const whole = sum >= invoiceNet * (1 - CLOSE)
  const parts = whole ? proportional(invoiceNet, weights) : weights.map(round2)
  return costs.map((c, i) => ({ ...c, net: parts[i] }))
}

export interface SplitPart {
  project_id: string | null
  net: number
  gross: number
  /** Udział w fakturze w procentach (do opisu) */
  percent: number
}

/** Części faktury co do grosza: suma netto i brutto = faktura; reszta to koszt ogólny (project_id null). */
export function splitInvoice(
  invoice: { net: number; gross: number },
  shares: { project_id: string; net: number }[],
): { parts: SplitPart[] } | { error: string } {
  if (!(invoice.net > 0)) return { error: 'Tej faktury nie da się rozbić (kwota netto musi być większa od zera)' }
  const used = new Set<string>()
  const list: { project_id: string | null; net: number }[] = []
  for (const s of shares) {
    if (!Number.isFinite(s.net) || s.net < 0) return { error: 'Nieprawidłowa kwota przy projekcie' }
    if (used.has(s.project_id)) return { error: 'Ten sam projekt jest na liście dwa razy' }
    used.add(s.project_id)
    if (round2(s.net) > 0) list.push({ project_id: s.project_id, net: round2(s.net) })
  }
  if (!list.length) return { error: 'Wpisz kwotę przynajmniej przy jednym projekcie' }
  const rest = round2(invoice.net - list.reduce((a, s) => a + s.net, 0))
  if (rest < 0) return { error: 'Suma projektów jest większa niż kwota netto faktury' }
  if (rest > 0) list.push({ project_id: null, net: rest })
  const gross = proportional(
    invoice.gross,
    list.map(s => s.net),
  )
  return {
    parts: list.map((s, i) => ({ ...s, gross: gross[i], percent: Math.round((s.net / invoice.net) * 100) })),
  }
}

/* ── Kształt odpowiedzi API ── */

export interface SplitInvoiceOption {
  id: string
  number: string | null
  seller: string | null
  issue_date: string | null
  net: number
  gross: number
  currency: string
  /** Sprzedawca pasuje do portalu */
  suggested: boolean
  /** Faktura ma już projekt albo podział – zapis go zastąpi */
  assigned: boolean
}
export interface InvoiceSplitData {
  groups: { id: string; label: string }[]
  /** Usługa wyznaczająca portal i konto */
  service_id: string | null
  month: string
  invoices: SplitInvoiceOption[]
  invoice_id: string | null
  rows: PlanRow[]
  projects: { id: string; name: string }[]
}
