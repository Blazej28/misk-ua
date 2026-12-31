import vercelConfig from '@/vercel.json'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { billingCompany } from '@/lib/billing/seller'
import { MISK_PLATFORM_COMPANY_ID } from '@/lib/platform/misk-company'
import type { CronHeartbeat } from '@/lib/cron/heartbeat-core'
import {
  backupCardState,
  cronCardStatus,
  cronSchedule,
  formatAmount,
  formatMoneyByCurrency,
  isStale,
  summarizeCrons,
  summarizeInfraCosts,
  summarizeReceivables,
  thresholdStatus,
  unavailableCard,
  type InfraCostRow,
  type McCard,
  type ReceivableRow,
} from './mission-control'

/**
 * Zbiera karty Centrum dowodzenia. Same liczniki i stany platformy (control plane): żadnych nazw kontrahentów,
 * kwot faktur klientów, treści dokumentów ani rozmów. Każde źródło osobno – awaria jednego daje kartę
 * „Brak danych”, reszta działa.
 */

type Db = ReturnType<typeof createServiceRoleClient>

const HOUR = 3_600_000
const DAY = 24 * HOUR
const plN = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

async function safe(card: () => Promise<McCard>, fallback: McCard): Promise<McCard> {
  try {
    return await card()
  } catch (e) {
    console.error('[nimda/centrum]', fallback.key, (e as Error)?.message)
    return fallback
  }
}

function fail(msg: string | undefined): never {
  throw new Error(msg || 'błąd odczytu')
}

async function cronCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'crony',
    area: 'operacje' as const,
    title: 'Zadania automatyczne',
    source: 'cron_heartbeats + harmonogram vercel.json',
    href: '/nimda/bledy',
    critical: true,
  }
  return safe(
    async () => {
      const { data, error } = await db
        .from('cron_heartbeats')
        .select(
          'job, last_started_at, last_finished_at, last_duration_ms, last_status, last_ok_at, last_error_at, last_error',
        )
        .limit(500)
      if (error) fail(error.message)
      const s = summarizeCrons(
        (data ?? []) as CronHeartbeat[],
        cronSchedule((vercelConfig as { crons?: { path: string; schedule: string }[] }).crons ?? []),
        now,
      )
      const bad = [...new Set([...s.failing, ...s.interrupted, ...s.stale])]
      const parts: string[] = []
      if (s.failing.length) parts.push(`z błędem: ${s.failing.join(', ')}`)
      if (s.interrupted.length) parts.push(`przerwane: ${s.interrupted.join(', ')}`)
      if (s.stale.length) parts.push(`dawno bez udanego przebiegu: ${s.stale.join(', ')}`)
      if (s.neverSeen.length) parts.push(`bez zapisu przebiegu (niesprawdzone): ${s.neverSeen.join(', ')}`)
      return {
        ...base,
        value: bad.length ? `${bad.length} z problemem` : `${s.total} OK`,
        detail: parts.length ? parts.join(' · ') : 'Wszystkie zadania skończyły się poprawnie w swoim rytmie.',
        status: cronCardStatus(s),
        freshness: 'live',
        updatedAt: s.lastFinishedAt,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać przebiegów zadań.'),
  )
}

async function userErrorsCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'bledy',
    area: 'operacje' as const,
    title: 'Błędy u użytkowników (24 h)',
    source: 'user_error_events',
    href: '/nimda/bledy',
  }
  return safe(
    async () => {
      const since = new Date(now - DAY).toISOString()
      const prevSince = new Date(now - 2 * DAY).toISOString()
      const [cur, prev, last] = await Promise.all([
        db.from('user_error_events').select('id', { count: 'exact', head: true }).gte('created_at', since),
        db
          .from('user_error_events')
          .select('id', { count: 'exact', head: true })
          .gte('created_at', prevSince)
          .lt('created_at', since),
        db.from('user_error_events').select('created_at').order('created_at', { ascending: false }).limit(1),
      ])
      if (cur.error) fail(cur.error.message)
      const n = cur.count ?? 0
      const p = prev.error ? null : (prev.count ?? 0)
      return {
        ...base,
        value: plN(n),
        detail:
          p === null
            ? 'Błędy zgłoszone przez przeglądarki użytkowników.'
            : `Dobę wcześniej: ${plN(p)}.${n > p * 2 && n >= 10 ? ' Wyraźny wzrost – sprawdź listę.' : ''}`,
        status: n >= 10 && p !== null && n > p * 2 ? 'alert' : thresholdStatus(n, 20, 100),
        freshness: 'live',
        updatedAt: (last.data?.[0]?.created_at as string | undefined) ?? null,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać błędów.'),
  )
}

async function receivablesCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'naleznosci',
    area: 'finanse' as const,
    title: 'Należności MiSK',
    source: 'sales_invoices firmy wystawiającej faktury MiSK',
    href: '/nimda/obsluga',
    critical: true,
  }
  return safe(
    async () => {
      const seller = await billingCompany()
      if (!seller) return unavailableCard(base, 'Brak firmy wystawiającej faktury MiSK w ustawieniach.')
      // Wszystkie strony (max-rows 1000) – ucięta lista zaniżyłaby należności
      const rows = await fetchAll<ReceivableRow & { updated_at: string | null }>((a, b) =>
        db
          .from('sales_invoices')
          .select('status, payment_status, due_date, gross_total, corrections_total, paid_amount, currency, updated_at')
          .eq('company_id', seller.id)
          .neq('status', 'cancelled')
          .neq('payment_status', 'paid')
          .order('updated_at', { ascending: false })
          .order('id')
          .range(a, b),
      )
      const today = new Date(now).toISOString().slice(0, 10)
      const s = summarizeReceivables(rows, today)
      const parts = [`Do zapłaty: ${formatMoneyByCurrency(s.openByCurrency)} (${s.openCount} faktur).`]
      if (s.overdueCount) parts.push(`Po terminie: ${formatMoneyByCurrency(s.overdueByCurrency)} (${s.overdueCount}).`)
      if (s.drafts) parts.push(`Szkice do wystawienia: ${s.drafts}.`)
      return {
        ...base,
        value: s.overdueCount ? `${s.overdueCount} po terminie` : `${s.openCount} otwartych`,
        detail: parts.join(' '),
        status: s.overdueCount ? 'warn' : s.drafts ? 'warn' : 'ok',
        freshness: 'live',
        updatedAt: rows[0]?.updated_at ?? null,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać faktur MiSK.'),
  )
}

async function infraCostCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'koszty',
    area: 'ai' as const,
    title: 'Koszty dostawców (ten miesiąc)',
    source: 'infra_costs_daily (Vercel, Supabase, AI…)',
    href: '/nimda/koszt-wlasny',
  }
  return safe(
    async () => {
      const month = new Date(now).toISOString().slice(0, 7)
      const rows = await fetchAll<InfraCostRow>((a, b) =>
        db
          .from('infra_costs_daily')
          .select('day, provider, amount_usd, updated_at')
          .gte('day', `${month}-01`)
          .order('day')
          .order('provider')
          .order('service')
          .order('kind')
          .range(a, b),
      )
      if (!rows.length)
        return unavailableCard(base, 'Brak zapisów kosztów w tym miesiącu – zestawienie jeszcze się nie liczyło.')
      const s = summarizeInfraCosts(rows)
      const stale = isStale(s.lastUpdated, 36 * HOUR, now)
      return {
        ...base,
        value: `${formatAmount(s.totalUsd)} USD`,
        detail: `${s.providers} dostawców, ostatni dzień: ${s.lastDay}.${stale ? ' Zestawienie nie odświeżyło się od ponad 36 h.' : ''} Część pozycji to szacunek z cennika, nie faktura dostawcy.`,
        status: stale ? 'warn' : 'ok',
        freshness: 'delayed',
        updatedAt: s.lastUpdated,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać kosztów.'),
  )
}

async function companiesCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'firmy',
    area: 'klienci' as const,
    title: 'Aktywne firmy',
    source: 'companies (bez usuniętych, demo i firmy MiSK)',
    href: '/nimda/zuzycie-firm',
  }
  return safe(
    async () => {
      const week = new Date(now - 7 * DAY).toISOString()
      const q = () =>
        db
          .from('companies')
          .select('id', { count: 'exact', head: true })
          .is('deleted_at', null)
          .neq('id', MISK_PLATFORM_COMPANY_ID)
          .or('is_demo.is.null,is_demo.eq.false')
      const [all, fresh, last] = await Promise.all([
        q(),
        q().gte('created_at', week),
        db.from('companies').select('created_at').order('created_at', { ascending: false }).limit(1),
      ])
      if (all.error) fail(all.error.message)
      return {
        ...base,
        value: plN(all.count ?? 0),
        detail: fresh.error
          ? 'Nowe w ostatnich 7 dniach: brak danych.'
          : `Nowe w ostatnich 7 dniach: ${plN(fresh.count ?? 0)}.`,
        status: 'ok',
        freshness: 'live',
        updatedAt: (last.data?.[0]?.created_at as string | undefined) ?? null,
      }
    },
    unavailableCard(base, 'Nie udało się policzyć firm.'),
  )
}

async function onboardingCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'onboarding',
    area: 'klienci' as const,
    title: 'Onboarding w toku',
    source: 'company_onboarding',
    href: '/nimda/onboarding',
  }
  return safe(
    async () => {
      const old = new Date(now - 7 * DAY).toISOString()
      const [open, stuck, last] = await Promise.all([
        db.from('company_onboarding').select('company_id', { count: 'exact', head: true }).neq('status', 'completed'),
        db
          .from('company_onboarding')
          .select('company_id', { count: 'exact', head: true })
          .neq('status', 'completed')
          .lt('created_at', old),
        db.from('company_onboarding').select('updated_at').order('updated_at', { ascending: false }).limit(1),
      ])
      if (open.error) fail(open.error.message)
      const s = stuck.error ? null : (stuck.count ?? 0)
      return {
        ...base,
        value: plN(open.count ?? 0),
        detail:
          s === null ? 'Firmy, które nie skończyły pierwszej konfiguracji.' : `W tym dłużej niż 7 dni: ${plN(s)}.`,
        status: s ? 'warn' : 'ok',
        freshness: 'live',
        updatedAt: (last.data?.[0]?.updated_at as string | undefined) ?? null,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać onboardingu.'),
  )
}

async function loginFailuresCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'logowania',
    area: 'bezpieczenstwo' as const,
    title: 'Nieudane logowania (24 h)',
    source: 'auth_login_failures (adresy i IP tylko jako skrót)',
    href: '/nimda/aktywnosc',
  }
  return safe(
    async () => {
      const since = new Date(now - DAY).toISOString()
      const [cur, last] = await Promise.all([
        db.from('auth_login_failures').select('id', { count: 'exact', head: true }).gte('created_at', since),
        db.from('auth_login_failures').select('created_at').order('created_at', { ascending: false }).limit(1),
      ])
      if (cur.error) fail(cur.error.message)
      const n = cur.count ?? 0
      return {
        ...base,
        value: plN(n),
        detail:
          n >= 50
            ? 'Dużo prób – możliwe zgadywanie haseł; blokada prób działa automatycznie.'
            : 'Pomyłki w haśle i zablokowane próby.',
        status: thresholdStatus(n, 50, 200),
        freshness: 'live',
        updatedAt: (last.data?.[0]?.created_at as string | undefined) ?? null,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać prób logowania.'),
  )
}

async function superadminAccessCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'wejscia',
    area: 'bezpieczenstwo' as const,
    title: 'Wejścia administracji do firm (7 dni)',
    source: 'company_admin_events (superadmin_access)',
    href: '/nimda/dziennik-superadmina',
  }
  return safe(
    async () => {
      const since = new Date(now - 7 * DAY).toISOString()
      const [cur, last] = await Promise.all([
        db
          .from('company_admin_events')
          .select('id', { count: 'exact', head: true })
          .eq('action', 'superadmin_access')
          .gte('created_at', since),
        db
          .from('company_admin_events')
          .select('created_at')
          .eq('action', 'superadmin_access')
          .order('created_at', { ascending: false })
          .limit(1),
      ])
      if (cur.error) fail(cur.error.message)
      const n = cur.count ?? 0
      return {
        ...base,
        value: plN(n),
        detail: 'Każde wejście do danych firmy i „Widok jako” zapisuje się w dzienniku dostępu tej firmy.',
        status: thresholdStatus(n, 20, 100),
        freshness: 'live',
        updatedAt: (last.data?.[0]?.created_at as string | undefined) ?? null,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać dziennika wejść.'),
  )
}

async function migrationsCard(db: Db): Promise<McCard> {
  const base = {
    key: 'migracje',
    area: 'wdrozenia' as const,
    title: 'Ostatnia migracja bazy',
    source: 'misk_applied_migrations',
    href: 'https://github.com/Blazej28/misk-ua/actions/workflows/migracje-bazy.yml',
  }
  return safe(
    async () => {
      const { data, error } = await db
        .from('misk_applied_migrations')
        .select('filename, applied_at, how')
        .order('applied_at', { ascending: false })
        .limit(1)
      if (error) fail(error.message)
      const m = data?.[0]
      if (!m) return unavailableCard(base, 'Brak zapisów wykonanych migracji.')
      const name = String(m.filename)
      return {
        ...base,
        value: name.split('-')[0] || name,
        detail: `${name} (${m.how === 'marked' ? 'oznaczona jako wykonana ręcznie' : m.how === 'baseline' ? 'stan początkowy' : 'automat po scaleniu'}). Błąd migracji widać w komentarzu do scalonego PR.`,
        status: 'ok',
        freshness: 'live',
        updatedAt: (m.applied_at as string | null) ?? null,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać listy migracji.'),
  )
}

async function backupCard(db: Db, now: number): Promise<McCard> {
  const base = {
    key: 'kopie',
    area: 'operacje' as const,
    title: 'Kopia zapasowa',
    source: 'misk_backup_runs (zapisuje sejf kopii po każdej udanej kopii)',
    href: null,
    critical: true,
  }
  return safe(
    async () => {
      const [last, on] = await Promise.all([
        db
          .from('misk_backup_runs')
          .select('finished_at, tier, size_bytes, copies')
          .order('finished_at', { ascending: false })
          .limit(1),
        db.rpc('misk_kopia_sejf_wlaczony'),
      ])
      if (last.error) fail(last.error.message)
      if (on.error) fail(on.error.message)
      const row = (last.data?.[0] ?? null) as Parameters<typeof backupCardState>[0]
      return {
        ...base,
        ...backupCardState(row, on.data === true, now),
        freshness: 'live',
        updatedAt: row?.finished_at ?? null,
      }
    },
    unavailableCard(base, 'Nie udało się odczytać stanu kopii.'),
  )
}

export async function missionControlCards(now = Date.now(), only?: (key: string) => boolean): Promise<McCard[]> {
  const db = createServiceRoleClient()
  const all: [string, () => Promise<McCard>][] = [
    ['crony', () => cronCard(db, now)],
    ['kopie', () => backupCard(db, now)],
    ['naleznosci', () => receivablesCard(db, now)],
    ['bledy', () => userErrorsCard(db, now)],
    ['koszty', () => infraCostCard(db, now)],
    ['firmy', () => companiesCard(db, now)],
    ['onboarding', () => onboardingCard(db, now)],
    ['logowania', () => loginFailuresCard(db, now)],
    ['wejscia', () => superadminAccessCard(db, now)],
    ['migracje', () => migrationsCard(db)],
  ]
  // Karty spoza widoku nawet się nie liczą (Administrator MiSK nie odpytuje dzienników bezpieczeństwa)
  return Promise.all(all.filter(([k]) => !only || only(k)).map(([, f]) => f()))
}
