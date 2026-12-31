import { readChecked } from '@/lib/supabase/checked'
import { createHash } from 'crypto'
import { isValidAccount } from '@/lib/invoicing/validators'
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
/**
 * Dłuższe okno dla płatności kartą: połączenie z bankiem (PKO) księguje płatność kartą nawet 6–9 dni po dacie z wyciągu
 * MT940 / historii rachunku (rozliczenie karty). Tylko przy zgodnym opisie (wspólne słowo, kod lub numer) i kwocie z groszami –
 * okrągłe kwoty (np. tankowanie za 200,00 zł) bywają co tydzień w tym samym sklepie.
 */
export const CARD_NEAR_DAYS = 10
const CARD_RE = /card-payment|platnosc kart|zakup w terminalu|platnosc web|\bkarta\b|\bkarty\b|4569910/
/** Płatność kartą (opis z wyciągu, historii rachunku albo z połączenia z bankiem). */
export const isCardPayment = (t: { title?: string | null; counterparty_name?: string | null }) =>
  CARD_RE.test(norm(`${t.title ?? ''} ${t.counterparty_name ?? ''}`))
const ATM_RE = /card-atm|bankomat|wplatomat/
/**
 * Wypłata (wpłata) w bankomacie: połączenie z bankiem (PKO) księguje ją 1–7 dni po dacie z historii rachunku
 * („Wypłata z bankomatu UL. SZCZESLIWA 3, GDANSK” ↔ „GDANSKUL. SZCZESLIWA 3PL CARD-ATM”). Kwoty są okrągłe
 * (4000, 8000 zł), więc samo okno płatności kartą (tylko kwoty z groszami) ich nie łapało.
 */
export const isAtm = (t: { title?: string | null; counterparty_name?: string | null }) =>
  ATM_RE.test(norm(`${t.title ?? ''} ${t.counterparty_name ?? ''}`))

/** Pola opisu, po których rozróżniamy operacje z tą samą kwotą. */
type Described = {
  title?: string | null
  counterparty_name?: string | null
  bank_ref?: string | null
  counterparty_account?: string | null
}
type TxLike = Pick<ParsedTx, 'booking_date' | 'amount' | 'currency'> &
  Partial<Pick<ParsedTx, 'title' | 'counterparty_name' | 'bank_ref' | 'counterparty_account'>>

/** Zapisana operacja (wiersz bank_transactions) potrzebna do porównania. */
export interface StoredTx {
  booking_date: string
  amount: number | string
  currency: string | null
  dedupe_key: string | null
  title?: string | null
  counterparty_name?: string | null
  bank_ref?: string | null
  counterparty_account?: string | null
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
/**
 * Kody transakcji kartowych po gwiazdce („FACEBK *63GJJE2974”, „GOOGLE *ADS5357686047”) — litery i cyfry,
 * min. 6 znaków; porównujemy pierwsze 7 (połączenie z bankiem dokleja kod kraju: „…974IE”).
 */
const cardCodes = (t: Described) =>
  new Set(
    [...`${t.title ?? ''} ${t.counterparty_name ?? ''}`.toUpperCase().matchAll(/\*\s?([A-Z0-9]{6,})/g)]
      .map(m => m[1])
      .filter(c => /\d/.test(c) && /[A-Z]/.test(c))
      .map(c => c.slice(0, 7)),
  )
/** Wynik pairScore: na pewno różne operacje (różne kody płatności kartą) — nie paruje nawet „po liczbie”. */
export const DIFFERENT = -2
const hasRef = (t: Described, ref: string) =>
  `${t.bank_ref ?? ''} ${t.title ?? ''}`.toUpperCase().replace(/\s/g, '').includes(ref)

/**
 * Jak bardzo operacja z pliku pasuje do zapisanej (ta sama kwota i waluta sprawdzane osobno):
 * 4 — ten sam numer referencyjny, 3 — prawie ten sam opis, 2 — wspólne słowo (także sklejone z innym) lub liczba w opisie,
 * 1 — brak opisu po którejś stronie (decyduje liczba operacji), -1 — to na pewno inne operacje
 * (opisy bez żadnego wspólnego słowa ani liczby, np. dwie różne opłaty 1,10 zł). Różne numery referencyjne
 * nie wykluczają pary, bo formaty plików zapisują w tym polu różne numery.
 * Różne kody płatności kartą po obu stronach (np. dwie płatności Facebook po 20 zł) — DIFFERENT (-2), ten sam kod — 4.
 */
export function pairScore(a: TxLike, b: Described): number {
  const ra = refOf(a)
  const rb = refOf(b)
  if ((ra && hasRef(b, ra)) || (rb && hasRef(a, rb))) return 4
  // Krótki numer z połączenia z bankiem („O;7174”) – ten sam po obu stronach to ta sama operacja
  const sa = (a.bank_ref ?? '').replace(/\s/g, '').toUpperCase()
  if (sa.length >= 4 && /\d/.test(sa) && sa === (b.bank_ref ?? '').replace(/\s/g, '').toUpperCase()) return 4
  const ca = cardCodes(a)
  const cb = cardCodes(b)
  if (ca.size && cb.size) {
    for (const c of ca) if (cb.has(c)) return 4
    return DIFFERENT
  }
  const wa = words(a)
  const wb = words(b)
  if (!wa.size || !wb.size) return 1
  let common = 0
  for (const w of wa) if (wb.has(w)) common++
  if (common && common / Math.min(wa.size, wb.size) >= 0.6) return 3
  if (common) return 2
  // Słowa sklejone przez bank (połączenie z bankiem PKO: „GdanskMETALZBYT S.A.PL CARD-PAYMENT”
  // wobec „Płatność kartą METALZBYT S.A., Gdansk” z historii rachunku) – słowo zawarte w dłuższym
  for (const x of wa)
    for (const y of wb) if (x !== y && Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x))) return 2
  const nb = numbers(b)
  for (const n of numbers(a)) if (nb.has(n)) return 2
  return -1
}

/** Wspólny numer (min. 4 cyfry) w opisie albo numerze referencyjnym – np. „TRANSAKCJI 1312D0377_0” po obu stronach. */
const shareNumber = (a: Described, b: Described) => {
  const nb = numbers(b)
  for (const n of numbers(a)) if (nb.has(n)) return true
  return false
}

/**
 * Ta sama operacja z datą przesuniętą o 5–CARD_NEAR_DAYS dni (połączenie z bankiem księguje część operacji
 * wyraźnie później niż historia rachunku albo wyciąg):
 *  - płatność kartą z kwotą z groszami i wspólnym słowem opisu,
 *  - wypłata z bankomatu (też okrągła kwota) ze wspólnym słowem opisu (adres bankomatu),
 *  - prawie ten sam opis (np. „KAPITALIZACJA ODSETEK-OBCIĄŻENIE” i „… INTEREST”, „PROW.OD NIEWYK.CZĘŚCI KREDYTU”)
 *    przy kwocie z groszami albo wspólnym numerze w opisie,
 *  - ten sam numer referencyjny / kod płatności.
 * Różne numery referencyjne w tym samym formacie wykluczają parę (dwie wypłaty z bankomatu pobrane połączeniem).
 * Okrągłe kwoty z innym opisem (np. „PRZELEW” 21 000 zł co tydzień) nie są parowane.
 */
export function farTwin(a: TxLike, b: Described): boolean {
  // Dwa różne numery referencyjne w tym samym formacie (np. „O;1835” i „O;1838” – dwie wypłaty pobrane połączeniem
  // z bankiem) to na pewno dwie operacje; numery w różnych formatach (MT940 i połączenie) niczego nie przesądzają
  const ra = (a.bank_ref ?? '').replace(/\s/g, '').toUpperCase()
  const rb = (b.bank_ref ?? '').replace(/\s/g, '').toUpperCase()
  if (ra && rb && ra !== rb && ra.replace(/\d/g, '9') === rb.replace(/\d/g, '9')) return false
  const ps = pairScore(a, b)
  if (ps >= 4) return true
  if (ps < 2) return false
  const cents = Math.round(Math.abs(a.amount) * 100) % 100 !== 0
  if (cents && (isCardPayment(a) || isCardPayment(b))) return true
  if (isAtm(a) || isAtm(b)) return true
  // Okrągła kwota kartą (tankowanie za 200 zł na tej samej stacji co tydzień) – tylko przy groszach
  const card = isCardPayment(a) || isCardPayment(b)
  return ps >= 3 && (cents || (!card && shareNumber(a, b)))
}

/**
 * Różni kontrahenci po obu stronach (np. wypłaty „WYPŁATA LISTOPAD” po 3547,67 zł dla różnych pracowników):
 * obie nazwy są podane, a mają co najwyżej połowę wspólnych słów. Przy dacie przesuniętej o kilka dni (historia
 * rachunku vs połączenie z bankiem) to nie jest ta sama operacja, choć tytuł jest wspólny.
 */
export function differentParty(a: Described, b: Described): boolean {
  const name = (t: Described) => new Set(norm(t.counterparty_name ?? '').match(/[a-z]{4,}/g) ?? [])
  const na = name(a)
  const nb = name(b)
  if (!na.size || !nb.size) return false
  let common = 0
  for (const x of na)
    if ([...nb].some(y => x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x))))) common++
  return common / Math.min(na.size, nb.size) <= 0.5
}

/** Numer rachunku kontrahenta (ostatnie 26 cyfr), gdy jest pełny i z poprawną sumą kontrolną (pomyłka odczytu PDF się nie liczy). */
const partyAcc = (t: Described) => {
  const d = (t.counterparty_account ?? '').replace(/\D/g, '')
  if (d.length < 26) return null
  const nrb = d.slice(-26)
  return isValidAccount(nrb) ? nrb : null
}
/**
 * Różne rachunki kontrahentów po obu stronach (np. wypłaty „WYPŁATA LISTOPAD” 2028,53 zł dla różnych pracowników
 * tego samego dnia) – to na pewno różne operacje, nawet przy zgodnym tytule i parowaniu „po liczbie”.
 */
export function differentAccount(a: Described, b: Described): boolean {
  const x = partyAcc(a)
  const y = partyAcc(b)
  return !!x && !!y && x !== y
}

const sameMoney = (t: TxLike, r: StoredTx) =>
  Number(r.amount) === t.amount && (r.currency || 'UAH').toUpperCase() === t.currency.toUpperCase()

export interface ExistingResult {
  /** Indeksy operacji z pliku, które już są w bazie. */
  dup: Set<number>
  /** Indeksy z `dup`, które są w bazie z inną datą (pomyłka odczytu daty albo historia rachunku). */
  otherDate: Set<number>
  /** Klucz do zapisu każdej operacji: zapisany klucz pary albo wolny numer kolejny w grupie. */
  keys: string[]
  /** Indeksy dopisane do `dup`, bo są z okresu, który połączenie z bankiem już pobrało w całości (connectionCoverage). */
  covered?: Set<number>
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
  opts: {
    near: 'all' | 'history' | false
    historyImports?: Set<string>
    sameDayByCount?: boolean
    misread?: boolean
  } = { near: false },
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
        // Połączenie z bankiem (sameDayByCount): bank opisuje operacje po swojemu („COMMISSION” zamiast „Prowizja”),
        // więc w tym samym dniu i tej samej kwocie decyduje liczba operacji, nie opis
        // (ale nie gdy kody płatności kartą są różne — wtedy to na pewno inne operacje)
        // Inna data i różni kontrahenci — to nie ta sama operacja (choć kwota i tytuł się zgadzają)
        if (kind === 'other' && differentParty(t, rows[j])) continue
        if (differentAccount(t, rows[j])) continue
        const raw = pairScore(t, rows[j])
        const score = kind === 'same' && opts.sameDayByCount && raw !== DIFFERENT ? Math.max(1, raw) : raw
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
  const onDays = (i: number, days: string[]) =>
    days.flatMap(d => byDay.get(d) ?? []).filter(j => sameMoney(txs[i], rows[j]))
  pairUp(
    i => onDays(i, [txs[i].booking_date]),
    () => 0,
    'same',
  )
  // 2. Pomyłka odczytu daty: rok ±1 albo zamieniony dzień z miesiącem – tylko przy odczycie PDF przez AI.
  // Pliki z banku (historia rachunku, MT940, CSV, połączenie z bankiem) mają daty pewne, a parowanie „rok wcześniej/później”
  // zjadało tam stałe co miesiąc operacje (pensja tej samej osoby 9.04.2024 ↔ 9.04.2025, opłata za kartę 22. dnia miesiąca).
  if (opts.misread !== false)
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
    const allowed = (j: number) =>
      opts.near === 'all' || (!!rows[j].import_id && !!opts.historyImports?.has(rows[j].import_id!))
    pairUp(
      i => {
        const d = txs[i].booking_date
        const days = Array.from({ length: 2 * NEAR_DAYS + 1 }, (_, k) => shiftDay(d, k - NEAR_DAYS)).filter(
          x => x !== d,
        )
        return onDays(i, days).filter(allowed)
      },
      (i, j) => dayDiff(txs[i].booking_date, String(rows[j].booking_date)),
      'other',
    )
    // 4. Operacja zaksięgowana przez bank kilka dni później (do CARD_NEAR_DAYS): płatność kartą, bankomat, opłata
    //    albo odsetki o tym samym opisie (farTwin)
    pairUp(
      i => {
        const t = txs[i]
        const d = t.booking_date
        const days = Array.from({ length: CARD_NEAR_DAYS - NEAR_DAYS }, (_, k) => [
          shiftDay(d, -(NEAR_DAYS + 1 + k)),
          shiftDay(d, NEAR_DAYS + 1 + k),
        ]).flat()
        return onDays(i, days).filter(j => allowed(j) && farTwin(t, rows[j]))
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

const STORED_COLS =
  'booking_date, amount, currency, dedupe_key, title, counterparty_name, counterparty_account, bank_ref, import_id'
const PAGE = 1000

/**
 * Które operacje z pliku już są w bazie firmy i z jakimi kluczami zapisać pozostałe (patrz pairExisting).
 * Wczytuje zapisane operacje o tych samych kwotach: z okresu pliku ±NEAR_DAYS dni (±CARD_NEAR_DAYS przy `near`) oraz z dat pomyłek odczytu.
 */
export async function findExisting(
  supabase: Db,
  companyId: string,
  acc: string,
  txs: TxLike[],
  opts: { near: 'all' | 'history' | false; sameDayByCount?: boolean; misread?: boolean; coverage?: boolean },
): Promise<ExistingResult> {
  if (!txs.length) return { dup: new Set(), otherDate: new Set(), keys: [] }
  const amounts = [...new Set(txs.map(t => t.amount))]
  const dates = txs.map(t => t.booking_date).sort()
  const altDates =
    opts.misread === false
      ? []
      : [
          ...new Set(
            txs
              .flatMap(t => [swapDM(t.booking_date), shiftYear(t.booking_date, -1), shiftYear(t.booking_date, 1)])
              .filter(Boolean) as string[],
          ),
        ]
  const stored: StoredTx[] = []
  const seen = new Set<string>()
  const load = async (filter: (q: Db) => Db) => {
    for (let a = 0; a < amounts.length; a += 150) {
      for (let from = 0; ; from += PAGE) {
        const q = supabase
          .from('bank_transactions')
          .select(`id, ${STORED_COLS}`)
          .eq('company_id', companyId)
          .in('amount', amounts.slice(a, a + 150))
        const { data, error } = await filter(q)
          .order('id')
          .range(from, from + PAGE - 1)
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
  const win = opts.near ? CARD_NEAR_DAYS : NEAR_DAYS
  await load(q =>
    q.gte('booking_date', shiftDay(dates[0], -win)).lte('booking_date', shiftDay(dates[dates.length - 1], win)),
  )
  for (let i = 0; i < altDates.length; i += 100) {
    const chunk = altDates.slice(i, i + 100)
    await load(q => q.in('booking_date', chunk))
  }
  let historyImports: Set<string> | undefined
  if (opts.near === 'history') {
    const { data, error } = await supabase
      .from('bank_imports')
      .select('id')
      .eq('company_id', companyId)
      .in('format', ['history', 'enable_banking'])
    if (error) throw new Error(error.message)
    historyImports = new Set((data ?? []).map((r: { id: string }) => r.id))
  }
  const res = pairExisting(acc, txs, stored, {
    near: opts.near,
    historyImports,
    sameDayByCount: opts.sameDayByCount,
    misread: opts.misread,
  })
  if (!opts.coverage) return res
  const cov = await connectionCoverage(supabase, companyId, acc).catch(() => null)
  return cov ? markCovered(res, txs, cov) : res
}

/** Okres rachunku pobrany w całości przez połączenie z bankiem: (from, to] – po dniu salda otwarcia z banku. */
export interface Coverage {
  from: string
  to: string
}

/**
 * Połączenie z bankiem pobrało całą historię rachunku od dnia po saldzie otwarcia (saldo otwarcia z banku zapisuje się
 * tylko, gdy rachunek miał wyłącznie operacje z połączenia – lib/bank/balance-check.ts ensureOpeningBalance).
 * Każda operacja z pliku z tego okresu już jest w MiSK, nawet gdy bank opisał ją inaczej albo zaksięgował kilka dni
 * później (wypłaty z bankomatu po 4000 zł, które parowanie po opisie i dacie nie zawsze łapie). Koniec okresu:
 * ostatnia pobrana operacja minus CARD_NEAR_DAYS dni – świeższe operacje z pliku mogą jeszcze czekać na księgowanie w banku.
 */
export async function connectionCoverage(supabase: Db, companyId: string, acc: string): Promise<Coverage | null> {
  if (acc === '-') return null
  const { data: accounts, error } = await supabase.from('company_bank_accounts').select('*').eq('company_id', companyId)
  if (error) return null
  const a = (accounts ?? []).find(
    (r: { account_number?: string | null }) => (r.account_number ?? '').replace(/\D/g, '').slice(-26) === acc,
  )
  if (!a || a.opening_balance_source !== 'bank' || !a.opening_balance_date) return null
  const { data: links } = await readChecked(
    supabase
      .from('bank_connection_accounts')
      .select('last_tx_date, sync_enabled')
      .eq('company_id', companyId)
      .eq('bank_account_id', a.id),
  )
  const last = (links ?? [])
    .filter((l: { sync_enabled?: boolean | null; last_tx_date?: string | null }) => l.sync_enabled && l.last_tx_date)
    .map((l: { last_tx_date: string }) => String(l.last_tx_date).slice(0, 10))
    .sort()
    .pop()
  if (!last) return null
  const to = shiftDay(last, -CARD_NEAR_DAYS)
  const from = String(a.opening_balance_date).slice(0, 10)
  return to > from ? { from, to } : null
}

/** Operacje z pliku z okresu pobranego przez połączenie z bankiem dopisuje do duplikatów (bez zmiany kluczy pozostałych). */
export function markCovered(res: ExistingResult, txs: TxLike[], cov: Coverage): ExistingResult {
  const dup = new Set(res.dup)
  const covered = new Set<number>()
  txs.forEach((t, i) => {
    if (t.booking_date <= cov.from || t.booking_date > cov.to || dup.has(i)) return
    covered.add(i)
    dup.add(i)
  })
  return { ...res, dup, covered }
}

/** Wgranie `own` jest późniejsze od któregoś z `all` (wcześniejszy czas, a przy remisie mniejsze id wygrywa). */
export function isLaterTwin(
  own: { id: string; created_at: string },
  all: { id: string; created_at: string }[],
): boolean {
  const t = Date.parse(own.created_at)
  return all.some(
    r => r.id !== own.id && (Date.parse(r.created_at) < t || (Date.parse(r.created_at) === t && r.id < own.id)),
  )
}
