import { APP_TIME_ZONE, DEFAULT_VAT_RATE } from '@/lib/country'
import { isIsoDate } from '@/lib/inspections/core'
import { addDaysIso, round2 } from '@/lib/utils'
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
  /** Stawka docelowa (% netto faktury biura), po promocji i dla biur spoza promocji. */
  pct: number
  /** Od której daty wystawienia faktury biura liczymy (YYYY-MM-DD). */
  startDate: string
  /** Stawka VAT faktury prowizyjnej MiSK. */
  vatRate: string
  /** Promocja dla nowych biur: stawka w promocji (% netto). */
  promoPct: number
  /** Ile miesięcy od rejestracji biura trwa promocja; 0 = nie ma promocji. */
  promoMonths: number
  /** Ostatni dzień naboru do promocji (YYYY-MM-DD, czas polski, do 23:59). */
  promoRegisterUntil: string
}

export const DEFAULT_OFFICE_COMMISSION: OfficeCommissionSettings = {
  enabled: false,
  pct: 11,
  startDate: '2026-12-08',
  vatRate: DEFAULT_VAT_RATE,
  // Od 28.12.2026 biura nie mają promocji (0 miesięcy): 11% od pierwszej faktury
  promoPct: 5.5,
  promoMonths: 0,
  promoRegisterUntil: '2026-12-31',
}

/** Strefa czasowa terminów promocji (rejestracja do 23:59 czasu polskiego). */
export const OFFICE_PROMO_TIME_ZONE = APP_TIME_ZONE

export const cleanNipDigits = (v: unknown) => String(v ?? '').replace(/\D/g, '')

export { round2 }
const toNum = (v: unknown) => (typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v))

export function parseOfficeCommissionSettings(
  raw: unknown,
  defaults: OfficeCommissionSettings = DEFAULT_OFFICE_COMMISSION,
): OfficeCommissionSettings {
  let o: Record<string, unknown> = {}
  if (typeof raw === 'string') {
    try {
      o = JSON.parse(raw) ?? {}
    } catch {
      o = {}
    }
  } else if (raw && typeof raw === 'object') o = raw as Record<string, unknown>
  const pct = toNum(o.pct)
  const promoPct = toNum(o.promoPct)
  const promoMonths = toNum(o.promoMonths)
  return {
    enabled: o.enabled === true,
    pct: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? round2(pct) : defaults.pct,
    startDate: isIsoDate(o.startDate) ? o.startDate : defaults.startDate,
    vatRate: typeof o.vatRate === 'string' && o.vatRate.trim() ? o.vatRate.trim() : defaults.vatRate,
    promoPct: Number.isFinite(promoPct) && promoPct >= 0 && promoPct <= 100 ? round2(promoPct) : defaults.promoPct,
    promoMonths:
      Number.isInteger(promoMonths) && promoMonths >= 0 && promoMonths <= 60 ? promoMonths : defaults.promoMonths,
    promoRegisterUntil: isIsoDate(o.promoRegisterUntil) ? o.promoRegisterUntil : defaults.promoRegisterUntil,
  }
}

/** Walidacja formularza superadmina. */
export function cleanOfficeCommissionSettings(
  b: Record<string, unknown>,
  defaults: OfficeCommissionSettings = DEFAULT_OFFICE_COMMISSION,
): OfficeCommissionSettings | { error: string } {
  const pct = toNum(b.pct)
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { error: 'Procent musi być liczbą od 0 do 100' }
  if (!isIsoDate(b.startDate)) return { error: 'Podaj datę startu (RRRR-MM-DD)' }
  const promoPct = b.promoPct === undefined ? defaults.promoPct : toNum(b.promoPct)
  if (!Number.isFinite(promoPct) || promoPct < 0 || promoPct > 100)
    return { error: 'Stawka w promocji musi być liczbą od 0 do 100' }
  const promoMonths = b.promoMonths === undefined ? defaults.promoMonths : toNum(b.promoMonths)
  if (!Number.isInteger(promoMonths) || promoMonths < 0 || promoMonths > 60)
    return { error: 'Długość promocji: liczba pełnych miesięcy od 0 do 60' }
  const promoRegisterUntil = b.promoRegisterUntil === undefined ? defaults.promoRegisterUntil : b.promoRegisterUntil
  if (!isIsoDate(promoRegisterUntil)) return { error: 'Podaj ostatni dzień naboru do promocji (RRRR-MM-DD)' }
  return {
    enabled: b.enabled === true,
    pct: round2(pct),
    startDate: b.startDate,
    vatRate: typeof b.vatRate === 'string' && b.vatRate.trim() ? b.vatRate.trim() : defaults.vatRate,
    promoPct: round2(promoPct),
    promoMonths,
    promoRegisterUntil,
  }
}

/** Data RRRR-MM-DD w czasie polskim dla chwili (ms). */
export function warsawDate(ms: number): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: OFFICE_PROMO_TIME_ZONE }).format(new Date(ms))
}

/**
 * Data + n miesięcy jak w PostgreSQL (date + interval 'n months'): dzień zostaje, a gdy w docelowym miesiącu go
 * nie ma, bierzemy ostatni dzień miesiąca (30.11 + 3 mies. = 28.02).
 */
export function addMonthsIso(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const total = y * 12 + (m - 1) + n
  const ty = Math.floor(total / 12)
  const tm = total - ty * 12
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate()
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** Czy nabór do promocji biur jeszcze trwa (rejestracja do promoRegisterUntil 23:59 czasu polskiego). */
export function isOfficePromoOpen(settings: Pick<OfficeCommissionSettings, 'promoRegisterUntil'>, nowMs: number) {
  return warsawDate(nowMs) <= settings.promoRegisterUntil
}

/** Zapis promocji biura (tabela misk_office_promotions, migracja 433). */
export interface OfficePromotion {
  /** Chwila rejestracji biura (ISO). */
  registered_at: string
  /** Stawka w promocji (% netto). */
  promo_pct: number
  /** Pierwszy dzień PO promocji (RRRR-MM-DD): faktura z datą wystawienia wcześniejszą liczy się po stawce promocyjnej. */
  promo_until: string
  /** Stawka po promocji (% netto). */
  target_pct: number
}

/**
 * Promocja dla biura zarejestrowanego w chwili registeredAtMs: tylko gdy rejestracja była do ostatniego dnia naboru
 * (23:59 czasu polskiego); trwa promoMonths miesięcy od dnia rejestracji. Biuro zapisane później – null (od razu pct).
 */
export function officePromotionFor(
  registeredAtMs: number,
  settings: Pick<OfficeCommissionSettings, 'pct' | 'promoPct' | 'promoMonths' | 'promoRegisterUntil'>,
): OfficePromotion | null {
  if (!Number.isFinite(registeredAtMs)) return null
  if (!isOfficePromoOpen(settings, registeredAtMs)) return null
  if (settings.promoMonths <= 0 || settings.promoPct >= settings.pct) return null
  return {
    registered_at: new Date(registeredAtMs).toISOString(),
    promo_pct: settings.promoPct,
    promo_until: addMonthsIso(warsawDate(registeredAtMs), settings.promoMonths),
    target_pct: settings.pct,
  }
}

/** Ostatni dzień promocji do pokazania biuru (promo_until to pierwszy dzień po promocji). */
export function promoLastDay(promo: Pick<OfficePromotion, 'promo_until'>): string {
  return addDaysIso(promo.promo_until, -1)
}

/**
 * Stawka dla faktury biura wystawionej w dniu issueDate. Kolejność: indywidualny procent biura ustawiony przez
 * superadmina, potem promocja (faktura sprzed promo_until), potem stawka docelowa z zapisu promocji, na końcu ogólna.
 */
export function officeRate(input: {
  issueDate: string
  officePct?: number | null
  promo?: Pick<OfficePromotion, 'promo_pct' | 'promo_until' | 'target_pct'> | null
  defaultPct: number
}): { pct: number; promo: boolean } {
  if (input.officePct !== null && input.officePct !== undefined && Number.isFinite(Number(input.officePct)))
    return { pct: Number(input.officePct), promo: false }
  const p = input.promo
  if (p && input.issueDate < p.promo_until) return { pct: Number(p.promo_pct), promo: true }
  if (p && Number.isFinite(Number(p.target_pct))) return { pct: Number(p.target_pct), promo: false }
  return { pct: input.defaultPct, promo: false }
}

/**
 * Podsumowanie miesiąca biura: suma netto faktur dla klientów, obciążenia i uznania osobno oraz ich różnica (ujemna =
 * na korzyść biura). `amount` – kwota z rejestru opłat (już naliczona); bez niej szacunek: podstawa × stawka.
 * Anulowanych nie liczymy, faktury bez kursu waluty liczymy osobno (missingRate). Miesiąc bez faktur = 0 zł.
 */
export function officeMonthSummary(
  invoices: { baseNet: number; pct: number; cancelled?: boolean; amount?: number | null }[],
): { invoiced: number; charged: number; credited: number; due: number; count: number; missingRate: number } {
  let invoiced = 0
  let charged = 0
  let credited = 0
  let count = 0
  let missingRate = 0
  for (const i of invoices) {
    if (i.cancelled) continue
    count++
    if (!Number.isFinite(i.baseNet)) {
      missingRate++
      continue
    }
    invoiced += i.baseNet
    const fee = i.amount ?? commissionAmount(i.baseNet, i.pct)
    if (fee > 0) charged += fee
    else credited -= fee
  }
  return {
    invoiced: round2(invoiced),
    charged: round2(charged),
    credited: round2(credited),
    due: round2(charged - credited),
    count,
    missingRate,
  }
}

/** Rodzaje faktur biura, od których liczymy prowizję (netto zaliczki, końcowej i różnica korekty sumują się do całości). */
export const COMMISSION_KINDS = ['VAT', 'ZAL', 'ROZ', 'KOR', 'KOR_ZAL', 'KOR_ROZ', 'UPR']

/** Netto faktury w walucie krajowej (faktura w walucie obcej – po kursie z faktury). */
export function homeNet(
  inv: { net_total: unknown; currency?: string | null; exchange_rate?: unknown },
  homeCurrency: string,
): number {
  const net = Number(inv.net_total) || 0
  const cur = String(inv.currency || homeCurrency).toUpperCase()
  if (cur === homeCurrency.toUpperCase()) return round2(net)
  const rate = Number(inv.exchange_rate) || 0
  return rate > 0 ? round2(net * rate) : NaN
}

/** Najkrótszy termin płatności faktury za opłatę (dni). */
export const OFFICE_FEE_MIN_DAYS = 14

/**
 * Termin płatności faktury MiSK za opłatę: koniec miesiąca, a gdy zostało do niego mniej niż 14 dni – koniec
 * następnego (decyzja 28.12.2026: biuro płaci na koniec miesiąca; kto wchodzi 28 grudnia, płaci do 31 stycznia).
 */
export function officeFeeDueDate(issueDate: string): string {
  const monthEnd = (ym: string) => addDaysIso(addMonthsIso(`${ym}-01`, 1), -1)
  const end = monthEnd(issueDate.slice(0, 7))
  return addDaysIso(issueDate, OFFICE_FEE_MIN_DAYS) <= end ? end : monthEnd(addDaysIso(end, 1).slice(0, 7))
}

export function commissionAmount(baseNet: number, pct: number): number {
  return round2((baseNet * pct) / 100)
}

/**
 * Co zrobić z fakturą biura: nowa prowizja (VAT), zmiana prowizji (korekta) albo nic.
 * delta > 0 – faktura prowizyjna; delta < 0 – korekta faktury prowizyjnej o tyle (najwyżej do zera).
 */
export function commissionPlan(input: {
  kind: string
  status: string
  baseNet: number
  pct: number
}): { delta: number } | null {
  if (!COMMISSION_KINDS.includes(input.kind)) return null
  if (input.status === 'draft' || input.status === 'cancelled') return null
  if (!Number.isFinite(input.baseNet) || input.pct <= 0) return null
  const delta = commissionAmount(input.baseNet, input.pct)
  return delta === 0 ? null : { delta }
}

/**
 * Ile salda prowizji z programu polecającego odjąć na nowej fakturze biura za 11%: najwyżej do zera
 * (suma pozycji netto), nigdy więcej niż saldo.
 */
export function officeCreditAmount(
  items: { quantity?: number | string; unit_price?: number | string }[],
  balance: number,
): number {
  const subtotal = round2(items.reduce((a, i) => a + (Number(i.quantity ?? 1) || 0) * (Number(i.unit_price) || 0), 0))
  return round2(Math.max(0, Math.min(subtotal, Number(balance) || 0)))
}
