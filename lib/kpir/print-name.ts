/**
 * Nazwa wydruku / pliku ewidencji wg tego, czym jest, np.
 * „Ewidencja przychodów MALOWANIE WNĘTRZ BŁAŻEJ DĄBROWSKI styczeń 26”
 * albo „… styczeń-październik 26”, „… rok 2026”. Przeglądarka bierze ją jako nazwę PDF przy „Drukuj / PDF”.
 */
const MONTHS = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]

export function periodLabel(year: number, from: number, to: number): string {
  const yy = String(year).slice(-2)
  if (from <= 1 && to >= 12) return `rok ${year}`
  if (from === to) return `${MONTHS[from - 1]} ${yy}`
  return `${MONTHS[from - 1]}-${MONTHS[to - 1]} ${yy}`
}

const clean = (s: string) =>
  s
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** contractor: wydruk przychodów jednego kontrahenta („… kontrahent ABC sp. z o.o. …”) albo 'all' – zestawienie wg kontrahentów */
export function bookPrintName(
  kind: 'ewidencja' | 'kpir',
  companyName: string,
  year: number,
  from: number,
  to: number,
  contractor?: string | 'all',
): string {
  const title = kind === 'ewidencja' ? 'Ewidencja przychodów' : 'KPiR'
  const who = contractor === 'all' ? 'wg kontrahentów' : contractor ? `kontrahent ${clean(contractor)}` : ''
  return `${title} ${clean(companyName)} ${who} ${periodLabel(year, from, to)}`.replace(/\s+/g, ' ').trim()
}
