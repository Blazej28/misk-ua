/** Fikcyjne ukraińskie identyfikatory do dem (bez zależności serwerowych). */
import { edrpouCheckDigit, rnokppCheckDigit } from './ids'

/**
 * Fikcyjny ЄДРПОУ: zaczyna się od 99 (poza zakresami nadawanymi spółkom), z poprawną cyfrą kontrolną.
 */
export function fakeEdrpou(seed: number): string {
  const n = (seed * 7919) % 100_000
  const first7 = '99' + String(n).padStart(5, '0')
  return first7 + edrpouCheckDigit(first7)
}

/** Fikcyjny РНОКПП (data urodzenia z pierwszych 5 cyfr, cyfra kontrolna poprawna). */
export function fakeRnokpp(seed: number, female = false): string {
  // 1975–1995: 27 395 – 34 700 dni od 31.12.1899
  const days = 27_395 + ((seed * 389) % 7300)
  const serial = (seed * 37) % 1000
  // 9. cyfra: parzysta = kobieta, nieparzysta = mężczyzna
  const sexDigit = female ? 2 * (serial % 5) : 2 * (serial % 5) + 1
  const first9 = String(days).padStart(5, '0') + String(serial).padStart(3, '0') + String(sexDigit)
  return first9 + rnokppCheckDigit(first9)
}

