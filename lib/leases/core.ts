/**
 * Leasingi (auta, maszyny, sprzęt): czyste funkcje (bez bazy) — odczyt faktury leasingowej z KSeF,
 * dopasowanie faktury do umowy/auta, postęp spłaty i wskazówki podatkowe (limit kosztów osobówek, VAT 50/100%).
 */
import { APP_LOCALE } from '@/lib/country'
import { daysBetween, findRegistrationInText } from '@/lib/vehicles/core'
import { round2 } from '@/lib/utils'

export const SUBJECT_KINDS = ['vehicle', 'machine', 'it', 'other'] as const
export type SubjectKind = (typeof SUBJECT_KINDS)[number]
export const SUBJECT_KIND_LABEL: Record<SubjectKind, string> = {
  vehicle: 'Pojazd',
  machine: 'Maszyna / urządzenie',
  it: 'Sprzęt IT / biurowy (np. drukarka)',
  other: 'Inne',
}

export const LEASE_TYPES = ['operating', 'financial'] as const
export type LeaseType = (typeof LEASE_TYPES)[number]
export const LEASE_TYPE_LABEL: Record<LeaseType, string> = { operating: 'Operacyjny', financial: 'Finansowy' }

export const CAR_CATEGORIES = ['passenger', 'truck'] as const
export type CarCategory = (typeof CAR_CATEGORIES)[number]
export const CAR_CATEGORY_LABEL: Record<CarCategory, string> = {
  passenger: 'Osobowy',
  truck: 'Ciężarowy / dostawczy z homologacją N1 (VAT-1)',
}

export const EMISSIONS = ['electric', 'low', 'other'] as const
export type Emission = (typeof EMISSIONS)[number]
export const EMISSION_LABEL: Record<Emission, string> = {
  electric: 'Elektryczny lub wodorowy',
  low: 'Emisja CO₂ poniżej 50 g/km (np. hybryda plug-in)',
  other: 'Emisja CO₂ 50 g/km i więcej (spalinowy, zwykła hybryda)',
}

export interface Lease {
  id: string
  company_id: string
  subject_kind: SubjectKind
  subject_name: string | null
  vehicle_id: string | null
  fixed_asset_id: string | null
  lessor_name: string
  lessor_nip: string | null
  contract_number: string | null
  lease_type: LeaseType
  start_date: string | null
  end_date: string | null
  installments_count: number | null
  installment_net: number | string | null
  initial_payment_net: number | string | null
  buyout_net: number | string | null
  subject_value_net: number | string | null
  currency: string
  vat_deduction: '100' | '50'
  car_category: CarCategory | null
  emission: Emission | null
  document_id: string | null
  bought_out_at: string | null
  notes: string | null
  end_reminder_sent_at?: string | null
  created_at?: string
}

export const num = (v: number | string | null | undefined): number | null => {
  const x = typeof v === 'number' ? v : Number(v ?? NaN)
  return v === null || v === undefined || v === '' || !Number.isFinite(x) ? null : x
}

// ─── Faktura leasingowa ────────────────────────────────────────────────────────

export type LeaseInvoiceKind = 'installment' | 'initial' | 'buyout' | 'insurance' | 'other'
export const LEASE_INVOICE_KIND_LABEL: Record<LeaseInvoiceKind, string> = {
  installment: 'Rata',
  initial: 'Opłata wstępna',
  buyout: 'Wykup',
  insurance: 'Ubezpieczenie',
  other: 'Inna opłata',
}

export interface ParsedLeaseInvoice {
  /** Opisy pozycji i dodatkowe informacje z faktury (bez numerów kont). */
  text: string
  kind: LeaseInvoiceKind
  /** Numer raty, jeśli podany („rata 48”, „Opłata leasingowa nr: 18”). */
  number: number | null
  /** Część kapitałowa i odsetkowa raty (netto), jeśli leasingodawca je podaje („Kapitał 1348.43 PLN, odsetki 506.29 PLN”). */
  capital: number | null
  interest: number | null
}

const unxml = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

const amount = (s: string | undefined) => {
  if (!s) return null
  const x = Number(s.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(x) ? x : null
}

/** Tekst faktury leasingowej z XML KSeF: pozycje (P_7) i dodatkowe opisy (bez numerów rachunków). */
export function leaseInvoiceText(xml: string | null | undefined): string {
  if (!xml) return ''
  const parts: string[] = []
  for (const m of xml.matchAll(/<P_7>([^<]*)<\/P_7>/g)) parts.push(unxml(m[1]))
  for (const m of xml.matchAll(/<Klucz>([^<]*)<\/Klucz>\s*<Wartosc>([^<]*)<\/Wartosc>/g)) {
    const key = unxml(m[1])
    if (/^RB$|rachun|konto|rodo|dane osobowe/i.test(key)) continue
    parts.push(`${key}: ${unxml(m[2])}`)
  }
  return parts.join(' | ').slice(0, 4000)
}

export function parseLeaseInvoice(xml: string | null | undefined, fallbackText = ''): ParsedLeaseInvoice {
  const text = leaseInvoiceText(xml) || fallbackText
  const t = text.toLowerCase()
  const kind: LeaseInvoiceKind = /przeniesieni\w* własności|wykup|sprzedaż (?:pojazdu|samochodu|przedmiotu)/.test(t)
    ? 'buyout'
    : /opłat\w* wstępn|czynsz inicjaln|opłata inicjalna/.test(t)
      ? 'initial'
      : /ubezpiecz|polis/.test(t) && !/opłat\w* leasingow/.test(t)
        ? 'insurance'
        : /opłat\w* leasingow|\brat[ay]\b|czynsz leasingow|okresowa opłata/.test(t)
          ? 'installment'
          : 'other'
  const no =
    /\brata\s*(?:nr\.?\s*)?:?\s*(\d{1,3})\b/i.exec(text) ?? /opłata leasingowa\s*nr\.?\s*:?\s*(\d{1,3})\b/i.exec(text)
  const capital = amount(/kapita[łl]\w*\s*:?\s*([\d\s]+[.,]?\d*)\s*(?:грн|₴|uah|pln|zł)?/i.exec(text)?.[1])
  const interest = amount(/odsetk\w*\s*:?\s*([\d\s]+[.,]?\d*)\s*(?:грн|₴|uah|pln|zł)?/i.exec(text)?.[1])
  return { text, kind, number: no ? Number(no[1]) : null, capital, interest }
}

// ─── Dopasowanie faktury do umowy / auta ───────────────────────────────────────

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Czy numer umowy występuje w tekście (separatory dowolne, bez dopasowania wewnątrz dłuższego numeru). */
export function contractInText(contract: string | null | undefined, text: string): boolean {
  const chunks = (contract ?? '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
  if (chunks.join('').length < 4) return false
  const re = new RegExp(`(?<![A-Z0-9])${chunks.map(escape).join('[\\s/\\-._]*')}(?![A-Z0-9])`)
  return re.test(text.toUpperCase())
}

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

export interface MatchLease {
  id: string
  vehicle_id: string | null
  lessor_nip: string | null
  contract_number: string | null
  bought_out_at?: string | null
}
export interface MatchCar {
  id: string
  registration: string
  vin: string | null
  archived_at?: string | null
}

/**
 * Faktura → umowa leasingu i auto:
 *   1) numer umowy w treści faktury,
 *   2) numer rejestracyjny albo VIN auta w treści (umowa tego auta u tego samego leasingodawcy, jeśli jest),
 *   3) NIP sprzedawcy = NIP leasingodawcy jednej umowy (przy kilku: ta przy aucie już wskazanym na fakturze).
 */
export function matchLeaseInvoice(
  inv: { seller_nip: string | null; vehicle_id?: string | null; text: string },
  leases: MatchLease[],
  cars: MatchCar[],
): { leaseId: string | null; vehicleId: string | null; by: 'contract' | 'vehicle' | 'nip' | null } {
  const nip = digits(inv.seller_nip)
  const byContract = leases.filter(l => contractInText(l.contract_number, inv.text))
  if (byContract.length === 1) return { leaseId: byContract[0].id, vehicleId: byContract[0].vehicle_id, by: 'contract' }

  const upper = inv.text.toUpperCase()
  const byVin = cars.filter(c => c.vin && c.vin.length === 17 && upper.includes(c.vin.toUpperCase()))
  const active = cars.filter(c => !c.archived_at)
  const car =
    byVin.length === 1
      ? byVin[0]
      : byVin.length === 0
        ? (findRegistrationInText(inv.text, active) ?? findRegistrationInText(inv.text, cars))
        : null
  if (car) {
    const own = leases.filter(
      l => l.vehicle_id === car.id && (!nip || !digits(l.lessor_nip) || digits(l.lessor_nip) === nip),
    )
    return { leaseId: own.length === 1 ? own[0].id : null, vehicleId: car.id, by: 'vehicle' }
  }

  if (nip) {
    const sameLessor = leases.filter(l => digits(l.lessor_nip) === nip)
    const pick =
      sameLessor.length === 1 ? sameLessor : sameLessor.filter(l => inv.vehicle_id && l.vehicle_id === inv.vehicle_id)
    if (pick.length === 1) return { leaseId: pick[0].id, vehicleId: pick[0].vehicle_id, by: 'nip' }
    // Kilka umów u jednego leasingodawcy: aktywna (bez wykupu), jeśli tylko jedna
    const active = sameLessor.filter(l => !l.bought_out_at)
    if (!inv.vehicle_id && active.length === 1 && sameLessor.length > 1)
      return { leaseId: active[0].id, vehicleId: active[0].vehicle_id, by: 'nip' }
  }
  return { leaseId: null, vehicleId: null, by: null }
}

// ─── Postęp spłaty ─────────────────────────────────────────────────────────────

export interface LeaseInvoiceRow {
  id: string
  invoice_number: string | null
  issue_date: string | null
  net_amount: number | string | null
  gross_amount: number | string | null
  payment_status: string | null
  parsed: ParsedLeaseInvoice
}

export type LeaseStatus = 'planned' | 'active' | 'ending' | 'ended' | 'bought_out'
export const LEASE_STATUS_LABEL: Record<LeaseStatus, string> = {
  planned: 'jeszcze się nie zaczął',
  active: 'trwa',
  ending: 'kończy się',
  ended: 'po terminie, bez wykupu',
  bought_out: 'wykupione',
}

/** Liczba pełnych miesięcy między datami (dzień miesiąca ma znaczenie). */
export function monthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0)
}

export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1 + months, 1))
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate()
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** Koniec umowy: wpisany albo wyliczony z daty startu i liczby rat. */
export function leaseEndDate(l: Pick<Lease, 'start_date' | 'end_date' | 'installments_count'>): string | null {
  if (l.end_date) return l.end_date
  if (l.start_date && l.installments_count) return addMonths(l.start_date, l.installments_count)
  return null
}

export interface LeaseProgress {
  status: LeaseStatus
  endDate: string | null
  daysToEnd: number | null
  /** Rata „na dziś” wg harmonogramu albo najwyższy numer raty z faktur. */
  currentInstallment: number | null
  installmentsLeft: number | null
  /** Pozostało do zapłaty netto: raty po bieżącej + wykup. */
  remainingNet: number | null
  /** Łączny koszt umowy netto: opłata wstępna + raty + wykup. */
  totalNet: number | null
  invoiced: { count: number; net: number; unpaid: number }
}

export function leaseProgress(l: Lease, invoices: LeaseInvoiceRow[], today: string): LeaseProgress {
  const endDate = leaseEndDate(l)
  const daysToEnd = endDate ? daysBetween(today, endDate) : null
  const status: LeaseStatus = l.bought_out_at
    ? 'bought_out'
    : l.start_date && l.start_date > today
      ? 'planned'
      : daysToEnd !== null && daysToEnd < 0
        ? 'ended'
        : daysToEnd !== null && daysToEnd <= 60
          ? 'ending'
          : 'active'
  const count = l.installments_count
  const fromSchedule =
    l.start_date && count ? Math.max(0, Math.min(count, monthsBetween(l.start_date, today) + 1)) : null
  const fromInvoices = invoices.reduce<number | null>(
    (mx, i) => (i.parsed.kind === 'installment' && i.parsed.number !== null ? Math.max(mx ?? 0, i.parsed.number) : mx),
    null,
  )
  let currentInstallment =
    fromInvoices !== null && (fromSchedule === null || fromInvoices >= fromSchedule) ? fromInvoices : fromSchedule
  if (status === 'bought_out' && count) currentInstallment = count
  if (currentInstallment !== null && count) currentInstallment = Math.min(currentInstallment, count)
  const installmentsLeft = count && currentInstallment !== null ? Math.max(0, count - currentInstallment) : null
  const rate = num(l.installment_net)
  const buyout = num(l.buyout_net) ?? 0
  const remainingNet =
    status === 'bought_out'
      ? 0
      : installmentsLeft !== null && rate !== null
        ? round2(installmentsLeft * rate + buyout)
        : null
  const totalNet = count && rate !== null ? round2((num(l.initial_payment_net) ?? 0) + count * rate + buyout) : null
  const invoiced = { count: 0, net: 0, unpaid: 0 }
  for (const i of invoices) {
    const n = num(i.net_amount) ?? 0
    invoiced.count++
    invoiced.net = round2(invoiced.net + n)
    if (i.payment_status !== 'paid' && n > 0) invoiced.unpaid++
  }
  return { status, endDate, daysToEnd, currentInstallment, installmentsLeft, remainingNet, totalNet, invoiced }
}

// ─── Podatki (wskazówki) ───────────────────────────────────────────────────────

/**
 * Limit wartości osobówki do kosztów (PIT/CIT, art. 23 ust. 1 pkt 47a / art. 16 ust. 1 pkt 49a):
 *   elektryczny/wodorowy 225 000 zł; opłaty do końca 2025 r. — 150 000 zł;
 *   od 2026 r.: emisja < 50 g CO₂/km — 150 000 zł, pozostałe — 100 000 zł, także przy umowach operacyjnych zawartych
 *   wcześniej (odpowiedź MF na interpelację 12100 z 17.09.2025, WSA w Poznaniu z 22.04.2026). Stary limit zostaje
 *   tylko autom wpisanym do ewidencji środków trwałych do końca 2025 r. (leasing finansowy; art. 30 ustawy z 2.12.2021).
 *   Ciężarowe (N1, VAT-1) — bez limitu.
 */
export function leaseCostLimit(
  l: Pick<Lease, 'subject_kind' | 'car_category' | 'emission' | 'start_date'> & { lease_type?: LeaseType | null },
  year: string,
): number | null {
  if (l.subject_kind !== 'vehicle' || l.car_category === 'truck') return null
  if (l.emission === 'electric') return 225_000
  if (year < '2026') return 150_000
  if (l.lease_type === 'financial' && l.start_date && l.start_date < '2026-01-01') return 150_000
  return l.emission === 'low' ? 150_000 : 100_000
}

export interface LeaseTax {
  limit: number | null
  /** Jaka część raty kapitałowej (operacyjny) albo amortyzacji (finansowy) idzie w koszty: 1 = całość. */
  ratio: number | null
  year: { capital: number; interest: number; other: number; deductible: number | null; withSplit: number }
  hints: string[]
}

const zl = (n: number) => `${n.toLocaleString('uk-UA', { maximumFractionDigits: 0 })} грн`
const pct = (r: number) => `${(Math.round(r * 1000) / 10).toLocaleString(APP_LOCALE)}%`

/**
 * Wartość auta do porównania z limitem: netto i VAT, którego firma nie odlicza (art. 23 ust. 5a PIT, art. 16 ust. 5a CIT).
 * Przy odliczeniu 50% auto za 150 000 zł netto ma wartość 167 250 zł.
 */
export function leaseCarValue(l: Pick<Lease, 'subject_value_net' | 'vat_deduction'>, vatPayer = true): number | null {
  const net = num(l.subject_value_net)
  if (!net || net <= 0) return net
  const share = !vatPayer ? 0 : String(l.vat_deduction) === '50' ? 0.5 : 1
  return round2(net * (1 + 0.2 * (1 - share)))
}

export function leaseTax(l: Lease, invoices: LeaseInvoiceRow[], year: string): LeaseTax {
  const limit = leaseCostLimit(l, year)
  const value = leaseCarValue(l)
  const ratio = limit === null ? 1 : value && value > 0 ? Math.min(1, limit / value) : null
  const y = { capital: 0, interest: 0, other: 0, deductible: null as number | null, withSplit: 0 }
  for (const i of invoices) {
    if (!(i.issue_date ?? '').startsWith(year)) continue
    const net = num(i.net_amount) ?? 0
    if (i.parsed.kind === 'installment' && i.parsed.capital !== null) {
      y.capital = round2(y.capital + i.parsed.capital)
      y.interest = round2(y.interest + (i.parsed.interest ?? round2(net - i.parsed.capital)))
      y.withSplit++
    } else if (i.parsed.kind === 'installment' || i.parsed.kind === 'initial') y.capital = round2(y.capital + net)
    else if (i.parsed.kind !== 'buyout') y.other = round2(y.other + net)
  }
  if (l.lease_type === 'operating' && ratio !== null) y.deductible = round2(y.capital * ratio + y.interest + y.other)

  const hints: string[] = []
  const vehicle = l.subject_kind === 'vehicle'
  if (!vehicle) {
    hints.push(
      l.lease_type === 'operating'
        ? 'Przedmiot inny niż samochód osobowy: bez limitu wartości, cała rata netto i opłata wstępna idą w koszty, VAT z faktur odliczasz w 100% (gdy przedmiot służy sprzedaży opodatkowanej).'
        : 'Przedmiot inny niż samochód osobowy: bez limitu wartości.',
    )
  } else if (l.car_category === 'truck') {
    hints.push(
      'Auto ciężarowe / N1 z homologacją (VAT-1): bez limitu kosztów, VAT od rat zwykle w 100%, wydatki eksploatacyjne w 100%.',
    )
  } else if (limit !== null) {
    if (value && ratio !== null && ratio < 1)
      hints.push(
        `Limit dla tego auta: ${zl(limit)}. Wartość auta ${zl(value)}, więc w koszty idzie ${pct(ratio)} ${l.lease_type === 'operating' ? 'części kapitałowej rat i opłaty wstępnej' : 'odpisów amortyzacyjnych'}. ${l.lease_type === 'operating' ? 'Odsetki są kosztem w całości.' : ''}`.trim(),
      )
    else if (value)
      hints.push(
        `Limit dla tego auta: ${zl(limit)}. Wartość auta ${zl(value)} mieści się w limicie, więc ${l.lease_type === 'operating' ? 'raty' : 'amortyzacja'} w całości w kosztach.`,
      )
    else
      hints.push(
        `Limit dla tego auta: ${zl(limit)}. Wpisz wartość auta netto z umowy, a policzę, jaka część rat idzie w koszty.`,
      )
    if (l.start_date && l.start_date < '2026-01-01' && l.emission !== 'electric' && year >= '2026')
      hints.push(
        l.lease_type === 'financial'
          ? 'Auto w ewidencji środków trwałych od przed 2026 r.: zostaje limit 150 000 грн.'
          : l.emission === 'low'
            ? 'Emisja poniżej 50 g CO₂/km: limit 150 000 грн także od 2026 r.'
            : 'Umowa sprzed 2026 r.: dla opłat od 1.01.2026 też obowiązuje limit 100 000 грн (stanowisko Ministerstwa Finansów).',
      )
    hints.push('Ubezpieczenie AC też idzie w koszty w tej samej proporcji (limit / wartość auta).')
  }
  if (vehicle && l.car_category !== 'truck') {
    hints.push(
      l.vat_deduction === '100'
        ? 'VAT 100%: tylko auto wyłącznie firmowe, z VAT-26 złożonym w urzędzie skarbowym i ewidencją przebiegu. Paliwo i serwis wtedy w 100% w kosztach.'
        : 'VAT 50% (użytek mieszany): odliczasz połowę VAT z faktur, nieodliczona połowa VAT idzie w koszty (dla części kapitałowej w tej samej proporcji limitu). Paliwo, serwis i opony: 75% w kosztach PIT/CIT.',
    )
  }
  if (l.lease_type === 'financial') {
    hints.push(
      `Leasing finansowy: ${vehicle ? 'auto' : 'przedmiot'} jest Twoim środkiem trwałym (amortyzacja), VAT od całej wartości jest na pierwszej fakturze, w kosztach z rat są tylko odsetki.`,
    )
  } else {
    hints.push(
      vehicle
        ? 'Wykup po leasingu operacyjnym: na firmę — auto do środków trwałych, amortyzacja od ceny wykupu. Wykup na siebie i sprzedaż przed upływem 6 lat od wykupu to w JDG przychód z działalności.'
        : 'Wykup po leasingu operacyjnym: przedmiot do środków trwałych (amortyzacja od ceny wykupu), a do 10 000 грн netto można go od razu wrzucić w koszty.',
    )
  }
  hints.push('To wskazówki do rozmowy z księgową, nie zastępują jej decyzji.')
  return { limit, ratio, year: y, hints }
}
