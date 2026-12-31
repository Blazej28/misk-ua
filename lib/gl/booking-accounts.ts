import { COST_ACCOUNT_BY_CATEGORY, synthetic } from './chart'

/**
 * Konta do okna „Zaksięguj fakturę” w firmach z pełną księgowością (spółki, JDG na księgach).
 * Zamiast kategorii KPiR księgowa wybiera konto z planu kont firmy:
 *  - koszt: zespół 4 (koszty według rodzaju), zakup na magazyn (300, 310, 330), środki trwałe w budowie (080),
 *    wartość sprzedanych towarów przy uproszczonej ewidencji towarów (731), rozliczenia międzyokresowe (640), pozostałe koszty operacyjne (761) i koszty finansowe (751),
 *  - przychód: zespół 7 (przychody) i przychody przyszłych okresów (840).
 * Czyste funkcje (bez bazy) – używa ich okno, API i dekretacja automatyczna.
 */

export interface BookingAccount {
  number: string
  name: string
}

/** Konta syntetyczne poza zespołem 4, na które można zaksięgować zakup. */
const COST_EXTRA = new Set(['010', '020', '080', '300', '310', '330', '640', '731', '751', '761'])
/** Konta syntetyczne poza zespołem 7, na które można zaksięgować sprzedaż. */
const REVENUE_EXTRA = new Set(['840'])
/** Konta zespołów 4 i 7, które nie służą do księgowania faktur (rozliczenie kosztów, koszt sprzedanych towarów, przychody finansowe/operacyjne po stronie kosztów). */
const COST_SKIP = new Set(['490'])
const REVENUE_SKIP = new Set(['731', '741', '751', '761', '771'])

const ACCOUNT_RE = /^[0-9]{3}([-. ][0-9A-Za-z]{1,10}){0,4}$/

/** Poprawny numer konta (np. 402, 402-1, 402-01-3). */
export function isAccountNumber(v: unknown): v is string {
  return typeof v === 'string' && ACCOUNT_RE.test(v.trim())
}

/** Czy konto pasuje do typu księgowania (koszt / przychód). */
export function accountFitsType(number: string, type: 'cost' | 'revenue'): boolean {
  const s = synthetic(number)
  if (type === 'cost') return (s.startsWith('4') && !COST_SKIP.has(s)) || COST_EXTRA.has(s)
  return (s.startsWith('7') && !REVENUE_SKIP.has(s)) || REVENUE_EXTRA.has(s)
}

/**
 * Konta do wyboru w oknie „Zaksięguj fakturę” (z planu kont firmy, posortowane).
 * Gdy konto syntetyczne ma analityki (np. 402-1, 402-2), pokazujemy tylko analityki – na syntetykę z analityką się nie księguje.
 */
export function bookingAccountOptions(accounts: BookingAccount[], type: 'cost' | 'revenue'): BookingAccount[] {
  const fit = accounts.filter(a => accountFitsType(a.number, type))
  const withAnalytics = new Set(fit.filter(a => synthetic(a.number) !== a.number).map(a => synthetic(a.number)))
  return fit
    .filter(a => !(synthetic(a.number) === a.number && withAnalytics.has(a.number)))
    .sort((a, b) => a.number.localeCompare(b.number, 'pl', { numeric: true }))
}

/** Konto proponowane w oknie: jak w dekretacji automatycznej (z kategorii KPiR), dla sprzedaży 700. */
export function defaultBookingAccount(
  options: BookingAccount[],
  type: 'cost' | 'revenue',
  kpirCategory?: string | null,
): string {
  const want = type === 'revenue' ? '700' : (COST_ACCOUNT_BY_CATEGORY[kpirCategory ?? 'other_expenses'] ?? '402')
  const exact = options.find(o => o.number === want)
  if (exact) return exact.number
  const analytic = options.find(o => synthetic(o.number) === want)
  if (analytic) return analytic.number
  return options[0]?.number ?? ''
}

/**
 * Kategoria KPiR odpowiadająca kontu – zapisujemy ją obok konta, żeby rejestry VAT, JPK i zestawienia,
 * które czytają kategorię, działały jak dotąd.
 */
export function kpirCategoryForAccount(number: string, type: 'cost' | 'revenue'): string {
  const s = synthetic(number)
  if (type === 'revenue') return s === '700' || s === '730' || s === '840' ? 'sales' : 'other_revenue'
  if (s === '010' || s === '020' || s === '080') return 'fixed_asset'
  if (s === '300' || s === '310' || s === '330') return 'goods'
  if (s === '404') return 'salaries'
  return 'other_expenses'
}

/** Odliczenie VAT przy zakupie na koncie (pełna księgowość): 100%, 50% (auto mieszane) albo 0%. */
export const VAT_DEDUCTION_OPTIONS: { value: '100' | '50' | '0'; label: string }[] = [
  { value: '100', label: 'Odliczam 100% VAT' },
  { value: '50', label: 'Odliczam 50% VAT (samochód osobowy do użytku mieszanego)' },
  { value: '0', label: 'Bez odliczenia VAT (VAT w koszt)' },
]

export function isVatDeduction(v: unknown): v is '100' | '50' | '0' {
  return v === '100' || v === '50' || v === '0'
}
