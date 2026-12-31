import { HOME_CURRENCY } from '@/lib/country'
import { safeErrorText } from '@/lib/security/safe-error'
import { createHash, randomBytes } from 'crypto'
import { envConcurrency, runPool } from '@/lib/cron/pool'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { seal as encryptToken, unseal as decryptToken } from './seal'
import { accountId, checkAccount, prettyAccount as prettyIban } from '@/lib/bank/accounts'
import { companyAccounts } from '@/lib/bank/own-accounts'
import { accountKey, findExisting } from '@/lib/bank/dedupe'
import { saveStatement } from '@/lib/bank/save'
import { getConfig } from './config'
import {
  eb,
  transactionsByWindows,
  transactionsLongest,
  EbApiError,
  type EbSessionAccount,
  type PsuHeaders,
} from './client'
import { bookedBalance, bookedTransactions, daysLeft, pendingSum, pickBalance, syncFrom } from './map'
import { balanceReport, dayOf, ensureOpeningBalance, loadBalanceCheck } from '@/lib/bank/balance-check'
import { lastAgreed, needsDeepCheck, pickOlder, toSyncChecks, VERIFY_DAYS, type SyncCheck } from './verify'

/**
 * Połączenia rachunków firmy z bankiem (Enable Banking, AIS – tylko odczyt).
 *  start → użytkownik autoryzuje dostęp w banku → callback zakłada sesję i przypina rachunki do firmy →
 *  synchronizacja: salda + zaksięgowane operacje do istniejącego modułu wyciągów (saveStatement, bez duplikatów).
 * Dane bankowe i identyfikator sesji widzi tylko serwer; sesja jest zaszyfrowana w bazie.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

export const FORMAT = 'enable_banking'
/** Zgoda maksymalnie 180 dni (PSD2) albo krócej, jeśli bank pozwala na mniej. */
export const DEFAULT_CONSENT_DAYS = 180
const STATE_TTL_MS = 60 * 60 * 1000
export const EXPIRY_WARN_DAYS = 14

export const RATE_LIMIT_MSG =
  'Bank ogranicza liczbę pobrań w tle (zwykle 4 na dobę). Spróbuj „Odśwież teraz” za kilka godzin.'
export const ASPSP_ERROR_MSG =
  'Bank chwilowo nie odpowiedział na pobranie (błąd po stronie banku, często po wielu pobraniach w krótkim czasie). Pobrane wcześniej operacje są zapisane – spróbuj „Odśwież teraz” za kilkanaście minut.'

/** Komunikat błędu banku dla użytkownika (kod Enable Banking zamieniony na zrozumiały tekst). */
export function syncErrorMessage(e: unknown): string {
  const raw = (e as Error)?.message ?? String(e)
  if (/ASPSP_RATE_LIMIT_EXCEEDED/.test(raw)) return RATE_LIMIT_MSG
  if (/Error interacting with ASPSP|ASPSP_ERROR/i.test(raw)) return ASPSP_ERROR_MSG
  return raw
}
const hashState = (s: string) => createHash('sha256').update(s).digest('hex')

export async function logEvent(
  db: Db,
  e: {
    companyId: string
    connectionId?: string | null
    userId?: string | null
    action: string
    details?: Record<string, unknown>
  },
) {
  await db
    .from('bank_connection_events')
    .insert({
      company_id: e.companyId,
      connection_id: e.connectionId ?? null,
      user_id: e.userId ?? null,
      action: e.action,
      details: e.details ?? null,
    })
    .then(
      () => null,
      () => null,
    )
}

/** Krok 1: link do autoryzacji w banku. reconnectOf – odnowienie zgody istniejącego połączenia. */
export async function startConnection(p: {
  companyId: string
  userId: string
  aspspName: string
  country: string
  psuType: 'business' | 'personal'
  maxConsentSeconds?: number | null
  reconnectOf?: string | null
}): Promise<{ url: string; connectionId: string }> {
  const cfg = getConfig()
  const db = createServiceRoleClient()
  const state = randomBytes(32).toString('hex')
  const maxDays = p.maxConsentSeconds ? Math.floor(p.maxConsentSeconds / 86400) : DEFAULT_CONSENT_DAYS
  const days = Math.max(1, Math.min(DEFAULT_CONSENT_DAYS, maxDays))
  const validUntil = new Date(Date.now() + days * 86_400_000).toISOString()
  const { data: conn, error } = await db
    .from('bank_connections')
    .insert({
      company_id: p.companyId,
      environment: cfg.environment,
      aspsp_name: p.aspspName,
      aspsp_country: p.country,
      psu_type: p.psuType,
      status: 'pending',
      auth_state_hash: hashState(state),
      auth_started_at: new Date().toISOString(),
      reconnect_of: p.reconnectOf ?? null,
      created_by: p.userId,
    })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  try {
    const r = await eb.startAuth({
      aspspName: p.aspspName,
      country: p.country,
      psuType: p.psuType,
      validUntil,
      state,
      redirectUrl: cfg.redirectUrl,
      language: p.country === 'SK' ? 'sk' : p.country === 'PL' ? 'pl' : 'en',
    })
    await logEvent(db, {
      companyId: p.companyId,
      connectionId: conn.id,
      userId: p.userId,
      action: p.reconnectOf ? 'reconnect_started' : 'connect_started',
      details: { aspsp: p.aspspName, country: p.country },
    })
    return { url: r.url, connectionId: conn.id }
  } catch (e) {
    await db
      .from('bank_connections')
      .update({ status: 'error', last_error: (e as Error).message.slice(0, 500), auth_state_hash: null })
      .eq('id', conn.id)
    throw e
  }
}

/** Krok 2 (callback): sesja z kodu, przypięcie rachunków do firmy, pierwsza synchronizacja. */
export async function completeConnection(p: {
  state: string
  code: string
  userId: string
}): Promise<{ connectionId: string; companyId: string; accounts: number }> {
  const db = createServiceRoleClient()
  const { data: conn } = await db
    .from('bank_connections')
    .select('*')
    .eq('auth_state_hash', hashState(p.state))
    .maybeSingle()
  if (!conn || conn.status !== 'pending') throw new Error('Link autoryzacji jest nieważny albo został już użyty.')
  if (String(conn.created_by) !== String(p.userId))
    throw new Error('Autoryzację rozpoczęła inna osoba. Zaloguj się na konto, z którego łączono bank.')
  if (Date.now() - Date.parse(conn.auth_started_at) > STATE_TTL_MS) {
    await db
      .from('bank_connections')
      .update({ status: 'error', last_error: 'Autoryzacja wygasła', auth_state_hash: null })
      .eq('id', conn.id)
    throw new Error('Autoryzacja trwała zbyt długo. Połącz bank jeszcze raz.')
  }
  // Jednorazowe zajęcie state przed utworzeniem sesji: podwójny powrót z banku nie połączy rachunków dwa razy (przegląd 15.12, G-9)
  const { data: claimed } = await db
    .from('bank_connections')
    .update({ auth_state_hash: null, updated_at: new Date().toISOString() })
    .eq('id', conn.id)
    .eq('status', 'pending')
    .eq('auth_state_hash', hashState(p.state))
    .select('id')
  if (!claimed?.length) throw new Error('Link autoryzacji jest nieważny albo został już użyty.')
  let session: Awaited<ReturnType<typeof eb.createSession>>
  try {
    session = await eb.createSession(p.code)
  } catch (e) {
    await db
      .from('bank_connections')
      .update({ status: 'error', last_error: 'Bank nie potwierdził połączenia' })
      .eq('id', conn.id)
    throw e
  }
  await db
    .from('bank_connections')
    .update({
      status: 'active',
      auth_state_hash: null,
      session_id_enc: encryptToken(session.session_id),
      valid_until: session.access?.valid_until ?? null,
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conn.id)
  const linked = await linkAccounts(db, conn.company_id, conn.id, conn.aspsp_name, session.accounts ?? [])
  await logEvent(db, {
    companyId: conn.company_id,
    connectionId: conn.id,
    userId: p.userId,
    action: 'connected',
    details: { aspsp: conn.aspsp_name, accounts: linked },
  })

  // Odnowienie zgody: stare połączenie zamykamy (rachunki i operacje zostają)
  if (conn.reconnect_of) {
    const { data: old } = await db
      .from('bank_connections')
      .select('id, session_id_enc')
      .eq('id', conn.reconnect_of)
      .eq('company_id', conn.company_id)
      .maybeSingle()
    if (old) {
      if (old.session_id_enc) await eb.deleteSession(decryptToken(old.session_id_enc)).catch(() => null)
      await db
        .from('bank_connections')
        .update({ status: 'revoked', session_id_enc: null, updated_at: new Date().toISOString() })
        .eq('id', old.id)
      await db.from('bank_connection_accounts').update({ sync_enabled: false }).eq('connection_id', old.id)
    }
  }
  // Rachunek firmy z banku potwierdza, że firma (NIP) należy do tej osoby (lib/company-verify)
  await import('@/lib/company-verify/server').then(m => m.verifyCompanyNow(String(conn.company_id))).catch(() => null)
  return { connectionId: conn.id, companyId: String(conn.company_id), accounts: linked }
}

async function linkAccounts(
  db: Db,
  companyId: string,
  connectionId: string,
  bankName: string,
  accounts: EbSessionAccount[],
): Promise<number> {
  let n = 0
  const existing = await companyAccounts(db, companyId)
  for (const a of accounts) {
    const raw = a.account_id?.iban ?? a.account_id?.other?.identification ?? null
    const num = accountId(raw)
    let bankAccountId: string | null = null
    if (num) {
      const hit = existing.find(x => accountId(x.account_number) === num)
      if (hit) {
        bankAccountId = hit.id
        if (hit.status === 'rejected')
          await db.from('company_bank_accounts').update({ status: 'active' }).eq('id', hit.id)
      } else {
        const check = checkAccount(num)
        const isFirst = !existing.some(x => x.status === 'active' && x.kind === 'main')
        const { data } = await db
          .from('company_bank_accounts')
          .insert({
            company_id: companyId,
            account_number: num,
            name: a.name ?? a.product ?? null,
            bank_name: check.bank ?? bankName,
            currency: (a.currency || HOME_CURRENCY).toUpperCase(),
            is_default: isFirst,
            kind: isFirst ? 'main' : 'additional',
            source: 'open_banking',
          })
          .select('*')
          .single()
        if (data) {
          bankAccountId = data.id
          existing.push(data)
        }
      }
    }
    await db.from('bank_connection_accounts').upsert(
      {
        connection_id: connectionId,
        company_id: companyId,
        bank_account_id: bankAccountId,
        eb_account_uid: a.uid,
        iban: raw,
        name: a.name ?? a.product ?? null,
        currency: a.currency ?? null,
        sync_enabled: true,
      },
      { onConflict: 'connection_id,eb_account_uid' },
    )
    n++
  }
  return n
}

export interface SyncResult {
  accounts: number
  new: number
  duplicates: number
  matched: number
  warnings: string[]
  /** różnica salda (bank − MiSK) po synchronizacji, wg id rachunku firmy; 0 = zgodne */
  balance: Record<string, number>
  /** rachunki, których operacje sprawdzono VERIFY_DAYS dni wstecz */
  verified: string[]
  /** weryfikacja: od kiedy sprawdzono i jakie operacje dopisano */
  checked_from: string | null
  found: { date: string; amount: number; currency: string; name: string | null }[]
}

/** Wyniki kontroli salda z ostatnich synchronizacji firmy (do rozpoznania, od kiedy saldo się nie zgadza). */
export async function recentSyncChecks(db: Db, companyId: string): Promise<SyncCheck[]> {
  const { data } = await db
    .from('bank_connection_events')
    .select('created_at, details')
    .eq('company_id', companyId)
    .in('action', ['sync_manual', 'sync_auto', 'sync_connect', 'sync_verify'])
    .gte('created_at', new Date(Date.now() - 10 * 86_400_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(300)
  return toSyncChecks(data ?? [])
}

/**
 * Operacje rachunku z banku. Pierwsze pobranie po zgodzie (brak last_tx_date): cała historia, jaką daje bank
 * (strategy=longest – wcześniej tylko 730 dni, przez co saldo sprzed tego okresu nie zgadzało się z bankiem).
 * Gdy bank nie obsługuje longest – jak dawniej oknami od 730 dni wstecz. Kolejne: od ostatniej operacji z zakładką,
 * a przy weryfikacji (`deep`) VERIFY_DAYS dni wstecz – w tle jednym zapytaniem, żeby nie zużyć dobowego limitu banku.
 */
async function fetchTransactions(
  uid: string,
  lastTxDate: string | null,
  psu: PsuHeaders | undefined,
  deadline: number,
  deep = false,
) {
  if (deep && lastTxDate) {
    const from = [syncFrom(lastTxDate), syncFrom(null, new Date(), { firstDays: VERIFY_DAYS })].sort()[0]
    try {
      const r = await transactionsByWindows(uid, from, psu, {
        deadline,
        ...(psu ? {} : { windowDays: VERIFY_DAYS + 1 }),
      })
      return { ...r, longest: false, from }
    } catch (e) {
      // Zgoda wygasła albo limit pobrań – zwykłe pobranie też się nie uda
      if (e instanceof EbApiError && [401, 403, 429].includes(e.status)) throw e
      console.error('[enable-banking] weryfikacja wstecz niedostępna, pobieram jak zwykle', (e as Error).message)
    }
  }
  if (!lastTxDate) {
    try {
      const r = await transactionsLongest(uid, psu, { deadline })
      return { ...r, syncedTo: null as string | null, longest: true, from: null as string | null }
    } catch (e) {
      console.error(
        '[enable-banking] longest niedostępne, pobieram oknami',
        e instanceof EbApiError ? `${e.status} ${e.code ?? ''}` : (e as Error).message,
      )
    }
  }
  const from = syncFrom(lastTxDate)
  const r = await transactionsByWindows(uid, from, psu, { deadline })
  return { ...r, longest: false, from }
}

/** Synchronizacja jednego połączenia: salda i nowe zaksięgowane operacje każdego rachunku. */
export async function syncConnection(
  connectionId: string,
  userId: string | null,
  /** 'verify' – „Zweryfikuj z bankiem”: operacje VERIFY_DAYS dni wstecz, nie tylko z ostatnich dni */
  trigger: 'manual' | 'auto' | 'connect' | 'verify',
  psu?: PsuHeaders,
  /** Ile ms wolno pobierać (funkcja ma 300 s; reszta historii dojdzie przy następnej synchronizacji) */
  budgetMs = 200_000,
  /** Tylko ten rachunek (company_bank_accounts.id) – „Odśwież teraz” na ekranie jednego rachunku */
  onlyBankAccountId?: string | null,
  /** Ostrzeżenia rachunków, których ta osoba nie widzi, zostają w dzienniku, ale nie wracają na ekran (audyt P7-01) */
  sees: (bankAccountId: string | null) => boolean = () => true,
): Promise<SyncResult> {
  const deadline = Date.now() + budgetMs
  const db = createServiceRoleClient()
  const { data: conn } = await db.from('bank_connections').select('*').eq('id', connectionId).maybeSingle()
  if (!conn) throw new Error('Nie znaleziono połączenia z bankiem')
  const result: SyncResult = {
    accounts: 0,
    new: 0,
    duplicates: 0,
    matched: 0,
    warnings: [],
    balance: {},
    verified: [],
    checked_from: null,
    found: [],
  }
  if (conn.status !== 'active' || !conn.session_id_enc)
    throw new Error('Połączenie nie jest aktywne. Odnów zgodę w banku.')
  const left = daysLeft(conn.valid_until)
  if (left !== null && left < 0) {
    await db
      .from('bank_connections')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('id', conn.id)
    throw new Error('Zgoda bankowa wygasła. Kliknij „Odnów zgodę”.')
  }
  let accQuery = db.from('bank_connection_accounts').select('*').eq('connection_id', conn.id).eq('sync_enabled', true)
  if (onlyBankAccountId) accQuery = accQuery.eq('bank_account_id', onlyBankAccountId)
  const { data: accs } = await accQuery
  const bankNumbers = new Map<string, string>()
  for (const a of await companyAccounts(db, conn.company_id)) bankNumbers.set(a.id, a.account_number)

  const checks = await recentSyncChecks(db, String(conn.company_id)).catch(() => [] as SyncCheck[])

  const hidden = new Set<string>()
  for (const a of accs ?? []) {
    result.accounts++
    const before = result.warnings.length
    // Saldo nie zgadza się od co najmniej doby: raz na tydzień sprawdzamy sami operacje VERIFY_DAYS dni wstecz
    const deep =
      !!a.last_tx_date &&
      (trigger === 'verify' || (!!a.bank_account_id && needsDeepCheck(checks, String(a.bank_account_id))))
    try {
      const balances = await eb.balances(a.eb_account_uid, psu)
      const b = pickBalance(balances)
      const { transactions, complete, syncedTo, longest, from } = await fetchTransactions(
        a.eb_account_uid,
        a.last_tx_date,
        psu,
        deadline,
        deep,
      )
      if (deep) {
        result.checked_from = from
        if (complete && a.bank_account_id) result.verified.push(String(a.bank_account_id))
      }
      if (!complete)
        result.warnings.push(
          `${a.name || prettyIban(a.iban) || 'Rachunek'}: pobrano historię do ${syncedTo ?? 'początku'}, dalsza część dojdzie przy następnym „Odśwież teraz” albo w tle.`,
        )
      const txs = bookedTransactions(transactions)
      let lastTx = a.last_tx_date as string | null
      // Operacje, które się nie zapisały, muszą być pobrane jeszcze raz: data postępu wtedy stoi (audyt PERF-09)
      let saveFailed = false
      if (txs.length) {
        const acc = accountKey(a.iban, a.bank_account_id ? bankNumbers.get(a.bank_account_id) : null)
        const found = await findExisting(db, conn.company_id, acc, txs, {
          near: 'all',
          sameDayByCount: true,
          misread: false,
        })
        result.duplicates += found.dup.size
        const exclude = new Set(found.dup)
        // Weryfikacja: operacje starsze niż zwykła zakładka zapisujemy tylko, gdy wyjaśniają różnicę salda
        // (inaczej mogą to być operacje z pliku z innym opisem – powstałyby duble)
        if (deep) {
          const usual = syncFrom(a.last_tx_date)
          const older = txs.map((_, i) => i).filter(i => txs[i].booking_date < usual && !exclude.has(i))
          if (older.length) {
            for (const i of older) exclude.add(i)
            const now = b
              ? await loadBalanceCheck(db, String(conn.company_id), String(a.bank_account_id), {
                  bank_account_id: a.bank_account_id,
                  balance_amount: b.balance_amount.amount,
                  balance_currency: b.balance_amount.currency,
                  balance_at: b.last_change_date_time ?? new Date().toISOString(),
                  booked_amount: complete ? bookedBalance(balances, pendingSum(transactions)) : null,
                })
              : null
            if (now) {
              const day = dayOf(now.check.at)
              const fresh = txs.reduce((s, t, i) => (exclude.has(i) || t.booking_date > day ? s : s + t.amount), 0)
              const opening = now.check.opening?.date ?? ''
              const cands = older.filter(i => txs[i].booking_date > opening)
              const pick = pickOlder(
                now.check.diff - fresh,
                cands.map(i => txs[i].amount),
              )
              for (const k of pick) exclude.delete(cands[k])
            }
          }
        }
        if (exclude.size < txs.length) {
          const r = await saveStatement({
            companyId: String(conn.company_id),
            userId: userId ?? String(conn.created_by ?? ''),
            fileName: `Bank ${conn.aspsp_name} (połączenie, ${new Date().toISOString().slice(0, 10)})`,
            format: FORMAT,
            account: a.iban,
            bankAccountId: a.bank_account_id,
            transactions: txs,
            exclude,
            keys: found.keys,
            auto: true,
          })
          if (r.error !== undefined) {
            saveFailed = true
            result.warnings.push(r.error)
            result.verified = result.verified.filter(id => id !== String(a.bank_account_id))
          } else {
            result.new += Number(r.result.new ?? 0)
            if (trigger === 'verify' && Number(r.result.new ?? 0) > 0)
              txs.forEach((t, i) => {
                if (!exclude.has(i))
                  result.found.push({
                    date: t.booking_date,
                    amount: t.amount,
                    currency: t.currency,
                    name: t.counterparty_name ?? t.title,
                  })
              })
            result.matched += Number(r.result.matched ?? 0) + Number(r.result.matched_purchases ?? 0)
            for (const w of (r.result.warnings as string[] | undefined) ?? []) result.warnings.push(w)
          }
        }
        if (complete && !saveFailed) lastTx = txs[txs.length - 1].booking_date
      }
      // Postęp dociągania długiej historii: kolejna synchronizacja zaczyna od końca pobranego okna
      if (!saveFailed && !complete && syncedTo && (!lastTx || syncedTo > lastTx)) lastTx = syncedTo
      // Pełna historia (longest) nie zmieściła się w czasie: dalej oknami od najstarszej pobranej operacji
      if (!saveFailed && !complete && longest && txs.length && !lastTx) lastTx = txs[0].booking_date
      const base = {
        ...(b
          ? {
              balance_amount: Number(b.balance_amount.amount),
              balance_currency: b.balance_amount.currency,
              balance_type: b.balance_type,
              balance_at: b.last_change_date_time ?? new Date().toISOString(),
            }
          : {}),
        last_sync_at: new Date().toISOString(),
        last_tx_date: lastTx,
      }
      // Saldo księgowe i blokady kart (kolumny ze skryptu 218) – bez nich zapisujemy jak dawniej
      // (blokady znamy tylko po pobraniu operacji do dziś)
      const pending = pendingSum(transactions)
      const booked = b
        ? complete
          ? { booked_amount: bookedBalance(balances, pending), pending_amount: pending }
          : { booked_amount: null, pending_amount: null }
        : {}
      const { error: upErr } = await db
        .from('bank_connection_accounts')
        .update({ ...base, ...booked })
        .eq('id', a.id)
      if (upErr) await db.from('bank_connection_accounts').update(base).eq('id', a.id)
      // Saldo otwarcia z banku: przy pierwszym pełnym pobraniu (rachunek tylko z operacjami z banku) zapamiętujemy saldo
      // sprzed najstarszej operacji, jaką dał bank – inaczej kontrola salda zawsze pokazywałaby różnicę o saldo sprzed historii
      const bookedNow = b && complete && !saveFailed ? bookedBalance(balances, pending) : null
      if (b && a.bank_account_id && bookedNow != null)
        await ensureOpeningBalance(db, String(conn.company_id), String(a.bank_account_id), {
          amount: bookedNow,
          at: b.last_change_date_time ?? new Date().toISOString(),
        }).catch(e => console.error('[enable-banking] saldo otwarcia', (e as Error).message))
      // Kontrola salda po synchronizacji: różnica z bankiem od razu z przyczyną (duplikaty, brak historii, luki)
      if (b && a.bank_account_id) {
        const accId = String(a.bank_account_id)
        const w = await balanceReport(db, String(conn.company_id), accId, lastAgreed(checks, accId)).catch(() => null)
        if (w) result.balance[accId] = w.diff
        if (w?.warning) result.warnings.push(`${a.name || prettyIban(a.iban) || 'Rachunek'}: ${w.warning}`)
      }
    } catch (e) {
      const msg = syncErrorMessage(e)
      console.error(
        '[enable-banking] sync',
        conn.id,
        a.id,
        e instanceof EbApiError ? `${e.status} ${e.code ?? ''} ${e.message}` : (e as Error).message,
      )
      result.warnings.push(`${a.name || prettyIban(a.iban) || 'Rachunek'}: ${msg}`)
      // 401/403 z banku = zgoda cofnięta albo wygasła
      if (e instanceof EbApiError && (e.status === 401 || e.status === 403)) {
        await db
          .from('bank_connections')
          .update({ status: 'expired', last_error: msg.slice(0, 500) })
          .eq('id', conn.id)
        break
      }
    } finally {
      if (!sees(a.bank_account_id ?? null)) for (const w of result.warnings.slice(before)) hidden.add(w)
    }
  }
  await db
    .from('bank_connections')
    .update({
      last_sync_at: new Date().toISOString(),
      last_sync_status: result.warnings.length ? 'partial' : 'ok',
      last_error: result.warnings[0]?.slice(0, 500) ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conn.id)
  await logEvent(db, {
    companyId: conn.company_id,
    connectionId: conn.id,
    userId,
    action: `sync_${trigger}`,
    details: {
      new: result.new,
      duplicates: result.duplicates,
      matched: result.matched,
      warnings: result.warnings.slice(0, 5),
      balance: result.balance,
      ...(result.verified.length ? { verified: result.verified } : {}),
      ...(onlyBankAccountId ? { bank_account_id: onlyBankAccountId } : {}),
    },
  })
  return hidden.size ? { ...result, warnings: result.warnings.filter(w => !hidden.has(w)) } : result
}

/** Odłączenie: zamknięcie sesji w Enable Banking (cofnięcie zgody) i wyłączenie synchronizacji. Operacje zostają. */
export async function disconnect(connectionId: string, companyId: string, userId: string) {
  const db = createServiceRoleClient()
  const { data: conn } = await db
    .from('bank_connections')
    .select('id, session_id_enc')
    .eq('id', connectionId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!conn) throw new Error('Nie znaleziono połączenia')
  let remote = 'skipped'
  if (conn.session_id_enc) {
    remote = await eb.deleteSession(decryptToken(conn.session_id_enc)).then(
      () => 'deleted',
      e => `error: ${(e as Error).message.slice(0, 200)}`,
    )
  }
  await db
    .from('bank_connections')
    .update({ status: 'revoked', session_id_enc: null, auth_state_hash: null, updated_at: new Date().toISOString() })
    .eq('id', conn.id)
  await db.from('bank_connection_accounts').update({ sync_enabled: false }).eq('connection_id', conn.id)
  await logEvent(db, { companyId, connectionId: conn.id, userId, action: 'disconnected', details: { remote } })
}

/** Lista połączeń firmy do ekranu „Rachunki firmy” (bez identyfikatorów sesji). */
export async function listConnections(companyId: string) {
  const db = createServiceRoleClient()
  const { data: conns, error } = await db
    .from('bank_connections')
    .select(
      'id, aspsp_name, aspsp_country, psu_type, environment, status, valid_until, last_sync_at, last_sync_status, last_error, created_at',
    )
    .eq('company_id', companyId)
    .in('status', ['active', 'expired', 'error'])
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  const ids = (conns ?? []).map((c: { id: string }) => c.id)
  const { data: accs } = ids.length
    ? await db
        .from('bank_connection_accounts')
        .select(
          'id, connection_id, bank_account_id, iban, name, currency, balance_amount, balance_currency, balance_type, balance_at, last_sync_at, last_tx_date, sync_enabled',
        )
        .in('connection_id', ids)
    : { data: [] }
  return (conns ?? []).map((c: Record<string, unknown>) => {
    const left = daysLeft(c.valid_until as string | null)
    return {
      ...c,
      days_left: left,
      expiring: left !== null && left <= EXPIRY_WARN_DAYS,
      accounts: (accs ?? []).filter((a: { connection_id: string }) => a.connection_id === c.id),
    }
  })
}

/** Cron: synchronizacja aktywnych połączeń (najdawniej synchronizowane pierwsze) i oznaczenie wygasłych zgód. */
/** Porządki przed pobieraniem: wygasłe zgody, porzucone autoryzacje, powiadomienia o końcu zgody. */
export async function prepareBankSync(): Promise<{ expiry_notices: number }> {
  const db = createServiceRoleClient()
  await db
    .from('bank_connections')
    .update({ status: 'expired' })
    .eq('status', 'active')
    .lt('valid_until', new Date().toISOString())
  // Porzucone autoryzacje (użytkownik nie wrócił z banku)
  await db
    .from('bank_connections')
    .delete()
    .eq('status', 'pending')
    .lt('auth_started_at', new Date(Date.now() - 24 * 3600_000).toISOString())
  return { expiry_notices: await notifyExpiring(db).catch(() => 0) }
}

/** Wszystkie aktywne połączenia firm do kolejki zadań, najdawniej pobierane pierwsze (firmy usunięte pomijamy). */
export async function dueBankConnections(): Promise<{ id: string; company_id: string }[]> {
  const db = createServiceRoleClient()
  return fetchAll<{ id: string; company_id: string }>((from, to) =>
    db
      .from('bank_connections')
      .select('id, company_id, companies!inner(deleted_at)')
      .eq('status', 'active')
      .is('companies.deleted_at', null)
      .order('last_sync_at', { ascending: true, nullsFirst: true })
      .order('id')
      .range(from, to),
  )
}

/** Droga bez kolejki zadań (baza przed migracją 538). */
export async function syncAllConnections(deadline: number) {
  const db = createServiceRoleClient()
  const { expiry_notices } = await prepareBankSync()
  // firmy usunięte (miękko) nie pobierają wyciągów w tle
  const { data, error } = await db
    .from('bank_connections')
    .select('id, companies!inner(deleted_at)')
    .eq('status', 'active')
    .is('companies.deleted_at', null)
    .order('last_sync_at', { ascending: true, nullsFirst: true })
    .limit(200)
  const out = {
    checked: 0,
    synced: 0,
    failed: 0,
    expiry_notices,
    ...(error ? { error: safeErrorText(error.message) } : {}),
  }
  // Kilka połączeń naraz (różne banki/firmy); nowe startują, dopóki starcza czasu
  await runPool(
    data ?? [],
    envConcurrency('BANK_SYNC_CONCURRENCY', 3),
    async c => {
      out.checked++
      try {
        await syncConnection(c.id, null, 'auto', undefined, Math.max(10_000, deadline - Date.now() - 15_000))
        out.synced++
      } catch {
        out.failed++
      }
    },
    () => Date.now() + 10_000 < deadline,
  )
  return out
}

const NOTICE_DAYS = [14, 7, 3, 1]

/** Powiadomienie (dzwonek) o wygasającej zgodzie: 14, 7, 3 i 1 dzień przed końcem, każde raz. */
async function notifyExpiring(db: Db): Promise<number> {
  const soon = new Date(Date.now() + (EXPIRY_WARN_DAYS + 1) * 86_400_000).toISOString()
  const { data } = await db
    .from('bank_connections')
    .select('id, company_id, aspsp_name, valid_until')
    .eq('status', 'active')
    .lt('valid_until', soon)
  let n = 0
  for (const c of data ?? []) {
    const left = daysLeft(c.valid_until)
    if (left === null || left < 0) continue
    const step = NOTICE_DAYS.find(d => left <= d && left > (NOTICE_DAYS[NOTICE_DAYS.indexOf(d) + 1] ?? -1))
    if (step === undefined) continue
    const { data: seen } = await db
      .from('bank_connection_events')
      .select('id')
      .eq('connection_id', c.id)
      .eq('action', `expiry_notice_${step}`)
      .limit(1)
    if (seen?.length) continue
    const row = {
      company_id: c.company_id,
      title: `Zgoda bankowa ${c.aspsp_name} wygasa za ${left} ${left === 1 ? 'dzień' : 'dni'}`,
      body: 'Po wygaśnięciu zgody operacje z banku przestaną się pobierać. Odnów zgodę: Rachunki firmy → „Odnów zgodę”.',
      type: 'system',
      status: 'unread',
      metadata: { kind: 'bank_consent_expiring', connection_id: c.id, link: '/integrations/bank' },
    }
    await db.from('client_notifications').insert(row)
    await logEvent(db, {
      companyId: c.company_id,
      connectionId: c.id,
      action: `expiry_notice_${step}`,
      details: { days_left: left },
    })
    n++
  }
  return n
}
