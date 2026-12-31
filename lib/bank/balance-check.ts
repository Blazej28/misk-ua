import { readChecked } from '@/lib/supabase/checked'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { CARD_NEAR_DAYS, differentAccount, farTwin, isCardPayment, pairScore } from '@/lib/bank/dedupe'
import { round2 } from '@/lib/utils'

/** Saldo z banku (połączenie z bankiem) dla rachunku firmy. */
export interface BankBalance {
  bank_account_id: string | null
  /** saldo pokazywane przez bank (zwykle dostępne środki) */
  balance_amount: number | string | null
  balance_currency: string | null
  balance_at: string | null
  /** saldo księgowe (bez blokad kart i operacji oczekujących) – do porównania z sumą operacji; brak = balance_amount */
  booked_amount?: number | string | null
  /** suma operacji oczekujących (blokady kart), ujemna przy wydatkach */
  pending_amount?: number | string | null
}

/**
 * Kontrola salda: suma operacji rachunku w MiSK do dnia salda z banku wobec salda podanego przez bank.
 * Różnica oznacza brakujące albo zdublowane operacje, albo historię, która nie zaczyna się od otwarcia rachunku
 * (saldo sprzed pierwszej operacji w MiSK).
 */
export interface BalanceCheck {
  /** saldo księgowe w banku (porównywane z MiSK) */
  bank: number
  /** saldo pokazywane przez bank (dostępne środki); równe `bank`, gdy brak blokad */
  available: number
  /** operacje oczekujące w banku (blokady kart) – nie ma ich jeszcze w wyciągu */
  pending: number
  misk: number
  /** bank − MiSK; 0 = zgodne co do grosza */
  diff: number
  at: string
  currency: string
  /** pierwsza operacja rachunku w MiSK (po dniu salda otwarcia, gdy jest) */
  first: string | null
  /** saldo otwarcia (na koniec dnia `date`) – liczone są tylko operacje po tym dniu */
  opening?: Opening | null
  /** dostępne środki ponad saldo księgowe i blokady – limit kredytowy w rachunku (0 = brak) */
  credit?: number
}

/** Saldo otwarcia rachunku: stan na koniec dnia `date`, sprzed najstarszej operacji w MiSK. */
export interface Opening {
  amount: number
  date: string
  /** 'bank' = wyliczone z salda z banku przy pierwszym pełnym pobraniu historii, 'manual' = wpisane */
  source?: string | null
}

/** Saldo otwarcia z wiersza company_bank_accounts (kolumny ze skryptu 232 – bez nich brak). */
export function openingOf(
  a:
    | {
        opening_balance?: number | string | null
        opening_balance_date?: string | null
        opening_balance_source?: string | null
      }
    | null
    | undefined,
): Opening | null {
  if (!a || a.opening_balance == null || a.opening_balance === '' || !a.opening_balance_date) return null
  const amount = Number(a.opening_balance)
  if (!Number.isFinite(amount)) return null
  return {
    amount: round2(amount),
    date: String(a.opening_balance_date).slice(0, 10),
    source: a.opening_balance_source ?? null,
  }
}

/** Dzień salda (strefa czasu Polski/Słowacji/Ukrainy – saldo z wieczora należy do tego dnia). */
export const dayOf = (iso: string) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return new Intl.DateTimeFormat('sv-SE', { timeZone: APP_TIME_ZONE }).format(d)
}

export function balanceChecks(
  txs: { bank_account_id: string | null; booking_date: string; amount: number }[],
  balances: BankBalance[],
  openings: Map<string, Opening> = new Map(),
): Map<string, BalanceCheck> {
  const out = new Map<string, BalanceCheck>()
  for (const b of balances) {
    if (!b.bank_account_id || b.balance_amount == null || !b.balance_at || out.has(b.bank_account_id)) continue
    const day = dayOf(b.balance_at)
    const opening = openings.get(b.bank_account_id) ?? null
    let misk = opening ? opening.amount : 0
    let first: string | null = null
    for (const t of txs) {
      if (t.bank_account_id !== b.bank_account_id) continue
      // Operacje do dnia salda otwarcia są już w nim zawarte (np. starsza historia wgrana później z pliku)
      if (opening && t.booking_date <= opening.date) continue
      if (!first || t.booking_date < first) first = t.booking_date
      if (t.booking_date <= day) misk = round2(misk + t.amount)
    }
    if (!first && !opening) continue
    const available = round2(Number(b.balance_amount))
    const bank = b.booked_amount != null && b.booked_amount !== '' ? round2(Number(b.booked_amount)) : available
    const pending = round2(Number(b.pending_amount ?? 0) || 0)
    // Dostępne środki = saldo księgowe + blokady + limit kredytowy w rachunku
    const credit = round2(available - bank - pending)
    out.set(b.bank_account_id, {
      bank,
      available,
      pending,
      misk,
      diff: round2(bank - misk),
      at: b.balance_at,
      currency: b.balance_currency ?? 'UAH',
      first,
      opening,
      credit: Math.abs(credit) >= 0.005 ? credit : 0,
    })
  }
  return out
}

/** Operacja rachunku potrzebna do szukania przyczyny różnicy salda. */
export interface DiagTx {
  id: string
  bank_account_id: string | null
  booking_date: string
  amount: number
  title?: string | null
  counterparty_name?: string | null
  counterparty_account?: string | null
  bank_ref?: string | null
  import_id?: string | null
  matched_amount?: number | null
}

/** Podpowiedź do różnicy salda: co sprawdzić albo co poprawić. */
export interface BalanceHint {
  kind: 'duplicate' | 'before_first' | 'gap' | 'pending' | 'not_synced' | 'awaiting'
  text: string
  /** dla 'duplicate': operacja do usunięcia (zapisana drugi raz) i jej para */
  tx_id?: string
  twin_id?: string
  amount?: number
  date?: string
  /** duplikat rozliczony z fakturą – najpierw cofnij dopasowanie */
  matched?: boolean
}

export interface BalanceDiagnosis {
  hints: BalanceHint[]
  /** usunięcie wszystkich wskazanych duplikatów wyrówna saldo co do grosza */
  duplicatesExplain: boolean
}

const fmt = (v: number, cur = 'UAH') =>
  `${v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`
const pl = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
const days = (a: string, b: string) => Math.round(Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000)
const dayTime = (iso: string) =>
  new Date(iso).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short', timeZone: APP_TIME_ZONE })
/** Ile dni po ostatniej zgodności salda różnicę tłumaczymy operacją, której bank jeszcze nie oddał (weekend). */
const AWAITING_DAYS = 3
const refKey = (r: string | null | undefined) => {
  const v = (r ?? '').replace(/\s/g, '').toUpperCase()
  return v.length >= 4 && /\d/.test(v) ? v : null
}

/**
 * Szukanie przyczyny różnicy salda (bez bazy – testowalne):
 *  - operacje zapisane dwa razy z różnych źródeł (wyciąg, historia rachunku, połączenie z bankiem): ta sama kwota,
 *    data do CARD_NEAR_DAYS dni, ten sam numer referencyjny albo zgodny opis,
 *  - historia nie od otwarcia rachunku (saldo sprzed pierwszej operacji w MiSK),
 *  - luki: długie okresy bez żadnej operacji na zwykle ruchliwym rachunku (brakujący wyciąg),
 *  - blokady kart (operacje oczekujące) i operacje z ostatnich dni jeszcze nie pobrane,
 *  - saldo zgadzało się jeszcze niedawno (agreedAt, do AWAITING_DAYS dni): bank zmienił już saldo, a operacji jeszcze
 *    nie oddał – wtedy starsze „podejrzenia” (duble, luki, brak historii) nie są przyczyną i ich nie pokazujemy.
 */
export function diagnoseBalance(
  txs: DiagTx[],
  c: BalanceCheck,
  accountId: string,
  agreedAt: string | null = null,
): BalanceDiagnosis {
  let hints: BalanceHint[] = []
  if (Math.abs(c.diff) < 0.005) return { hints, duplicatesExplain: false }
  const day = dayOf(c.at)
  const own = txs
    .filter(
      t => t.bank_account_id === accountId && t.booking_date <= day && !(c.opening && t.booking_date <= c.opening.date),
    )
    .sort((a, b) => a.booking_date.localeCompare(b.booking_date) || a.id.localeCompare(b.id))

  // 1. Zdublowane operacje
  const byAmount = new Map<number, DiagTx[]>()
  for (const t of own) byAmount.set(t.amount, [...(byAmount.get(t.amount) ?? []), t])
  const used = new Set<string>()
  let dupSum = 0
  for (const group of byAmount.values()) {
    if (group.length < 2) continue
    const cands: { a: DiagTx; b: DiagTx; score: number; d: number }[] = []
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]
        const b = group[j]
        if (!a.import_id || !b.import_id || a.import_id === b.import_id) continue
        const d = days(a.booking_date, b.booking_date)
        if (d > CARD_NEAR_DAYS || differentAccount(a, b)) continue
        const ra = refKey(a.bank_ref)
        const sameRef = !!ra && ra === refKey(b.bank_ref)
        const ps = pairScore({ ...a, currency: 'UAH' }, b)
        const cents = Math.round(Math.abs(a.amount) * 100) % 100 !== 0
        const score = sameRef
          ? 5
          : ps >= 3 && d <= 4
            ? ps
            : ps >= 2 && cents && (isCardPayment(a) || isCardPayment(b))
              ? 2
              : // Bankomat, opłata, odsetki zaksięgowane przez bank kilka dni później (lib/bank/dedupe.ts farTwin)
                farTwin({ ...a, currency: 'UAH' }, b)
                ? 2
                : 0
        if (score) cands.push({ a, b, score, d })
      }
    cands.sort((x, y) => y.score - x.score || x.d - y.d)
    for (const { a, b } of cands) {
      if (used.has(a.id) || used.has(b.id)) continue
      used.add(a.id)
      used.add(b.id)
      // Do usunięcia: nierozliczona kopia, a gdy obie takie same – późniejsza (połączenie z bankiem księguje karty później)
      const aM = (a.matched_amount ?? 0) > 0
      const bM = (b.matched_amount ?? 0) > 0
      const [keep, drop] = aM && !bM ? [a, b] : bM && !aM ? [b, a] : [a, b]
      dupSum = round2(dupSum + drop.amount)
      const desc = (drop.title || drop.counterparty_name || '').slice(0, 60)
      hints.push({
        kind: 'duplicate',
        text: `${pl(drop.booking_date)} ${fmt(drop.amount, c.currency)}${desc ? ` „${desc}”` : ''} – zapisana dwa razy (druga z ${pl(keep.booking_date)}).`,
        tx_id: drop.id,
        twin_id: keep.id,
        amount: drop.amount,
        date: drop.booking_date,
        matched: (drop.matched_amount ?? 0) > 0,
      })
    }
  }
  const duplicatesExplain = hints.length > 0 && Math.abs(round2(c.diff + dupSum)) < 0.005

  const awaiting =
    !!agreedAt && !duplicatesExplain && Date.parse(c.at) - Date.parse(agreedAt) <= AWAITING_DAYS * 86_400_000
  if (awaiting)
    hints = [
      {
        kind: 'awaiting',
        text: `Saldo zgadzało się jeszcze ${dayTime(agreedAt!)}. Bank pokazuje już nowe saldo, ale najpewniej nie udostępnił jeszcze ${c.diff < 0 ? 'wydatku' : 'wpływu'} na ${fmt(Math.abs(c.diff), c.currency)}. Zwykle dochodzi w ciągu kilku godzin – MiSK pobierze go sama.`,
      },
    ]

  // 2. Blokady kart i operacje z ostatnich dni
  if (Math.abs(c.pending) >= 0.005)
    hints.push({
      kind: 'pending',
      text: `W banku czekają operacje oczekujące (blokady kart) na ${fmt(Math.abs(c.pending), c.currency)}. Nie liczą się do porównania, dojdą po zaksięgowaniu.`,
    })
  const last = own.length ? own[own.length - 1].booking_date : null
  if (awaiting) return { hints, duplicatesExplain }
  if (last && days(last, day) >= 3 && !duplicatesExplain)
    hints.push({
      kind: 'not_synced',
      text: `Ostatnia operacja w MiSK jest z ${pl(last)}, a saldo z banku z ${pl(day)}. Kliknij „Odśwież teraz”, a jeśli różnica zostanie – wgraj wyciąg z tych dni.`,
    })

  // 3. Luki w historii (brakujący wyciąg)
  if (!duplicatesExplain && own.length >= 20) {
    const dates = [...new Set(own.map(t => t.booking_date))]
    const gaps = dates
      .slice(1)
      .map((d, i) => days(dates[i], d))
      .sort((a, b) => a - b)
    const median = gaps[Math.floor(gaps.length / 2)] ?? 1
    const limit = Math.max(21, median * 8)
    for (let i = 1; i < dates.length; i++) {
      if (days(dates[i - 1], dates[i]) >= limit)
        hints.push({
          kind: 'gap',
          text: `Brak operacji od ${pl(dates[i - 1])} do ${pl(dates[i])}. Sprawdź, czy wyciąg z tego okresu jest wgrany.`,
        })
    }
  }

  // 4. Historia nie od otwarcia rachunku (przy zapisanym saldzie otwarcia nie dotyczy)
  if (!duplicatesExplain && c.first && !c.opening)
    hints.push({
      kind: 'before_first',
      text: `Operacje w MiSK zaczynają się ${pl(c.first)}. Jeśli rachunek był otwarty wcześniej, wgraj historię rachunku z banku od otwarcia (PDF „Zestawienie operacji” albo MT940) albo w Ustawienia → Integracje → Bank kliknij „Pobierz pełną historię” (ponowne logowanie w banku) – zaraz po zgodzie MiSK pobiera całą historię, jaką udostępnia bank, i zapisuje saldo sprzed niej. Istniejących operacji nie zdubluje.`,
    })
  return { hints, duplicatesExplain }
}

/** Saldo rachunku VAT wyliczone z operacji rachunku głównego (gdy bank nie podaje salda rachunku VAT). */
export interface MirrorEstimate {
  /** saldo wyliczone: operacje rachunku w MiSK + nieprzypisane przeksięgowania z innych rachunków firmy */
  amount: number
  /** suma operacji z wyciągów tego rachunku */
  real: number
  /** ostatnia operacja z wyciągu tego rachunku */
  last: string | null
  /** ile przeksięgowań z rachunku głównego jeszcze nie ma na wyciągu tego rachunku i ich suma (z punktu widzenia tego rachunku) */
  mirrored: number
  mirroredSum: number
  /** data ostatniego takiego przeksięgowania */
  through: string | null
}

/**
 * Rachunek VAT bez salda z banku (PKO nie udostępnia go przez połączenie): każdy ruch rachunku VAT przy podzielonej
 * płatności widać też na rachunku głównym jako przelew własny – wpływ MPP przenosi VAT na rachunek VAT (na głównym minus),
 * a płatność MPP z głównego pobiera VAT z rachunku VAT (na głównym plus). Saldo = operacje z wyciągów rachunku VAT
 * + odwrotność przelewów własnych z innych rachunków, które nie mają jeszcze pary na wyciągu VAT (od dnia ostatniej
 * operacji z wyciągu VAT). Po wgraniu wyciągu VAT przelewy się parują i szacunek zastępują prawdziwe operacje.
 * VAT-7 wysłany z rachunku głównego też tu jest (bank pobiera VAT z rachunku VAT – na głównym plus „VAT-7” od własnej firmy).
 * Nie widać tylko przelewów zleconych bezpośrednio z rachunku VAT – te są tylko na wyciągu VAT.
 */
export function mirrorEstimate(
  txs: {
    id: string
    bank_account_id: string | null
    booking_date: string
    amount: number
    transfer_kind?: string | null
    counter_account_id?: string | null
    paired_tx_id?: string | null
  }[],
  accountId: string,
): MirrorEstimate | null {
  let real = 0
  let last: string | null = null
  for (const t of txs) {
    if (t.bank_account_id !== accountId) continue
    real = round2(real + t.amount)
    if (!last || t.booking_date > last) last = t.booking_date
  }
  let mirroredSum = 0
  let mirrored = 0
  let through: string | null = null
  for (const t of txs) {
    if (t.bank_account_id === accountId || t.counter_account_id !== accountId || t.paired_tx_id) continue
    if (t.transfer_kind !== 'vat' && t.transfer_kind !== 'own') continue
    if (last && t.booking_date < last) continue
    mirrored++
    mirroredSum = round2(mirroredSum - t.amount)
    if (!through || t.booking_date > through) through = t.booking_date
  }
  if (!last && !mirrored) return null
  return { amount: round2(real + mirroredSum), real, last, mirrored, mirroredSum, through }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

/**
 * Kontrola salda jednego rachunku z bazy: operacje rachunku i saldo z połączenia z bankiem
 * (`fresh` – saldo pobrane przed chwilą, jeszcze nie zapisane). null = brak salda z banku albo błąd odczytu.
 */
export async function loadBalanceCheck(
  supabase: Db,
  companyId: string,
  accountId: string,
  fresh?: BankBalance,
): Promise<{ check: BalanceCheck; txs: DiagTx[] } | null> {
  let bal: BankBalance[] = fresh ? [fresh] : []
  if (!fresh) {
    const { data, error } = await supabase
      .from('bank_connection_accounts')
      .select('*')
      .eq('company_id', companyId)
      .eq('bank_account_id', accountId)
      .not('balance_amount', 'is', null)
      .order('balance_at', { ascending: false })
      .limit(1)
    if (error || !data?.length) return null
    bal = data as BankBalance[]
  }
  const txs: DiagTx[] = []
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error: e } = await supabase
      .from('bank_transactions')
      .select(
        'id, booking_date, amount, title, counterparty_name, counterparty_account, bank_ref, import_id, matched_amount',
      )
      .eq('company_id', companyId)
      .eq('bank_account_id', accountId)
      .order('id')
      .range(from, from + 999)
    if (e) return null
    for (const r of data ?? [])
      txs.push({
        ...r,
        bank_account_id: accountId,
        amount: Number(r.amount),
        matched_amount: Number(r.matched_amount ?? 0),
      })
    if ((data ?? []).length < 1000) break
  }
  const { data: accRow } = await readChecked(
    supabase.from('company_bank_accounts').select('*').eq('id', accountId).maybeSingle(),
  )
  const op = openingOf(accRow)
  const check = balanceChecks(txs, bal, op ? new Map([[accountId, op]]) : undefined).get(accountId)
  return check ? { check, txs } : null
}

/**
 * Po wgraniu wyciągu / historii i po synchronizacji z bankiem: gdy rachunek ma saldo z połączenia z bankiem, porównaj je
 * z sumą operacji w MiSK i od razu wskaż przyczynę (zdublowane operacje, brak historii, luki, blokady kart).
 * Zwraca ostrzeżenie do pokazania albo null (zgodne, brak salda z banku, brak tabeli połączeń).
 */
export async function balanceWarning(supabase: Db, companyId: string, accountId: string): Promise<string | null> {
  return (await balanceReport(supabase, companyId, accountId))?.warning ?? null
}

/** Jak balanceWarning, z samą różnicą (0 = zgodne) i z wiedzą, kiedy saldo ostatnio się zgadzało; null = nie da się porównać. */
export async function balanceReport(
  supabase: Db,
  companyId: string,
  accountId: string,
  agreedAt: string | null = null,
): Promise<{ diff: number; warning: string | null } | null> {
  const loaded = await loadBalanceCheck(supabase, companyId, accountId)
  if (!loaded) return null
  const { check: c, txs } = loaded
  if (Math.abs(c.diff) < 0.005) return { diff: 0, warning: null }
  const m = (v: number) => fmt(v, c.currency)
  const d = diagnoseBalance(txs, c, accountId, agreedAt)
  const dups = d.hints.filter(h => h.kind === 'duplicate').length
  const why = d.duplicatesExplain
    ? ` Przyczyna: ${dups} ${dups === 1 ? 'operacja zapisana' : 'operacje zapisane'} dwa razy – usuń ${dups === 1 ? 'ją' : 'je'} jednym kliknięciem na karcie rachunku.`
    : d.hints[0]?.kind === 'awaiting'
      ? ` ${d.hints[0].text}`
      : d.hints.length
        ? ` Do sprawdzenia: ${d.hints[0].text}`
        : ''
  const warning = `Saldo rachunku w MiSK (${m(c.misk)}) nie zgadza się z saldem w banku (${m(c.bank)}) o ${m(Math.abs(c.diff))}.${why} Szczegóły na karcie rachunku w „Rachunki firmy”.`
  return { diff: c.diff, warning }
}

/** Dzień wcześniej (YYYY-MM-DD). */
const dayBefore = (d: string) => new Date(Date.parse(d.slice(0, 10)) - 86_400_000).toISOString().slice(0, 10)

/**
 * Saldo otwarcia z banku, gdy go brak: przy pierwszym pełnym pobraniu historii przez połączenie z bankiem.
 * Bank daje historię tylko od pewnego dnia (np. 2 lata), więc suma operacji w MiSK różni się od salda w banku
 * dokładnie o saldo sprzed najstarszej operacji. Zapisujemy je na dzień przed najstarszą operacją:
 * saldo otwarcia = saldo księgowe z banku − suma operacji do dnia salda.
 * Tylko gdy wszystkie operacje rachunku pochodzą z połączenia z bankiem (bez plików) – przy wgranych plikach
 * różnica może oznaczać duble albo braki i ma ją wskazać kontrola salda, a nie przykryć saldo otwarcia.
 * Zwraca zapisane saldo otwarcia albo null (już jest, są pliki, brak kolumn ze skryptu 232).
 */
export async function ensureOpeningBalance(
  supabase: Db,
  companyId: string,
  accountId: string,
  bank: { amount: number; at: string },
  apiFormat = 'enable_banking',
): Promise<Opening | null> {
  const { data: acc, error } = await supabase
    .from('company_bank_accounts')
    .select('*')
    .eq('id', accountId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (error || !acc || !('opening_balance_date' in acc) || acc.opening_balance_date) return null
  const day = dayOf(bank.at)
  let sum = 0
  let first: string | null = null
  const importIds = new Set<string>()
  for (let from = 0; from < 200000; from += 1000) {
    const { data, error: e } = await supabase
      .from('bank_transactions')
      .select('id, booking_date, amount, import_id')
      .eq('company_id', companyId)
      .eq('bank_account_id', accountId)
      .order('id')
      .range(from, from + 999)
    if (e) return null
    for (const t of data ?? []) {
      if (!first || t.booking_date < first) first = t.booking_date
      if (t.booking_date <= day) sum = round2(sum + Number(t.amount))
      if (t.import_id) importIds.add(String(t.import_id))
      else return null
    }
    if ((data ?? []).length < 1000) break
  }
  if (!first) return null
  const ids = [...importIds]
  for (let i = 0; i < ids.length; i += 200) {
    const { data: imps, error: e } = await supabase
      .from('bank_imports')
      .select('id, format')
      .in('id', ids.slice(i, i + 200))
    if (e || (imps ?? []).some((r: { format: string | null }) => r.format !== apiFormat)) return null
  }
  const opening: Opening = { amount: round2(bank.amount - sum), date: dayBefore(first), source: 'bank' }
  const { error: upErr } = await supabase
    .from('company_bank_accounts')
    .update({ opening_balance: opening.amount, opening_balance_date: opening.date, opening_balance_source: 'bank' })
    .eq('id', accountId)
    .eq('company_id', companyId)
    .is('opening_balance_date', null)
  return upErr ? null : opening
}
