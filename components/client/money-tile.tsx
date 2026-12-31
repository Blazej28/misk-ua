'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, Landmark } from 'lucide-react'
import { TileState } from '@/components/client/tile-state'
import { APP_LOCALE } from '@/lib/country'
import type { MoneySummary } from '@/lib/bank/money-summary'

const money = (v: number, currency = 'UAH') =>
  (Number(v) || 0).toLocaleString(APP_LOCALE, { style: 'currency', currency })
const plDate = (d: string) => new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString(APP_LOCALE)
const rachunekWord = (n: number) =>
  n === 1 ? 'rachunek' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'rachunki' : 'rachunków'

type Data = ({ hidden: false } & MoneySummary) | { hidden: true }

/**
 * Kafel „Pieniądze na rachunkach” w karcie „Co trzeba zrobić” na Panelu klienta (od 17.12.2026):
 * suma sald rachunków firmy (saldo z banku albo z wyciągów w MiSK). Klik otwiera Pieniądze → Rachunki firmy.
 * Widzi go osoba, która w Rachunkach firmy widzi saldo (Właściciel, uprawnienie „Saldo rachunku”).
 */
export function MoneyTile({ companyId }: { companyId: string }) {
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    setData(null)
    setFailed(false)
    fetch(`/api/client/money?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      // 403: ta osoba nie widzi sald, więc kafla nie ma; inny błąd pokazujemy
      .then(r => (r.ok ? r.json() : r.status === 403 ? { hidden: true } : null))
      .then(j => {
        if (!alive) return
        if (!j) setFailed(true)
        else setData(j as Data)
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [companyId])

  if (failed) return <TileState label="Pieniądze na rachunkach" failed />
  if (data?.hidden || (data && data.accounts.length === 0)) return null
  if (!data) return <TileState label="Pieniądze na rachunkach" failed={false} />

  const counted = data.accounts.length - data.withoutBalance
  const details = data.accounts
    .map(
      a =>
        `${a.name}: ${a.amount == null ? 'brak salda' : money(a.amount, a.currency)}${a.source === 'misk' ? ' (wg wyciągów)' : ''}`,
    )
    .join('\n')
  return (
    <Link
      href="/invoices/bank/accounts"
      title={details}
      className="group flex w-full items-center gap-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-left ring-1 ring-white/10 transition-colors hover:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[oklch(0.72_0.12_240)] to-[oklch(0.55_0.14_260)] text-white">
        <Landmark className="h-4 w-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="whitespace-nowrap text-sm font-semibold text-white">Pieniądze na rachunkach</span>
          <span className="whitespace-nowrap text-sm font-bold tabular-nums text-white">
            {counted ? money(data.totalPln) : '—'}
          </span>
        </span>
        <span className="truncate text-xs text-white/60">
          {counted === 0
            ? 'Brak salda – wgraj wyciąg albo połącz bank'
            : `${counted} ${rachunekWord(counted)}${data.oldest ? ` · stan na ${plDate(data.oldest)}` : ''}`}
          {data.foreign.map(f => ` · ${money(f.amount, f.currency)}`).join('')}
          {data.withoutBalance > 0 && counted > 0 ? ` · ${data.withoutBalance} bez salda` : ''}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-white/50 transition-transform group-hover:translate-x-0.5 group-hover:text-white" />
    </Link>
  )
}
