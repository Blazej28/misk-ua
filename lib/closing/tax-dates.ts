import type { IncomeTaxRule } from './tax'
import type { PitParams } from '@/lib/pit/params'
import { isCorrectionKind } from '@/lib/invoicing/kinds'
import { isMistakeReason } from '@/lib/invoicing/nip-fix'
import { round2 } from '@/lib/utils'

/**
 * Daty, wg których szacunki VAT i podatku dochodowego przypisują fakturę do miesiąca –
 * zgodnie z przepisami, a nie wg samej daty wystawienia.
 *
 * VAT należny (ustawa o VAT, art. 19a ust. 1): obowiązek podatkowy powstaje z chwilą dostawy
 * towaru / wykonania usługi, czyli wg daty sprzedaży (P_6). Wyjątki, gdzie liczy się data
 * wystawienia faktury (art. 19a ust. 5 pkt 3 i 4: usługi budowlane dla firm, najem, media,
 * telekomunikacja, stała obsługa prawna i biurowa…), ustawia się w Rejestrach VAT polem
 * „Data dla VAT” = data wystawienia – ta sama zasada co w JPK.
 *
 * VAT naliczony (art. 86 ust. 10 i 10b pkt 1): odliczenie najwcześniej w miesiącu, w którym
 * u sprzedawcy powstał obowiązek podatkowy (data sprzedaży), ale nie wcześniej niż w miesiącu
 * otrzymania faktury. Faktura z KSeF jest otrzymana w dniu nadania numeru KSeF (art. 106na ust. 3),
 * faktura spoza KSeF (zdjęcie, e-mail) – w dniu, w którym do nas trafiła. Zaksięgowaną fakturę
 * liczymy w miesiącu, który wybrała księgowa (data księgowania), bo odliczenie można przesunąć
 * do 3 kolejnych okresów (art. 86 ust. 11).
 *
 * Przychód (CIT art. 12 ust. 3a, PIT art. 14 ust. 1c): dzień wydania towaru / wykonania usługi,
 * nie później niż dzień wystawienia faktury – czyli wcześniejsza z dat sprzedaży i wystawienia.
 * Korekta przychodu (CIT art. 12 ust. 3j, PIT art. 14 ust. 1m): okres wystawienia faktury korygującej, a gdy korekta
 * naprawia błąd rachunkowy albo inną oczywistą omyłkę – data pierwotnego przychodu.
 * Koszt (CIT art. 15 ust. 4d–4e, PIT art. 22 ust. 5d; KPiR – data wystawienia dowodu): dzień ujęcia
 * w księgach – data księgowania, a przed zaksięgowaniem data wystawienia faktury.
 */

export type TaxDateBasis = 'sale' | 'issue'

type Day = string | null | undefined
const day = (d: Day) => (d ? String(d).slice(0, 10) : '')
const later = (a: string, b: string) => (!a ? b : !b ? a : a > b ? a : b)
const earlier = (a: string, b: string) => (!a ? b : !b ? a : a < b ? a : b)

/** Dzień obowiązku podatkowego VAT dla faktury sprzedaży. */
export function vatOutputDay(r: { sale_date?: Day; issue_date?: Day }, basis: TaxDateBasis = 'sale'): string {
  return basis === 'issue' ? day(r.issue_date) : day(r.sale_date) || day(r.issue_date)
}

export interface RevenueDates {
  /** rodzaj faktury z programu (`kind`) albo z KSeF (`invoice_type`) */
  kind?: string | null
  sale_date?: Day
  issue_date?: Day
  corrected_issue_date?: Day
  correction_reason?: string | null
}

/**
 * Dzień powstania przychodu (CIT/PIT): wcześniejsza z dat sprzedaży i wystawienia faktury. Korekta – data korekty,
 * a korekta błędu – data przychodu z faktury pierwotnej. `manual` to data ustawiona przez księgową przy korekcie.
 */
export function revenueDay(r: RevenueDates, manual?: Day): string {
  if (isCorrectionKind(r.kind)) {
    if (day(manual)) return day(manual)
    const original = isMistakeReason(r.correction_reason) ? earlier(day(r.sale_date), day(r.corrected_issue_date)) : ''
    return earlier(original, day(r.issue_date))
  }
  return earlier(day(r.sale_date), day(r.issue_date))
}

export interface PurchaseDates {
  origin?: string | null
  issue_date?: Day
  sale_date?: Day
  acquisition_date?: Day
  invoicing_date?: Day
  imported_at?: Day
  created_at?: Day
  booking_type?: string | null
  booking_date?: Day
}

const booked = (p: PurchaseDates) => p.booking_type === 'cost' && !!day(p.booking_date)

/**
 * Dzień otrzymania faktury zakupowej: z KSeF – nadanie numeru KSeF, spoza KSeF – dodanie do aplikacji.
 * Faktura bez dat z KSeF (historia wczytana hurtem z arkusza) – data wystawienia: dzień importu nie jest dniem
 * otrzymania i wrzucał VAT z całego roku do jednego miesiąca.
 */
export function receiptDay(p: PurchaseDates): string {
  const fromKsef = !p.origin || p.origin === 'ksef'
  const got = fromKsef ? day(p.acquisition_date) || day(p.invoicing_date) : day(p.imported_at) || day(p.created_at)
  // Faktura nie mogła dotrzeć przed jej wystawieniem
  return later(got, day(p.issue_date)) || day(p.issue_date)
}

/** Dzień nadania numeru KSeF faktury zakupowej z KSeF; inna faktura albo brak daty → '' (bez przesunięcia). */
export function ksefReceiptDay(p: PurchaseDates): string {
  const fromKsef = !p.origin || p.origin === 'ksef'
  return fromKsef ? day(p.acquisition_date) : ''
}

/**
 * Miesiąc (dzień), w którym można odliczyć VAT naliczony z faktury zakupowej: najwcześniej w okresie otrzymania
 * faktury (art. 86 ust. 10b pkt 1 VAT). Faktura z KSeF jest otrzymana w dniu nadania numeru KSeF (B2),
 * więc zaksięgowana na wcześniejszy miesiąc odlicza VAT dopiero w miesiącu otrzymania. Faktura spoza KSeF
 * (papier, zdjęcie) – wg daty księgowania, bo mogła dotrzeć wcześniej, niż trafiła do programu.
 */
export function vatDeductDay(p: PurchaseDates): string {
  if (booked(p)) return later(day(p.booking_date), ksefReceiptDay(p))
  return later(day(p.sale_date) || day(p.issue_date), receiptDay(p))
}

/** Dzień ujęcia kosztu: data księgowania, a przed zaksięgowaniem data wystawienia. */
export function costDay(p: PurchaseDates): string {
  return booked(p) ? day(p.booking_date) : day(p.issue_date)
}

/** Część VAT do odliczenia: '0' – bez odliczenia, '50' – pojazd mieszany, inaczej całość. */
export function deductionShare(v: string | null | undefined): number {
  return v === '0' ? 0 : v === '50' ? 0.5 : 1
}

/** Podatek od dochodu narastająco od początku roku (bez obcinania progów miesięcznych). */
export function taxOnCumulative(rule: IncomeTaxRule, income: number, pit?: PitParams | null): number {
  if (rule.base !== 'income' || income <= 0) return 0
  // Skala (art. 27 ust. 1 PIT, zaliczki art. 44 ust. 3a): 12% do progu minus kwota zmniejszająca, 32% nadwyżki
  if (rule.scale && pit) {
    const t =
      income <= pit.scaleThreshold
        ? income * pit.scaleLow - pit.taxReducingAmount
        : pit.scaleThreshold * pit.scaleLow - pit.taxReducingAmount + (income - pit.scaleThreshold) * pit.scaleHigh
    return round2(Math.max(0, t))
  }
  return round2(income * rule.rate)
}

export interface MonthFigures {
  revenue: number
  costs: number
}

export interface AdvanceRow {
  /** numer miesiąca w roku 1–12 */
  m: number
  revenue: number
  costs: number
  income: number
  ytdRevenue: number
  ytdCosts: number
  ytdIncome: number
  /** podatek od dochodu od początku roku */
  ytdTax: number
  /** zaliczki za poprzednie miesiące (szacunek) */
  paidBefore: number
  /** zaliczka za ten miesiąc */
  advance: number
}

/**
 * Zaliczki miesięczne (CIT art. 25 ust. 1, PIT art. 44 ust. 3 i 3a): podatek od dochodu
 * od początku roku minus zaliczki za poprzednie miesiące. Strata z jednego miesiąca zmniejsza
 * zaliczki w kolejnych. Ryczałt (art. 21 ustawy o ryczałcie) – od przychodu każdego miesiąca.
 * `months[0]` to styczeń.
 */
export function monthlyAdvances(rule: IncomeTaxRule, months: MonthFigures[], pit?: PitParams | null): AdvanceRow[] {
  const out: AdvanceRow[] = []
  let ytdRevenue = 0
  let ytdCosts = 0
  let paid = 0
  months.forEach((f, i) => {
    ytdRevenue = round2(ytdRevenue + f.revenue)
    ytdCosts = round2(ytdCosts + f.costs)
    const ytdIncome = round2(ytdRevenue - ytdCosts)
    let ytdTax = 0
    let advance = 0
    if (rule.base === 'revenue') {
      advance = round2(Math.max(0, f.revenue) * rule.rate)
      ytdTax = round2(paid + advance)
    } else if (rule.base === 'income') {
      ytdTax = taxOnCumulative(rule, ytdIncome, pit)
      advance = round2(Math.max(0, ytdTax - paid))
    }
    out.push({
      m: i + 1,
      revenue: f.revenue,
      costs: f.costs,
      income: round2(f.revenue - f.costs),
      ytdRevenue,
      ytdCosts,
      ytdIncome,
      ytdTax,
      paidBefore: paid,
      advance,
    })
    paid = round2(paid + advance)
  })
  return out
}
