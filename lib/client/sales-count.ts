const word = (n: number, one: string, few: string, many: string) => {
  const d = n % 10
  const t = n % 100
  return n === 1 ? one : d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many
}

/** „5 wystawionych, 1 szkic”: szkice nie są sprzedażą, więc nie wchodzą do jednej liczby z fakturami. */
export function salesCountText(issued: number, drafts: number): string {
  const out = `${issued} ${word(issued, 'wystawiona', 'wystawione', 'wystawionych')}`
  return drafts ? `${out}, ${drafts} ${word(drafts, 'szkic', 'szkice', 'szkiców')}` : out
}
