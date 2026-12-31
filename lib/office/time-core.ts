/**
 * Czas pracy biura nad klientami i rentowność klientów (Moi klienci → Czas pracy).
 * Czyste funkcje, bez bazy (testy: tests/office-time-core.test.ts).
 */

import { APP_TIME_ZONE } from '@/lib/country'
import { round2 } from '@/lib/utils'

export const MAX_ENTRY_MINUTES = 24 * 60
/** Domyślny próg stawki godzinowej, poniżej którego klient jest „źle wyceniony”. */
export const DEFAULT_MIN_HOURLY_RATE = 100
/** Do tej wielokrotności progu klient jest „na granicy”. */
export const WARN_FACTOR = 1.2
/** Aktywność krótsza niż tyle minut (po odjęciu zapisanych) nie jest podpowiadana. */
export const MIN_SUGGEST_MINUTES = 5

export type TimeSource = 'timer' | 'manual' | 'activity'

export interface TimeEntryLike {
  user_id: string
  company_id: string
  work_date: string
  minutes: number
  /** Wpis timera, który jeszcze liczy (ended_at = null). Do raportu się nie liczy. */
  running?: boolean
}

/** Data w Polsce (YYYY-MM-DD). */
export function warsawDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

/** Minuty między startem a stopem timera (zaokrąglone, co najmniej 1, najwyżej doba). */
export function timerMinutes(startedAt: string | Date, endedAt: string | Date): number {
  const ms = new Date(endedAt).getTime() - new Date(startedAt).getTime()
  if (!Number.isFinite(ms) || ms <= 0) return 0
  return Math.min(MAX_ENTRY_MINUTES, Math.max(1, Math.round(ms / 60000)))
}

/** Przy zapisie „godziny i minuty” minut jest najwyżej 59: „1:99” to literówka, a nie 2 h 39 min. */
const hoursAndMinutes = (h: string, m: string) => (Number(m) > 59 ? null : Number(h) * 60 + Number(m))

/**
 * Czas wpisany ręcznie: liczba minut albo „1:30”, „1,5 h”, „90 min”. Zwraca null, gdy nie da się odczytać
 * albo wychodzi więcej niż `max` minut (domyślnie doba).
 */
export function parseDuration(
  input: string | number | null | undefined,
  max: number = MAX_ENTRY_MINUTES,
): number | null {
  if (typeof input === 'number') return Number.isFinite(input) && input > 0 && input <= max ? Math.round(input) : null
  const s = String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  if (!s) return null
  let m: RegExpMatchArray | null
  let minutes: number | null = null
  if ((m = s.match(/^(\d{1,3}):(\d{1,2})$/))) minutes = hoursAndMinutes(m[1], m[2])
  else if ((m = s.match(/^(\d+(?:[.,]\d+)?) ?(h|godz\.?|godzin[ay]?)$/)))
    minutes = Math.round(Number(m[1].replace(',', '.')) * 60)
  else if ((m = s.match(/^(\d+) ?h ?(\d+) ?(m|min\.?)?$/))) minutes = hoursAndMinutes(m[1], m[2])
  else if ((m = s.match(/^(\d+) ?(m|min\.?|minut[ay]?)?$/))) minutes = Number(m[1])
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0 || minutes > max) return null
  return minutes
}

/** 95 → „1 h 35 min”, 60 → „1 h”, 20 → „20 min”. */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  const h = Math.floor(m / 60)
  const r = m % 60
  if (!h) return `${r} min`
  return r ? `${h} h ${r} min` : `${h} h`
}

export type PricingStatus = 'bad' | 'warn' | 'ok' | 'no_fee' | 'no_time' | 'no_cost'

export interface ClientProfit {
  company_id: string
  minutes: number
  hours: number
  fee: number | null
  /** Opłata / godziny (zł/h); null bez opłaty albo bez czasu. */
  effective_rate: number | null
  /** Koszt pracy: suma godzin każdej osoby × jej koszt godziny. */
  labor_cost: number
  /** Opłata − koszt pracy; null bez opłaty i gdy części czasu brakuje kosztu godziny (chyba że już widać stratę). */
  margin: number | null
  /** Marża w % opłaty; null jak wyżej i przy opłacie 0. */
  margin_pct: number | null
  /** Czas osób bez wpisanego kosztu godziny (koszt pracy jest wtedy zaniżony). */
  minutes_without_rate: number
  status: PricingStatus
  by_user: { user_id: string; minutes: number; cost: number }[]
}

/**
 * Ocena wyceny klienta: źle wyceniony (stawka poniżej progu albo strata), na granicy, dobrze.
 * Gdy części czasu brakuje kosztu godziny, dobrej oceny nie ma („no_cost”) – strata mogłaby się pod nią ukryć;
 * zła ocena zostaje, bo brakujący koszt może ją tylko pogorszyć.
 */
export function pricingStatus(
  fee: number | null,
  minutes: number,
  margin: number | null,
  minRate: number,
  minutesWithoutCost = 0,
): PricingStatus {
  if (fee === null) return 'no_fee'
  if (minutes <= 0) return 'no_time'
  const rate = fee / (minutes / 60)
  if (rate < minRate || (margin !== null && margin < 0)) return 'bad'
  if (minutesWithoutCost > 0) return 'no_cost'
  if (rate < minRate * WARN_FACTOR) return 'warn'
  return 'ok'
}

/**
 * Raport rentowności za miesiąc: dla każdej firmy godziny, opłata, efektywna stawka, koszt pracy i marża.
 * Firmy bez wpisów też są w raporcie (status „no_time”), żeby było widać klientów, przy których nikt nie liczy czasu.
 */
export function clientProfitReport(
  companyIds: string[],
  entries: TimeEntryLike[],
  fees: Record<string, number | null | undefined>,
  rates: Record<string, number | null | undefined>,
  minRate: number = DEFAULT_MIN_HOURLY_RATE,
): ClientProfit[] {
  const byCompany = new Map<string, Map<string, number>>()
  for (const e of entries) {
    if (e.running || !(e.minutes > 0)) continue
    const users = byCompany.get(e.company_id) ?? new Map<string, number>()
    users.set(e.user_id, (users.get(e.user_id) ?? 0) + e.minutes)
    byCompany.set(e.company_id, users)
  }
  return companyIds.map(id => {
    const users = byCompany.get(id) ?? new Map<string, number>()
    let minutes = 0
    let cost = 0
    let withoutRate = 0
    const by_user = [...users.entries()].map(([user_id, m]) => {
      const rate = rates[user_id]
      const c = rate != null ? (m / 60) * Number(rate) : 0
      minutes += m
      cost += c
      if (rate == null) withoutRate += m
      return { user_id, minutes: Math.round(m), cost: round2(c) }
    })
    by_user.sort((a, b) => b.minutes - a.minutes)
    const feeRaw = fees[id]
    const fee = feeRaw == null ? null : Number(feeRaw)
    const hours = minutes / 60
    // Zaokrąglenie dopiero tu, na sumie miesiąca; poniżej pół minuty = brak czasu
    const shown = Math.round(minutes)
    const partial = fee === null ? null : round2(fee - cost)
    const margin = partial !== null && withoutRate > 0 && partial >= 0 ? null : partial
    return {
      company_id: id,
      minutes: shown,
      hours: round2(hours),
      fee,
      effective_rate: fee !== null && shown > 0 ? round2(fee / hours) : null,
      labor_cost: round2(cost),
      margin,
      margin_pct: fee && margin !== null ? round2((margin / fee) * 100) : null,
      minutes_without_rate: withoutRate > 0 ? Math.max(1, Math.round(withoutRate)) : 0,
      status: pricingStatus(fee, shown > 0 ? minutes : 0, margin, minRate, withoutRate),
      by_user,
    }
  })
}

const STATUS_ORDER: Record<PricingStatus, number> = { bad: 0, warn: 1, no_cost: 2, no_fee: 3, ok: 4, no_time: 5 }

/** Kolejność w raporcie: najpierw źle wycenieni, potem najniższa stawka i najwięcej godzin. */
export function sortProfit(a: ClientProfit, b: ClientProfit): number {
  return (
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
    (a.effective_rate ?? Infinity) - (b.effective_rate ?? Infinity) ||
    b.minutes - a.minutes
  )
}

export interface StaffMonth {
  user_id: string
  minutes: number
  hourly_cost: number | null
  cost: number
  clients: number
  days: number
}

/** Rozliczenie czasu pracowników biura za miesiąc: godziny razem, liczba klientów i dni, koszt. */
export function staffMonthReport(
  userIds: string[],
  entries: TimeEntryLike[],
  rates: Record<string, number | null | undefined>,
): StaffMonth[] {
  const ids = [...new Set([...userIds, ...entries.filter(e => !e.running && e.minutes > 0).map(e => e.user_id)])]
  return ids
    .map(user_id => {
      const own = entries.filter(e => e.user_id === user_id && !e.running && e.minutes > 0)
      const minutes = own.reduce((s, e) => s + e.minutes, 0)
      const rate = rates[user_id]
      return {
        user_id,
        minutes: Math.round(minutes),
        hourly_cost: rate == null ? null : Number(rate),
        cost: rate == null ? 0 : round2((minutes / 60) * Number(rate)),
        clients: new Set(own.map(e => e.company_id)).size,
        days: new Set(own.map(e => e.work_date)).size,
      }
    })
    .sort((a, b) => b.minutes - a.minutes)
}

export interface ActivityRow {
  day: string
  company_id: string | null
  seconds: number
}

export interface TimeSuggestion {
  work_date: string
  company_id: string
  /** Czas aktywnej pracy w panelu klienta tego dnia. */
  activity_minutes: number
  /** Czas już zapisany przy tym kliencie tego dnia. */
  logged_minutes: number
  /** Proponowany wpis: aktywność minus to, co już zapisane. */
  suggested_minutes: number
}

/**
 * Podpowiedzi czasu z aktywności w panelu klienta: dla każdego dnia i firmy, w której ktoś pracował
 * w programie, różnica między czasem aktywności a czasem już zapisanym (timer, ręczne wpisy).
 */
export function activitySuggestions(
  activity: ActivityRow[],
  entries: TimeEntryLike[],
  allowedCompanies?: Set<string>,
): TimeSuggestion[] {
  const act = new Map<string, number>()
  for (const a of activity) {
    if (!a.company_id || (allowedCompanies && !allowedCompanies.has(a.company_id))) continue
    const k = `${a.day}|${a.company_id}`
    act.set(k, (act.get(k) ?? 0) + Math.max(0, Number(a.seconds) || 0))
  }
  const logged = new Map<string, number>()
  for (const e of entries) {
    if (e.running) continue
    const k = `${e.work_date}|${e.company_id}`
    logged.set(k, (logged.get(k) ?? 0) + e.minutes)
  }
  const out: TimeSuggestion[] = []
  for (const [k, secs] of act) {
    const [work_date, company_id] = k.split('|')
    const activity_minutes = Math.round(secs / 60)
    const logged_minutes = logged.get(k) ?? 0
    const suggested_minutes = activity_minutes - logged_minutes
    if (suggested_minutes < MIN_SUGGEST_MINUTES) continue
    out.push({ work_date, company_id, activity_minutes, logged_minutes, suggested_minutes })
  }
  return out.sort((a, b) => b.work_date.localeCompare(a.work_date) || b.suggested_minutes - a.suggested_minutes)
}

/**
 * Czy konto może oglądać raport rentowności i rozliczenie pracowników (właściciel / administrator biura).
 * Księgowa bez administratora biura nad sobą (sama prowadzi biuro) też jest właścicielką;
 * księgowa, która dzieli klientów z administratorem biura, jest jego pracownikiem i widzi tylko swój czas.
 */
export function canSeeOfficeProfit(role: string | null | undefined, officeAdminAbove: boolean): boolean {
  if (role === 'accountant_admin' || role === 'super_admin') return true
  return role === 'accountant' && !officeAdminAbove
}

/** Czas automatyczny: po tylu minutach bez ruchu myszy / klawiatury licznik staje (odejście od komputera). */
export const AUTO_IDLE_MS = 5 * 60_000
/** Najdłuższy odcinek doliczany za jednym razem (uśpiony komputer, zamrożona karta nie nabija czasu). */
export const AUTO_MAX_DELTA_MS = 30_000

/**
 * Ile milisekund doliczyć od ostatniego sprawdzenia: tylko gdy karta jest widoczna,
 * i tylko do 5 minut po ostatnim ruchu myszy, klawiszu lub przewinięciu.
 */
export function autoTickMs(lastTick: number, now: number, lastInput: number, visible: boolean): number {
  if (!visible || !lastTick) return 0
  const until = Math.min(now, lastInput + AUTO_IDLE_MS)
  return Math.max(0, Math.min(until - lastTick, AUTO_MAX_DELTA_MS))
}

/**
 * Firmy, przy których czas osoby liczy się sam: jest w nich księgową, poza firmą biura (własna księgowość biura się nie liczy).
 * Właściciel w firmie klienta nie wyklucza – księgowa, która dodała klienta, zostaje też jego Właścicielem.
 */
export function autoTrackedCompanies(
  memberships: { company_id: string; role: string }[],
  officeId: string | null,
): string[] {
  return [
    ...new Set(
      memberships
        .filter(m => (m.role === 'accountant' || m.role === 'accountant_admin') && m.company_id !== officeId)
        .map(m => m.company_id),
    ),
  ]
}

/** Dzienne sumy czasu automatycznego jako wpisy do raportu. Minuty dokładne (ułamki) – zaokrągla dopiero suma miesiąca. */
export function autoAsEntries(
  rows: { user_id: string; company_id: string; work_date: string; seconds: number }[],
): TimeEntryLike[] {
  return rows
    .map(r => ({
      user_id: r.user_id,
      company_id: r.company_id,
      work_date: r.work_date,
      minutes: (Number(r.seconds) || 0) / 60,
    }))
    .filter(e => e.minutes > 0)
}
