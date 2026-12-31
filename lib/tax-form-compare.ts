/**
 * Porównanie form opodatkowania dla firmy (orientacyjne, roczne).
 * Liczy podatek dochodowy i składkę zdrowotną dla form dostępnych przy danej formie prawnej.
 * Składki społeczne ZUS są takie same dla wszystkich form PIT, więc tylko pomniejszają dochód.
 * Dla spółek kapitałowych liczymy też podatek od dywidendy przy wypłacie całego zysku.
 */
import { healthRyczaltAmounts, pitParams, type PitParams } from '@/lib/pit/params'
import { scaleTax } from '@/lib/pit/advances'
import { COMPANY_TAX_FORM_LABELS, taxFormsFor, type CompanyTaxForm, type LegalForm } from '@/lib/tax-forms'

export interface CompareInput {
  year: number
  legalForm: LegalForm | null
  /** roczny przychód netto */
  revenue: number
  /** roczne koszty podatkowe (bez składek ZUS właściciela) */
  costs: number
  /** roczne składki społeczne ZUS właściciela (dla spółek kapitałowych 0) */
  social: number
  /** ile z `social` to Fundusz Pracy – na ryczałcie nie odlicza się go od przychodu */
  laborFund?: number
  /** stawka ryczałtu do porównania (%) */
  ryczaltRate: number | null
  /** stawka od nadwyżki przychodu ponad 100 000 zł (art. 12 ust. 1 pkt 4: najem, zakwaterowanie), gdy inna */
  ryczaltOver100k?: number | null
  /** ulga IP Box: udział dochodu kwalifikowanego (0–1) */
  ipBoxShare: number
  /** kurs EUR do limitów (ryczałt 2 mln EUR, mały podatnik CIT 2 mln EUR) */
  eurRate: number
}

export interface CompareOption {
  key: CompanyTaxForm | 'ip_box'
  label: string
  available: boolean
  /** powód niedostępności albo uwaga */
  note: string | null
  incomeTax: number
  health: number
  /** podatek od dywidendy przy wypłacie całego zysku (spółki) */
  dividendTax: number
  /** łączne obciążenie: podatek + zdrowotna + dywidenda */
  total: number
  /** zostaje w kieszeni po kosztach, ZUS, podatkach i składce zdrowotnej */
  net: number
}

export interface CompareResult {
  input: CompareInput
  income: number
  options: CompareOption[]
  best: CompareOption['key'] | null
}

const r0 = (n: number) => Math.round(n)

function pitOptions(i: CompareInput, p: PitParams): CompareOption[] {
  const income = i.revenue - i.costs
  const base = Math.max(0, income - i.social)
  const out: CompareOption[] = []
  const limitPln = 2_000_000 * i.eurRate

  // Skala: zdrowotna 9% (bez odliczenia), kwota wolna przez kwotę zmniejszającą
  {
    const health = Math.max(12 * p.healthMin, base * p.healthScaleRate)
    const tax = scaleTax(base, p)
    out.push(
      opt(
        'skala',
        COMPANY_TAX_FORM_LABELS.skala,
        tax,
        health,
        0,
        income - i.social,
        'Wspólne rozliczenie z małżonkiem i ulga na dzieci możliwe tylko tutaj.',
      ),
    )
  }
  // Liniowy: zdrowotna 4,9%, odliczenie do limitu
  {
    const health = Math.max(12 * p.healthMin, base * p.healthLinearRate)
    const tax = Math.max(0, (base - Math.min(health, p.linearHealthLimit)) * p.linearRate)
    out.push(
      opt(
        'liniowy',
        COMPANY_TAX_FORM_LABELS.liniowy,
        tax,
        health,
        0,
        income - i.social,
        'Bez kwoty wolnej i bez ulgi na dzieci.',
      ),
    )
  }
  // Ryczałt: od przychodu, 50% zdrowotnej odliczane
  {
    // brak komunikatu GUS: porównanie na symulacji (kwoty z ostatniego ogłoszonego roku)
    const h = healthRyczaltAmounts(p, { simulate: true }).amounts
    if (!h) throw new Error(`Brak kwot składki zdrowotnej na ryczałcie na ${p.year} r.`)
    const social = i.social - (i.laborFund ?? 0)
    const net = i.revenue - social
    const health = 12 * (net > 300_000 ? h.above300k : net > 60_000 ? h.upTo300k : h.upTo60k)
    const rate = i.ryczaltRate ?? 8.5
    const over100k = i.ryczaltOver100k && i.revenue > 100_000 ? i.ryczaltOver100k : null
    // Odliczenia (ZUS, połowa zdrowotnej) rozkładają się proporcjonalnie do przychodów w stawkach
    const average = over100k ? (100_000 * rate + (i.revenue - 100_000) * over100k) / i.revenue : rate
    const tax = Math.max(0, (i.revenue - social - health * p.ryczaltHealthDeductShare) * (average / 100))
    const over = i.revenue > limitPln
    const o = opt(
      'ryczalt',
      `${COMPANY_TAX_FORM_LABELS.ryczalt} ${String(rate).replace('.', ',')}%${over100k ? ` i ${String(over100k).replace('.', ',')}% ponad 100 000 zł` : ''}`,
      tax,
      health,
      0,
      income - i.social,
      over
        ? 'Przychód powyżej 2 mln EUR – ryczałt niedostępny.'
        : 'Koszty nie obniżają podatku. Stawka zależy od rodzaju usług (PKWiU).',
    )
    o.available = !over
    out.push(o)
  }
  // IP Box (na bazie liniowego): 5% od dochodu kwalifikowanego
  if (i.ipBoxShare > 0) {
    const health = Math.max(12 * p.healthMin, base * p.healthLinearRate)
    const qualified = base * Math.min(1, i.ipBoxShare)
    const rest = Math.max(0, base - qualified - Math.min(health, p.linearHealthLimit))
    const tax = qualified * 0.05 + rest * p.linearRate
    out.push(
      opt(
        'ip_box',
        'IP Box 5% (z podatkiem liniowym)',
        tax,
        health,
        0,
        income - i.social,
        `Dochód kwalifikowany ${Math.round(i.ipBoxShare * 100)}%. Wymaga osobnej ewidencji praw IP i nexusa.`,
      ),
    )
  }
  return out
}

function citOptions(i: CompareInput): CompareOption[] {
  const income = i.revenue - i.costs
  const base = Math.max(0, income)
  const small = i.revenue * 1.23 <= 2_000_000 * i.eurRate
  const out: CompareOption[] = []
  const div = (afterTax: number) => Math.max(0, afterTax) * 0.19

  {
    const tax = base * 0.09
    const o = opt(
      'cit_9',
      COMPANY_TAX_FORM_LABELS.cit_9,
      tax,
      0,
      div(base - tax),
      income,
      small
        ? 'Mały podatnik (przychód z VAT do 2 mln EUR). Dywidenda 19% przy wypłacie zysku.'
        : 'Przychód powyżej 2 mln EUR – stawka 9% niedostępna.',
    )
    o.available = small
    out.push(o)
  }
  {
    const tax = base * 0.19
    out.push(
      opt(
        'cit_19',
        COMPANY_TAX_FORM_LABELS.cit_19,
        tax,
        0,
        div(base - tax),
        income,
        'Dywidenda 19% przy wypłacie zysku.',
      ),
    )
  }
  {
    // Estoński CIT: 10% (mały) / 20% od wypłaconego zysku; PIT od dywidendy pomniejszony o 90% / 70% CIT
    const citRate = small ? 0.1 : 0.2
    const credit = small ? 0.9 : 0.7
    const cit = base * citRate
    const pit = Math.max(0, (base - cit) * 0.19 - cit * credit)
    out.push(
      opt(
        'estonski_cit',
        COMPANY_TAX_FORM_LABELS.estonski_cit,
        cit,
        0,
        pit,
        income,
        'Podatek dopiero przy wypłacie zysku. Warunki: wspólnicy tylko osoby fizyczne, min. 3 pracowników, ograniczone przychody pasywne.',
      ),
    )
  }
  if (i.ipBoxShare > 0) {
    const qualified = base * Math.min(1, i.ipBoxShare)
    const tax = qualified * 0.05 + (base - qualified) * (small ? 0.09 : 0.19)
    out.push(
      opt(
        'ip_box',
        'IP Box 5% (CIT)',
        tax,
        0,
        div(base - tax),
        income,
        `Dochód kwalifikowany ${Math.round(i.ipBoxShare * 100)}%.`,
      ),
    )
  }
  return out
}

function opt(
  key: CompareOption['key'],
  label: string,
  incomeTax: number,
  health: number,
  dividendTax: number,
  beforeTax: number,
  note: string | null,
): CompareOption {
  const total = r0(incomeTax) + r0(health) + r0(dividendTax)
  return {
    key,
    label,
    available: true,
    note,
    incomeTax: r0(incomeTax),
    health: r0(health),
    dividendTax: r0(dividendTax),
    total,
    net: r0(beforeTax - total),
  }
}

export function compareTaxForms(input: CompareInput): CompareResult {
  const p = pitParams(input.year)
  const allowed = taxFormsFor(input.legalForm)
  const pitAllowed = allowed.some(f => f === 'skala' || f === 'liniowy' || f === 'ryczalt')
  const citAllowed = allowed.some(f => f === 'cit_19' || f === 'cit_9' || f === 'estonski_cit')
  const options: CompareOption[] = []
  if (pitAllowed) {
    for (const o of pitOptions(input, p)) {
      if (o.key === 'ip_box' || allowed.includes(o.key)) options.push(o)
    }
  }
  if (citAllowed) {
    for (const o of citOptions(pitAllowed ? { ...input, ipBoxShare: 0 } : input)) {
      if (o.key === 'ip_box' || allowed.includes(o.key)) options.push(o)
    }
  }
  const usable = options.filter(o => o.available)
  const best = usable.length ? usable.reduce((a, b) => (b.total < a.total ? b : a)).key : null
  return { input, income: r0(input.revenue - input.costs), options, best }
}
