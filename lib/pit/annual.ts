import { pitParams, type PitParams } from './params'
import { scaleTax } from './advances'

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
}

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
  /** honorowe krwiodawstwo: litry oddanej krwi (130 zł za litr) */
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
    social: number
    health: number
    advancesPaid: number
    lossDeduction?: number
  }
  employment?: EmploymentSource[]
  capital?: { revenue: number; costs: number; foreignTaxPaid: number; cryptoRevenue: number; cryptoCosts: number; cryptoLossFromPrevYears: number; /** dywidendy i odsetki z zagranicy (brutto, PLN) – część G PIT-38 */ dividends?: number; /** podatek pobrany za granicą od dywidend/odsetek */ dividendsTaxPaid?: number }
  deductions?: AnnualDeductions
  children?: ChildInput[]
  /** wspólne rozliczenie z małżonkiem (skala): dochód, składki, zaliczki i odliczenia małżonka */
  spouse?: SpouseInput | null
  /** rozliczenie jako osoba samotnie wychowująca dziecko (skala) */
  singleParent?: boolean
  /** zwolnienie przychodu do 85 528 zł */
  exemption?: { kind: ExemptionKind; /** przychód objęty zwolnieniem, gdy tylko część roku (np. do 26. urodzin) */ eligibleRevenue?: number } | null
  /** 1,5% dla organizacji pożytku publicznego */
  oppKrs?: string | null
}

export interface ReliefItem {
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

const r2 = (n: number) => Math.round(n * 100) / 100
const r0 = (n: number) => Math.round(n)
const pos = (n: number | undefined | null) => Math.max(0, Number(n) || 0)

/** Limity roczne (rok podatkowy). */
const LIMITS: Record<number, { ikze: number; ikzeBusiness: number }> = {
  2024: { ikze: 9388.8, ikzeBusiness: 14_083.2 },
  2025: { ikze: 9388.8, ikzeBusiness: 14_083.2 },
  2026: { ikze: 11_304, ikzeBusiness: 16_956 },
}
export function reliefLimits(year: number) {
  const ys = Object.keys(LIMITS).map(Number).sort((a, b) => a - b)
  const y = ys.filter(x => x <= year).pop() ?? ys[0]
  return {
    ...LIMITS[y],
    internet: 760,
    thermo: 53_000,
    rehabItem: 2280,
    bloodPerLiter: 130,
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
  const yearly = [1112.04, 1112.04, 2000.04]
  return r2(children.reduce((s, c, i) => {
    const share = c.share == null ? 1 : Math.min(100, Math.max(0, Number(c.share) || 0)) / 100
    return s + (((yearly[i] ?? 2700) * Math.min(12, Math.max(0, c.months))) / 12) * share
  }, 0))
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
  const take = (label: string, want: number, attachment = 'PIT/O', cap = left) => {
    const v = r2(Math.min(Math.max(0, want), Math.max(0, cap), left))
    if (v > 0) {
      items.push({ label, amount: v, from: 'income', attachment, who: opts.who })
      left = r2(left - v)
    }
    return v
  }

  const ikzeLimit = opts.businessIncome > 0 ? L.ikzeBusiness : L.ikze
  if (pos(d?.ikze) > ikzeLimit) notes.push(`IKZE ograniczone do limitu ${ikzeLimit.toLocaleString('pl-PL')} zł`)
  take('Wpłaty na IKZE', Math.min(pos(d?.ikze), ikzeLimit), scope === 'scale' ? 'PIT/O' : undefined)

  if (scope !== 'linear') {
    take('Ulga internetowa', Math.min(L.internet, pos(d?.internet)))
    const rehab = pos(d?.rehabilitation)
      + Math.min(L.rehabItem, pos(d?.rehabCar))
      + Math.min(L.rehabItem, pos(d?.rehabGuide))
      + Math.min(L.rehabItem, pos(d?.rehabDog))
      + pos(d?.rehabMedicines)
    take('Ulga rehabilitacyjna', rehab)
  } else if (pos(d?.internet) || pos(d?.rehabilitation)) {
    notes.push('Na podatku liniowym ulga internetowa i rehabilitacyjna nie przysługują')
  }

  // termomodernizacja: limit 53 000 zł na podatnika (każdy z małżonków osobno), do 6 lat
  const thermoRoom = Math.max(0, L.thermo - pos(d?.thermoUsedBefore))
  const thermoNow = Math.min(pos(d?.thermo), thermoRoom)
  if (pos(d?.thermo) > thermoRoom) notes.push(`Termomodernizacja ograniczona do pozostałego limitu ${thermoRoom.toLocaleString('pl-PL')} zł`)
  const thermoPool = r2(thermoNow + pos(d?.thermoCarried))
  const thermoUsed = take('Ulga termomodernizacyjna', thermoPool)
  const thermoCarryForward = r2(thermoPool - thermoUsed)

  // ulgi dla firm – tylko od dochodu z działalności (skala, liniowy)
  if (scope !== 'ryczalt') {
    let bizLeft = Math.max(0, opts.businessIncome)
    const biz = (label: string, want: number, att: string) => {
      const v = take(label, want, att, bizLeft)
      bizLeft -= v
    }
    biz('Ulga badawczo-rozwojowa (B+R)', pos(d?.rnd), 'PIT/BR')
    biz('Ulga na robotyzację', pos(d?.robotics), 'PIT/O')
    biz('Ulga na ekspansję', pos(d?.expansion), 'PIT/O')
    biz('Ulga na prototyp', pos(d?.prototype), 'PIT/O')
    biz('Ulga sponsoringowa (sport, kultura, edukacja)', pos(d?.csr), 'PIT/O')
  }

  if (scope === 'scale') take('Ulga odsetkowa (prawa nabyte)', pos(d?.housingInterest), 'PIT/D')

  if (scope !== 'linear') {
    // darowizny + krwiodawstwo łącznie do 6% dochodu (przychodu na ryczałcie)
    const cap6 = r2(left * L.donationsShare)
    const blood = pos(d?.bloodLiters) * L.bloodPerLiter
    const want = pos(d?.donations) + blood
    if (want > cap6) notes.push(`Darowizny i krwiodawstwo ograniczone do 6% (${cap6.toLocaleString('pl-PL')} zł)`)
    take('Darowizny i krwiodawstwo (do 6%)', want, 'PIT/O', cap6)
    take('Darowizny na kościelną działalność charytatywną', pos(d?.donationsChurch))
  } else if (pos(d?.donations) || pos(d?.bloodLiters) || pos(d?.donationsChurch)) {
    notes.push('Na podatku liniowym darowizn nie odlicza się')
  }

  const total = r2(items.reduce((s, i) => s + i.amount, 0))
  return { items, total, thermoCarryForward, notes }
}

/** Zwolnienie przychodu do 85 528 zł: najpierw etat i zlecenia, potem działalność (oprócz ulgi dla młodych). */
function applyExemption(input: AnnualInput) {
  const ex = input.exemption
  const emp = (input.employment ?? []).map(e => ({ ...e }))
  const b = input.business
  if (!ex) return { emp, bizRevenueExempt: 0, total: 0 }
  const bizEligible = ex.kind !== 'mlodzi' && b ? pos(b.revenue) : 0
  const autoEligible = emp.reduce((s, e) => s + pos(e.revenue), 0) + bizEligible
  let left = Math.min(EXEMPTION_LIMIT, ex.eligibleRevenue != null && ex.eligibleRevenue > 0 ? Math.min(ex.eligibleRevenue, autoEligible) : autoEligible)
  let total = 0
  for (const e of emp) {
    const rev = pos(e.revenue)
    const x = Math.min(rev, left)
    if (x > 0 && rev > 0) {
      const k = (rev - x) / rev
      e.revenue = r2(rev - x)
      e.costs = r2(pos(e.costs) * k)
      left -= x
      total += x
    }
  }
  let bizRevenueExempt = 0
  if (bizEligible > 0 && left > 0) {
    bizRevenueExempt = r2(Math.min(bizEligible, left))
    total += bizRevenueExempt
  }
  return { emp, bizRevenueExempt, total: r2(total) }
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
  const empAdvances = emp.reduce((s, e) => s + pos(e.advance), 0)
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
    lines.push({ label: `Przychód zwolniony: ${EXEMPTION_LABELS[input.exemption.kind].split(' (')[0].toLowerCase()}`, value: exemption.total })
    if (input.form === 'PIT-28' || input.form === 'PIT-36L' || input.form === 'PIT-38') {
      if (input.exemption.kind === 'mlodzi') notes.push('Ulga dla młodych obejmuje tylko etat i zlecenia, nie działalność')
    }
  }

  switch (input.form) {
    case 'PIT-37':
    case 'PIT-36': {
      const bizIncome = b ? bizRev - bizCosts : 0
      if (b) {
        lines.push({ label: 'Dochód z działalności', value: r2(bizIncome) })
        attachments.add('PIT/B')
      }
      if (emp.length) lines.push({ label: 'Dochód ze stosunku pracy i umów (PIT-11)', value: r2(empIncome) })
      const social = empSocial + (b ? pos(b.social) : 0)
      const loss = b ? Math.min(pos(b.lossDeduction), Math.max(0, bizIncome)) : 0
      const income = Math.max(0, bizIncome) + empIncome + pos(input.deductions?.otherIncome) - loss
      lines.push({ label: 'Składki społeczne do odliczenia', value: r2(social) })
      if (loss) lines.push({ label: 'Strata z lat ubiegłych', value: r2(loss) })
      const afterSocial = Math.max(0, income - social)
      const d = incomeDeductions(input.deductions, afterSocial, 'scale', { year: input.year, businessIncome: Math.max(0, bizIncome - loss), who: 'taxpayer' })
      reliefItems.push(...d.items)
      notes.push(...d.notes)
      thermoCarryForward = d.thermoCarryForward
      if (d.total) lines.push({ label: 'Odliczenia od dochodu (PIT/O)', value: d.total })
      base = Math.max(0, r0(afterSocial - d.total))
      advances = empAdvances + (b ? pos(b.advancesPaid) : 0)
      let contributionsForRefund = social + empHealth + (b ? pos(b.health) : 0)
      let incomeForChildLimit = afterSocial

      if (input.spouse) {
        const s = input.spouse
        const spouseAfterSocial = Math.max(0, pos(s.income) - pos(s.social))
        const sd = incomeDeductions(s.deductions, spouseAfterSocial, 'scale', { year: input.year, businessIncome: 0, who: 'spouse' })
        reliefItems.push(...sd.items.map(i => ({ ...i, label: `${i.label} (małżonek)` })))
        notes.push(...sd.notes.map(n => `Małżonek: ${n}`))
        const spouseBase = Math.max(0, r0(spouseAfterSocial - sd.total))
        const joint = base + spouseBase
        tax = 2 * scaleTax(joint / 2, p)
        const separate = scaleTax(base, p) + scaleTax(spouseBase, p)
        jointComparison = { mode: 'spouse', separate, joint: tax, saving: separate - tax }
        lines.push({ label: 'Dochód małżonka po składkach', value: r2(spouseAfterSocial) })
        if (sd.total) lines.push({ label: 'Odliczenia małżonka', value: sd.total })
        lines.push({ label: 'Podstawa łączna z małżonkiem', value: joint })
        advances += pos(s.advances)
        contributionsForRefund += pos(s.social) + pos(s.health)
        incomeForChildLimit += spouseAfterSocial
        notes.push('Wspólne rozliczenie z małżonkiem: podatek = 2 × podatek od połowy łącznej podstawy')
        if (input.singleParent) notes.push('Wybrano wspólne rozliczenie z małżonkiem – rozliczenie samotnego rodzica pominięte')
      } else if (input.singleParent) {
        tax = 2 * scaleTax(base / 2, p)
        const separate = scaleTax(base, p)
        jointComparison = { mode: 'single-parent', separate, joint: tax, saving: separate - tax }
        notes.push('Osoba samotnie wychowująca dziecko: podatek = 2 × podatek od połowy dochodu (dziecko małoletnie, z zasiłkiem pielęgnacyjnym albo uczące się do 25 lat)')
        if (!(input.children ?? []).length) notes.push('Rozliczenie samotnego rodzica wymaga dziecka – dodaj dziecko w uldze na dzieci')
      } else {
        tax = scaleTax(base, p)
      }

      // odliczenia od podatku: ulga mieszkaniowa (PIT/D), potem ulga na dzieci (PIT/O)
      const housing = Math.min(tax, pos(input.deductions?.housingTax))
      if (housing) {
        reliefItems.push({ label: 'Ulga budowlana / remontowa (prawa nabyte)', amount: housing, from: 'tax', attachment: 'PIT/D' })
        lines.push({ label: 'Ulga mieszkaniowa (PIT/D)', value: housing })
      }
      const child = childRelief(input.children ?? [], incomeForChildLimit, !!input.spouse || !!input.singleParent)
      const childUsed = Math.min(Math.max(0, tax - housing), child)
      if (input.children?.length && !child) notes.push(`Ulga na jedno dziecko nie przysługuje przy dochodzie ponad limit (${(input.spouse || input.singleParent ? L.childOneLimitJoint : L.childOneLimitSingle).toLocaleString('pl-PL')} zł)`)
      if (child) {
        reliefItems.push({ label: 'Ulga na dzieci', amount: child, from: 'tax', attachment: 'PIT/O' })
        // zwrot niewykorzystanej ulgi do wysokości składek społecznych i zdrowotnych (art. 27f ust. 8)
        const unused = r2(child - childUsed)
        childRefund = r2(Math.min(unused, contributionsForRefund))
        if (unused > 0) notes.push(childRefund < unused
          ? `Niewykorzystana ulga na dzieci ${unused.toLocaleString('pl-PL')} zł – zwrot ograniczony do składek: ${childRefund.toLocaleString('pl-PL')} zł`
          : `Niewykorzystana ulga na dzieci wraca w zwrocie: ${childRefund.toLocaleString('pl-PL')} zł`)
      }
      reliefs = r2(housing + childUsed)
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
      lines.push({ label: 'Dochód z działalności', value: r2(income) })
      lines.push({ label: 'Składki społeczne', value: r2(pos(b.social)) })
      lines.push({ label: `Składka zdrowotna (do limitu ${p.linearHealthLimit.toLocaleString('pl-PL')} zł)`, value: r2(health) })
      if (loss) lines.push({ label: 'Strata z lat ubiegłych', value: r2(loss) })
      const afterContrib = Math.max(0, income - pos(b.social) - health - loss)
      const d = incomeDeductions(input.deductions, afterContrib, 'linear', { year: input.year, businessIncome: afterContrib, who: 'taxpayer' })
      reliefItems.push(...d.items)
      notes.push(...d.notes)
      thermoCarryForward = d.thermoCarryForward
      if (d.total) lines.push({ label: 'Odliczenia (IKZE, termomodernizacja, ulgi dla firm)', value: d.total })
      base = Math.max(0, r0(afterContrib - d.total))
      tax = r0(base * p.linearRate)
      advances = pos(b.advancesPaid)
      if (input.children?.length) notes.push('Na podatku liniowym ulga na dzieci nie przysługuje (chyba że są też dochody na skali – wtedy w PIT-36/PIT-37)')
      if (input.spouse || input.singleParent) notes.push('Na podatku liniowym nie można rozliczyć się wspólnie z małżonkiem ani jako samotny rodzic')
      if (emp.length) notes.push('Dochody z etatu rozlicza się osobno w PIT-37 (nie łączą się z PIT-36L)')
      break
    }
    case 'PIT-28': {
      if (!b) throw new Error('PIT-28 wymaga danych z działalności')
      const rates0 = b.revenueByRate && Object.keys(b.revenueByRate).length ? b.revenueByRate : { '8.5': b.revenue }
      const total0 = Object.values(rates0).reduce((s, v) => s + v, 0)
      // zwolnienie przychodu rozkładamy proporcjonalnie na stawki
      const k = total0 > 0 ? Math.max(0, total0 - exemption.bizRevenueExempt) / total0 : 1
      const rates = Object.fromEntries(Object.entries(rates0).map(([r, v]) => [r, r2(v * k)]))
      const total = Object.values(rates).reduce((s, v) => s + v, 0)
      const contrib = pos(b.social) + pos(b.health) * p.ryczaltHealthDeductShare
      const afterContrib = Math.max(0, total - contrib)
      const d = incomeDeductions(input.deductions, afterContrib, 'ryczalt', { year: input.year, businessIncome: afterContrib, who: 'taxpayer' })
      reliefItems.push(...d.items)
      notes.push(...d.notes)
      thermoCarryForward = d.thermoCarryForward
      const ded = contrib + d.total
      lines.push({ label: 'Przychód ewidencjonowany', value: r2(total) })
      lines.push({ label: 'Składki społeczne + 50% zdrowotnej', value: r2(contrib) })
      if (d.total) lines.push({ label: 'Odliczenia od przychodu (PIT/O)', value: d.total })
      for (const [rk, v] of Object.entries(rates).sort((a, c) => Number(c[0]) - Number(a[0]))) {
        const part = total > 0 ? (v / total) * ded : 0
        const bb = Math.max(0, r0(v - part))
        base += bb
        tax += (bb * Number(rk)) / 100
        lines.push({ label: `Stawka ${String(rk).replace('.', ',')}%: podstawa ${bb.toLocaleString('pl-PL')} zł`, value: r2((bb * Number(rk)) / 100) })
      }
      tax = r0(tax)
      advances = pos(b.advancesPaid)
      if (input.children?.length) notes.push('Na ryczałcie ulga na dzieci nie przysługuje')
      if (input.spouse || input.singleParent) notes.push('Ryczałt z działalności wyklucza wspólne rozliczenie z małżonkiem (nie wyklucza go ryczałt z najmu prywatnego)')
      break
    }
    case 'PIT-38': {
      const c = input.capital ?? { revenue: 0, costs: 0, foreignTaxPaid: 0, cryptoRevenue: 0, cryptoCosts: 0, cryptoLossFromPrevYears: 0 }
      const gain = c.revenue - c.costs
      const crypto = c.cryptoRevenue - c.cryptoCosts - pos(c.cryptoLossFromPrevYears)
      lines.push({ label: 'Dochód z papierów wartościowych (PIT-8C)', value: r2(gain) })
      lines.push({ label: 'Dochód z kryptowalut', value: r2(crypto) })
      base = Math.max(0, r0(gain)) + Math.max(0, r0(crypto))
      tax = r0(base * 0.19)
      reliefs = Math.min(tax, pos(c.foreignTaxPaid))
      if (crypto < 0) notes.push(`Nadwyżka kosztów kryptowalut ${r2(-crypto).toLocaleString('pl-PL')} zł przechodzi na następny rok`)
      if (gain < 0) notes.push('Strata z papierów wartościowych: można odliczać przez 5 kolejnych lat (do 50% w roku albo do 5 mln zł jednorazowo)')
      // Część G: zryczałtowany podatek 19% od dywidend i odsetek z zagranicy minus podatek pobrany za granicą (najwyżej do 19%)
      const div = pos(c.dividends)
      if (div) {
        const divTax = r2(div * 0.19)
        const divPaid = Math.min(divTax, pos(c.dividendsTaxPaid))
        const divDue = Math.max(0, r0(divTax - divPaid))
        lines.push({ label: 'Dywidendy i odsetki z zagranicy (brutto)', value: r2(div) })
        lines.push({ label: 'Podatek 19% od dywidend minus pobrany za granicą', value: divDue })
        dividendTax = divDue
      }
      break
    }
  }

  if (reliefItems.some(i => i.attachment === 'PIT/O')) attachments.add('PIT/O')
  if (reliefItems.some(i => i.attachment === 'PIT/D')) attachments.add('PIT/D')
  if (reliefItems.some(i => i.attachment === 'PIT/BR')) attachments.add('PIT/BR')
  if (thermoCarryForward > 0) notes.push(`Termomodernizacja: ${thermoCarryForward.toLocaleString('pl-PL')} zł do odliczenia w kolejnych latach (najdłużej 6 lat od roku wydatku)`)

  const taxDue = Math.max(0, r0(tax - reliefs)) + dividendTax
  const diff = taxDue - r0(advances) - childRefund
  const opp = input.oppKrs ? Math.floor(Math.max(0, taxDue) * 0.015 * 10) / 10 : 0
  lines.push({ label: 'Podstawa opodatkowania', value: base, strong: true })
  lines.push({ label: 'Podatek', value: tax })
  if (input.form === 'PIT-38' && reliefs) lines.push({ label: 'Podatek zapłacony za granicą', value: reliefs })
  else if (reliefs) {
    const childLine = reliefs - (reliefItems.find(i => i.from === 'tax' && i.attachment === 'PIT/D')?.amount ?? 0)
    if (childLine > 0) lines.push({ label: 'Ulga na dzieci', value: r2(childLine) })
  }
  lines.push({ label: 'Podatek należny', value: taxDue, strong: true })
  lines.push({ label: 'Zaliczki wpłacone / pobrane', value: r0(advances) })
  if (childRefund) lines.push({ label: 'Zwrot niewykorzystanej ulgi na dzieci', value: childRefund })
  lines.push({ label: diff >= 0 ? 'Do zapłaty' : 'Nadpłata (zwrot)', value: r2(Math.abs(diff)), strong: true })
  if (opp) lines.push({ label: '1,5% dla OPP', value: opp })
  return {
    form: input.form,
    lines,
    base,
    tax: r0(tax),
    reliefs,
    taxDue,
    advances: r0(advances),
    toPay: r2(Math.max(0, diff)),
    refund: r2(Math.max(0, -diff)),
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
 * ryczałt wg rocznego przychodu (60 000 / 300 000 zł) × 12.
 */
export function annualHealth(form: 'skala' | 'liniowy' | 'ryczalt', income: number, social: number, revenue: number, paid: number, year: number) {
  const p = pitParams(year)
  let due: number
  if (form === 'ryczalt') {
    const h = p.healthRyczalt
    due = 12 * (revenue > 300_000 ? h.above300k : revenue > 60_000 ? h.upTo300k : h.upTo60k)
  } else {
    const rate = form === 'liniowy' ? p.healthLinearRate : p.healthScaleRate
    due = Math.max(12 * p.healthMin, Math.max(0, income - social) * rate)
  }
  due = r2(due)
  return { due, paid: r2(paid), toPay: r2(Math.max(0, due - paid)), overpaid: r2(Math.max(0, paid - due)) }
}
