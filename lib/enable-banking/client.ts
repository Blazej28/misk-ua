import { assertNoRecoveryWrite } from '@/lib/kopie/tryb-odtworzenia'
import { EB_API_BASE, getConfig } from './config'
import { DEMO_KSEF_BANK_MESSAGE } from '@/lib/demo/kinds'
import { isDemoRequest } from '@/lib/demo/guard'
import { signEbJwt } from './jwt'

/**
 * Klient Enable Banking API (tylko serwer). AIS: lista banków, autoryzacja w banku, sesja, salda, transakcje.
 * PIS (płatności) celowo nie jest tu jeszcze zaimplementowane – patrz lib/enable-banking/README.md.
 */

export interface EbAmount {
  currency: string
  amount: string
}
export interface EbAccountRef {
  iban?: string | null
  other?: { identification?: string | null } | null
}
export interface EbAspsp {
  name: string
  country: string
  logo?: string | null
  psu_types?: string[]
  maximum_consent_validity?: number | null
  beta?: boolean
  bic?: string | null
}
export interface EbSessionAccount {
  uid: string
  account_id?: EbAccountRef | null
  name?: string | null
  details?: string | null
  product?: string | null
  currency?: string | null
  cash_account_type?: string | null
  identification_hash?: string | null
}
export interface EbSession {
  session_id: string
  accounts: EbSessionAccount[]
  aspsp: { name: string; country: string }
  psu_type: string
  access: { valid_until: string }
}
export interface EbBalance {
  name?: string | null
  balance_amount: EbAmount
  balance_type: string
  reference_date?: string | null
  last_change_date_time?: string | null
}
export interface EbTransaction {
  entry_reference?: string | null
  transaction_id?: string | null
  transaction_amount: EbAmount
  credit_debit_indicator: 'CRDT' | 'DBIT'
  status?: string | null
  booking_date?: string | null
  value_date?: string | null
  transaction_date?: string | null
  remittance_information?: string[] | null
  creditor?: { name?: string | null } | null
  creditor_account?: EbAccountRef | null
  debtor?: { name?: string | null } | null
  debtor_account?: EbAccountRef | null
  reference_number?: string | null
  note?: string | null
}

export class EbApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string | null,
  ) {
    super(message)
  }
}

/** Nagłówki PSU (IP i przeglądarka użytkownika): pobranie z nimi to pobranie „online”, nie wlicza się do limitu 4 pobrań/dobę w tle. */
export type PsuHeaders = { ip?: string | null; userAgent?: string | null }

async function call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, psu?: PsuHeaders): Promise<T> {
  assertNoRecoveryWrite(method)
  // Demo: żadnego połączenia z prawdziwym bankiem z sesji demo (dane banku w demo są fikcyjne)
  if (await isDemoRequest()) throw new Error(DEMO_KSEF_BANK_MESSAGE)
  const cfg = getConfig()
  const jwt = signEbJwt(cfg.appId, cfg.privateKey)
  const res = await fetch(`${EB_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(psu?.ip ? { 'psu-ip-address': psu.ip } : {}),
      ...(psu?.userAgent ? { 'psu-user-agent': psu.userAgent.slice(0, 250) } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(25_000),
  })
  const text = await res.text()
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    /* odpowiedź nie-JSON */
  }
  if (!res.ok) {
    const j = (json ?? {}) as { message?: string; error?: string; code?: string | number; detail?: unknown }
    const msg =
      j.message || j.error || (typeof j.detail === 'string' ? j.detail : '') || text.slice(0, 200) || res.statusText
    throw new EbApiError(`Enable Banking ${res.status}: ${msg}`, res.status, j.code != null ? String(j.code) : null)
  }
  return json as T
}

export const eb = {
  application: () => call<Record<string, unknown>>('GET', '/application'),
  aspsps: (country: string, psuType: 'business' | 'personal' = 'business') =>
    call<{ aspsps: EbAspsp[] }>(
      'GET',
      `/aspsps?country=${encodeURIComponent(country)}&psu_type=${psuType}&service=AIS`,
    ).then(r => r.aspsps ?? []),
  /** Banki z usługą płatności (PIS) i ich możliwości (typy płatności, limity) – tylko odczyt, do diagnostyki. */
  aspspsPis: (country: string) =>
    call<{ aspsps: (EbAspsp & Record<string, unknown>)[] }>(
      'GET',
      `/aspsps?country=${encodeURIComponent(country)}&service=PIS`,
    ).then(r => r.aspsps ?? []),
  startAuth: (p: {
    aspspName: string
    country: string
    psuType: 'business' | 'personal'
    validUntil: string
    state: string
    redirectUrl: string
    language?: string
  }) =>
    call<{ url: string; authorization_id: string }>('POST', '/auth', {
      access: { valid_until: p.validUntil },
      aspsp: { name: p.aspspName, country: p.country },
      state: p.state,
      redirect_url: p.redirectUrl,
      psu_type: p.psuType,
      ...(p.language ? { language: p.language } : {}),
    }),
  createSession: (code: string) => call<EbSession>('POST', '/sessions', { code }),
  getSession: (id: string) =>
    call<{ status: string; accounts: string[]; access: { valid_until: string } }>(
      'GET',
      `/sessions/${encodeURIComponent(id)}`,
    ),
  deleteSession: (id: string) => call<unknown>('DELETE', `/sessions/${encodeURIComponent(id)}`),
  balances: (uid: string, psu?: PsuHeaders) =>
    call<{ balances: EbBalance[] }>('GET', `/accounts/${encodeURIComponent(uid)}/balances`, undefined, psu).then(
      r => r.balances ?? [],
    ),
  transactionsPage: (
    uid: string,
    q: { dateFrom?: string; dateTo?: string; continuationKey?: string | null; strategy?: 'default' | 'longest' },
    psu?: PsuHeaders,
  ) => {
    const s = new URLSearchParams()
    if (q.dateFrom) s.set('date_from', q.dateFrom)
    if (q.strategy && q.strategy !== 'default') s.set('strategy', q.strategy)
    if (q.dateTo) s.set('date_to', q.dateTo)
    if (q.continuationKey) s.set('continuation_key', q.continuationKey)
    return call<{ transactions: EbTransaction[]; continuation_key?: string | null }>(
      'GET',
      `/accounts/${encodeURIComponent(uid)}/transactions?${s}`,
      undefined,
      psu,
    )
  },
}

/**
 * Transakcje oknami dat od najstarszej (domyślnie po 31 dni), aż do dziś albo do końca czasu (deadline, ms).
 * syncedTo = koniec ostatniego w całości pobranego okna – od tej daty kolejna synchronizacja idzie dalej,
 * zamiast w kółko zaczynać od początku historii (błąd z 7.12: długa historia nigdy się nie dociągała).
 */
export async function transactionsByWindows(
  uid: string,
  dateFrom: string,
  psu?: PsuHeaders,
  opts: { windowDays?: number; deadline?: number; today?: string; maxPagesPerWindow?: number } = {},
): Promise<{ transactions: EbTransaction[]; complete: boolean; syncedTo: string | null }> {
  const today = opts.today ?? new Date().toISOString().slice(0, 10)
  const step = (opts.windowDays ?? 31) * 86_400_000
  const out: EbTransaction[] = []
  let syncedTo: string | null = null
  let from = dateFrom
  while (from <= today) {
    if (opts.deadline && Date.now() > opts.deadline) return { transactions: out, complete: false, syncedTo }
    const toMs = Math.min(Date.parse(from) + step - 86_400_000, Date.parse(today))
    const to = new Date(toMs).toISOString().slice(0, 10)
    const part: EbTransaction[] = []
    let key: string | null | undefined = null
    let done = false
    for (let i = 0; i < (opts.maxPagesPerWindow ?? 50); i++) {
      const page = await eb.transactionsPage(uid, { dateFrom: from, dateTo: to, continuationKey: key }, psu)
      part.push(...(page.transactions ?? []))
      key = page.continuation_key
      if (!key) {
        done = true
        break
      }
      if (opts.deadline && Date.now() > opts.deadline) break
    }
    out.push(...part)
    if (!done) return { transactions: out, complete: false, syncedTo }
    syncedTo = to
    from = new Date(toMs + 86_400_000).toISOString().slice(0, 10)
  }
  return { transactions: out, complete: true, syncedTo }
}

/**
 * Cała historia, jaką bank udostępnia (strategy=longest): Enable Banking sam szuka najstarszej dostępnej operacji
 * i zwraca wszystko od niej do dziś (date_to jest pomijane). Pełną historię banki dają zwykle tylko przez ok. godzinę
 * po zalogowaniu (potem często 90 dni), dlatego wołamy to przy pierwszej synchronizacji zaraz po zgodzie.
 * Pusta strona może mieć continuation_key – czytamy do końca kluczy albo do deadline.
 */
export async function transactionsLongest(
  uid: string,
  psu?: PsuHeaders,
  opts: { deadline?: number; maxPages?: number } = {},
): Promise<{ transactions: EbTransaction[]; complete: boolean }> {
  const out: EbTransaction[] = []
  let key: string | null | undefined = null
  for (let i = 0; i < (opts.maxPages ?? 400); i++) {
    const page = await eb.transactionsPage(uid, { strategy: 'longest', continuationKey: key }, psu)
    out.push(...(page.transactions ?? []))
    key = page.continuation_key
    if (!key) return { transactions: out, complete: true }
    if (opts.deadline && Date.now() > opts.deadline) break
  }
  return { transactions: out, complete: false }
}

/** Wszystkie strony transakcji (z limitem stron, żeby nie przekroczyć czasu funkcji). */
export async function allTransactions(
  uid: string,
  dateFrom: string,
  psu?: PsuHeaders,
  maxPages = 30,
): Promise<{ transactions: EbTransaction[]; complete: boolean }> {
  const out: EbTransaction[] = []
  let key: string | null | undefined = null
  for (let i = 0; i < maxPages; i++) {
    const page = await eb.transactionsPage(uid, { dateFrom, continuationKey: key }, psu)
    out.push(...(page.transactions ?? []))
    key = page.continuation_key
    if (!key) return { transactions: out, complete: true }
  }
  return { transactions: out, complete: false }
}
