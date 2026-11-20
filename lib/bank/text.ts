/** Wspólne narzędzia tekstowe do dopasowania operacji z wyciągu do faktur (bez dostępu do bazy). */

export const round2 = (n: number) => Math.round(n * 100) / 100
export const compact = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export const words = (s: string | null | undefined) =>
  new Set(
    (s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l')
      .split(/[^a-z0-9]+/)
      .filter(w => w.length > 2 && !['sp', 'z', 'o', 'oo', 'spolka', 'sa', 'sc', 'ul', 'firma', 'pphu', 'phu', 'fhu', 'jawna', 'komandytowa'].includes(w)),
  )

/** Ciąg w tytule, nie sklejony z dalszymi/wcześniejszymi cyframi (FV1 ≠ FV12). */
export function containsToken(hay: string, needle: string) {
  let i = hay.indexOf(needle)
  while (i >= 0) {
    const before = hay[i - 1] ?? ''
    const after = hay[i + needle.length] ?? ''
    if (!(/\d/.test(after) && /\d$/.test(needle)) && !(/\d/.test(before) && /^\d/.test(needle))) return true
    i = hay.indexOf(needle, i + 1)
  }
  return false
}

/** Polska odmiana po liczebniku: 1 wydatek, 2 wydatki, 5 wydatków, 22 wydatki. */
export function plural(n: number, one: string, few: string, many: string) {
  if (n === 1) return one
  const d = n % 10
  const t = n % 100
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many
}
