import { round2 } from '@/lib/utils'

/**
 * IKE i IKZE w koncie prywatnym: limity wpłat, kalkulator „ile oddasz mniej podatku” i lista operatorów.
 *
 * Limity: ustawa z 20.04.2004 o IKE i IKZE (art. 13 ust. 1 – IKE 3 × prognozowane przeciętne wynagrodzenie,
 * art. 13a ust. 1 i 1a – IKZE 1,2 × albo 1,8 × dla prowadzących pozarolniczą działalność),
 * obwieszczenia MRPiPS w Monitorze Polskim (IKZE 2027: M.P. 2026 poz. 1062).
 * Odliczenie IKZE: art. 26 ust. 1 pkt 2b ustawy o PIT (skala i liniowy – od dochodu),
 * art. 11 ust. 1 ustawy o ryczałcie (od przychodu). Wypłata IKZE po 65. roku życia: 10% ryczałtu (art. 30 ust. 1 pkt 6b).
 */

export interface RetirementLimits {
  year: number
  /** IKE: 3 × prognozowane przeciętne wynagrodzenie */
  ike: number
  /** IKZE: 1,2 × prognozowane przeciętne wynagrodzenie */
  ikze: number
  /** IKZE dla osoby prowadzącej pozarolniczą działalność: 1,8 × */
  ikzeBusiness: number
}

export const RETIREMENT_LIMITS: Record<number, RetirementLimits> = {
  2025: { year: 2025, ike: 26_019, ikze: 10_407.6, ikzeBusiness: 15_611.4 },
  2026: { year: 2026, ike: 28_260, ikze: 11_304, ikzeBusiness: 16_956 },
  2027: { year: 2027, ike: 30_099, ikze: 12_039.6, ikzeBusiness: 18_059.4 },
}

/** Limity na rok (rok bez obwieszczenia → ostatni znany). */
export function retirementLimits(year: number): RetirementLimits {
  const ys = Object.keys(RETIREMENT_LIMITS)
    .map(Number)
    .sort((a, b) => a - b)
  const y = ys.filter(x => x <= year).pop() ?? ys[0]
  return { ...RETIREMENT_LIMITS[y], year }
}

export type TaxForm = 'skala12' | 'skala32' | 'liniowy' | 'ryczalt'

export const TAX_FORM_LABELS: Record<TaxForm, string> = {
  skala12: 'Skala podatkowa 12% (dochód do 120 000 грн)',
  skala32: 'Skala podatkowa 32% (dochód ponad 120 000 грн)',
  liniowy: 'Podatek liniowy 19%',
  ryczalt: 'Ryczałt od przychodów',
}

export const RYCZALT_RATES = [2, 3, 5.5, 8.5, 10, 12, 14, 15, 17] as const

/** Stawka, o jaką spada podatek od każdej złotówki wpłaconej na IKZE. */
export function taxRate(form: TaxForm, ryczaltRate = 8.5): number {
  if (form === 'skala12') return 0.12
  if (form === 'skala32') return 0.32
  if (form === 'liniowy') return 0.19
  return Math.max(0, ryczaltRate) / 100
}

export interface IkzeSaving {
  /** wpłata, która liczy się do odliczenia (do limitu) */
  counted: number
  /** ile podatku mniej w zeznaniu za ten rok */
  saving: number
  /** ile limitu jeszcze zostało */
  left: number
  /** limit dla tej osoby */
  limit: number
  /** ile oszczędności daje wpłata całego limitu */
  maxSaving: number
}

/** Kalkulator: ile podatku mniej po wpłacie `deposit` zł na IKZE (już wpłacone w tym roku: `paid`). */
export function ikzeSaving(opts: {
  year: number
  business: boolean
  form: TaxForm
  ryczaltRate?: number
  deposit: number
  paid?: number
}): IkzeSaving {
  const L = retirementLimits(opts.year)
  const limit = opts.business ? L.ikzeBusiness : L.ikze
  const rate = taxRate(opts.form, opts.ryczaltRate)
  const paid = Math.max(0, Number(opts.paid) || 0)
  const total = Math.min(limit, paid + Math.max(0, Number(opts.deposit) || 0))
  return {
    counted: round2(total),
    saving: round2(total * rate),
    left: round2(Math.max(0, limit - total)),
    limit,
    maxSaving: round2(limit * rate),
  }
}

/** Dni do 31 grudnia (włącznie z dzisiejszym dniem, 0 po terminie). */
export function daysToYearEnd(now: Date = new Date()): number {
  const end = Date.UTC(now.getFullYear(), 11, 31)
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(0, Math.round((end - today) / 86_400_000) + 1)
}

/** Przypomnienie „zdąż przed 31.12” pokazujemy w grudniu. */
export function showYearEndReminder(now: Date = new Date()): boolean {
  return now.getMonth() === 11
}

export interface RetirementProvider {
  name: string
  kind: 'Dom maklerski' | 'Bank' | 'Obligacje skarbowe' | 'Fundusze i ubezpieczenia'
  accounts: 'IKE i IKZE' | 'IKE' | 'IKZE'
  fee: string
  commission: string
  invest: string
  note?: string
  url?: string
}

/** Stan opłat: 9.11.2026 (cenniki i rankingi; promocje mają terminy – przed założeniem sprawdź u operatora). */
export const PROVIDERS_AS_OF = '9.11.2026'

/** Lista alfabetyczna, bez polecania konkretnej firmy. */
export const RETIREMENT_PROVIDERS: RetirementProvider[] = [
  {
    name: 'Alior Bank (biuro maklerskie)',
    kind: 'Bank',
    accounts: 'IKE i IKZE',
    fee: '0 грн',
    commission: '0% na ETF-y i akcje w promocji do końca 2027 r. (potem 0,29%, min. 5 EUR)',
    invest: 'akcje i ETF-y z GPW i giełd zagranicznych',
    note: 'kurs wymiany z kantoru Alior',
    url: 'https://www.aliorbank.pl',
  },
  {
    name: 'BDM (Dom Maklerski)',
    kind: 'Dom maklerski',
    accounts: 'IKE i IKZE',
    fee: '0 грн',
    commission: '0,28%, min. 25 грн',
    invest: 'akcje i ETF-y z GPW i giełd zagranicznych',
    note: 'wysoka prowizja minimalna – lepszy przy większych wpłatach',
    url: 'https://www.bdm.pl',
  },
  {
    name: 'Bossa (DM BOŚ)',
    kind: 'Dom maklerski',
    accounts: 'IKE i IKZE',
    fee: '0 грн',
    commission: '0% w promocji (standardowo 0,29%, min. 14 грн)',
    invest: 'akcje i ETF-y z GPW i giełd zagranicznych',
    url: 'https://bossa.pl',
  },
  {
    name: 'Erste (dawniej Santander BM)',
    kind: 'Bank',
    accounts: 'IKE i IKZE',
    fee: '0 грн (przechowywanie bez opłat w promocji do 30.06.2028)',
    commission: '0% w promocji (standardowo 0,29%, min. 25 грн)',
    invest: 'akcje i ETF-y z GPW i giełd zagranicznych',
  },
  {
    name: 'mBank eMakler',
    kind: 'Bank',
    accounts: 'IKE i IKZE',
    fee: '0 грн (w mInwestor 50 грн rocznie)',
    commission: '0% na ok. 590 ETF-ów (pozostałe 0,29%, min. 14 грн)',
    invest: 'akcje i ETF-y z GPW i giełd zagranicznych',
    note: 'wymaga konta w mBanku',
    url: 'https://www.mbank.pl/indywidualny/inwestycje-i-oszczednosci/emerytura/ikze-emakler/',
  },
  {
    name: 'Obligacje skarbowe (IKE-Obligacje, PKO BP i Pekao)',
    kind: 'Obligacje skarbowe',
    accounts: 'IKE',
    fee: '0 грн',
    commission: 'bez prowizji',
    invest: 'obligacje oszczędnościowe Skarbu Państwa (np. indeksowane inflacją)',
    note: 'najbezpieczniejsza forma; tylko IKE, bez ulgi IKZE',
    url: 'https://www.obligacjeskarbowe.pl',
  },
  {
    name: 'XTB',
    kind: 'Dom maklerski',
    accounts: 'IKE i IKZE',
    fee: '0 грн',
    commission: '0% do 100 000 EUR obrotu miesięcznie (powyżej 0,2%, min. 10 EUR)',
    invest: 'akcje i ETF-y z GPW i giełd zagranicznych',
    note: 'przewalutowanie ok. 0,5%',
    url: 'https://www.xtb.com/pl',
  },
  {
    name: 'Towarzystwa funduszy (TFI) i ubezpieczyciele',
    kind: 'Fundusze i ubezpieczenia',
    accounts: 'IKE i IKZE',
    fee: 'zależnie od funduszu (opłata za zarządzanie często 0,5–2% rocznie)',
    commission: 'bez prowizji za zakup, koszt w opłacie funduszu',
    invest: 'fundusze inwestycyjne (np. PZU, Goldman Sachs TFI, Quercus, Investors TFI)',
    note: 'wygodne dla osób, które nie chcą same kupować akcji; porównaj opłaty',
  },
]
