import { APP_LOCALE } from '@/lib/country'
import { healthRyczaltAmounts, pitParams, type PitParams } from './params'
import { scaleTaxExact } from './advances'
import { round2, roundWhole } from '@/lib/utils'

/**
 * Roczne zeznania PIT: PIT-36 (skala), PIT-36L (liniowy), PIT-28 (ryczałt), PIT-37 (etat, umowy),
 * PIT-38 (kapitały) oraz roczne rozliczenie składki zdrowotnej przedsiębiorcy.
 * Liczymy podstawę, podatek, ulgi (załączniki PIT/O, PIT/D, PIT/BR), wspólne rozliczenie z małżonkiem
 * albo jako osoba samotnie wychowująca dziecko, zwolnienia do 85 528 zł (ulga dla młodych, na powrót,
 * dla rodzin 4+, dla seniorów) i kwotę do zapłaty / zwrotu. Podstawa i podatek w pełnych złotych.
 *
 * Źródła (stan na 2026): podatki.gov.pl (wspólne rozliczenie małżonków), ustawa o PIT art. 6, 21 ust. 1
 * pkt 148 i 152–154, 26, 26h, 27f, 30c; ustawa o ryczałcie art. 11. Limity IKZE z obwieszczeń MRiPS.
 */

export type AnnualForm = 'PIT-36' | 'PIT-36L' | 'PIT-28' | 'PIT-37' | 'PIT-38'

export const ANNUAL_FORM_LABELS: Record<AnnualForm, string> = {
  'PIT-36': 'PIT-36: działalność na skali, etat i inne źródła',
  'PIT-36L': 'PIT-36L: działalność na podatku liniowym',
  'PIT-28': 'PIT-28: ryczałt od przychodów ewidencjonowanych',
  'PIT-37': 'PIT-37: etat, umowy zlecenia i o dzieło (bez działalności)',
  'PIT-38': 'PIT-38: zyski kapitałowe (giełda, kryptowaluty)',
}

export interface EmploymentSource {
  payer: string
  /** PIT-11: przychód, koszty, składki społeczne pobrane przez płatnika, zaliczka */
  revenue: number
  costs: number
  social: number
  advance: number
  /** składka zdrowotna z PIT-11 (liczy się do limitu zwrotu niewykorzystanej ulgi na dzieci) */
  health?: number
  /** etat albo zlecenie – osobne wiersze w PIT-36 */
  kind?: IncomeKind
}
export type IncomeKind = 'etat' | 'zlecenie'

/** Zwolnienia przychodu do 85 528 zł rocznie (łączny limit dla wszystkich czterech ulg). */
export type ExemptionKind = 'mlodzi' | 'powrot' | 'rodzina4' | 'senior'
export const EXEMPTION_LIMIT = 85_528
export const EXEMPTION_LABELS: Record<ExemptionKind, string> = {
  mlodzi: 'Ulga dla młodych (do 26 lat; etat, zlecenie)',
  powrot: 'Ulga na powrót (4 lata od przeprowadzki do Polski)',
  rodzina4: 'Ulga dla rodzin 4+ (co najmniej czworo dzieci)',
  senior: 'Ulga dla pracujących seniorów (wiek emerytalny, bez emerytury)',
}

export interface AnnualDeductions {
  /** wpłaty na IKZE (limit 1,2 albo 1,8 × prognozowanego przeciętnego wynagrodzenia) */
  ikze?: number
  /** darowizny na cele pożytku publicznego, religijne (łącznie z krwiodawstwem do 6% dochodu) */
  donations?: number
  /** darowizny na kościelną działalność charytatywno-opiekuńczą (bez limitu) */
  donationsChurch?: number
  /** honorowe krwiodawstwo: litry oddanej krwi (130 zł za litr, od 2027 r. 260 zł) */
  bloodLiters?: number
  internet?: number
  /** ulga rehabilitacyjna: wydatki bez limitu */
  rehabilitation?: number
  /** ulga rehabilitacyjna: samochód, opiekun, pies asystujący (każdy do 2280 zł) */
  rehabCar?: number
  rehabGuide?: number
  rehabDog?: number
  /** leki: nadwyżka ponad 100 zł miesięcznie (już policzona) */
  rehabMedicines?: number
  /** termomodernizacja: wydatki tego roku */
  thermo?: number
  /** termomodernizacja: kwota nieodliczona w latach poprzednich (do 6 lat) */
  thermoCarried?: number
  /** termomodernizacja: wydatki odliczone już wcześniej (zużyty limit 53 000 zł) */
  thermoUsedBefore?: number
  /** ulgi dla firm, odliczane od dochodu z działalności (skala, liniowy) */
  rnd?: number
  robotics?: number
  expansion?: number
  prototype?: number
  csr?: number
  /** PIT/D – prawa nabyte: ulga odsetkowa (od dochodu) i budowlana / remontowa (od podatku) */
  housingInterest?: number
  housingTax?: number
  otherIncome?: number
}

export interface ChildInput {
  months: number
  /** udział w uldze, gdy dzielona z drugim rodzicem (domyślnie 100%) */
  share?: number
  /** dziecko z niepełnosprawnością – bez limitu dochodu przy jednym dziecku */
  disabled?: boolean
  /** PESEL dziecka – potrzebny tylko w pliku zeznania (PIT/O część E) */
  pesel?: string
}

export interface SpouseInput {
  name?: string
  income: number
  social: number
  advances: number
  health?: number
  deductions?: Pick<AnnualDeductions, 'ikze' | 'internet' | 'rehabilitation' | 'thermo' | 'donations'>
}

export interface AnnualInput {
  form: AnnualForm
  year: number
  /** działalność (z KPiR / ewidencji) */
  business?: {
    revenue: number
    costs: number
    /** ryczałt: przychód wg stawek */
    revenueByRate?: Record<string, number>
    /** ryczałt: braki, przez które stawki nie da się ustalić (np. podział nadwyżki ponad próg) – zeznanie nie powstanie */
    rateBlockers?: string[]
    social: number
    health: number
    advancesPaid: number
    lossDeduction?: number
  }
  employment?: EmploymentSource[]
  capital?: {
    revenue: number
    costs: number
    foreignTaxPaid: number
    cryptoRevenue: number
    cryptoCosts: number
    cryptoLossFromPrevYears: number
    /** dywidendy i odsetki z zagranicy (brutto, PLN) – część G PIT-38 */ dividends?: number
    /** podatek pobrany za granicą od dywidend/odsetek */ dividendsTaxPaid?: number
  }
  deductions?: AnnualDeductions
  children?: ChildInput[]
  /** wspólne rozliczenie z małżonkiem (skala): dochód, składki, zaliczki i odliczenia małżonka */
  spouse?: SpouseInput | null
  /** rozliczenie jako osoba samotnie wychowująca dziecko (skala) */
  singleParent?: boolean
  /** zwolnienie przychodu do 85 528 zł */
  exemption?: {
    kind: ExemptionKind
    /** przychód objęty zwolnieniem, gdy tylko część roku (np. do 26. urodzin) */ eligibleRevenue?: number
  } | null
  /** 1,5% dla organizacji pożytku publicznego */
  oppKrs?: string | null
  /** dane potrzebne tylko do pliku dla urzędu (nie zmieniają wyniku) */
  filing?: AnnualFiling | null
}

export interface AnnualFiling {
  firstName: string
  lastName: string
  birthDate: string
  taxOffice: string
  /** adres zamieszkania podatnika – wymagają go PIT-28 i PIT-36 */
  address?: {
    voivodeship: string
    county: string
    commune: string
    street: string
    houseNo: string
    flatNo: string
    city: string
    postalCode: string
  }
  /** zaliczki (ryczałt) za miesiące I–XII, kwartalnie w 3., 6., 9. i 12. miesiącu: należne i wpłacone */
  advancesDue: number[]
  advancesPaid: number[]
  quarterly?: boolean
  /** rachunek do zwrotu nadpłaty */
  iban?: string
  /** zgoda na przekazanie OPP imienia, nazwiska i adresu */
  oppConsent?: boolean
  /** małżonek przy wspólnym rozliczeniu (PIT-36) */
  spouse?: { firstName: string; lastName: string; pesel: string; revenue: number; costs: number; kind?: IncomeKind }
  /** obdarowani (PIT/O część D): nazwa, KRS albo NIP, kwota darowizny */
  donees?: Donee[]
  correction?: boolean
}

export interface Donee {
  name: string
  /** KRS (10 cyfr) albo NIP */
  id: string
  amount: number
}

/** Rodzaj ulgi – po nim lib/edeklaracje/annual.ts wybiera pozycję w pliku zeznania. */
export type ReliefKey =
  | 'ikze'
  | 'internet'
  | 'rehab'
  | 'thermo'
  | 'rnd'
  | 'robotics'
  | 'expansion'
  | 'prototype'
  | 'csr'
  | 'housingInterest'
  | 'donations'
  | 'donationsChurch'
  | 'housingTax'
  | 'children'

export interface ReliefItem {
  key: ReliefKey
  label: string
  amount: number
  /** od dochodu / przychodu albo od podatku */
  from: 'income' | 'tax'
  attachment?: string
  /** kto korzysta przy wspólnym rozliczeniu */
  who?: 'taxpayer' | 'spouse'
}

export interface AnnualResult {
  form: AnnualForm
  lines: { label: string; value: number; strong?: boolean }[]
  base: number
  tax: number
  reliefs: number
  taxDue: number
  advances: number
  toPay: number
  refund: number
  opp: number
  notes: string[]
  /** szczegóły ulg i odliczeń */
  reliefItems?: ReliefItem[]
  /** załączniki do dołączenia (PIT/O, PIT/D, PIT/B, PIT/BR) */
  attachments?: string[]
  /** zwrot niewykorzystanej ulgi na dzieci (do wysokości składek) */
  childRefund?: number
  /** termomodernizacja do odliczenia w następnych latach */
  thermoCarryForward?: number
  /** przychód zwolniony z podatku (ulga dla młodych, 4+, senior, powrót) */
  exemptRevenue?: number
  /** porównanie: osobno vs wspólnie (albo samotny rodzic vs zwykłe) */
  jointComparison?: { mode: 'spouse' | 'single-parent'; separate: number; joint: number; saving: number }
}

const r0 = roundWhole
const pos = (n: number | undefined | null) => Math.max(0, Number(n) || 0)

/** Limity roczne (rok podatkowy). */
const LIMITS: Record<number, { ikze: number; ikzeBusiness: number }> = {
  2024: { ikze: 9388.8, ikzeBusiness: 14_083.2 },
  2025: { ikze: 10_407.6, ikzeBusiness: 15_611.4 },
  2026: { ikze: 11_304, ikzeBusiness: 16_956 },
  2027: { ikze: 12_039.6, ikzeBusiness: 18_059.4 },
}
export function reliefLimits(year: number) {
  const ys = Object.keys(LIMITS)
    .map(Number)
    .sort((a, b) => a - b)
  const y = ys.filter(x => x <= year).pop() ?? ys[0]
  return {
    ...LIMITS[y],
    // Uchylona od 1.01.2027 (Dz.U. 2026 poz. 1541); za 2027 r. tylko dla tych, którzy pierwszy raz odliczyli ją za 2026 r. (art. 5)
    internet: year >= 2028 ? 0 : 760,
    thermo: 53_000,
    rehabItem: 2280,
    // Od 2027 r. podwojona rekompensata (art. 26 ust. 1 pkt 9 lit. c, Dz.U. 2026 poz. 1541)
    bloodPerLiter: year >= 2027 ? 260 : 130,
    donationsShare: 0.06,
    exemption: EXEMPTION_LIMIT,
    childOneLimitJoint: 112_000,
    childOneLimitSingle: 56_000,
  }
}

/** Ulga na dzieci (art. 27f): 1112,04 zł na 1. i 2. dziecko, 2000,04 zł na 3., 2700 zł na 4. i kolejne (za pełny rok). */
export function childRelief(children: ChildInput[], totalIncome: number, joint: boolean): number {
  if (!children.length) return 0
  // jedno dziecko: limit dochodu 112 000 zł (małżonkowie łącznie, samotny rodzic), 56 000 zł pozostali.
  // Dziecko z niepełnosprawnością: bez limitu.
  if (children.length === 1 && !children[0].disabled && totalIncome > (joint ? 112_000 : 56_000)) return 0
  return round2(childReliefParts(children).reduce((s, v) => s + v, 0))
}

/** Ulga na każde dziecko osobno (PIT/O część E), bez sprawdzania limitu dochodu. */
export function childReliefParts(children: ChildInput[]): number[] {
  const yearly = [1112.04, 1112.04, 2000.04]
  return children.map((c, i) => {
    const share = c.share == null ? 1 : Math.min(100, Math.max(0, Number(c.share) || 0)) / 100
    return round2((((yearly[i] ?? 2700) * Math.min(12, Math.max(0, c.months))) / 12) * share)
  })
}

type Scope = 'scale' | 'linear' | 'ryczalt'

/**
 * Odliczenia od dochodu (skala, liniowy) albo od przychodu (ryczałt), w kolejności z PIT/O.
 * Każde odliczenie ograniczone do pozostałego dochodu; termomodernizacja przechodzi na kolejne lata.
 */
export function incomeDeductions(
  d: AnnualDeductions | undefined,
  income: number,
  scope: Scope,
  opts: { year: number; businessIncome: number; who?: 'taxpayer' | 'spouse' },
) {
  const L = reliefLimits(opts.year)
  const items: ReliefItem[] = []
  const notes: string[] = []
  let left = Math.max(0, income)
  const take = (key: ReliefKey, label: string, want: number, attachment = 'PIT/O', cap = left) => {
    const v = round2(Math.min(Math.max(0, want), Math.max(0, cap), left))
    if (v > 0) {
      items.push({ key, label, amount: v, from: 'income', attachment, who: opts.who })
      left = round2(left - v)
    }
    return v
  }

  const ikzeLimit = opts.businessIncome > 0 ? L.ikzeBusiness : L.ikze
  if (pos(d?.ikze) > ikzeLimit) notes.push(`IKZE ograniczone do limitu ${ikzeLimit.toLocaleString(APP_LOCALE)} zł`)
  take('ikze', 'Wpłaty na IKZE', Math.min(pos(d?.ikze), ikzeLimit))

  if (scope !== 'linear') {
    take('internet', 'Ulga internetowa', Math.min(L.internet, pos(d?.internet)))
    if (pos(d?.internet) && opts.year === 2027)
      notes.push('Ulga internetowa za 2027 r. przysługuje tylko, gdy pierwszy raz odliczono ją w zeznaniu za 2026 r.')
    else if (pos(d?.internet) && !L.internet)
      notes.push('Ulgi internetowej nie ma już w przepisach (ostatni raz za 2027 r.)')
    const rehab =
      pos(d?.rehabilitation) +
      Math.min(L.rehabItem, pos(d?.rehabCar)) +
      Math.min(L.rehabItem, pos(d?.rehabGuide)) +
      Math.min(L.rehabItem, pos(d?.rehabDog)) +
      pos(d?.rehabMedicines)
    take('rehab', 'Ulga rehabilitacyjna', rehab)
  } else if (pos(d?.internet) || pos(d?.rehabilitation)) {
    notes.push('Na podatku liniowym ulga internetowa i rehabilitacyjna nie przysługują')
  }

  // termomodernizacja: limit 53 000 zł na podatnika (każdy z małżonków osobno), do 6 lat
  const thermoRoom = Math.max(0, L.thermo - pos(d?.thermoUsedBefore))
  const thermoNow = Math.min(pos(d?.thermo), thermoRoom)
  if (pos(d?.thermo) > thermoRoom)
    notes.push(`Termomodernizacja ograniczona do pozostałego limitu ${thermoRoom.toLocaleString(APP_LOCALE)} zł`)
  const thermoPool = round2(thermoNow + pos(d?.thermoCarried))
  const thermoUsed = take('thermo', 'Ulga termomodernizacyjna', thermoPool)
  const thermoCarryForward = round2(thermoPool - thermoUsed)

  // ulgi dla firm – tylko od dochodu z działalności (skala, liniowy)
  if (scope !== 'ryczalt') {
    let bizLeft = Math.max(0, opts.businessIncome)
    const biz = (key: ReliefKey, label: string, want: number, att?: string) => {
      const v = take(key, label, want, att, bizLeft)
      bizLeft -= v
    }
    biz('rnd', 'Ulga badawczo-rozwojowa (B+R)', pos(d?.rnd), 'PIT/BR')
    biz('robotics', 'Ulga na robotyzację', pos(d?.robotics))
    biz('expansion', 'Ulga na ekspansję', pos(d?.expansion))
    if (pos(d?.expansion) && opts.year >= 2027)
      notes.push('Ulga na ekspansję od 2027 r. obejmuje tylko koszty poniesione przed 1 stycznia 2027 r.')
    biz('prototype', 'Ulga na prototyp', pos(d?.prototype))
    biz('csr', 'Ulga sponsoringowa (sport, kultura, edukacja)', pos(d?.csr))
  }

  if (scope === 'scale') take('housingInterest', 'Ulga odsetkowa (prawa nabyte)', pos(d?.housingInterest), 'PIT/D')

  if (scope !== 'linear') {
    // darowizny + krwiodawstwo łącznie do 6% dochodu (przychodu na ryczałcie)
    const cap6 = round2(left * L.donationsShare)
    const blood = pos(d?.bloodLiters) * L.bloodPerLiter
    const want = pos(d?.donations) + blood
    if (want > cap6) notes.push(`Darowizny i krwiodawstwo ograniczone do 6% (${cap6.toLocaleString(APP_LOCALE)} zł)`)
    take('donations', 'Darowizny i krwiodawstwo (do 6%)', want, 'PIT/O', cap6)
    take('donationsChurch', 'Darowizny na kościelną działalność charytatywną', pos(d?.donationsChurch))
  } else if (pos(d?.donations) || pos(d?.bloodLiters) || pos(d?.donationsChurch)) {
    notes.push('Na podatku liniowym darowizn nie odlicza się')
  }

  const total = round2(items.reduce((s, i) => s + i.amount, 0))
  return { items, total, thermoCarryForward, notes }
}

/** Zwolnienie przychodu do 85 528 zł: najpierw etat i zlecenia, potem działalność (oprócz ulgi dla młodych). */
export function applyExemption(input: AnnualInput) {
  const ex = input.exemption
  const emp = (input.employment ?? []).map(e => ({ ...e }))
  const b = input.business
  if (!ex) return { emp, bizRevenueExempt: 0, total: 0 }
  const bizEligible = ex.kind !== 'mlodzi' && b ? pos(b.revenue) : 0
  const autoEligible = emp.reduce((s, e) => s + pos(e.revenue), 0) + bizEligible
  let left = Math.min(
    EXEMPTION_LIMIT,
    ex.eligibleRevenue != null && ex.eligibleRevenue > 0 ? Math.min(ex.eligibleRevenue, autoEligible) : autoEligible,
  )
  let total = 0
  for (const e of emp) {
    const rev = pos(e.revenue)
    const x = Math.min(rev, left)
    if (x > 0 && rev > 0) {
      const k = (rev - x) / rev
      e.revenue = round2(rev - x)
      e.costs = round2(pos(e.costs) * k)
      left -= x
      total += x
    }
  }
  let bizRevenueExempt = 0
  if (bizEligible > 0 && left > 0) {
    bizRevenueExempt = round2(Math.min(bizEligible, left))
    total += bizRevenueExempt
  }
  return { emp, bizRevenueExempt, total: round2(total) }
}

export interface RyczaltPart {
  rate: number
  revenue: number
  /** udział przychodu w całości, w % (poz. 75–86 PIT-28) */
  share: number
  /** składki społeczne, IKZE i ulgi przypadające na stawkę (poz. 108–119) */
  deduction: number
  /** połowa składki zdrowotnej przypadająca na stawkę (poz. 121–129) */
  health: number
  /** przychód po odliczeniach (poz. 131–142) */
  after: number
  /** podstawa w pełnych złotych (poz. 196–207) i ryczałt (poz. 211–222) */
  base: number
  tax: number
}

/** Dzieli kwotę wg udziałów (suma co do grosza), nie więcej niż limit każdej pozycji. */
function allocate(total: number, weights: number[], caps: number[]): number[] {
  const out = weights.map((w, i) => Math.min(round2(total * w), caps[i]))
  let rest = round2(total - out.reduce((s, v) => s + v, 0))
  const order = weights.map((_, i) => i).sort((a, b) => caps[b] - caps[a])
  for (const i of order) {
    if (!rest) break
    const next = Math.min(caps[i], Math.max(0, round2(out[i] + rest)))
    rest = round2(rest - (next - out[i]))
    out[i] = next
  }
  return out
}

/** Przychód wg stawek po zwolnieniu do 85 528 zł (rozłożonym proporcjonalnie, suma co do grosza). */
export function ratesAfterExemption(rates: Record<string, number>, exempt: number): Record<string, number> {
  const keys = Object.keys(rates)
  const values = keys.map(k => round2(rates[k]))
  const total = round2(values.reduce((s, v) => s + v, 0))
  if (!(exempt > 0) || !total) return Object.fromEntries(keys.map((k, i) => [k, values[i]]))
  const left = allocate(
    Math.max(0, round2(total - exempt)),
    values.map(v => v / total),
    values,
  )
  return Object.fromEntries(keys.map((k, i) => [k, left[i]]))
}

/**
 * Odliczenia na ryczałcie rozłożone na stawki dokładnie tak, jak każe wzór PIT-28(28): strata, składki społeczne i ulgi
 * × udział zaokrąglony do dwóch miejsc (część F.1), połowa składki zdrowotnej × udział przychodu z działalności (F.2).
 */
export function ryczaltSplit(rates: Record<string, number>, deductions: number, health: number): RyczaltPart[] {
  const rows = Object.entries(rates)
    .map(([k, v]) => ({ rate: Number(k), revenue: round2(v) }))
    .filter(x => x.revenue > 0)
    .sort((a, b) => b.rate - a.rate)
  const total = round2(rows.reduce((s, x) => s + x.revenue, 0))
  if (!total) return []
  const revenue = rows.map(x => x.revenue)
  const weights = revenue.map(v => v / total)
  const share = allocate(
    100,
    weights,
    revenue.map(() => 100),
  )
  const ded = allocate(
    Math.min(total, round2(deductions)),
    share.map(x => x / 100),
    revenue,
  )
  const left = revenue.map((v, i) => round2(v - ded[i]))
  const hlt = allocate(Math.min(round2(left.reduce((s, v) => s + v, 0)), round2(health)), weights, left)
  return rows.map((x, i) => {
    const after = round2(left[i] - hlt[i])
    const base = r0(after)
    return {
      ...x,
      share: share[i],
      deduction: ded[i],
      health: hlt[i],
      after,
      base,
      tax: round2((base * x.rate) / 100),
    }
  })
}

export function computeAnnual(input: AnnualInput, params?: PitParams): AnnualResult {
  const p = params ?? pitParams(input.year)
  const lines: AnnualResult['lines'] = []
  const notes: string[] = []
  const reliefItems: ReliefItem[] = []
  const attachments = new Set<string>()
  const exemption = applyExemption(input)
  const emp = exemption.emp
  const empIncome = emp.reduce((s, e) => s + Math.max(0, e.revenue - e.costs), 0)
  const empSocial = emp.reduce((s, e) => s + pos(e.social), 0)
  const empHealth = emp.reduce((s, e) => s + pos(e.health), 0)
  // Zaliczki wpisuje się w zeznaniu w pełnych złotych, osobno dla etatu, zleceń i firmy
  const empAdvances = (['etat', 'zlecenie'] as const).reduce(
    (t, kind) => t + r0(emp.reduce((s, e) => s + ((e.kind ?? 'etat') === kind ? pos(e.advance) : 0), 0)),
    0,
  )
  const b = input.business
  // działalność po zwolnieniu przychodu (koszty proporcjonalnie)
  const bizRev = b ? pos(b.revenue) - exemption.bizRevenueExempt : 0
  const bizCosts = b ? (pos(b.revenue) > 0 ? pos(b.costs) * (bizRev / pos(b.revenue)) : pos(b.costs)) : 0
  let base = 0
  let tax = 0
  let reliefs = 0
  let childRefund = 0
  let thermoCarryForward = 0
  let jointComparison: AnnualResult['jointComparison']
  /** PIT-38 część G: podatek od dywidend i odsetek z zagranicy (osobno od części C/E) */
  let dividendTax = 0
  let advances = 0
  const L = reliefLimits(input.year)

  if (exemption.total > 0 && input.exemption) {
    lines.push({
      label: `Przychód zwolniony: ${EXEMPTION_LABELS[input.exemption.kind].split(' (')[0].toLowerCase()}`,
      value: exemption.total,
    })
    if (input.form === 'PIT-28' || input.form === 'PIT-36L' || input.form === 'PIT-38') {
      if (input.exemption.kind === 'mlodzi')
        notes.push('Ulga dla młodych obejmuje tylko etat i zlecenia, nie działalność')
    }
  }

  switch (input.form) {
    case 'PIT-37':
    case 'PIT-36': {
      const bizIncome = b ? bizRev - bizCosts : 0
      if (b) {
        lines.push({ label: 'Dochód z działalności', value: round2(bizIncome) })
        attachments.add('PIT/B')
      }
      if (emp.length) lines.push({ label: 'Dochód ze stosunku pracy i umów (PIT-11)', value: round2(empIncome) })
      const social = empSocial + (b ? pos(b.social) : 0)
      const loss = b ? Math.min(pos(b.lossDeduction), Math.max(0, bizIncome)) : 0
      const income = Math.max(0, bizIncome) + empIncome + pos(input.deductions?.otherIncome) - loss
      lines.push({ label: 'Składki społeczne do odliczenia', value: round2(social) })
      if (loss) lines.push({ label: 'Strata z lat ubiegłych', value: round2(loss) })
      const afterSocial = Math.max(0, income - social)
      const d = incomeDeductions(input.deductions, afterSocial, 'scale', {
        year: input.year,
        businessIncome: Math.max(0, bizIncome - loss),
        who: 'taxpayer',
      })
      reliefItems.push(...d.items)
      notes.push(...d.notes)
      thermoCarryForward = d.thermoCarryForward
      if (d.total) lines.push({ label: 'Odliczenia od dochodu (PIT/O)', value: d.total })
      const ownBase = Math.max(0, round2(afterSocial - d.total))
      base = r0(ownBase)
      advances = empAdvances + (b ? r0(pos(b.advancesPaid)) : 0)
      let contributionsForRefund = social + empHealth + (b ? pos(b.health) : 0)
      let incomeForChildLimit = afterSocial

      if (input.spouse) {
        const s = input.spouse
        const spouseAfterSocial = Math.max(0, pos(s.income) - pos(s.social))
        const sd = incomeDeductions(s.deductions, spouseAfterSocial, 'scale', {
          year: input.year,
          businessIncome: 0,
          who: 'spouse',
        })
        reliefItems.push(...sd.items.map(i => ({ ...i, label: `${i.label} (małżonek)` })))
        notes.push(...sd.notes.map(n => `Małżonek: ${n}`))
        const spouseBase = Math.max(0, round2(spouseAfterSocial - sd.total))
        const joint = r0(ownBase + spouseBase)
        // Jak w poz. 295–296 PIT-36: połowa sumy podstaw zaokrąglona do złotych, podatek razy dwa
        tax = round2(2 * scaleTaxExact(r0((ownBase + spouseBase) / 2), p))
        const separate = round2(scaleTaxExact(base, p) + scaleTaxExact(r0(spouseBase), p))
        jointComparison = { mode: 'spouse', separate, joint: tax, saving: round2(separate - tax) }
        lines.push({ label: 'Dochód małżonka po składkach', value: round2(spouseAfterSocial) })
        if (sd.total) lines.push({ label: 'Odliczenia małżonka', value: sd.total })
        lines.push({ label: 'Podstawa łączna z małżonkiem', value: joint })
        advances += r0(pos(s.advances))
        contributionsForRefund += pos(s.social) + pos(s.health)
        incomeForChildLimit += spouseAfterSocial
        notes.push('Wspólne rozliczenie z małżonkiem: podatek = 2 × podatek od połowy łącznej podstawy')
        if (input.singleParent)
          notes.push('Wybrano wspólne rozliczenie z małżonkiem – rozliczenie samotnego rodzica pominięte')
      } else if (input.singleParent) {
        tax = round2(2 * scaleTaxExact(r0(ownBase / 2), p))
        const separate = scaleTaxExact(base, p)
        jointComparison = { mode: 'single-parent', separate, joint: tax, saving: round2(separate - tax) }
        notes.push(
          'Osoba samotnie wychowująca dziecko: podatek = 2 × podatek od połowy dochodu (dziecko małoletnie, z zasiłkiem pielęgnacyjnym albo uczące się do 25 lat)',
        )
        if (!(input.children ?? []).length)
          notes.push('Rozliczenie samotnego rodzica wymaga dziecka – dodaj dziecko w uldze na dzieci')
      } else {
        tax = scaleTaxExact(base, p)
      }

      // odliczenia od podatku: ulga mieszkaniowa (PIT/D), potem ulga na dzieci (PIT/O)
      const housing = Math.min(tax, pos(input.deductions?.housingTax))
      if (housing) {
        reliefItems.push({
          key: 'housingTax',
          label: 'Ulga budowlana / remontowa (prawa nabyte)',
          amount: housing,
          from: 'tax',
          attachment: 'PIT/D',
        })
        lines.push({ label: 'Ulga mieszkaniowa (PIT/D)', value: housing })
      }
      const child = childRelief(input.children ?? [], incomeForChildLimit, !!input.spouse || !!input.singleParent)
      const childUsed = Math.min(Math.max(0, tax - housing), child)
      if (input.children?.length && !child)
        notes.push(
          `Ulga na jedno dziecko nie przysługuje przy dochodzie ponad limit (${(input.spouse || input.singleParent ? L.childOneLimitJoint : L.childOneLimitSingle).toLocaleString(APP_LOCALE)} zł)`,
        )
      if (child) {
        reliefItems.push({ key: 'children', label: 'Ulga na dzieci', amount: child, from: 'tax', attachment: 'PIT/O' })
        // zwrot niewykorzystanej ulgi do wysokości składek społecznych i zdrowotnych (art. 27f ust. 8)
        const unused = round2(child - childUsed)
        childRefund = round2(Math.min(unused, contributionsForRefund))
        if (unused > 0)
          notes.push(
            childRefund < unused
              ? `Niewykorzystana ulga na dzieci ${unused.toLocaleString(APP_LOCALE)} zł – zwrot ograniczony do składek: ${childRefund.toLocaleString(APP_LOCALE)} zł`
              : `Niewykorzystana ulga na dzieci wraca w zwrocie: ${childRefund.toLocaleString(APP_LOCALE)} zł`,
          )
      }
      reliefs = round2(housing + childUsed)
      if (housing) attachments.add('PIT/D')
      if (b) notes.push('Składka zdrowotna na skali nie jest odliczana od podatku ani dochodu')
      break
    }
    case 'PIT-36L': {
      if (!b) throw new Error('PIT-36L wymaga danych z działalności')
      attachments.add('PIT/B')
      const income = bizRev - bizCosts
      const health = Math.min(pos(b.health), p.linearHealthLimit)
      const loss = Math.min(pos(b.lossDeduction), Math.max(0, income))
      lines.push({ label: 'Dochód z działalności', value: round2(income) })
      lines.push({ label: 'Składki społeczne', value: round2(pos(b.social)) })
      lines.push({
        label: `Składka zdrowotna (do limitu ${p.linearHealthLimit.toLocaleString(APP_LOCALE)} zł)`,
        value: round2(health),
      })
      if (loss) lines.push({ label: 'Strata z lat ubiegłych', value: round2(loss) })
      const afterContrib = Math.max(0, income - pos(b.social) - health - loss)
      const d = incomeDeductions(input.deductions, afterContrib, 'linear', {
        year: input.year,
        businessIncome: afterContrib,
        who: 'taxpayer',
      })
      reliefItems.push(...d.items)
      notes.push(...d.notes)
      thermoCarryForward = d.thermoCarryForward
      if (d.total) lines.push({ label: 'Odliczenia (IKZE, termomodernizacja, ulgi dla firm)', value: d.total })
      base = Math.max(0, r0(afterContrib - d.total))
      tax = r0(base * p.linearRate)
      advances = pos(b.advancesPaid)
      if (input.children?.length)
        notes.push(
          'Na podatku liniowym ulga na dzieci nie przysługuje (chyba że są też dochody na skali – wtedy w PIT-36/PIT-37)',
        )
      if (input.spouse || input.singleParent)
        notes.push('Na podatku liniowym nie można rozliczyć się wspólnie z małżonkiem ani jako samotny rodzic')
      if (emp.length) notes.push('Dochody z etatu rozlicza się osobno w PIT-37 (nie łączą się z PIT-36L)')
      break
    }
    case 'PIT-28': {
      if (!b) throw new Error('PIT-28 wymaga danych z działalności')
      if (b.rateBlockers?.length) throw new Error(b.rateBlockers[0])
      const rates0 = b.revenueByRate && Object.keys(b.revenueByRate).length ? b.revenueByRate : { '8.5': b.revenue }
      const rates = ratesAfterExemption(rates0, exemption.bizRevenueExempt)
      const total = Object.values(rates).reduce((s, v) => s + v, 0)
      const contrib = pos(b.social) + pos(b.health) * p.ryczaltHealthDeductShare
      // Strata z lat ubiegłych obniża przychód przed składkami (art. 11 ust. 1 ustawy o ryczałcie, poz. 97 PIT-28)
      const loss = Math.min(round2(total), pos(b.lossDeduction))
      const afterContrib = Math.max(0, total - loss - contrib)
      const d = incomeDeductions(input.deductions, afterContrib, 'ryczalt', {
        year: input.year,
        businessIncome: afterContrib,
        who: 'taxpayer',
      })
      reliefItems.push(...d.items)
      notes.push(...d.notes)
      thermoCarryForward = d.thermoCarryForward
      const split = ryczaltSplit(rates, loss + pos(b.social) + d.total, pos(b.health) * p.ryczaltHealthDeductShare)
      lines.push({ label: 'Przychód ewidencjonowany', value: round2(total) })
      if (loss > 0) lines.push({ label: 'Strata z lat ubiegłych', value: loss })
      lines.push({ label: 'Składki społeczne + 50% zdrowotnej', value: round2(contrib) })
      if (d.total) lines.push({ label: 'Odliczenia od przychodu (PIT/O)', value: d.total })
      for (const x of split) {
        base += x.base
        tax += x.tax
        lines.push({
          label: `Stawka ${String(x.rate).replace('.', ',')}%: podstawa ${x.base.toLocaleString(APP_LOCALE)} zł`,
          value: x.tax,
        })
      }
      tax = r0(tax)
      advances = pos(b.advancesPaid)
      if (input.children?.length) notes.push('Na ryczałcie ulga na dzieci nie przysługuje')
      if (input.spouse || input.singleParent)
        notes.push(
          'Ryczałt z działalności wyklucza wspólne rozliczenie z małżonkiem (nie wyklucza go ryczałt z najmu prywatnego)',
        )
      break
    }
    case 'PIT-38': {
      const c = input.capital ?? {
        revenue: 0,
        costs: 0,
        foreignTaxPaid: 0,
        cryptoRevenue: 0,
        cryptoCosts: 0,
        cryptoLossFromPrevYears: 0,
      }
      const gain = c.revenue - c.costs
      const crypto = c.cryptoRevenue - c.cryptoCosts - pos(c.cryptoLossFromPrevYears)
      lines.push({ label: 'Dochód z papierów wartościowych (PIT-8C)', value: round2(gain) })
      lines.push({ label: 'Dochód z kryptowalut', value: round2(crypto) })
      base = Math.max(0, r0(gain)) + Math.max(0, r0(crypto))
      tax = r0(base * 0.19)
      reliefs = Math.min(tax, pos(c.foreignTaxPaid))
      if (crypto < 0)
        notes.push(
          `Nadwyżka kosztów kryptowalut ${round2(-crypto).toLocaleString(APP_LOCALE)} zł przechodzi na następny rok`,
        )
      if (gain < 0)
        notes.push(
          'Strata z papierów wartościowych: można odliczać przez 5 kolejnych lat (do 50% w roku albo do 5 mln zł jednorazowo)',
        )
      // Część G: zryczałtowany podatek 19% od dywidend i odsetek z zagranicy minus podatek pobrany za granicą (najwyżej do 19%)
      const div = pos(c.dividends)
      if (div) {
        const divTax = round2(div * 0.19)
        const divPaid = Math.min(divTax, pos(c.dividendsTaxPaid))
        const divDue = Math.max(0, r0(divTax - divPaid))
        lines.push({ label: 'Dywidendy i odsetki z zagranicy (brutto)', value: round2(div) })
        lines.push({ label: 'Podatek 19% od dywidend minus pobrany za granicą', value: divDue })
        dividendTax = divDue
      }
      break
    }
  }

  if (reliefItems.some(i => i.attachment === 'PIT/O')) attachments.add('PIT/O')
  if (reliefItems.some(i => i.attachment === 'PIT/D')) attachments.add('PIT/D')
  if (reliefItems.some(i => i.attachment === 'PIT/BR')) attachments.add('PIT/BR')
  if (thermoCarryForward > 0)
    notes.push(
      `Termomodernizacja: ${thermoCarryForward.toLocaleString(APP_LOCALE)} zł do odliczenia w kolejnych latach (najdłużej 6 lat od roku wydatku)`,
    )

  const taxDue = Math.max(0, r0(tax - reliefs)) + dividendTax
  const diff = taxDue - r0(advances) - childRefund
  const opp = input.oppKrs ? Math.floor(Math.max(0, taxDue) * 0.015 * 10) / 10 : 0
  lines.push({ label: 'Podstawa opodatkowania', value: base, strong: true })
  lines.push({ label: 'Podatek', value: tax })
  if (input.form === 'PIT-38' && reliefs) lines.push({ label: 'Podatek zapłacony za granicą', value: reliefs })
  else if (reliefs) {
    const childLine = reliefs - (reliefItems.find(i => i.from === 'tax' && i.attachment === 'PIT/D')?.amount ?? 0)
    if (childLine > 0) lines.push({ label: 'Ulga na dzieci', value: round2(childLine) })
  }
  lines.push({ label: 'Podatek należny', value: taxDue, strong: true })
  lines.push({ label: 'Zaliczki wpłacone / pobrane', value: r0(advances) })
  if (childRefund) lines.push({ label: 'Zwrot niewykorzystanej ulgi na dzieci', value: childRefund })
  lines.push({ label: diff >= 0 ? 'Do zapłaty' : 'Nadpłata (zwrot)', value: round2(Math.abs(diff)), strong: true })
  if (opp) lines.push({ label: '1,5% dla OPP', value: opp })
  return {
    form: input.form,
    lines,
    base,
    tax: r0(tax),
    reliefs,
    taxDue,
    advances: r0(advances),
    toPay: round2(Math.max(0, diff)),
    refund: round2(Math.max(0, -diff)),
    opp,
    notes,
    reliefItems,
    attachments: [...attachments].sort(),
    childRefund,
    thermoCarryForward,
    exemptRevenue: exemption.total,
    jointComparison,
  }
}

/**
 * Roczne rozliczenie składki zdrowotnej przedsiębiorcy (luty–styczeń; składane w ZUS DRA za kwiecień).
 * Skala 9%, liniowy 4,9% rocznego dochodu po składkach społecznych (nie mniej niż 12 × minimum),
 * ryczałt wg rocznego przychodu po odjęciu składek społecznych (60 000 / 300 000 zł, art. 81 ust. 2g) × 12.
 */
export function annualHealth(
  form: 'skala' | 'liniowy' | 'ryczalt',
  income: number,
  social: number,
  revenue: number,
  paid: number,
  year: number,
) {
  const p = pitParams(year)
  let due: number
  if (form === 'ryczalt') {
    const h = healthRyczaltAmounts(p, { simulate: true }).amounts
    if (!h) throw new Error(`Brak kwot składki zdrowotnej na ryczałcie na ${year} r.`)
    const net = round2(revenue - social)
    due = 12 * (net > 300_000 ? h.above300k : net > 60_000 ? h.upTo300k : h.upTo60k)
  } else {
    const rate = form === 'liniowy' ? p.healthLinearRate : p.healthScaleRate
    due = Math.max(12 * p.healthMin, Math.max(0, income - social) * rate)
  }
  due = round2(due)
  return { due, paid: round2(paid), toPay: round2(Math.max(0, due - paid)), overpaid: round2(Math.max(0, paid - due)) }
}
