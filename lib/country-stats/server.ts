import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { APP_COUNTRY, HOME_CURRENCY } from '@/lib/country'
import { round2 } from '@/lib/utils'
import {
  MIN_TOKEN_LENGTH,
  MISK_VERSIONS,
  parseCountryStats,
  versionUrl,
  type CountryRow,
  type CountryStats,
} from './core'

type Db = ReturnType<typeof createServiceRoleClient>
type CountQuery = PromiseLike<{ count: number | null; error: { message: string; code?: string } | null }>

/** Liczba wierszy; gdy kolumny filtra nie ma w tej wersji (np. is_platform), drugi wariant zapytania. */
async function countRows(main: () => CountQuery, fallback?: () => CountQuery): Promise<number> {
  const r = await main()
  if (!r.error) return r.count ?? 0
  if (fallback && (r.error.code === '42703' || /column|does not exist/i.test(r.error.message))) {
    const f = await fallback()
    if (!f.error) return f.count ?? 0
    throw new Error(f.error.message)
  }
  throw new Error(r.error.message)
}

/** Liczby tej wersji (z jej bazy). Tylko liczby – bez nazw, e-maili i NIP-ów. */
export async function localCountryStats(db: Db = createServiceRoleClient()): Promise<CountryStats> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const companies = (from?: string) => () => {
    let q = db
      .from('companies')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('is_demo', false)
      .eq('is_platform', false)
    if (from) q = q.gte('created_at', from)
    return q
  }
  const companiesNoPlatform = (from?: string) => () => {
    let q = db
      .from('companies')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('is_demo', false)
    if (from) q = q.gte('created_at', from)
    return q
  }
  const users = (col?: 'created_at' | 'last_login_at') => () => {
    let q = db.from('users').select('id', { count: 'exact', head: true }).eq('is_demo', false)
    if (col) q = q.gte(col, since)
    return q
  }
  const [allCompanies, newCompanies, allUsers, newUsers, activeUsers, refs, com] = await Promise.all([
    countRows(companies(), companiesNoPlatform()),
    countRows(companies(since), companiesNoPlatform(since)),
    countRows(users()),
    countRows(users('created_at')),
    countRows(users('last_login_at')),
    // Program polecający może nie istnieć w danej wersji – wtedy zera
    fetchAll<{ referrer_code_id: string | null }>((a, b) =>
      db.from('referrals').select('referrer_code_id').eq('status', 'active').order('id').range(a, b),
    ).catch(() => []),
    fetchAll<{ amount: number | string }>((a, b) =>
      db.from('referral_commissions').select('amount').eq('status', 'accrued').order('id').range(a, b),
    ).catch(() => []),
  ])
  return {
    country: APP_COUNTRY,
    companies: allCompanies,
    companiesNew30: newCompanies,
    users: allUsers,
    usersNew30: newUsers,
    activeUsers30: activeUsers,
    referrals: refs.length,
    referrers: new Set(refs.map(r => r.referrer_code_id).filter(Boolean)).size,
    commissions: round2(com.reduce((s, r) => s + Number(r.amount || 0), 0)),
    currency: HOME_CURRENCY,
    generatedAt: new Date().toISOString(),
  }
}

/** Liczby innej wersji przez jej /api/public/misk-stats (sekret MISK_STATS_TOKEN, 8 s na odpowiedź). */
async function remoteCountryStats(code: string): Promise<CountryRow> {
  const v = MISK_VERSIONS.find(x => x.code === code)!
  const url = versionUrl(code)
  const base = { code, name: v.name, url }
  const token = process.env.MISK_STATS_TOKEN
  if (!token || token.length < MIN_TOKEN_LENGTH)
    return { ...base, status: 'not_configured', message: 'Brak zmiennej MISK_STATS_TOKEN w tej wersji' }
  try {
    const res = await fetch(`${url}/api/public/misk-stats`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    })
    if (res.status === 401)
      return { ...base, status: 'not_configured', message: 'Wersja nie zna sekretu (MISK_STATS_TOKEN)' }
    if (res.status === 404)
      return { ...base, status: 'not_configured', message: 'Wersja nie ma jeszcze tej funkcji (synchronizacja)' }
    if (!res.ok) return { ...base, status: 'error', message: `Odpowiedź ${res.status}` }
    const stats = parseCountryStats(await res.json().catch(() => null))
    if (!stats) return { ...base, status: 'error', message: 'Nieprawidłowa odpowiedź' }
    return { ...base, status: 'ok', stats, local: false }
  } catch (e) {
    const msg = (e as Error)?.name === 'TimeoutError' ? 'Brak odpowiedzi w 8 s' : 'Nie udało się połączyć'
    return { ...base, status: 'error', message: msg }
  }
}

/** Wszystkie wersje naraz: ta z własnej bazy, pozostałe przez ich trasy z liczbami. */
export async function allCountryStats(): Promise<CountryRow[]> {
  return Promise.all(
    MISK_VERSIONS.map(async (v): Promise<CountryRow> => {
      if (v.code !== APP_COUNTRY) return remoteCountryStats(v.code)
      const base = { code: v.code, name: v.name, url: versionUrl(v.code) }
      try {
        return { ...base, status: 'ok', stats: await localCountryStats(), local: true }
      } catch {
        return { ...base, status: 'error', message: 'Nie udało się odczytać bazy' }
      }
    }),
  )
}
