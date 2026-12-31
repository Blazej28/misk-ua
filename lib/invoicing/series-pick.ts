/** Wybór serii numeracji bez bazy danych (używa go też edytor faktury w przeglądarce). */

export const seriesKeyOf = (pattern: string) => pattern.replace(/\{NR\d?\}/, '{NR}')

/** Seria korekt z historii (FKK/…, KOR/…), gdy nie ma zapisanych ustawień. */
export const looksLikeCorrectionPattern = (pattern: string) => /^(F?KOR|FKK?|KFV|K)[\/\-_. ]/i.test(pattern)

/** Seria dla faktur z mechanizmem podzielonej płatności (np. FMPP/…, MPP/…). */
export const looksLikeSplitPaymentPattern = (pattern: string) => /^[A-Z]*MPP[\/\-_. ]/i.test(pattern)

/**
 * Seria dla faktury wg mechanizmu podzielonej płatności: seria MPP (np. FMPP/…) tylko z zaznaczonym MPP,
 * bez MPP zwykła seria faktur VAT (najpierw bez liter, np. …/MM/RRRR, potem inna nie-MPP).
 * `preferred` (np. seria ostatniej faktury nabywcy albo wybrana ręcznie) wygrywa, gdy pasuje do MPP (np. OBE/… bez MPP).
 * Gdy firma nie ma serii pasującej do MPP, zostaje `preferred` albo główna.
 */
export function seriesForSplitPayment<T extends { pattern: string; main?: boolean }>(
  series: T[],
  preferred: string | null | undefined,
  splitPayment: boolean,
): T | null {
  if (!series.length) return null
  const pref = preferred ? series.find(x => seriesKeyOf(x.pattern) === seriesKeyOf(preferred)) : undefined
  const fits = (x: T) => looksLikeSplitPaymentPattern(x.pattern) === splitPayment
  if (pref && fits(pref)) return pref
  const main = series.find(x => x.main) ?? series[0]
  if (splitPayment) return series.find(fits) ?? pref ?? main
  const plain = series.filter(x => fits(x) && !looksLikeCorrectionPattern(x.pattern))
  return (fits(main) ? main : null) ?? plain.find(x => /^\{NR\d?\}/.test(x.pattern)) ?? plain[0] ?? pref ?? main
}
