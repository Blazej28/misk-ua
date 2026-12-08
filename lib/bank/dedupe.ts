import { createHash } from 'crypto'
import type { ParsedTx } from './parse'

/**
 * Blokada duplikatów operacji z wyciągów — niezależna od formatu pliku (MT940, camt, CSV, PDF, historia rachunku).
 *
 * Klucz operacji w bazie: numer rachunku + data + kwota + waluta + numer kolejny w tej grupie
 * (unikalny indeks company_id + dedupe_key). Sam klucz nie wystarcza do rozpoznania, co już jest:
 * tego samego dnia bywa kilka operacji na tę samą kwotę (np. opłaty 1,10 zł za przelew i za split payment),
 * a kolejność w różnych plikach jest inna. Dlatego nowy plik jest parowany z zapisanymi operacjami (findExisting):
 *  1. ta sama grupa (rachunek, data, kwota, waluta) — każda zapisana operacja odpowiada najwyżej jednej z pliku,
 *     najpierw po numerze referencyjnym, potem po zgodnym opisie; operacje o wyraźnie różnych opisach
 *     (np. „PROWIZJA SPLIT-PAYMENT” i „OPŁATA PRZELEW”) nie są parowane, a gdy opisów brak, decyduje liczba,
 *  2. pomyłka odczytu daty (rok ±1, zamiana dnia z miesiącem),
 *  3. data przesunięta o kilka dni (historia rachunku vs wyciąg: data operacji / waluty).
 * Operacje bez pary dostają wolny numer kolejny w grupie, więc zapisują się mimo zajętego „#1”.
 * Ta sama formuła klucza jest w scripts/022-duplikaty-wyciagow.sql (przeliczenie istniejących operacji).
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
  return Number(day) <= 12 && day !== m ? `${y}-${day}-${m}` : null
}
const shiftYear = (d: string, by: number) => `${Number(d.slice(0, 4)) + by}${d.slice(4)}`
const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
const shiftDay = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10)

/** Okno dat dla tej samej operacji z historii rachunku i z wyciągu (księgowanie kart bywa o kilka dni później). */
export const NEAR_DAYS = 4

/** Pola opisu, po których rozróżniamy operacje z tą samą kwotą. */
type Described = { title?: string | null; counterparty_name?: string | null; bank_ref?: string | null }
type TxLike = Pick<ParsedTx, 'booking_date' | 'amount' | 'currency'> & Partial<Pick<ParsedTx, 'title' | 'counterparty_name' | 'bank_ref'>>

/** Zapisana operacja (wiersz bank_transactions) potrzebna do porównania. */
export interface StoredTx {
  booking_date: string
  amount: number | string
  currency: string | null
  dedupe_key: string | null
  title?: string | null
  counterparty_name?: string | null
  bank_ref?: string | null
  import_id?: string | null
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
const words = (t: Described) => new Set(norm(`${t.title ?? ''} ${t.counterparty_name ?? ''}`).match(/[a-z]{4,}/g) ?? [])
const numbers = (t: Described) => new Set(norm(`${t.title ?? ''} ${t.bank_ref ?? ''}`).match(/\d{4,}/g) ?? [])
/** Numer referencyjny banku (pole bank_ref albo „Nr ref:” w opisie karty), co najmniej 8 znaków. */
const refOf = (t: Described) => {
  const r = (t.bank_ref ?? '').replace(/\s/g, '')
  if (r.length >= 8) return r.toUpperCase()
  const m = (t.title ?? '').match(/nr\s*ref\.?:?\s*([A-Z0-9]{8,})/i)
  return m ? m[1].toUpperCase() : null
}
const hasRef = (t: Described, ref: string) => `${t.bank_ref ?? ''} ${t.title ?? ''}`.toUpperCase().replace(/\s/g, '').includes(ref)

/**
 * Jak bardzo operacja z pliku pasuje do zapisanej (ta sama kwota i waluta sprawdzane osobno):
 * 4 — ten sam numer referencyjny, 3 — prawie ten sam opis, 2 — wspólne słowo lub liczba w opisie,
 * 1 — brak opisu po którejś stronie (decyduje liczba operacji), -1 — to na pewno inne operacje
 * (opisy bez żadnego wspólnego słowa ani liczby, np. dwie różne opłaty 1,10 zł). Różne numery referencyjne
 * nie wykluczają pary, bo formaty plików zapisują w tym polu różne numery.
 */
export function pairScore(a: TxLike, b: Described): number {
  const ra = refOf(a)
  const rb = refOf(b)
  if ((ra && hasRef(b, ra)) || (rb && hasRef(a, rb))) return 4
  const wa = words(a)
  const wb = words(b)
  if (!wa.size || !wb.size) return 1
  let common = 0
  for (const w of wa) if (wb.has(w)) common++
  if (common && common / Math.min(wa.size, wb.size) >= 0.6) return 3
  if (common) return 2
  const nb = numbers(b)
  for (const n of numbers(a)) if (nb.has(n)) return 2
  return -1
}

/**
 * Różni kontrahenci po obu stronach (np. wypłaty o tej samej kwocie dla różnych pracowników):
 * obie nazwy są podane, a mają co najwyżej połowę wspólnych słów. Przy dacie przesuniętej o kilka dni (historia
 * rachunku vs połączenie z bankiem) to nie jest ta sama operacja, choć tytuł jest wspólny.
 */
export function differentParty(a: Described, b: Described): boolean {
  const name = (t: Described) => new Set(norm(t.counterparty_name ?? '').match(/[a-z]{4,}/g) ?? [])
  const na = name(a)
  const nb = name(b)
  if (!na.size || !nb.size) return false
  let common = 0
  for (const x of na) if ([...nb].some(y => x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x))))) common++
  return common / Math.min(na.size, nb.size) <= 0.5
}

const sameMoney = (t: TxLike, r: StoredTx) => Number(r.amount) === t.amount && (r.currency || 'UAH').toUpperCase() === t.currency.toUpperCase()

export interface ExistingResult {
  /** Indeksy operacji z pliku, które już są w bazie. */
  dup: Set<number>
  /** Indeksy z `dup`, które są w bazie z inną datą (pomyłka odczytu daty albo historia rachunku). */
  otherDate: Set<number>
  /** Klucz do zapisu każdej operacji: zapisany klucz pary albo wolny numer kolejny w grupie. */
  keys: string[]
}

/**
 * Parowanie operacji z pliku z zapisanymi (bez bazy — dane podane z zewnątrz, patrz findExisting).
 *  - near: 'all' — data przesunięta o kilka dni względem dowolnej zapisanej operacji (wgrywana jest historia rachunku),
 *    'history' — tylko względem operacji z historii rachunku (importy z `historyImports`), false — bez tego kroku.
 */
export function pairExisting(
  acc: string,
  txs: TxLike[],
  stored: StoredTx[],
  opts: { near: 'all' | 'history' | false; historyImports?: Set<string> } = { near: false },
): ExistingResult {
  const sameAcc = (k: string | null) => acc === '-' || !k || k.startsWith(`v2|${acc}|`) || k.startsWith('v2|-|')
  const rows = stored.filter(r => sameAcc(r.dedupe_key))
  const usedRow = new Set<number>()
  const pairOf = new Map<number, number>()
  const dup = new Set<number>()
  const otherDate = new Set<number>()

  // Dopasowanie w obrębie kandydatów: najpierw najlepsze pary (numer referencyjny, zgodny opis), potem reszta po kolei
  const pairUp = (cands: (i: number) => number[], rank: (i: number, j: number) => number, kind: 'same' | 'other') => {
    const options: { i: number; j: number; score: number; r: number }[] = []
    txs.forEach((t, i) => {
      if (dup.has(i)) return
      for (const j of cands(i)) {
        if (usedRow.has(j)) continue
        // Inna data i różni kontrahenci — to nie ta sama operacja (choć kwota i tytuł się zgadzają)
        if (kind === 'other' && differentParty(t, rows[j])) continue
        const score = pairScore(t, rows[j])
        if (score > 0) options.push({ i, j, score, r: rank(i, j) })
      }
    })
    options.sort((a, b) => b.score - a.score || a.r - b.r || a.i - b.i || a.j - b.j)
    for (const o of options) {
      if (dup.has(o.i) || usedRow.has(o.j)) continue
      usedRow.add(o.j)
      dup.add(o.i)
      pairOf.set(o.i, o.j)
      if (kind === 'other') otherDate.add(o.i)
    }
  }

  // 1. Ta sama data
  const byDay = new Map<string, number[]>()
  rows.forEach((r, j) => {
    const k = String(r.booking_date)
    byDay.set(k, [...(byDay.get(k) ?? []), j])
  })
  const onDays = (i: number, days: string[]) => days.flatMap(d => byDay.get(d) ?? []).filter(j => sameMoney(txs[i], rows[j]))
  pairUp(i => onDays(i, [txs[i].booking_date]), () => 0, 'same')
  // 2. Pomyłka odczytu daty: rok ±1 albo zamieniony dzień z miesiącem
  pairUp(
    i => {
      const d = txs[i].booking_date
      return onDays(i, [swapDM(d), shiftYear(d, -1), shiftYear(d, 1)].filter(Boolean) as string[])
    },
    () => 0,
    'other',
  )
  // 3. Data przesunięta o kilka dni (historia rachunku i wyciąg)
  if (opts.near) {
    const allowed = (j: number) => opts.near === 'all' || (!!rows[j].import_id && !!opts.historyImports?.has(rows[j].import_id!))
    pairUp(
      i => {
        const d = txs[i].booking_date
        const days = Array.from({ length: 2 * NEAR_DAYS + 1 }, (_, k) => shiftDay(d, k - NEAR_DAYS)).filter(x => x !== d)
        return onDays(i, days).filter(allowed)
      },
      (i, j) => dayDiff(txs[i].booking_date, String(rows[j].booking_date)),
      'other',
    )
  }

  // Klucze: para z tej samej grupy zachowuje zapisany klucz, nowe dostają pierwszy wolny numer w grupie
  const taken = new Set(stored.map(r => r.dedupe_key).filter(Boolean) as string[])
  const keys = txs.map((t, i) => {
    const j = pairOf.get(i)
    const g = groupKey(acc, t)
    if (j !== undefined && !otherDate.has(i) && rows[j].dedupe_key?.startsWith(`${g}#`)) return rows[j].dedupe_key!
    return ''
  })
  txs.forEach((t, i) => {
    if (keys[i]) return
    const g = groupKey(acc, t)
    let n = 1
    while (taken.has(`${g}#${n}`)) n++
    keys[i] = `${g}#${n}`
    taken.add(keys[i])
  })
  return { dup, otherDate, keys }
}

const STORED_COLS = 'booking_date, amount, currency, dedupe_key, title, counterparty_name, bank_ref, import_id'
const PAGE = 1000

/**
 * Które operacje z pliku już są w bazie firmy i z jakimi kluczami zapisać pozostałe (patrz pairExisting).
 * Wczytuje zapisane operacje o tych samych kwotach: z okresu pliku ±NEAR_DAYS dni oraz z dat pomyłek odczytu.
 */
export async function findExisting(
  supabase: Db,
  companyId: string,
  acc: string,
  txs: TxLike[],
  opts: { near: 'all' | 'history' | false },
): Promise<ExistingResult> {
  if (!txs.length) return { dup: new Set(), otherDate: new Set(), keys: [] }
  const amounts = [...new Set(txs.map(t => t.amount))]
  const dates = txs.map(t => t.booking_date).sort()
  const altDates = [
    ...new Set(txs.flatMap(t => [swapDM(t.booking_date), shiftYear(t.booking_date, -1), shiftYear(t.booking_date, 1)]).filter(Boolean) as string[]),
  ]
  const stored: StoredTx[] = []
  const seen = new Set<string>()
  const load = async (filter: (q: Db) => Db) => {
    for (let a = 0; a < amounts.length; a += 150) {
      for (let from = 0; ; from += PAGE) {
        const q = supabase.from('bank_transactions').select(`id, ${STORED_COLS}`).eq('company_id', companyId).in('amount', amounts.slice(a, a + 150))
        const { data, error } = await filter(q).order('id').range(from, from + PAGE - 1)
        if (error) throw new Error(error.message)
        for (const r of data ?? []) {
          if (seen.has(r.id)) continue
          seen.add(r.id)
          stored.push(r)
        }
        if ((data ?? []).length < PAGE) break
      }
    }
  }
  await load(q => q.gte('booking_date', shiftDay(dates[0], -NEAR_DAYS)).lte('booking_date', shiftDay(dates[dates.length - 1], NEAR_DAYS)))
  for (let i = 0; i < altDates.length; i += 100) {
    const chunk = altDates.slice(i, i + 100)
    await load(q => q.in('booking_date', chunk))
  }
  let historyImports: Set<string> | undefined
  if (opts.near === 'history') {
    const { data, error } = await supabase.from('bank_imports').select('id').eq('company_id', companyId).eq('format', 'history')
    if (error) throw new Error(error.message)
    historyImports = new Set((data ?? []).map((r: { id: string }) => r.id))
  }
  return pairExisting(acc, txs, stored, { near: opts.near, historyImports })
}
