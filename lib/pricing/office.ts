/**
 * Cennik dla biur rachunkowych (decyzja 17.12.2026) – jedno źródło tekstów dla strony (/dla-biur, „Cennik”),
 * panelu biura i wiedzy MiSKi. Liczby pochodzą z ustawień superadmina „Opłata biur” (system_settings
 * 'office_commission'); tu są tylko wartości domyślne i teksty. Bez importów serwerowych (używane w przeglądarce).
 *
 * Zasady: biuro płaci MiSK 11% netto od każdej faktury, którą wystawi w MiSK swojemu klientowi. Bez opłaty za klienta,
 * minimum, limitu i opłaty za stanowisko; konto biura i wszyscy księgowi za 0 zł. Klient bez faktury w miesiącu = 0 zł.
 * Korekta zmienia opłatę o procent różnicy z faktury pierwotnej, anulowanie ją cofa. Od 28.12.2026 biura nie mają
 * rabatu, promocji ani darmowego okresu: 11% od pierwszej faktury, płatne na koniec miesiąca, wszystkie funkcje w cenie.
 * Promocję można włączyć w panelu (liczba miesięcy > 0); domyślnie 0 miesięcy = nie ma jej w żadnym tekście.
 */
import { round2 } from '@/lib/utils'
import { OFFICE_CLIENT_DISCOUNT } from '@/lib/pricing/office-client'
import {
  DEFAULT_OFFICE_COMMISSION,
  isOfficePromoOpen,
  type OfficeCommissionSettings,
} from '@/lib/office-commission/core'

export interface OfficePricingConfig {
  pct: number
  promoPct: number
  promoMonths: number
  /** Ostatni dzień naboru do promocji (RRRR-MM-DD, czas polski). */
  promoRegisterUntil: string
}

export function officePricingConfig(
  s: Pick<
    OfficeCommissionSettings,
    'pct' | 'promoPct' | 'promoMonths' | 'promoRegisterUntil'
  > = DEFAULT_OFFICE_COMMISSION,
): OfficePricingConfig {
  return { pct: s.pct, promoPct: s.promoPct, promoMonths: s.promoMonths, promoRegisterUntil: s.promoRegisterUntil }
}

/** Czy pokazujemy baner promocji (do ostatniego dnia naboru, 23:59 czasu polskiego). */
export function isOfficePromoActive(c: OfficePricingConfig, nowMs: number = Date.now()): boolean {
  return c.promoMonths > 0 && c.promoPct < c.pct && isOfficePromoOpen(c, nowMs)
}

/** 5.5 → „5,5”, 11 → „11”. */
export const formatPct = (n: number) => String(round2(n)).replace('.', ',')

/** 1100 → „1 100 zł” (spacja tysięcy jak w tekstach strony). */
export function formatPln(n: number): string {
  const r = round2(n)
  const [int, dec] = r.toFixed(2).split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${grouped}${dec === '00' ? '' : `,${dec}`} zł`
}

const MONTHS_GEN = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
]

/** „2026-12-31” → „31 grudnia”. */
export function dayMonth(iso: string): string {
  const [, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS_GEN[m - 1]}`
}

/** „2026-12-31” → „31.12.2026”. */
export const plDate = (iso: string) => iso.split('-').reverse().join('.')

function monthsWord(n: number) {
  if (n === 1) return 'pierwszy miesiąc'
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)
  return `pierwsze ${n} ${few ? 'miesiące' : 'miesięcy'}`
}

/** Co biuro ma w cenie opłaty. */
export const OFFICE_ALL_INCLUDED =
  'Wszystko w cenie: kadry i płace, KPiR, ryczałt, pełna księgowość, JPK, KSeF, ZUS i MiSKa.'
/** Kiedy biuro płaci (officeFeeDueDate w lib/office-commission/core.ts). */
export const OFFICE_PAYMENT_TERM =
  'Płacisz na koniec miesiąca. Gdy do końca miesiąca zostało mniej niż 14 dni, termin mija na koniec następnego.'

/** Jedno zdanie o cenie przy zakładaniu konta biura. */
export const officeSignupPriceText = (pct: number = DEFAULT_OFFICE_COMMISSION.pct) =>
  `Konto biura za 0 zł. Płacisz ${formatPct(pct)}% netto tylko od faktur, które wystawisz klientom w MiSK, na koniec miesiąca.`

/** Przykład z kwotą 10 000 zł miesięcznie. */
export const OFFICE_EXAMPLE_NET = 10_000

export function officePricingTexts(c: OfficePricingConfig = officePricingConfig()) {
  const pct = formatPct(c.pct)
  const promo = formatPct(c.promoPct)
  const half = Math.abs(c.promoPct * 2 - c.pct) < 0.001
  const fee = (p: number) => formatPln((OFFICE_EXAMPLE_NET * p) / 100)
  return {
    slogan: 'Mniej gonienia klientów',
    sloganLong: 'Mniej gonienia klientów, więcej czasu.',
    price: `${pct}%`,
    priceNote: 'od tego, co zafakturujesz klientom w MiSK',
    points: [
      `Płacisz ${pct}% tylko od tego, co sam zafakturujesz klientom w MiSK.`,
      'Bez opłat za klienta i za stanowisko. Konto biura i wszyscy księgowi za 0 zł.',
      'Klient, któremu w danym miesiącu nie wystawiłeś faktury, nic nie kosztuje.',
      OFFICE_ALL_INCLUDED,
      OFFICE_PAYMENT_TERM,
    ],
    banner: `Załóż konto biura do ${dayMonth(c.promoRegisterUntil)}: przez ${monthsWord(c.promoMonths)} płacisz ${
      half ? `połowę, czyli ${promo}%` : `${promo}%`
    }.`,
    example: `Fakturujesz klientów na ${formatPln(OFFICE_EXAMPLE_NET)} miesięcznie, płacisz MiSK ${fee(c.pct)}${
      c.promoPct < c.pct ? ` (w promocji ${fee(c.promoPct)})` : ''
    }.`,
    exampleNoPromo: `Fakturujesz klientów na ${formatPln(OFFICE_EXAMPLE_NET)} miesięcznie, płacisz MiSK ${fee(c.pct)}.`,
    cta: 'Załóż konto biura →',
  }
}

/** Zasady dla biur (MiSKa, panel biura). */
export function officePricingRulesText(c: OfficePricingConfig = officePricingConfig(), nowMs: number = Date.now()) {
  const pct = formatPct(c.pct)
  const t = officePricingTexts(c)
  const promo = isOfficePromoActive(c, nowMs)
    ? ` Promocja: biuro, które założy konto do ${plDate(c.promoRegisterUntil)} (23:59), przez ${monthsWord(
        c.promoMonths,
      )} od rejestracji płaci ${formatPct(c.promoPct)}%, potem automatycznie ${pct}%; biura zapisane później płacą od razu ${pct}%.`
    : ''
  return (
    `Cennik MiSK dla biur rachunkowych i księgowych (ceny netto): biuro płaci MiSK ${pct}% kwoty netto każdej faktury, którą wystawi w MiSK swojemu klientowi prowadzonemu w MiSK (KPiR, ryczałt, pełna księgowość, kadry, PIT, dowolna usługa). ` +
    `Nie ma opłaty za klienta, minimum, górnego limitu ani opłaty za stanowisko; konto biura i wszyscy księgowi kosztują 0 zł. ` +
    `Klient, któremu biuro w danym miesiącu nie wystawiło faktury, kosztuje 0 zł. Korekta faktury biura zmienia opłatę o ten sam procent różnicy, który był przy pierwotnej fakturze, a anulowanie faktury cofa opłatę. ` +
    `${OFFICE_ALL_INCLUDED} MiSK od razu wystawia biuru fakturę za opłatę. ${OFFICE_PAYMENT_TERM} Opłata liczy się od pierwszej faktury: biura nie mają rabatu ani okresu próbnego (14 dni za darmo i rabat 50% są tylko dla firm, a rabat 50% tylko dla firm bez biura rachunkowego). Klient biura płaci za swój pakiet o ${OFFICE_CLIENT_DISCOUNT} zł mniej, więc pakiet Firma ma za 0 zł. Przykład: ${t.exampleNoPromo}${promo}`
  )
}
