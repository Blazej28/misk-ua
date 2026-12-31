import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Dzienne limity zużycia AI: OCR, analiza dokumentów i inne funkcje AI liczą tokeny w ai_token_usage.
 * Limit liczony z ostatnich 24 h (tokeny wejście + wyjście).
 *
 * 1. Limit na firmę – AI_COMPANY_DAILY_TOKENS (funkcja SQL ai_company_tokens_since, migracja 391);
 *    '0' = bez limitu. Pętla wgrywania lub „Odczytaj ponownie” w jednej firmie nie zużyje dowolnie dużo.
 * 2. Limit globalny MiSK – AI_GLOBAL_DAILY_USD: koszt w USD z 24 h (funkcja SQL ai_global_cost_usd_since,
 *    migracja 440); '0' = bez limitu. Koszt, nie tokeny: wektory Kompendium to dziesiątki milionów tokenów
 *    dziennie za ok. 1 USD, więc limit w tokenach blokowałby czat (pomiar na produkcji 17.12.2026). Suma wszystkich firm i kosztu platformy (companyId null: Kompendium, Pisma do urzędów,
 *    tłumaczenia) – bezpiecznik kosztów przy wielu kontach (rejestracja publiczna) – audyt C-04 / AIP-002.
 *
 * 3. Limit konta – AI_ACCOUNT_DAILY_USD: koszt w USD z 24 h we wszystkich firmach Właściciela (funkcja SQL
 *    ai_account_cost_usd_since, migracja 461); '0' = bez limitu. Jedno konto z wieloma firmami nie wyczerpie limitu
 *    globalnego (audyt 20.12.2026 S4-N03).
 *
 * 4. Limit osoby bez firmy – AI_USER_DAILY_USD: koszt w USD z 24 h użyć bez firmy (konto prywatne, Pisma do urzędów,
 *    Kompendium), z rezerwacją na czas wywołania (reserveUserAi, funkcja SQL reserve_ai_user_budget, migracja 484);
 *    '0' = bez limitu. Równoległe wywołania liczy baza, więc nie ominą limitu (audyt 22.12.2026 S04).
 *
 * Każde wywołanie modelu przechodzi przez assertAiBudget (generateTextTracked albo bezpośrednio przed generateText /
 * embed) – pilnuje tego test tests/bezp-ai-straznik-wywolan.test.ts (S4-N02).
 *
 * Błąd odczytu nie wyłącza AI od razu (chwilowa awaria bazy), ale przepuszcza najwyżej UNREADABLE_ALLOWANCE wywołań
 * w UNREADABLE_WINDOW_MS w jednym procesie; potem AI czeka, aż limit da się odczytać (audyt 20.12.2026 AR2-N03).
 * Brak funkcji SQL (przed migracją) tylko pomija dany limit. Błędy trafiają do logu. Pytania do MiSKi mają osobne limity (lib/si-msk/scope.ts).
 * Limitu równoległych wywołań w firmie nie ma: funkcje serwerowe Vercel nie dzielą pamięci, więc licznik w procesie
 * niczego by nie ograniczał – twardym bezpiecznikiem jest budżet zespołu w AI Gateway, a przy kluczu ANTHROPIC_API_KEY
 * (wywołania wprost, z pominięciem bramki) limit wydatków w konsoli Anthropic.
 */
export const DEFAULT_AI_COMPANY_DAILY_TOKENS = 5_000_000
export const DEFAULT_AI_GLOBAL_DAILY_USD = 50
/** Konto (Właściciel i wszystkie jego firmy) – najwyżej tyle USD dziennie, żeby jedno konto nie wyłączyło AI wszystkim. */
export const DEFAULT_AI_ACCOUNT_DAILY_USD = 10
/** Osoba bez firmy (konto prywatne) – najwyżej tyle USD dziennie. */
export const DEFAULT_AI_USER_DAILY_USD = 10
/** Ile wywołań AI jednej osoby może trwać naraz (wyciąg PDF, 40 stron, to 14 równoległych fragmentów). */
export const AI_USER_MAX_PARALLEL = 20
/** Kwota rezerwowana na czas jednego wywołania; potem liczy się prawdziwy koszt. */
const AI_USER_HOLD_USD = 0.05

export const AI_BUDGET_TEXT =
  'Firma wykorzystała dzienny limit odczytów AI – spróbuj ponownie jutro albo sprawdź dokument ręcznie'
export const AI_GLOBAL_BUDGET_TEXT = 'Dzienny limit AI w MiSK został wykorzystany – spróbuj później'
export const AI_ACCOUNT_BUDGET_TEXT =
  'Konto wykorzystało dzienny limit AI (wszystkie firmy Właściciela razem) – spróbuj ponownie jutro'
export const AI_USER_BUDGET_TEXT = 'Wykorzystano Twój dzienny limit AI – spróbuj ponownie jutro'
export const AI_USER_BUSY_TEXT = 'Trwa już dużo odczytów AI naraz – spróbuj za chwilę'

export type AiBudgetLimit = 'company' | 'account' | 'global' | 'user' | 'busy'

const LIMIT_TEXT: Record<AiBudgetLimit, string> = {
  company: AI_BUDGET_TEXT,
  account: AI_ACCOUNT_BUDGET_TEXT,
  global: AI_GLOBAL_BUDGET_TEXT,
  user: AI_USER_BUDGET_TEXT,
  busy: AI_USER_BUSY_TEXT,
}

export function aiBudgetText(limit: AiBudgetLimit): string {
  return LIMIT_TEXT[limit]
}

export class AiBudgetExceededError extends Error {
  readonly status = 429
  readonly limit: AiBudgetLimit
  constructor(limit: AiBudgetLimit = 'company') {
    super(aiBudgetText(limit))
    this.limit = limit
  }
}

function envLimit(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export function aiDailyTokenLimit(): number {
  return envLimit('AI_COMPANY_DAILY_TOKENS', DEFAULT_AI_COMPANY_DAILY_TOKENS)
}

export function aiGlobalDailyUsdLimit(): number {
  return envLimit('AI_GLOBAL_DAILY_USD', DEFAULT_AI_GLOBAL_DAILY_USD)
}

export function aiAccountDailyUsdLimit(): number {
  return envLimit('AI_ACCOUNT_DAILY_USD', DEFAULT_AI_ACCOUNT_DAILY_USD)
}

export function aiUserDailyUsdLimit(): number {
  return envLimit('AI_USER_DAILY_USD', DEFAULT_AI_USER_DAILY_USD)
}

/** Suma globalna jest liczona najwyżej raz na 30 s w jednym procesie (każde wywołanie AI ją sprawdza). */
const GLOBAL_CACHE_MS = 30_000
let globalCache: { at: number; used: number } | null = null
let globalMissingWarned = false

/** Ile wywołań AI przechodzi, gdy limitu nie da się odczytać (awaria bazy), i w jakim czasie. */
export const UNREADABLE_ALLOWANCE = 20
const UNREADABLE_WINDOW_MS = 10 * 60_000
type Unreadable = { since: number; count: number }
let unreadable: Unreadable | null = null
let userUnreadable: Unreadable | null = null

/** Limit nieodczytany: true = pula na czas awarii wyczerpana, wywołanie trzeba wstrzymać. */
function nextUnreadable(prev: Unreadable | null, now: number): Unreadable {
  const fresh = !prev || now - prev.since >= UNREADABLE_WINDOW_MS || now < prev.since
  return fresh ? { since: now, count: 1 } : { since: prev.since, count: prev.count + 1 }
}
function unreadableExhausted(now: number): boolean {
  unreadable = nextUnreadable(unreadable, now)
  return unreadable.count > UNREADABLE_ALLOWANCE
}

/** Tylko dla testów: zapomina zapamiętaną sumę globalną. */
export function resetAiBudgetCache(): void {
  globalCache = null
  unreadable = null
  userUnreadable = null
  userMissingWarned = false
  globalMissingWarned = false
  accountMissingWarned = false
}

/** Brak funkcji SQL (migracja jeszcze nie wykonana) – PostgREST PGRST202 albo Postgres 42883. */
function isMissingFunction(error: { code?: string; message?: string }): boolean {
  return error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message ?? '')
}

/** Wynik sprawdzenia limitu: przekroczony, w normie albo nieodczytany (awaria bazy). */
type Check = boolean | 'unreadable'

async function companyExceeded(companyId: string | null | undefined, now: number): Promise<Check> {
  const limit = aiDailyTokenLimit()
  if (!companyId || limit === 0) return false
  try {
    const { data, error } = await createServiceRoleClient().rpc('ai_company_tokens_since', {
      p_company_id: companyId,
      p_since: new Date(now - 86_400_000).toISOString(),
    })
    if (error) {
      console.error('[ai-budget] nie sprawdzono limitu firmy:', error.message)
      return isMissingFunction(error) ? false : 'unreadable'
    }
    const used = Number(data ?? 0)
    if (used >= limit) console.warn(`[ai-budget] firma ${companyId}: ${used} tokenów w 24 h (limit ${limit})`)
    return used >= limit
  } catch (e) {
    console.error('[ai-budget] nie sprawdzono limitu firmy:', (e as Error)?.message)
    return 'unreadable'
  }
}

let accountMissingWarned = false

/** Limit konta (S4-N03): koszt USD z 24 h we wszystkich firmach Właściciela tej firmy (funkcja SQL, migracja 461). */
async function accountExceeded(companyId: string | null | undefined, now: number): Promise<Check> {
  const limit = aiAccountDailyUsdLimit()
  if (!companyId || limit === 0) return false
  try {
    const { data, error } = await createServiceRoleClient().rpc('ai_account_cost_usd_since', {
      p_company_id: companyId,
      p_since: new Date(now - 86_400_000).toISOString(),
    })
    if (error) {
      if (isMissingFunction(error)) {
        if (!accountMissingWarned)
          console.warn('[ai-budget] brak funkcji ai_account_cost_usd_since (migracja 461) – limit konta pominięty')
        accountMissingWarned = true
        return false
      }
      console.error('[ai-budget] nie sprawdzono limitu konta:', error.message)
      return 'unreadable'
    }
    const used = Number(data ?? 0)
    if (used >= limit) console.warn(`[ai-budget] konto firmy ${companyId}: ${used} USD w 24 h (limit ${limit} USD)`)
    return used >= limit
  } catch (e) {
    console.error('[ai-budget] nie sprawdzono limitu konta:', (e as Error)?.message)
    return 'unreadable'
  }
}

async function globalExceeded(now: number): Promise<Check> {
  const limit = aiGlobalDailyUsdLimit()
  if (limit === 0) return false
  if (globalCache && now - globalCache.at >= 0 && now - globalCache.at < GLOBAL_CACHE_MS) {
    return globalCache.used >= limit
  }
  try {
    const { data, error } = await createServiceRoleClient().rpc('ai_global_cost_usd_since', {
      p_since: new Date(now - 86_400_000).toISOString(),
    })
    if (error) {
      if (isMissingFunction(error)) {
        if (!globalMissingWarned)
          console.warn('[ai-budget] brak funkcji ai_global_cost_usd_since (migracja 440) – limit globalny pominięty')
        globalMissingWarned = true
        return false
      }
      console.error('[ai-budget] nie sprawdzono limitu globalnego:', error.message)
      return 'unreadable'
    }
    const used = Number(data ?? 0)
    globalCache = { at: now, used }
    if (used >= limit) console.error(`[ai-budget] limit globalny MiSK: ${used} USD w 24 h (limit ${limit} USD)`)
    return used >= limit
  } catch (e) {
    console.error('[ai-budget] nie sprawdzono limitu globalnego:', (e as Error)?.message)
    return 'unreadable'
  }
}

/** Który limit został przekroczony (najpierw firmy, potem globalny MiSK); null = wolno wywołać model. */
export async function aiBudgetExceededLimit(
  companyId: string | null | undefined,
  now = Date.now(),
): Promise<AiBudgetLimit | null> {
  const [company, account, global] = await Promise.all([
    companyExceeded(companyId, now),
    accountExceeded(companyId, now),
    globalExceeded(now),
  ])
  if (company === true) return 'company'
  if (account === true) return 'account'
  if (global === true) return 'global'
  if (company || account || global) return unreadableExhausted(now) ? 'global' : null
  unreadable = null
  return null
}

/** Czy przekroczono limit firmy albo limit globalny MiSK. Przy błędzie odczytu przechodzi najwyżej UNREADABLE_ALLOWANCE wywołań. */
export async function aiBudgetExceeded(companyId: string | null | undefined, now = Date.now()): Promise<boolean> {
  return (await aiBudgetExceededLimit(companyId, now)) !== null
}

export async function assertAiBudget(companyId: string | null | undefined): Promise<void> {
  const limit = await aiBudgetExceededLimit(companyId)
  if (limit) throw new AiBudgetExceededError(limit)
}

let userMissingWarned = false

/**
 * Rezerwuje wywołanie AI osoby poza firmą (konto prywatne) w jej dziennym limicie. Rzuca AiBudgetExceededError, gdy limit
 * jest wykorzystany albo trwa za dużo wywołań naraz. Zwraca funkcję, którą trzeba wywołać PO zapisaniu kosztu
 * (recordAiTokens), także gdy model zawiódł – zwalnia rezerwację.
 */
export async function reserveUserAi(userId: string, source: string, now = Date.now()): Promise<() => Promise<void>> {
  const nothing = async () => {}
  const limit = aiUserDailyUsdLimit()
  if (limit === 0) return nothing
  const db = createServiceRoleClient()
  let failure: string
  try {
    const { data, error } = await db.rpc('reserve_ai_user_budget', {
      p_user_id: userId,
      p_source: source,
      p_since: new Date(now - 86_400_000).toISOString(),
      p_limit_usd: limit,
      p_hold_usd: Math.min(AI_USER_HOLD_USD, limit),
      p_max_parallel: AI_USER_MAX_PARALLEL,
    })
    if (error && isMissingFunction(error)) {
      if (!userMissingWarned)
        console.warn('[ai-budget] brak funkcji reserve_ai_user_budget (migracja 484) – limit osoby pominięty')
      userMissingWarned = true
      return nothing
    }
    const row = (Array.isArray(data) ? data[0] : data) as { reservation_id: string | null; reason: string } | null
    if (!error && row) {
      userUnreadable = null
      if (row.reservation_id) return () => releaseUserAi(row.reservation_id as string)
      console.warn(`[ai-budget] osoba ${userId}: ${row.reason} (limit ${limit} USD w 24 h)`)
      throw new AiBudgetExceededError(row.reason === 'busy' ? 'busy' : 'user')
    }
    failure = error?.message ?? 'pusta odpowiedź'
  } catch (e) {
    if (e instanceof AiBudgetExceededError) throw e
    failure = (e as Error)?.message
  }
  console.error('[ai-budget] nie sprawdzono limitu osoby:', failure)
  userUnreadable = nextUnreadable(userUnreadable, now)
  if (userUnreadable.count > UNREADABLE_ALLOWANCE) throw new AiBudgetExceededError('global')
  return nothing
}

/** Nieudane zwolnienie nie przerywa pracy: porzucona rezerwacja przestaje się liczyć po 10 minutach. */
async function releaseUserAi(id: string): Promise<void> {
  try {
    const { error } = await createServiceRoleClient().from('ai_user_reservations').delete().eq('id', id)
    if (error) console.error('[ai-budget] nie zwolniono rezerwacji:', error.message)
  } catch (e) {
    console.error('[ai-budget] nie zwolniono rezerwacji:', (e as Error)?.message)
  }
}
