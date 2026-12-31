import { MILITARY_LEVY_SALARY_RATE, PDFO_RATE } from '@/lib/country/ua/stawki-2026'
import type { CompanyTaxForm } from '@/lib/tax-forms'

/**
 * Stawka podatku dochodowego do szacunków (zaliczka miesięczna, wpływ zmiany po zamknięciu).
 * To szacunek: skala liczona stawką 12% bez progu i kwoty wolnej, ryczałt od przychodu.
 */
export interface IncomeTaxRule {
  /** Nazwa podatku na ekranie i w powiadomieniach */
  label: 'ПДФО і ВЗ' | 'Податок на прибуток' | 'Єдиний податок і ВЗ'
  /** Typ w zobowiązaniach podatkowych */
  taxType: 'PIT' | 'CIT'
  rate: number
  /** income = od dochodu (przychód − koszty), revenue = od przychodu (єдиний податок) */
  base: 'income' | 'revenue' | 'none'
  note: string | null
  /** skala podatkowa (12% / 32% z kwotą zmniejszającą) – w zaliczkach narastających liczona progami */
  scale?: boolean
  /** forma opodatkowania nieustawiona w karcie firmy: podatku nie liczymy, ekran prosi o jej ustawienie */
  missing?: boolean
}

export const TAX_FORM_MISSING_NOTE =
  'Система оподаткування не вказана в картці компанії. Вкажіть її, щоб порахувати податок.'

export function incomeTaxRule(taxForm: string | null | undefined, ryczaltRate?: number | null): IncomeTaxRule {
  switch ((taxForm ?? 'not_set') as CompanyTaxForm) {
    case 'skala':
    case 'liniowy':
      return {
        label: 'ПДФО і ВЗ',
        taxType: 'PIT',
        rate: PDFO_RATE + MILITARY_LEVY_SALARY_RATE,
        base: 'income',
        note: 'Загальна система: 18% ПДФО і 5% військового збору з чистого доходу',
      }
    case 'ryczalt': {
      const r = Number(ryczaltRate)
      return r === 3 || r === 5
        ? {
            label: 'Єдиний податок і ВЗ',
            taxType: 'PIT',
            rate: (r + 1) / 100,
            base: 'revenue',
            note: `3 група: ${r}% єдиного податку і 1% військового збору з доходу`,
          }
        : {
            label: 'Єдиний податок і ВЗ',
            taxType: 'PIT',
            rate: 0,
            base: 'none',
            note: 'Ставку 3% або 5% (3 група) не вказано в картці компанії. Для 1–2 групи сума фіксована і не залежить від документів',
          }
    }
    case 'karta_podatkowa':
      return {
        label: 'Єдиний податок і ВЗ',
        taxType: 'PIT',
        rate: 0,
        base: 'none',
        note: 'Фіксована сума, не залежить від документів',
      }
    case 'cit_9':
      return {
        label: 'Податок на прибуток',
        taxType: 'CIT',
        rate: 0.18,
        base: 'income',
        note: '18% прибутку, сплата за рік або квартал',
      }
    case 'cit_19':
      return {
        label: 'Податок на прибуток',
        taxType: 'CIT',
        rate: 0.18,
        base: 'income',
        note: '18% прибутку, сплата за рік або квартал',
      }
    case 'estonski_cit':
      return {
        label: 'Податок на прибуток',
        taxType: 'CIT',
        rate: 0,
        base: 'none',
        note: 'Податок із розподіленого прибутку, не щомісяця',
      }
    default:
      // Bez zgadywania stawki: zamiast domyślnych 19% podatek nie jest liczony, dopóki forma nie zostanie ustawiona
      return {
        label: 'Податок на прибуток',
        taxType: 'CIT',
        rate: 0.18,
        base: 'income',
        note: 'Систему оподаткування не вказано в картці компанії, прийнято 18%',
      }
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
