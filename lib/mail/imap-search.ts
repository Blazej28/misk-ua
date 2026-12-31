import { matchesSearch } from '@/lib/search-text'

/** Część ImapFlow potrzebna do szukania (łatwa do podmiany w testach). */
export type ImapSearchClient = {
  search(query: object, options: { uid: true }): Promise<number[] | false>
  fetchAll(
    range: string,
    query: { uid: true; envelope: true },
  ): Promise<
    {
      uid: number
      envelope?: {
        subject?: string
        from?: { name?: string; address?: string }[]
        to?: { name?: string; address?: string }[]
      }
    }[]
  >
}

/** Ile ostatnich maili folderu przeglądamy sami, gdy serwer poczty odmawia szukania albo nic nie znajduje. */
export const LOCAL_SCAN_LIMIT = 1500

/**
 * Szukanie maili w wybranym folderze IMAP, odporne na serwery, które nie obsługują całego SEARCH:
 * ImapFlow zwraca `false`, gdy serwer odpowie NO/BAD (np. Onet/op.pl, Interia na OR albo BODY) –
 * wcześniej traktowaliśmy to jak „brak wyników” i lista była pusta.
 *  1. jedno zapytanie OR (temat, nadawca, adresat, treść tylko dla oryginału) dla każdego wariantu frazy,
 *  2. gdy odmowa albo zero wyników – każde pole osobno (proste SEARCH SUBJECT/FROM/TO/BODY),
 *  3. gdy dalej zero – sami przeglądamy nagłówki ostatnich LOCAL_SCAN_LIMIT maili (bez ogonków: „pro” = „pró”).
 */
export async function imapSearchUids(
  client: ImapSearchClient,
  q: string,
  variants: string[],
  exists: number,
): Promise<number[]> {
  const found = new Set<number>()
  // odmowa serwera (false) = idziemy dalej; zerwane połączenie itp. ImapFlow rzuca – wtedy błąd idzie do użytkownika
  const run = async (query: object) => {
    const r = await client.search(query, { uid: true })
    if (Array.isArray(r)) r.forEach(u => found.add(u))
  }
  const fields = (i: number) => (i === 0 ? ['subject', 'from', 'to', 'body'] : ['subject', 'from', 'to'])

  for (const [i, s] of variants.entries()) await run({ or: fields(i).map(f => ({ [f]: s })) })
  if (found.size) return [...found].sort((a, b) => b - a)

  // osobne pola tylko dla oryginału i wersji bez ogonków – żeby nie robić kilkunastu zapytań
  for (const [i, s] of variants.slice(0, 2).entries()) for (const f of fields(i)) await run({ [f]: s })
  if (found.size) return [...found].sort((a, b) => b - a)

  if (exists > 0) {
    const from = Math.max(1, exists - LOCAL_SCAN_LIMIT + 1)
    const rows = await client.fetchAll(`${from}:${exists}`, { uid: true, envelope: true })
    for (const m of rows) {
      const e = m.envelope
      if (!e) continue
      const texts = [e.subject, ...[...(e.from ?? []), ...(e.to ?? [])].flatMap(a => [a.name, a.address])]
      if (matchesSearch(texts, q)) found.add(m.uid)
    }
  }
  return [...found].sort((a, b) => b - a)
}
