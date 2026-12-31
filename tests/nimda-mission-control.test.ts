import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import vercelConfig from '@/vercel.json'
import {
  backupCardState,
  cronCardStatus,
  cronIntervalMs,
  cronJobFromPath,
  cronSchedule,
  formatMoneyByCurrency,
  isStale,
  overallStatus,
  sortCards,
  summarizeCrons,
  summarizeInfraCosts,
  summarizeReceivables,
  thresholdStatus,
  unavailableCard,
  type McCard,
} from '@/lib/nimda/mission-control'
import type { CronHeartbeat } from '@/lib/cron/heartbeat-core'

const MIN = 60_000
const HOUR = 60 * MIN
const NOW = Date.parse('2026-12-17T12:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()

function hb(job: string, p: Partial<CronHeartbeat>): CronHeartbeat {
  return {
    job,
    last_started_at: null,
    last_finished_at: null,
    last_duration_ms: null,
    last_status: null,
    last_ok_at: null,
    last_error_at: null,
    last_error: null,
    ...p,
  }
}

describe('Centrum dowodzenia: harmonogram cronów', () => {
  it('odstęp z wyrażeń używanych w vercel.json', () => {
    expect(cronIntervalMs('*/10 * * * *')).toBe(10 * MIN)
    expect(cronIntervalMs('20 * * * *')).toBe(HOUR)
    expect(cronIntervalMs('15 */6 * * *')).toBe(6 * HOUR)
    expect(cronIntervalMs('0 7 * * *')).toBe(24 * HOUR)
    expect(cronIntervalMs('0 3,15 * * *')).toBe(12 * HOUR)
    expect(cronIntervalMs('0 1,5 * * *')).toBe(20 * HOUR)
    expect(cronIntervalMs('0 7 * * 1')).toBeNull()
    expect(cronIntervalMs('zły')).toBeNull()
  })

  it('nazwa zadania z trasy (z parametrami)', () => {
    expect(cronJobFromPath('/api/cron/ksef-xml?trigger=hourly')).toBe('ksef-xml')
    expect(cronJobFromPath('/api/inne')).toBeNull()
  })

  it('każdy cron z vercel.json ma rozpoznany odstęp (nowy format = popraw parser)', () => {
    const crons = (vercelConfig as { crons: { path: string; schedule: string }[] }).crons
    const s = cronSchedule(crons)
    expect(s.size).toBe(new Set(crons.map(c => cronJobFromPath(c.path))).size)
  })

  it('błąd i przerwanie = alert, zaległy przebieg = do sprawdzenia, brak zapisu = niesprawdzone (nie alert)', () => {
    const schedule = new Map([
      ['daily', 24 * HOUR],
      ['bank-sync', 6 * HOUR],
      ['kompendium', 10 * MIN],
      ['nowy', HOUR],
    ])
    const rows = [
      hb('daily:kadry', {
        last_started_at: iso(NOW - 5 * HOUR),
        last_finished_at: iso(NOW - 5 * HOUR + MIN),
        last_status: 'error',
        last_ok_at: iso(NOW - 29 * HOUR),
      }),
      hb('daily:ksef', {
        last_started_at: iso(NOW - 5 * HOUR),
        last_finished_at: iso(NOW - 5 * HOUR + MIN),
        last_status: 'ok',
        last_ok_at: iso(NOW - 5 * HOUR + MIN),
      }),
      hb('bank-sync', {
        last_started_at: iso(NOW - 20 * MIN),
        last_finished_at: iso(NOW - 7 * HOUR),
        last_status: 'ok',
        last_ok_at: iso(NOW - 7 * HOUR),
      }),
      hb('kompendium', {
        last_started_at: iso(NOW - 2 * HOUR),
        last_finished_at: iso(NOW - 2 * HOUR + MIN),
        last_status: 'ok',
        last_ok_at: iso(NOW - 2 * HOUR + MIN),
      }),
    ]
    const s = summarizeCrons(rows, schedule, NOW)
    expect(s.failing).toEqual(['daily:kadry'])
    expect(s.interrupted).toEqual(['bank-sync'])
    // daily ma udaną część 5 h temu → nie zaległe; kompendium co 10 min, ostatnio OK 2 h temu → zaległe
    expect(s.stale).toEqual(['kompendium'])
    expect(s.neverSeen).toEqual(['nowy'])
    expect(cronCardStatus(s)).toBe('alert')
    expect(cronCardStatus({ ...s, failing: [], interrupted: [] })).toBe('alert')
    expect(cronCardStatus({ ...s, failing: [], interrupted: [], stale: [] })).toBe('ok')
  })
})

describe('Centrum dowodzenia: należności MiSK (niezależne liczenie)', () => {
  const today = '2026-12-17'
  it('liczy tylko wystawione i niezapłacone; szkice osobno; anulowane i zapłacone pomija', () => {
    const s = summarizeReceivables(
      [
        {
          status: 'issued',
          payment_status: 'unpaid',
          due_date: '2026-12-10',
          gross_total: 123,
          paid_amount: 0,
          currency: 'PLN',
        },
        {
          status: 'issued',
          payment_status: 'partial',
          due_date: '2026-12-31',
          gross_total: '246.00',
          paid_amount: '46.00',
          currency: 'PLN',
        },
        {
          status: 'issued',
          payment_status: 'unpaid',
          due_date: '2026-12-01',
          gross_total: 10,
          paid_amount: 0,
          currency: 'eur',
        },
        {
          status: 'issued',
          payment_status: 'paid',
          due_date: '2026-11-01',
          gross_total: 999,
          paid_amount: 999,
          currency: 'PLN',
        },
        {
          status: 'cancelled',
          payment_status: 'unpaid',
          due_date: '2026-11-01',
          gross_total: 500,
          paid_amount: 0,
          currency: 'PLN',
        },
        {
          status: 'draft',
          payment_status: 'unpaid',
          due_date: null,
          gross_total: 100,
          paid_amount: 0,
          currency: 'PLN',
        },
        // nadpłata nie daje ujemnej należności
        {
          status: 'issued',
          payment_status: 'partial',
          due_date: '2026-12-01',
          gross_total: 50,
          paid_amount: 60,
          currency: 'PLN',
        },
      ],
      today,
    )
    expect(s.openCount).toBe(3)
    expect(s.openByCurrency).toEqual({ PLN: 323, EUR: 10 })
    expect(s.overdueCount).toBe(2)
    expect(s.overdueByCurrency).toEqual({ PLN: 123, EUR: 10 })
    expect(s.drafts).toBe(1)
  })

  it('termin dzisiaj nie jest po terminie', () => {
    const s = summarizeReceivables(
      [
        {
          status: 'issued',
          payment_status: 'unpaid',
          due_date: today,
          gross_total: 1,
          paid_amount: 0,
          currency: 'PLN',
        },
      ],
      today,
    )
    expect(s.overdueCount).toBe(0)
  })

  it('kwoty po polsku, waluty osobno, bez przeliczania', () => {
    expect(formatMoneyByCurrency({ PLN: 1234.5, EUR: 10 })).toBe('10,00 EUR · 1 234,50 PLN')
    expect(formatMoneyByCurrency({})).toBe('0,00 PLN')
    expect(formatMoneyByCurrency({ PLN: 1234567.891 })).toBe('1 234 567,89 PLN')
  })
})

describe('Centrum dowodzenia: koszty, progi, kolejność', () => {
  it('suma kosztów i świeżość', () => {
    const s = summarizeInfraCosts([
      { day: '2026-12-01', provider: 'vercel', amount_usd: '1.10', updated_at: '2026-12-02T03:00:00Z' },
      { day: '2026-12-16', provider: 'anthropic', amount_usd: 2.255, updated_at: '2026-12-17T03:00:00Z' },
      { day: '2026-12-16', provider: 'vercel', amount_usd: null, updated_at: null },
    ])
    expect(s).toEqual({ totalUsd: 3.36, providers: 2, lastUpdated: '2026-12-17T03:00:00.000Z', lastDay: '2026-12-16' })
    expect(isStale(s.lastUpdated, 36 * HOUR, NOW)).toBe(false)
    expect(isStale(null, 36 * HOUR, NOW)).toBe(true)
  })

  it('progi', () => {
    expect(thresholdStatus(0, 20, 100)).toBe('ok')
    expect(thresholdStatus(20, 20, 100)).toBe('warn')
    expect(thresholdStatus(100, 20, 100)).toBe('alert')
  })

  it('brak danych to null, nie zero', () => {
    const c = unavailableCard({ key: 'x', area: 'operacje', title: 'X', source: 's', href: '/nimda' }, 'brak')
    expect(c.value).toBeNull()
    expect(c.status).toBe('unavailable')
    expect(c.freshness).toBe('unavailable')
  })

  it('najpierw alerty, ogólny stan = najgorszy', () => {
    const mk = (key: string, status: McCard['status']): McCard => ({
      key,
      area: 'operacje',
      title: key,
      value: '1',
      detail: '',
      status,
      freshness: 'live',
      source: '',
      updatedAt: null,
      href: '/nimda',
    })
    const cards = [mk('a', 'ok'), mk('b', 'unavailable'), mk('c', 'alert'), mk('d', 'warn')]
    expect(sortCards(cards).map(c => c.key)).toEqual(['c', 'd', 'b', 'a'])
    expect(overallStatus(cards)).toBe('alert')
    expect(overallStatus([mk('a', 'ok'), mk('b', 'unavailable')])).toBe('ok')
    expect(overallStatus([mk('b', 'unavailable')])).toBe('unavailable')
  })
})

describe('Centrum dowodzenia: widok Administratora MiSK (firma MiSK)', () => {
  it('bez kart bezpieczeństwa i z przejściami tylko do ekranów /misk/…', async () => {
    const { forMiskAdmin, isMiskAdminCard } = await import('@/lib/nimda/mission-control')
    const mk = (key: string, href: string): McCard => ({
      key,
      area: 'operacje',
      title: key,
      value: '1',
      detail: '',
      status: 'ok',
      freshness: 'live',
      source: '',
      updatedAt: null,
      href,
    })
    const all = [
      'crony',
      'naleznosci',
      'bledy',
      'koszty',
      'firmy',
      'onboarding',
      'logowania',
      'wejscia',
      'migracje',
    ].map(k => mk(k, `/nimda/${k}`))
    const out = forMiskAdmin(all)
    expect(out.map(c => c.key)).not.toContain('logowania')
    expect(out.map(c => c.key)).not.toContain('wejscia')
    expect(isMiskAdminCard('wejscia')).toBe(false)
    for (const c of out) expect(c.href === null || c.href.startsWith('/misk/')).toBe(true)
    expect(out.find(c => c.key === 'naleznosci')?.href).toBe('/misk/obsluga?tab=packages')
  })

  it('API: Administrator MiSK zawsze dostaje widok MiSK (bez ?widok)', () => {
    const src = readFileSync('app/api/nimda/centrum/route.ts', 'utf8')
    expect(src).toMatch(/requireServiceAccess\(\)/)
    expect(src).toMatch(/const misk = !guard\.superAdmin \|\|/)
  })
})

describe('Centrum dowodzenia: kopia zapasowa', () => {
  const run = (h: number) => ({ finished_at: iso(NOW - h * HOUR), tier: '6h', size_bytes: 50 * 1024 ** 2, copies: 2 })
  it('świeża – w porządku, po 8 h – uwaga, po 26 h – alarm', () => {
    expect(backupCardState(run(3), true, NOW)).toMatchObject({ status: 'ok', value: '3 h temu' })
    expect(backupCardState(run(9), true, NOW).status).toBe('warn')
    expect(backupCardState(run(27), true, NOW).status).toBe('alert')
  })
  it('brak kopii to alarm z powodem: sejf nieuruchomiony albo bez pierwszej kopii', () => {
    expect(backupCardState(null, false, NOW)).toMatchObject({ status: 'alert', value: 'Brak' })
    expect(backupCardState(null, false, NOW).detail).toContain('nie jest uruchomiony')
    expect(backupCardState(null, true, NOW).detail).toContain('Sejf jest włączony')
  })
})
