/**
 * Nazwa wydruku / pliku ewidencji wg tego, czym jest, np.
 * „Ewidencja przychodów DOPIESZCZANIE WNĘTRZ BŁAŻEJ DĄBROWSKI styczeń 26”
 * albo „… styczeń-październik 26”, „… rok 2026”. Przeglądarka bierze ją jako nazwę PDF przy „Drukuj / PDF”.
 */
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień']

export function periodLabel(year: number, from: number, to: number): string {
  const yy = String(year).slice(-2)
  if (from <= 1 && to >= 12) return `rok ${year}`
  if (from === to) return `${MONTHS[from - 1]} ${yy}`
  return `${MONTHS[from - 1]}-${MONTHS[to - 1]} ${yy}`
}

export function bookPrintName(kind: 'ewidencja' | 'kpir', companyName: string, year: number, from: number, to: number): string {
  const title = kind === 'ewidencja' ? 'Ewidencja przychodów' : 'KPiR'
  const firm = companyName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
  return `${title} ${firm} ${periodLabel(year, from, to)}`.replace(/\s+/g, ' ').trim()
}
