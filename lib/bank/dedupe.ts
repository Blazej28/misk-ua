import { createHash } from 'crypto'
import type { ParsedTx } from './parse'

/**
 * Blokada duplikatów operacji z wyciągów — niezależna od formatu pliku (MT940, camt, CSV, PDF).
 *
 * Klucz operacji: numer rachunku + data + kwota + waluta + numer kolejny w tej grupie.
 * Tytuł i numer referencyjny NIE wchodzą do klucza, bo różne formaty (i odczyt PDF przez AI)
 * zapisują je inaczej. Numer kolejny sprawia, że dwie identyczne operacje tego samego dnia
 * są zapisane obie, a ponowne wgranie tego samego okresu (w dowolnym formacie) dodaje tylko
 * operacje, których jeszcze nie ma. Unikalny indeks (company_id, dedupe_key) pilnuje tego w bazie.
 * Ta sama formuła jest w scripts/022-duplikaty-wyciagow.sql (przeliczenie istniejących operacji).
 */

/** Ostatnie 26 cyfr numeru rachunku (z wyciągu albo z wybranego rachunku firmy), a gdy brak — „-”. */
export function accountKey(...candidates: (string | null | undefined)[]): string {
  for (const c of candidates) {
    const d = (c ?? '').replace(/\D/g, '').slice(-26)
    if (d.length >= 10) return d
  }
  return '-'
}

export function groupKey(acc: string, t: Pick<ParsedTx, 'booking_date' | 'amount' | 'currency'>) {
  return `v2|${acc}|${t.booking_date}|${t.amount.toFixed(2)}|${t.currency.toUpperCase()}`
}

/** Klucze dla operacji w kolejności z pliku: grupa + „#n” (n = który raz ta grupa występuje w pliku). */
export function assignKeys(acc: string, txs: Pick<ParsedTx, 'booking_date' | 'amount' | 'currency'>[]): string[] {
  const seen = new Map<string, number>()
  return txs.map(t => {
    const g = groupKey(acc, t)
    const n = (seen.get(g) ?? 0) + 1
    seen.set(g, n)
    return `${g}#${n}`
  })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/** Które z podanych kluczy są już w bazie tej firmy. */
export async function existingKeys(supabase: Db, companyId: string, keys: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  const uniq = [...new Set(keys)]
  for (let i = 0; i < uniq.length; i += 200) {
    const { data, error } = await supabase
      .from('bank_transactions')
      .select('dedupe_key')
      .eq('company_id', companyId)
      .in('dedupe_key', uniq.slice(i, i + 200))
    if (error) throw new Error(error.message)
    for (const r of data ?? []) out.add(r.dedupe_key)
  }
  return out
}

export const fileHash = (buf: Uint8Array) => createHash('sha256').update(buf).digest('hex')

/** Czy ten sam plik (identyczne bajty) był już wgrany w tej firmie — zwraca datę wgrania albo null. */
export async function previousUpload(supabase: Db, companyId: string, hash: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('bank_imports')
    .select('created_at')
    .eq('company_id', companyId)
    .eq('file_hash', hash)
    .order('created_at', { ascending: true })
    .limit(1)
  if (error || !data?.length) return null // brak kolumny przed migracją 022 → po prostu bez tej informacji
  return String(data[0].created_at).slice(0, 10)
}

const swapDM = (d: string) => {
  const [y, m, day] = d.split('-')
  return Number(day) <= 12 ? `${y}-${day}-${m}` : null
}
const shiftYear = (d: string, by: number) => `${Number(d.slice(0, 4)) + by}${d.slice(4)}`

/**
 * Operacje, których klucz jest nowy, ale ta sama kwota na tym samym rachunku jest już zapisana
 * z datą różniącą się tylko rokiem (±1) albo zamianą dnia z miesiącem — typowa pomyłka odczytu PDF.
 * Zwraca indeksy takich operacji.
 */
export async function similarExisting(
  supabase: Db,
  companyId: string,
  acc: string,
  txs: Pick<ParsedTx, 'booking_date' | 'amount' | 'currency'>[],
  have: Set<string>,
  keys: string[],
): Promise<Set<number>> {
  const out = new Set<number>()
  const todo = txs.map((t, i) => ({ t, i })).filter(({ i }) => !have.has(keys[i]))
  if (!todo.length) return out
  const amounts = [...new Set(todo.map(({ t }) => t.amount))]
  const rows: { booking_date: string; amount: number | string; currency: string; dedupe_key: string | null }[] = []
  for (let i = 0; i < amounts.length; i += 200) {
    const { data, error } = await supabase
      .from('bank_transactions')
      .select('booking_date, amount, currency, dedupe_key')
      .eq('company_id', companyId)
      .in('amount', amounts.slice(i, i + 200))
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
  }
  const sameAcc = (k: string | null) => !k || acc === '-' || k.startsWith(`v2|${acc}|`) || k.startsWith('v2|-|')
  const used = new Set<number>()
  for (const { t, i } of todo) {
    const alts = [swapDM(t.booking_date), shiftYear(t.booking_date, -1), shiftYear(t.booking_date, 1)].filter(Boolean) as string[]
    const j = rows.findIndex(
      (r, idx) =>
        !used.has(idx) &&
        Number(r.amount) === t.amount &&
        (r.currency || 'PLN').toUpperCase() === t.currency.toUpperCase() &&
        alts.includes(String(r.booking_date)) &&
        sameAcc(r.dedupe_key),
    )
    if (j >= 0) {
      used.add(j)
      out.add(i)
    }
  }
  return out
}

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

/** Okno dat dla tej samej operacji z historii rachunku i z wyciągu (księgowanie kart bywa o kilka dni później). */
export const NEAR_DAYS = 4

/**
 * Historia rachunku („Zestawienie operacji”) jest zapisywana przed wyciągiem. Wyciąg za ten okres ma te same
 * operacje, ale data bywa przesunięta (data operacji / data waluty), więc klucz może się różnić.
 * Zwraca indeksy operacji z nowego pliku, które już są w bazie: ten sam rachunek, kwota i waluta,
 * data różniąca się najwyżej o NEAR_DAYS dni. Każda zapisana operacja odpowiada najwyżej jednej nowej,
 * a te, które mają identyczny klucz w nowym pliku, nie są brane pod uwagę.
 *  - onlyHistory: true — porównuje tylko z operacjami zapisanymi z historii rachunku (import wyciągu),
 *  - onlyHistory: false — z wszystkimi (wgrywana jest właśnie historia rachunku).
 */
export async function nearDuplicates(
  supabase: Db,
  companyId: string,
  acc: string,
  txs: Pick<ParsedTx, 'booking_date' | 'amount' | 'currency'>[],
  keys: string[],
  have: Set<string>,
  opts: { onlyHistory: boolean },
): Promise<Set<number>> {
  const out = new Set<number>()
  const todo = txs.map((t, i) => ({ t, i })).filter(({ i }) => !have.has(keys[i]))
  if (!todo.length) return out
  let historyImports: Set<string> | null = null
  if (opts.onlyHistory) {
    const { data, error } = await supabase.from('bank_imports').select('id').eq('company_id', companyId).eq('format', 'history')
    if (error) throw new Error(error.message)
    historyImports = new Set((data ?? []).map((r: { id: string }) => r.id))
    if (!historyImports.size) return out
  }
  const dates = todo.map(({ t }) => t.booking_date).sort()
  const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)
  const amounts = [...new Set(todo.map(({ t }) => t.amount))]
  const rows: { booking_date: string; amount: number | string; currency: string; dedupe_key: string | null; import_id: string | null }[] = []
  for (let i = 0; i < amounts.length; i += 200) {
    const { data, error } = await supabase
      .from('bank_transactions')
      .select('booking_date, amount, currency, dedupe_key, import_id')
      .eq('company_id', companyId)
      .in('amount', amounts.slice(i, i + 200))
      .gte('booking_date', shift(dates[0], -NEAR_DAYS))
      .lte('booking_date', shift(dates[dates.length - 1], NEAR_DAYS))
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
  }
  const sameAcc = (k: string | null) => acc === '-' || !k || k.startsWith(`v2|${acc}|`) || k.startsWith('v2|-|')
  const keySet = new Set(keys)
  // Zapisane operacje z kluczem obecnym w nowym pliku są już „zajęte” przez dokładne dopasowanie
  const free = rows.filter(r => sameAcc(r.dedupe_key) && !(r.dedupe_key && keySet.has(r.dedupe_key)) && (!historyImports || (r.import_id && historyImports.has(r.import_id))))
  const used = new Set<number>()
  for (const { t, i } of todo) {
    let best = -1
    let bestDiff = Infinity
    free.forEach((r, idx) => {
      if (used.has(idx) || Number(r.amount) !== t.amount || (r.currency || 'PLN').toUpperCase() !== t.currency.toUpperCase()) return
      const d = dayDiff(String(r.booking_date), t.booking_date)
      if (d <= NEAR_DAYS && d < bestDiff) {
        best = idx
        bestDiff = d
      }
    })
    if (best >= 0) {
      used.add(best)
      out.add(i)
    }
  }
  return out
}
