/**
 * Prowizja MiSK od faktur biur rachunkowych (model odsprzedaży) – czyste obliczenia, bez bazy.
 *
 * Biuro samo ustala cenę ze swoim klientem. Od każdej faktury, którą biuro wystawi w aplikacji klientowi
 * obsługiwanemu w MiSK, MiSK zatrzymuje pct% netto (domyślnie 11%) i od razu wystawia biuru fakturę prowizyjną.
 * Korekta faktury biura (KOR) zmienia prowizję o pct% różnicy; anulowanie faktury biura cofa prowizję.
 */

export interface OfficeCommissionSettings {
  /** Główny wyłącznik; prowizja liczy się tylko dla biur włączonych w superadminie. */
  enabled: boolean
  pct: number
  /** Od której daty wystawienia faktury biura liczymy (YYYY-MM-DD). */
  startDate: string
  /** Stawka VAT faktury prowizyjnej MiSK. */
  vatRate: string
}

export const DEFAULT_OFFICE_COMMISSION: OfficeCommissionSettings = {
  enabled: false,
  pct: 11,
  startDate: '2026-12-08',
  vatRate: '23',
}

export const cleanNipDigits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

const DATE = /^\d{4}-\d{2}-\d{2}$/
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const toNum = (v: unknown) => (typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v))

export function parseOfficeCommissionSettings(raw: unknown, defaults: OfficeCommissionSettings = DEFAULT_OFFICE_COMMISSION): OfficeCommissionSettings {
  let o: Record<string, unknown> = {}
  if (typeof raw === 'string') {
    try {
      o = JSON.parse(raw) ?? {}
    } catch {
      o = {}
    }
  } else if (raw && typeof raw === 'object') o = raw as Record<string, unknown>
  const pct = toNum(o.pct)
  return {
    enabled: o.enabled === true,
    pct: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? round2(pct) : defaults.pct,
    startDate: typeof o.startDate === 'string' && DATE.test(o.startDate) ? o.startDate : defaults.startDate,
    vatRate: typeof o.vatRate === 'string' && o.vatRate.trim() ? o.vatRate.trim() : defaults.vatRate,
  }
}

/** Walidacja formularza superadmina. */
export function cleanOfficeCommissionSettings(b: Record<string, unknown>, defaults: OfficeCommissionSettings = DEFAULT_OFFICE_COMMISSION): OfficeCommissionSettings | { error: string } {
  const pct = toNum(b.pct)
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { error: 'Procent musi być liczbą od 0 do 100' }
  if (typeof b.startDate !== 'string' || !DATE.test(b.startDate)) return { error: 'Podaj datę startu (RRRR-MM-DD)' }
  return {
    enabled: b.enabled === true,
    pct: round2(pct),
    startDate: b.startDate,
    vatRate: typeof b.vatRate === 'string' && b.vatRate.trim() ? b.vatRate.trim() : defaults.vatRate,
  }
}

/** Rodzaje faktur biura, od których liczymy prowizję (netto zaliczki, końcowej i różnica korekty sumują się do całości). */
export const COMMISSION_KINDS = ['VAT', 'ZAL', 'ROZ', 'KOR', 'UPR']

/** Netto faktury w walucie krajowej (faktura w walucie obcej – po kursie z faktury). */
export function homeNet(inv: { net_total: unknown; currency?: string | null; exchange_rate?: unknown }, homeCurrency: string): number {
  const net = Number(inv.net_total) || 0
  const cur = String(inv.currency || homeCurrency).toUpperCase()
  if (cur === homeCurrency.toUpperCase()) return round2(net)
  const rate = Number(inv.exchange_rate) || 0
  return rate > 0 ? round2(net * rate) : NaN
}

export function commissionAmount(baseNet: number, pct: number): number {
  return round2((baseNet * pct) / 100)
}

/**
 * Co zrobić z fakturą biura: nowa prowizja (VAT), zmiana prowizji (korekta) albo nic.
 * delta > 0 – faktura prowizyjna; delta < 0 – korekta faktury prowizyjnej o tyle (najwyżej do zera).
 */
export function commissionPlan(input: { kind: string; status: string; baseNet: number; pct: number }): { delta: number } | null {
  if (!COMMISSION_KINDS.includes(input.kind)) return null
  if (input.status === 'draft' || input.status === 'cancelled') return null
  if (!Number.isFinite(input.baseNet) || input.pct <= 0) return null
  const delta = commissionAmount(input.baseNet, input.pct)
  return delta === 0 ? null : { delta }
}

/** Korekta faktury prowizyjnej: „przed” = obecna kwota, „po” = obecna + zmiana (nie mniej niż zero). */
export function correctionLines(current: number, delta: number): { before: number; after: number } {
  const before = round2(Math.max(0, current))
  return { before, after: round2(Math.max(0, before + delta)) }
}
