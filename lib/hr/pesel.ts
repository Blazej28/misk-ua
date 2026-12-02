/**
 * PESEL → data urodzenia i sprawdzenie numeru. Czysty moduł (bez zod/serwera),
 * używany w formularzach kadrowych i w API.
 *
 * Miesiąc w PESEL koduje stulecie: 1800–1899 → +80, 1900–1999 → +0,
 * 2000–2099 → +20, 2100–2199 → +40, 2200–2299 → +60.
 */

const WEIGHTS = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]

/** Data urodzenia (RRRR-MM-DD) zakodowana w PESEL albo null, gdy numer nie ma 11 cyfr lub daty nie ma w kalendarzu. */
export function birthDateFromPesel(pesel: string | null | undefined): string | null {
  if (!pesel || !/^\d{11}$/.test(pesel)) return null
  const yy = Number(pesel.slice(0, 2))
  let mm = Number(pesel.slice(2, 4))
  const dd = Number(pesel.slice(4, 6))
  let century = 1900
  if (mm > 80) {
    century = 1800
    mm -= 80
  } else if (mm > 60) {
    century = 2200
    mm -= 60
  } else if (mm > 40) {
    century = 2100
    mm -= 40
  } else if (mm > 20) {
    century = 2000
    mm -= 20
  }
  if (mm < 1 || mm > 12 || dd < 1) return null
  const year = century + yy
  const daysInMonth = new Date(Date.UTC(year, mm, 0)).getUTCDate()
  if (dd > daysInMonth) return null
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

/** Czy cyfra kontrolna (11. cyfra) się zgadza. */
export function peselChecksumOk(pesel: string): boolean {
  if (!/^\d{11}$/.test(pesel)) return false
  const d = pesel.split('').map(Number)
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * d[i], 0)
  return (10 - (sum % 10)) % 10 === d[10]
}

export type PeselCheck =
  | { status: 'empty' }
  | { status: 'incomplete'; message: string }
  | { status: 'invalid'; message: string }
  | { status: 'ok'; birthDate: string }

/** Ocena wpisanego PESEL do pokazania pod polem w formularzu. */
export function checkPesel(raw: string | null | undefined): PeselCheck {
  const pesel = (raw ?? '').trim()
  if (!pesel) return { status: 'empty' }
  if (!/^\d+$/.test(pesel)) return { status: 'invalid', message: 'PESEL może zawierać tylko cyfry.' }
  if (pesel.length < 11) return { status: 'incomplete', message: `PESEL ma 11 cyfr (wpisano ${pesel.length}).` }
  if (pesel.length > 11) return { status: 'invalid', message: 'PESEL ma 11 cyfr.' }
  const birthDate = birthDateFromPesel(pesel)
  if (!birthDate) return { status: 'invalid', message: 'Błędny PESEL: nie zawiera poprawnej daty urodzenia. Sprawdź numer.' }
  if (!peselChecksumOk(pesel)) return { status: 'invalid', message: 'Błędny PESEL: nie zgadza się cyfra kontrolna. Sprawdź numer.' }
  return { status: 'ok', birthDate }
}

/**
 * Nowa wartość pola „Data urodzenia” po zmianie PESEL.
 * Wpisuje datę z PESEL, gdy pole jest puste albo zawierało datę z poprzedniego PESEL
 * (czyli nie była poprawiona ręcznie). Ręcznie wpisanej innej daty nie nadpisuje.
 */
export function birthDateAfterPeselChange(
  prevPesel: string | null | undefined,
  nextPesel: string | null | undefined,
  currentBirthDate: string | null | undefined,
): string {
  const current = (currentBirthDate ?? '').slice(0, 10)
  const check = checkPesel(nextPesel)
  if (check.status !== 'ok') return current
  const prevDerived = birthDateFromPesel((prevPesel ?? '').trim())
  if (!current || current === prevDerived) return check.birthDate
  return current
}
