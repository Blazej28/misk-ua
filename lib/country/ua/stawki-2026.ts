/**
 * Stałe podatkowe Ukrainy na 2026 rok – punkt wyjścia dla wersji MiSK UA.
 * Źródło: https://dou.ua/lenta/news/whats-new-taxes-2026/ (stan na 4.12.2026).
 * Przed użyciem w obliczeniach sprawdzić z aktualnym Податковим кодексом i budżetem.
 */

/** Мінімальна заробітна плата (грн/міс.) */
export const MIN_WAGE_UAH_2026 = 8647

/** Прожитковий мінімум для працездатних осіб (грн) */
export const SUBSISTENCE_MIN_UAH_2026 = 3328

/** Мінімальний внесок ЄСВ за себе (грн/міс.) – 22% мінімальної зарплати */
export const ESV_MIN_MONTHLY_UAH_2026 = 1902.34
export const ESV_RATE = 0.22

/** Податок на доходи фізичних осіб і військовий збір із зарплати */
export const PDFO_RATE = 0.18
export const MILITARY_LEVY_SALARY_RATE = 0.05

/** Ставки ПДВ */
export const VAT_RATES = [20, 14, 7, 0] as const
export type UaVatRate = (typeof VAT_RATES)[number]

export type FopGroup = 1 | 2 | 3 | 4

export interface FopGroupRules {
  group: FopGroup
  /** Єдиний податок: kwota miesięczna (grupy 1–2) albo stawka od przychodu (grupa 3) */
  singleTax:
    | { kind: 'max_monthly_uah'; value: number }
    | { kind: 'rate'; value: number; vatPayerValue: number }
    | { kind: 'per_hectare' }
  /** Військовий збір */
  militaryLevy: { kind: 'monthly_uah'; value: number } | { kind: 'rate'; value: number }
  /** Roczny limit przychodu (грн); null = brak limitu w tej formie */
  incomeLimitUah: number | null
}

export const FOP_GROUPS_2026: Record<FopGroup, FopGroupRules> = {
  1: {
    group: 1,
    singleTax: { kind: 'max_monthly_uah', value: 332.8 },
    militaryLevy: { kind: 'monthly_uah', value: 864.7 },
    incomeLimitUah: 1_440_000,
  },
  2: {
    group: 2,
    singleTax: { kind: 'max_monthly_uah', value: 1729.4 },
    militaryLevy: { kind: 'monthly_uah', value: 864.7 },
    incomeLimitUah: 7_210_000,
  },
  3: {
    group: 3,
    singleTax: { kind: 'rate', value: 0.05, vatPayerValue: 0.03 },
    militaryLevy: { kind: 'rate', value: 0.01 },
    incomeLimitUah: 10_090_000,
  },
  4: {
    group: 4,
    singleTax: { kind: 'per_hectare' },
    militaryLevy: { kind: 'monthly_uah', value: 864.7 },
    incomeLimitUah: null,
  },
}

/**
 * Projekt ustawy (nieuchwalony na 4.12.2026): automatyczna rejestracja ФОП jako płatników ПДВ
 * od 1.1.2027 po przekroczeniu tego przychodu. Używać tylko do ostrzeżeń.
 */
export const DRAFT_FOP_VAT_THRESHOLD_UAH_2027 = 4_000_000
