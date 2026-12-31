import { createHash, timingSafeEqual } from 'crypto'
import { round2 } from '@/lib/utils'

/**
 * Panel superadmina → „Kraje”: ile firm i osób jest w każdej wersji MiSK (PL, SK, UA, BE, DE).
 *
 * Każda wersja ma osobną bazę Supabase i osobną aplikację na Vercelu. Żadna wersja nie dostaje kluczy do cudzej
 * bazy: każda wystawia trasę /api/public/misk-stats, która zwraca WYŁĄCZNIE liczby (bez nazw, e-maili, NIP-ów)
 * i odpowiada tylko z nagłówkiem `Authorization: Bearer <MISK_STATS_TOKEN>`. Panel superadmina pyta pozostałe
 * wersje po stronie serwera tym samym sekretem; własne liczby czyta wprost z bazy.
 *
 * Zmienne (Vercel, każda wersja): MISK_STATS_TOKEN – wspólny sekret (min. 32 znaki);
 * opcjonalnie MISK_STATS_URL_<KRAJ> (np. MISK_STATS_URL_SK) – inny adres wersji niż domyślny.
 */

export const MISK_VERSIONS = [
  { code: 'PL', name: 'Polska', url: 'https://pl.misk.work' },
  { code: 'SK', name: 'Słowacja', url: 'https://sk.misk.work' },
  { code: 'UA', name: 'Ukraina', url: 'https://ua.misk.work' },
  { code: 'BE', name: 'Belgia', url: 'https://be.misk.work' },
  { code: 'DE', name: 'Niemcy', url: 'https://de.misk.work' },
] as const

export type VersionCode = (typeof MISK_VERSIONS)[number]['code']

/** Liczby jednej wersji – jedyne, co wychodzi poza jej bazę. */
export interface CountryStats {
  country: string
  /** Firmy (bez demo, usuniętych i firmy MiSK). */
  companies: number
  companiesNew30: number
  /** Osoby z kontem (bez kont demo). */
  users: number
  usersNew30: number
  /** Osoby zalogowane w ostatnich 30 dniach. */
  activeUsers30: number
  /** Program polecający: aktywne polecenia, różni polecający, naliczone prowizje (waluta wersji). */
  referrals: number
  referrers: number
  commissions: number
  currency: string
  generatedAt: string
}

export type CountryRow = { code: string; name: string; url: string } & (
  { status: 'ok'; stats: CountryStats; local: boolean } | { status: 'not_configured' | 'error'; message: string }
)

export const MIN_TOKEN_LENGTH = 32

/** Sekret z nagłówka porównany w stałym czasie; brak albo za krótki sekret = odmowa. */
export function statsAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_TOKEN_LENGTH) return false
  const a = createHash('sha256')
    .update(header ?? '')
    .digest()
  const b = createHash('sha256').update(`Bearer ${secret}`).digest()
  return timingSafeEqual(a, b)
}

/** Adres wersji: MISK_STATS_URL_<KRAJ> (tylko https) albo domyślny z listy. */
export function versionUrl(code: string, env: Record<string, string | undefined> = process.env): string {
  const own = env[`MISK_STATS_URL_${code}`]?.trim()
  if (own && /^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(own)) return own.replace(/\/$/, '')
  return MISK_VERSIONS.find(v => v.code === code)?.url ?? ''
}

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null)

/** Sprawdza odpowiedź innej wersji: tylko oczekiwane pola liczbowe, nic więcej nie przechodzi dalej. */
export function parseCountryStats(raw: unknown): CountryStats | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const nums = ['companies', 'companiesNew30', 'users', 'usersNew30', 'activeUsers30', 'referrals', 'referrers']
  const out: Record<string, number> = {}
  for (const k of nums) {
    const n = count(o[k])
    if (n === null) return null
    out[k] = n
  }
  const commissions = typeof o.commissions === 'number' && Number.isFinite(o.commissions) ? o.commissions : 0
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
  return {
    country: str(o.country, 4).toUpperCase(),
    companies: out.companies,
    companiesNew30: out.companiesNew30,
    users: out.users,
    usersNew30: out.usersNew30,
    activeUsers30: out.activeUsers30,
    referrals: out.referrals,
    referrers: out.referrers,
    commissions: round2(commissions),
    currency: /^[A-Z]{3}$/.test(str(o.currency, 3)) ? str(o.currency, 3) : '',
    generatedAt: str(o.generatedAt, 40),
  }
}

/** Suma firm i osób ze wszystkich wersji, które odpowiedziały (prowizji nie sumujemy – różne waluty). */
export function countryTotals(rows: CountryRow[]) {
  const t = { companies: 0, companiesNew30: 0, users: 0, usersNew30: 0, activeUsers30: 0, referrals: 0, answered: 0 }
  for (const r of rows) {
    if (r.status !== 'ok') continue
    t.answered++
    t.companies += r.stats.companies
    t.companiesNew30 += r.stats.companiesNew30
    t.users += r.stats.users
    t.usersNew30 += r.stats.usersNew30
    t.activeUsers30 += r.stats.activeUsers30
    t.referrals += r.stats.referrals
  }
  return t
}
