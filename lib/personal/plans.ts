/**
 * Pakiety konta prywatnego z limitem pytań do MiSKI (doradca podatkowy osoby prywatnej).
 * Ceny brutto za rok rozliczeniowy. Punkt odniesienia: cennik MiSKA 2026 („Kowalski z PIT-37 i PIT-11: 29 zł raz w roku”).
 * Płatności jeszcze nie ma: pakiet ustawia superadmin po wpłacie, a użytkownik może o niego poprosić.
 */

export const PERSONAL_PLANS = ['free', 'pit', 'plus', 'doradca'] as const
export type PersonalPlan = (typeof PERSONAL_PLANS)[number]

export interface PlanInfo {
  name: string
  /** cena brutto za rok, zł */
  price: number
  /** pytań do MiSKI w roku */
  questions: number
  /** pisemne odpowiedzi księgowej (człowieka) w roku */
  accountantAnswers: number
  features: string[]
}

export const PLAN_INFO: Record<PersonalPlan, PlanInfo> = {
  free: {
    name: 'Start',
    price: 0,
    questions: 5,
    accountantAnswers: 0,
    features: ['Kalkulator PIT-37, PIT-36, PIT-38, PIT-28', 'Odczyt PIT-11 i historia zeznań', '5 pytań do MiSKI na rok'],
  },
  pit: {
    name: 'PIT',
    price: 29,
    questions: 40,
    accountantAnswers: 0,
    features: ['Wszystko ze Start', '40 pytań do MiSKI', 'Porównanie: wspólnie z małżonkiem czy osobno, ulgi'],
  },
  plus: {
    name: 'PIT Plus',
    price: 59,
    questions: 150,
    accountantAnswers: 1,
    features: ['Wszystko z PIT', '150 pytań do MiSKI', 'Giełda, kryptowaluty, najem, zagranica', '1 pisemna odpowiedź księgowej'],
  },
  doradca: {
    name: 'Doradca',
    price: 149,
    questions: 400,
    accountantAnswers: 3,
    features: ['Wszystko z PIT Plus', '400 pytań do MiSKI', 'Sprawdzenie zeznania przez księgową przed wysyłką', '3 pisemne odpowiedzi księgowej'],
  },
}

/** Ochrona przed zasypywaniem pytaniami: niezależnie od pakietu. */
export const PERSONAL_DAILY_LIMIT = 25
export const PERSONAL_MAX_QUESTION = 1500

export function isPlan(v: unknown): v is PersonalPlan {
  return typeof v === 'string' && (PERSONAL_PLANS as readonly string[]).includes(v)
}

/** Pakiet obowiązujący dziś (płatny po terminie ważności wraca do Start). */
export function effectivePlan(row: { plan?: string | null; valid_until?: string | null } | null | undefined, today = new Date()): PersonalPlan {
  if (!row || !isPlan(row.plan)) return 'free'
  if (row.plan !== 'free' && row.valid_until && row.valid_until < today.toISOString().slice(0, 10)) return 'free'
  return row.plan
}

/** Początek okresu limitu: 1 stycznia bieżącego roku (sezon rozliczeń). */
export function periodStart(today = new Date()): string {
  return `${today.getUTCFullYear()}-01-01T00:00:00.000Z`
}

export function questionLimit(plan: PersonalPlan, extra = 0): number {
  return PLAN_INFO[plan].questions + Math.max(0, extra || 0)
}

/**
 * Pytanie znormalizowane do wykrywania powtórek: małe litery, bez polskich znaków i interpunkcji,
 * bez nadmiarowych spacji. To samo pytanie zadane ponownie dostaje zapisaną odpowiedź i nie zużywa limitu.
 */
export function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500)
}
