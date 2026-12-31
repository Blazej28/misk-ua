'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  bySource,
  shiftDay,
  sumRows,
  trafficSourceLabel,
  type TrafficRow,
  type TrafficTotals,
} from '@/lib/site-traffic/core'

interface Data {
  today: string
  days: number
  rows: TrafficRow[]
  accountsByDay: Record<string, number>
}

const PERIODS = [
  { days: 7, label: '7 dni' },
  { days: 30, label: '30 dni' },
  { days: 90, label: '90 dni' },
  { days: 365, label: 'Rok' },
]

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–')
const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(APP_LOCALE, { weekday: 'short', day: 'numeric', month: 'numeric' })

function Funnel({ title, t, accounts }: { title: string; t: TrafficTotals; accounts: number }) {
  const steps: [string, number, string][] = [
    ['Odwiedzający', t.visitors, `${t.views} wejść na strony`],
    ['Kliknęli „Załóż konto” / polecenie / demo', t.clickers, pct(t.clickers, t.visitors) + ' odwiedzających'],
    ['Zaczęli wypełniać rejestrację', t.starters, pct(t.starters, t.visitors) + ' odwiedzających'],
    ['Zarejestrowali się', t.signups, pct(t.signups, t.visitors) + ' odwiedzających'],
  ]
  return (
    <Card className="border-zinc-800 bg-zinc-900">
      <CardContent className="space-y-3 py-4">
        <p className="text-sm font-semibold text-zinc-300">{title}</p>
        {steps.map(([label, n, sub]) => (
          <div key={label}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm text-zinc-400">{label}</span>
              <span className="text-2xl font-bold tabular-nums text-white">{n}</span>
            </div>
            <p className="text-right text-xs text-zinc-400">{sub}</p>
          </div>
        ))}
        <p className="border-t border-zinc-800 pt-2 text-xs text-zinc-400">
          Wszystkie nowe konta (także z zaproszeń i WhatsAppa): {accounts}
        </p>
      </CardContent>
    </Card>
  )
}

export default function TrafficReportPage() {
  const [days, setDays] = useState(30)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    const r = await fetch(`/api/nimda/ruch?dni=${days}`, { cache: 'no-store' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.success) {
      setError(j.error ?? 'Nie udało się wczytać raportu')
      return
    }
    setData(j)
  }, [days])
  useEffect(() => {
    void load()
  }, [load])

  const view = useMemo(() => {
    if (!data) return null
    const { today, rows, accountsByDay } = data
    const acc = (from: string) =>
      Object.entries(accountsByDay)
        .filter(([d]) => d >= from && d <= today)
        .reduce((s, [, n]) => s + n, 0)
    const from = shiftDay(today, data.days - 1)
    const daily: { day: string; t: TrafficTotals }[] = []
    for (let i = 0; i < Math.min(data.days, 60); i++) {
      const d = shiftDay(today, i)
      daily.push({ day: d, t: sumRows(rows, d, d) })
    }
    const maxV = Math.max(1, ...daily.map(x => x.t.visitors))
    return {
      today: { t: sumRows(rows, today, today), a: acc(today) },
      week: { t: sumRows(rows, shiftDay(today, 6), today), a: acc(shiftDay(today, 6)) },
      period: { t: sumRows(rows, from, today), a: acc(from) },
      sources: bySource(rows, from, today),
      daily,
      maxV,
    }
  }, [data])

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/nimda" aria-label="Wróć do panelu superadmina" className="text-zinc-400 hover:text-white">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-white">Wejścia i rejestracje</h1>
            <p className="text-sm text-zinc-400">
              Ile osób weszło na stronę, ile kliknęło w rejestrację, ile zaczęło ją wypełniać i ile się zarejestrowało –
              razem ze źródłem. Liczymy tylko niezalogowanych, bez robotów i bez cookies (osoba liczy się osobno w
              każdym dniu). Dane od 18.12.2026.
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={load} className="border-zinc-700 bg-zinc-900 text-zinc-200">
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!view ? (
        !error && <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Funnel title="Dziś" t={view.today.t} accounts={view.today.a} />
            <Funnel title="Ostatnie 7 dni" t={view.week.t} accounts={view.week.a} />
            <Funnel title={`Ostatnie ${data!.days} dni`} t={view.period.t} accounts={view.period.a} />
          </div>

          <div className="flex flex-wrap gap-2">
            {PERIODS.map(p => (
              <Button
                key={p.days}
                size="sm"
                variant={days === p.days ? 'default' : 'outline'}
                className={days === p.days ? '' : 'border-zinc-700 bg-zinc-900 text-zinc-300'}
                onClick={() => setDays(p.days)}
              >
                {p.label}
              </Button>
            ))}
          </div>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardContent className="overflow-x-auto py-4">
              <p className="mb-3 text-sm font-semibold text-zinc-300">Skąd przyszli (ostatnie {data!.days} dni)</p>
              {view.sources.length === 0 ? (
                <p className="text-sm text-zinc-400">Brak wejść w tym okresie.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-zinc-400">
                    <tr>
                      <th className="py-1 pr-3 font-normal">Źródło</th>
                      <th className="py-1 pr-3 text-right font-normal">Odwiedzający</th>
                      <th className="py-1 pr-3 text-right font-normal">Kliknęli</th>
                      <th className="py-1 pr-3 text-right font-normal">Zaczęli rejestrację</th>
                      <th className="py-1 text-right font-normal">Zarejestrowani</th>
                    </tr>
                  </thead>
                  <tbody className="text-zinc-200">
                    {view.sources.map(([s, t]) => (
                      <tr key={s} className="border-t border-zinc-800">
                        <td className="py-1.5 pr-3">{trafficSourceLabel(s)}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{t.visitors}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{t.clickers}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{t.starters}</td>
                        <td className="py-1.5 text-right tabular-nums">{t.signups}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900">
            <CardContent className="overflow-x-auto py-4">
              <p className="mb-3 text-sm font-semibold text-zinc-300">Dzień po dniu</p>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-zinc-400">
                  <tr>
                    <th className="py-1 pr-3 font-normal">Dzień</th>
                    <th className="w-1/3 py-1 pr-3 font-normal">Odwiedzający</th>
                    <th className="py-1 pr-3 text-right font-normal">Kliknęli</th>
                    <th className="py-1 pr-3 text-right font-normal">Zaczęli</th>
                    <th className="py-1 text-right font-normal">Zarejestrowani</th>
                  </tr>
                </thead>
                <tbody className="text-zinc-200">
                  {view.daily.map(({ day, t }) => (
                    <tr key={day} className="border-t border-zinc-800">
                      <td className="whitespace-nowrap py-1.5 pr-3 text-zinc-400">{dayLabel(day)}</td>
                      <td className="py-1.5 pr-3">
                        <div className="flex items-center gap-2">
                          <div
                            className="h-2 rounded bg-emerald-500"
                            style={{ width: `${(t.visitors / view.maxV) * 100}%`, minWidth: t.visitors ? 4 : 0 }}
                          />
                          <span className="tabular-nums">{t.visitors}</span>
                        </div>
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{t.clickers}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{t.starters}</td>
                      <td className="py-1.5 text-right tabular-nums">{t.signups}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <p className="text-xs text-zinc-400">
            Żeby rozróżniać posty i reklamy, dodawaj do linku oznaczenie, np.{' '}
            <code className="text-zinc-300">
              www.mojasuperksiegowa.pl/register?utm_source=facebook&amp;utm_campaign=grudzien
            </code>
            . Bez oznaczenia źródło rozpoznajemy po stronie, z której ktoś przyszedł (Facebook, Google…), a link
            polecający /p/KOD jako „Link polecający”. Ten sam raport podaje MiSKa na WhatsAppie: „SA ile osób weszło na
            stronę w tym tygodniu”.
          </p>
        </>
      )}
    </div>
  )
}
