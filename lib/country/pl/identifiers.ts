/**
 * Polskie identyfikatory: NIP, PESEL, REGON i numer rachunku (NRB/IBAN).
 * Jedyne miejsce z wagami sum kontrolnych – czysty moduł, działa w przeglądarce i na serwerze.
 */

/** Same cyfry z dowolnego zapisu (spacje, kreski, prefiks kraju). */
export const onlyDigits = (v: unknown): string => String(v ?? '').replace(/\D/g, '')

const NIP_WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7]
const PESEL_WEIGHTS = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]
const REGON9_WEIGHTS = [8, 9, 2, 3, 4, 5, 6, 7]
const REGON14_WEIGHTS = [2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8]

/** Cyfra kontrolna NIP dla 9 pierwszych cyfr; 10 = takiego NIP nie ma. */
export function nipCheckDigit(body9: string): number {
  return NIP_WEIGHTS.reduce((s, w, i) => s + w * Number(body9[i]), 0) % 11
}

/** NIP: 10 cyfr (po usunięciu kresek, spacji i prefiksu PL) z poprawną sumą kontrolną. */
export function isValidNip(v: string | null | undefined): boolean {
  const n = onlyDigits(v)
  return /^\d{10}$/.test(n) && nipCheckDigit(n) === Number(n[9])
}

/** PESEL: 11 cyfr z poprawną cyfrą kontrolną (bez sprawdzania daty – patrz lib/hr/pesel.ts). */
export function isValidPesel(v: string | null | undefined): boolean {
  const p = onlyDigits(v)
  if (p.length !== 11) return false
  const sum = PESEL_WEIGHTS.reduce((s, w, i) => s + w * Number(p[i]), 0)
  return (10 - (sum % 10)) % 10 === Number(p[10])
}

/** REGON: 9 albo 14 cyfr z poprawną sumą kontrolną. */
export function isValidRegon(v: string | null | undefined): boolean {
  const r = onlyDigits(v)
  const w = r.length === 9 ? REGON9_WEIGHTS : r.length === 14 ? REGON14_WEIGHTS : null
  if (!w) return false
  const check = (w.reduce((s, x, i) => s + x * Number(r[i]), 0) % 11) % 10
  return check === Number(r[r.length - 1])
}

/** Reszta mod 97 dla długiego ciągu cyfr (bez BigInt). */
function mod97(digits: string): number {
  let rem = 0
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97
  return rem
}

/** Litery IBAN zamienione na liczby (A=10 … Z=35). */
const ibanDigits = (s: string) => s.replace(/[A-Z]/g, ch => String(ch.charCodeAt(0) - 55))

/** Numer rachunku bez spacji, wielkimi literami. */
export const cleanAccount = (v: string | null | undefined): string =>
  String(v ?? '')
    .replace(/\s/g, '')
    .toUpperCase()

/** IBAN (z kodem kraju) albo polski NRB (26 cyfr) z poprawną sumą kontrolną. */
export function isValidAccount(v: string | null | undefined): boolean {
  let a = cleanAccount(v)
  if (/^\d{26}$/.test(a)) a = 'PL' + a
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(a)) return false
  return mod97(ibanDigits(a.slice(4) + a.slice(0, 4))) === 1
}

/** Dwie cyfry kontrolne IBAN dla kraju i BBAN (np. ibanCheckDigits('PL', '…24 cyfry')). */
export function ibanCheckDigits(country: string, bban: string): string {
  const rem = mod97(ibanDigits(bban.toUpperCase() + country.toUpperCase() + '00'))
  return String(98 - rem).padStart(2, '0')
}
