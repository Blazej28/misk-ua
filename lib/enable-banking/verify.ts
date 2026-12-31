import { round2 } from '@/lib/utils'

/**
 * Weryfikacja rachunku z bankiem (bez bazy – testowalne): kiedy sprawdzić operacje głębiej niż zwykłe 10 dni zakładki
 * i które ze starszych operacji naprawdę wyjaśniają różnicę salda.
 *
 * Bank (np. PKO) zmienia saldo od razu po zleceniu przelewu, a samą operację oddaje przez API nieraz kilka godzin później
 * (18.12.2026: saldo o 11:02, operacja między 12:15 a 18:15). Taka operacja dochodzi sama przy następnym pobraniu.
 */

/** Ile dni wstecz sięga weryfikacja: bez ponownego logowania banki oddają zwykle 90 dni historii. */
export const VERIFY_DAYS = 89
const HOUR = 3_600_000
/** Różnica musi trwać tyle, zanim program sam sprawdzi 89 dni (krótsza to zwykle operacja, której bank jeszcze nie oddał). */
const PERSISTENT_MS = 24 * HOUR
/** Samoczynne sprawdzenie 89 dni najwyżej raz na tydzień na rachunek. */
const AUTO_EVERY_MS = 7 * 24 * HOUR

/** Wynik kontroli salda zapisany przy synchronizacji (bank_connection_events.details), od najnowszego. */
export interface SyncCheck {
  at: string
  /** różnica bank − MiSK po synchronizacji, wg id rachunku firmy */
  balance: Record<string, number>
  /** rachunki sprawdzone wtedy 89 dni wstecz */
  verified: string[]
}

export function toSyncChecks(rows: { created_at: string; details: unknown }[]): SyncCheck[] {
  return rows
    .map(r => {
      const d = (r.details ?? {}) as { balance?: Record<string, number>; verified?: string[] }
      return { at: r.created_at, balance: d.balance ?? {}, verified: d.verified ?? [] }
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

const agrees = (diff: number) => Math.abs(diff) < 0.005

/** Kiedy saldo rachunku ostatnio zgadzało się z bankiem (null = nie wiadomo). */
export function lastAgreed(checks: SyncCheck[], accountId: string): string | null {
  return checks.find(c => accountId in c.balance && agrees(c.balance[accountId]))?.at ?? null
}

/** Czy przy tej synchronizacji sprawdzić 89 dni: różnica trwa bez przerwy co najmniej dobę i nie było sprawdzenia od tygodnia. */
export function needsDeepCheck(checks: SyncCheck[], accountId: string, now = Date.now()): boolean {
  if (checks.some(c => c.verified.includes(accountId) && now - Date.parse(c.at) < AUTO_EVERY_MS)) return false
  let since: number | null = null
  for (const c of checks) {
    if (!(accountId in c.balance)) continue
    if (agrees(c.balance[accountId])) break
    since = Date.parse(c.at)
  }
  return since !== null && now - since >= PERSISTENT_MS
}

/**
 * Które operacje sprzed zwykłego okresu pobierania zapisać: wszystkie, gdy razem wyrównują saldo; jedną, gdy sama je
 * wyrównuje; wszystkie, gdy zmniejszają różnicę. Inaczej żadnej – to najpewniej operacje już zapisane z pliku z innym opisem
 * albo datą, a dopisanie ich zdublowałoby historię.
 */
export function pickOlder(diff: number, amounts: number[]): number[] {
  if (!amounts.length || agrees(diff)) return []
  const all = amounts.map((_, i) => i)
  const left = Math.abs(round2(diff - amounts.reduce((s, a) => s + a, 0)))
  if (left < 0.005) return all
  const one = amounts.findIndex(a => agrees(round2(diff - a)))
  if (one >= 0) return [one]
  return left < Math.abs(diff) ? all : []
}
