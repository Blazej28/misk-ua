import type { referralSummary } from '@/lib/referral-program/server'

type Summary = Awaited<ReturnType<typeof referralSummary>>

/**
 * Przykładowe polecenia na ekranie „Program polecający” w testowych panelach superadmina.
 * Tylko do pokazania: nic nie trafia do tabel poleceń, więc prawdziwe salda i rozliczenia prowizji się nie zmieniają.
 */
export function withReferralSample(s: Summary, today = new Date()): Summary {
  const month = (n: number) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - n, 1)).toISOString().slice(0, 7)
  const level1: Summary['level1'] = [
    {
      name: 'Przykładowe Studio sp. z o.o.',
      kind: 'company',
      months: 5,
      status: 'active',
      amount: 74.5,
      lastMonth: 14.9,
    },
    { name: 'Biuro Rachunkowe Demo', kind: 'office', months: 4, status: 'active', amount: 119.6, lastMonth: 29.9 },
    { name: 'Fikcyjny Warsztat', kind: 'company', months: 2, status: 'active', amount: 15.8, lastMonth: 7.9 },
  ].map(({ months, ...r }) => ({ ...r, partnerUntil: null, since: `${month(months)}-12` })) as Summary['level1']
  const months = [1, 2, 3, 4].map(n => ({
    month: month(n),
    l1: 52.7 - n * 2.3,
    l2: 11.4 - n,
    l3: 3.2,
    used: n === 2 ? 60 : 0,
  }))
  const sum = (f: (m: (typeof months)[number]) => number) =>
    Math.round(months.reduce((a, m) => a + f(m), 0) * 100) / 100
  const earned = sum(m => m.l1 + m.l2 + m.l3)
  const used = sum(m => m.used)
  return {
    ...s,
    balance: { earned, used, balance: Math.round((earned - used) * 100) / 100 },
    currency: s.currency || 'UAH',
    level1,
    level2: [
      { kind: 'company', amount: 21.6 },
      { kind: 'company', amount: 14 },
    ],
    level3: [{ kind: 'company', amount: 12.8 }],
    months,
  }
}
