import type { CompanyTaxForm } from '@/lib/tax-forms'

/**
 * Stawka podatku dochodowego do szacunków (zaliczka miesięczna, wpływ zmiany po zamknięciu).
 * To szacunek: skala liczona stawką 12% bez progu i kwoty wolnej, ryczałt od przychodu.
 */
export interface IncomeTaxRule {
  /** Nazwa podatku na ekranie i w powiadomieniach */
  label: 'PIT' | 'CIT' | 'Ryczałt'
  /** Typ w zobowiązaniach podatkowych */
  taxType: 'PIT' | 'CIT'
  rate: number
  /** income = od dochodu (przychód − koszty), revenue = od przychodu (ryczałt) */
  base: 'income' | 'revenue' | 'none'
  note: string | null
}

export function incomeTaxRule(taxForm: string | null | undefined, ryczaltRate?: number | null): IncomeTaxRule {
  switch ((taxForm ?? 'not_set') as CompanyTaxForm) {
    case 'skala':
      return { label: 'PIT', taxType: 'PIT', rate: 0.12, base: 'income', note: 'Skala: szacunek stawką 12%, bez kwoty wolnej i progu 32%' }
    case 'liniowy':
      return { label: 'PIT', taxType: 'PIT', rate: 0.19, base: 'income', note: null }
    case 'ryczalt': {
      const r = Number(ryczaltRate)
      return Number.isFinite(r) && r > 0
        ? { label: 'Ryczałt', taxType: 'PIT', rate: r / 100, base: 'revenue', note: null }
        : { label: 'Ryczałt', taxType: 'PIT', rate: 0.085, base: 'revenue', note: 'Brak stawki ryczałtu w karcie firmy, przyjęto 8,5%' }
    }
    case 'karta_podatkowa':
      return { label: 'PIT', taxType: 'PIT', rate: 0, base: 'none', note: 'Karta podatkowa: podatek nie zależy od dokumentów' }
    case 'cit_9':
      return { label: 'CIT', taxType: 'CIT', rate: 0.09, base: 'income', note: null }
    case 'cit_19':
      return { label: 'CIT', taxType: 'CIT', rate: 0.19, base: 'income', note: null }
    case 'estonski_cit':
      return { label: 'CIT', taxType: 'CIT', rate: 0, base: 'none', note: 'Estoński CIT: podatek płacony od wypłaty zysku, nie co miesiąc' }
    default:
      return { label: 'CIT', taxType: 'CIT', rate: 0.19, base: 'income', note: 'Forma opodatkowania nie jest ustawiona w karcie firmy, przyjęto 19%' }
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Podatek (szacunek) od przychodu i dochodu wg reguły. */
export function estimateIncomeTax(rule: IncomeTaxRule, revenue: number, income: number): number {
  if (rule.base === 'none') return 0
  const base = rule.base === 'revenue' ? revenue : income
  return round2(Math.max(0, base) * rule.rate)
}

/** Zmiana podatku przy zmianie przychodu/dochodu (bez obcinania do zera, żeby było widać kierunek). */
export function taxDelta(rule: IncomeTaxRule, revenueDelta: number, incomeDelta: number): number {
  if (rule.base === 'none') return 0
  return round2((rule.base === 'revenue' ? revenueDelta : incomeDelta) * rule.rate)
}
