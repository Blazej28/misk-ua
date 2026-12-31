/** Rodzaje faktur sprzedaży, które mają wspólne zachowanie na ekranach, w KSeF i w rozliczeniach. */

/** Korekta zwykła, korekta faktury zaliczkowej i korekta faktury końcowej (nazwy jak w FA(3), pole RodzajFaktury). */
export const CORRECTION_KINDS = ['KOR', 'KOR_ZAL', 'KOR_ROZ'] as const

/** Także rodzaj z KSeF, który API zapisuje inaczej: „Kor”, „KorZal”, „KorRoz”. */
export const isCorrectionKind = (kind: unknown): boolean => /^kor/i.test(String(kind ?? ''))

/** Rodzaj korekty wynika z faktury korygowanej, nie z formularza. */
export const correctionKindOf = (correctedKind: unknown): (typeof CORRECTION_KINDS)[number] =>
  correctedKind === 'ZAL' || correctedKind === 'KOR_ZAL'
    ? 'KOR_ZAL'
    : correctedKind === 'ROZ' || correctedKind === 'KOR_ROZ'
      ? 'KOR_ROZ'
      : 'KOR'
