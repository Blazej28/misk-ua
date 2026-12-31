import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { APP_LOCALE, APP_TIME_ZONE, HOME_CURRENCY } from '@/lib/country'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Daty i godziny pokazujemy w strefie kraju (APP_TIME_ZONE), niezależnie od strefy serwera i przeglądarki.
 * Stała strefa daje ten sam tekst na serwerze i w przeglądarce, więc nie ma rozjazdu przy hydracji.
 * Data bez godziny (RRRR-MM-DD) jest formatowana wprost, bez przeliczania stref.
 */
const DATE_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function localParts(date: string | Date): Record<'year' | 'month' | 'day' | 'hour' | 'minute', string> {
  const d = typeof date === 'string' ? new Date(date) : date
  const out = { year: '', month: '', day: '', hour: '', minute: '' }
  for (const p of DATE_PARTS.formatToParts(d)) if (p.type in out) out[p.type as keyof typeof out] = p.value
  return out
}

export function formatDate(date: string | Date): string {
  if (typeof date === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
    if (m) return `${m[3]}.${m[2]}.${m[1]}`
  }
  const p = localParts(date)
  return `${p.day}.${p.month}.${p.year}`
}

export function formatDateTime(date: string | Date): string {
  const p = localParts(date)
  return `${p.day}.${p.month}.${p.year}, ${p.hour}:${p.minute}`
}

export function formatTime(date: string | Date): string {
  const p = localParts(date)
  return `${p.hour}:${p.minute}`
}

const CURRENCY_FMT = new Intl.NumberFormat(APP_LOCALE, { style: 'currency', currency: HOME_CURRENCY })

/** Kwota w walucie krajowej (PL: „1 234,50 zł”). */
export function formatCurrency(amount: number): string {
  return CURRENCY_FMT.format(amount)
}

/**
 * Zaokrąglenie „połówki od zera” do `digits` miejsc, liczone na zapisie dziesiętnym liczby, a nie na float:
 * 1,005 → 1,01; 64,335 → 64,34; −0,285 → −0,29; −1234,5 → −1235 (Ordynacja podatkowa art. 63 §1).
 * Zwykłe Math.round(n * 100) / 100 gubi grosz przy końcówce ,xx5 (1,005 * 100 = 100,49999…) – T1.
 */
export function roundHalfAwayFromZero(n: number, digits = 2): number {
  if (!Number.isFinite(n)) return n
  // Od 2^52 liczby są całkowite; zapis „1e+21” psuł składanie „…e-2” i dawał NaN dla kwot ≥ 10^19 (test)
  if (Math.abs(n) >= 2 ** 52) return n
  const a = Math.abs(n)
  let r = Math.round(Number(`${a}e${digits}`))
  if (!Number.isFinite(r)) r = Math.round(a * 10 ** digits) // bardzo małe liczby w zapisie 1e-7
  const v = Number(`${r}e-${digits}`)
  return n < 0 && v !== 0 ? -v : v
}

// BigInt bez literałów 1n i ** (target ES6 w tsconfig)
const BIG0 = BigInt(0)
const BIG1 = BigInt(1)
const BIG2 = BigInt(2)
const pow10 = (n: number) => BigInt(`1${'0'.repeat(n)}`)

/** Liczba z najkrótszego zapisu dziesiętnego (0.1 → 1 × 10^-1, 1e-7 → 1 × 10^-7) jako BigInt i skala. */
function decimalParts(x: number): { m: bigint; scale: number } {
  const [mant, expStr] = String(x).toLowerCase().split('e')
  const neg = mant.startsWith('-')
  const [w, f = ''] = mant.replace('-', '').split('.')
  let m = BigInt(w + f)
  let scale = f.length - Number(expStr ?? 0)
  if (scale < 0) {
    m *= pow10(-scale)
    scale = 0
  }
  return { m: neg ? -m : m, scale }
}

/**
 * Iloczyn liczb zaokrąglony do `digits` miejsc (połówki od zera), liczony dokładnie na zapisie dziesiętnym.
 * Mnożenie float gubi połówkę grosza: 25 × 4,2654 = 106,63499999999999 (powinno 106,635 → 106,64),
 * 0,1 × 0,35 = 0,034999… (0,035 → 0,04). test.
 */
export function mulRound(digits: number, ...xs: number[]): number {
  if (!xs.every(Number.isFinite)) return NaN
  let m = BIG1
  let scale = 0
  for (const x of xs) {
    const p = decimalParts(x)
    m *= p.m
    scale += p.scale
  }
  if (scale > digits) {
    const div = pow10(scale - digits)
    const neg = m < BIG0
    const a = neg ? -m : m
    const q = (BIG2 * a + div) / (BIG2 * div)
    m = neg ? -q : q
  } else m *= pow10(digits - scale)
  const v = Number(m) / 10 ** digits
  return Object.is(v, -0) ? 0 : v
}

/** a × b / c zaokrąglone do `digits` miejsc (połówki od zera), dokładnie (np. VAT od brutto: 0,13 × 4 / 104 = 0,005 → 0,01). */
export function mulDivRound(digits: number, a: number, b: number, c: number): number {
  if (![a, b, c].every(Number.isFinite) || c === 0) return NaN
  const A = decimalParts(a)
  const B = decimalParts(b)
  const C = decimalParts(c)
  // a·b/c · 10^digits = A.m·B.m·10^(C.scale+digits) / (C.m·10^(A.scale+B.scale))
  let n = A.m * B.m * pow10(C.scale + digits)
  let d = C.m * pow10(A.scale + B.scale)
  if (d < BIG0) {
    n = -n
    d = -d
  }
  const neg = n < BIG0
  const q = ((neg ? -n : n) * BIG2 + d) / (BIG2 * d)
  const v = Number(neg ? -q : q) / 10 ** digits
  return Object.is(v, -0) ? 0 : v
}

/** Zaokrąglenie kwoty do groszy (2 miejsca po przecinku, połówki od zera). */
export const round2 = (n: number) => roundHalfAwayFromZero(n, 2)

/**
 * Zaokrąglenie do pełnych złotych (podstawy i kwoty podatków w deklaracjach, połówki od zera). Kwota liczona na float
 * (np. 9019,83 − składki − 250 = 7668,499999999999 zamiast 7668,50) jest najpierw oczyszczana z szumu do 6 miejsc po
 * przecinku, żeby połówka złotego szła w górę.
 */
export const roundWhole = (n: number) => roundHalfAwayFromZero(roundHalfAwayFromZero(n, 6), 0)

/** Pauza (np. między ponowieniami zapytań do zewnętrznych API). */
export const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** Data RRRR-MM-DD przesunięta o `n` dni (liczone w UTC, bez wpływu strefy i zmiany czasu). */
export function addDaysIso(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Poprzedni miesiąc jako RRRR-MM (UTC). */
export function prevMonthIso(): string {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - 1)
  return d.toISOString().slice(0, 7)
}

/** Nazwa pliku bezpieczna w ścieżce zapisu: bez ogonków i znaków specjalnych, najwyżej 120 znaków. */
export function safeFileName(name: string, fallback: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
  return base.slice(-120) || fallback
}
