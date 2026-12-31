'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { CountryRow, countryTotals } from '@/lib/country-stats/core'
import { APP_LOCALE } from '@/lib/country'

type Totals = ReturnType<typeof countryTotals>

const num = (n: number) => n.toLocaleString(APP_LOCALE)
const money = (n: number, cur: string) =>
  cur
    ? n.toLocaleString(APP_LOCALE, { style: 'currency', currency: cur, maximumFractionDigits: 2 })
    : n.toLocaleString(APP_LOCALE)

/** Panel superadmina → „Kraje”: firmy, osoby i polecenia w każdej wersji MiSK (PL, SK, UA, BE, DE). */
export default function NimdaCountriesPage() {
  const [rows, setRows] = useState<CountryRow[] | null>(null)
  const [totals, setTotals] = useState<Totals | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await fetch('/api/nimda/kraje', { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.error || 'Błąd')
      setRows(d.rows)
      setTotals(d.totals)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const missing = (rows ?? []).filter(r => r.status !== 'ok')

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link aria-label="Wstecz" href="/nimda">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold text-white">Kraje</h1>
            <p className="text-sm text-zinc-400">
              Ile firm i osób jest w każdej wersji MiSK. Każda wersja ma osobną bazę – pozostałe wersje oddają tu tylko
              liczby (bez nazw firm i danych osób).
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void load()}>
          <RefreshCw className={`mr-1 h-4 w-4 ${busy ? 'animate-spin' : ''}`} /> Odśwież
        </Button>
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {!rows && !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />}

      {totals && (
        <div className="grid gap-3 sm:grid-cols-4">
          <Card label="Firmy razem" value={num(totals.companies)} hint={`+${num(totals.companiesNew30)} w 30 dni`} />
          <Card label="Osoby razem" value={num(totals.users)} hint={`+${num(totals.usersNew30)} w 30 dni`} />
          <Card label="Aktywne osoby (30 dni)" value={num(totals.activeUsers30)} hint="logowały się w 30 dni" />
          <Card
            label="Polecenia razem"
            value={num(totals.referrals)}
            hint={`z ${totals.answered} z ${rows?.length ?? 0} wersji`}
          />
        </div>
      )}

      {rows && (
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-sm text-zinc-300">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="p-2">Kraj</th>
                <th className="p-2 text-right">Firmy</th>
                <th className="p-2 text-right">Nowe firmy (30 dni)</th>
                <th className="p-2 text-right">Osoby</th>
                <th className="p-2 text-right">Nowe osoby (30 dni)</th>
                <th className="p-2 text-right">Aktywne (30 dni)</th>
                <th className="p-2 text-right">Polecenia / polecający</th>
                <th className="p-2 text-right">Prowizje naliczone</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.code} className="border-t border-zinc-800">
                  <td className="p-2">
                    <span className="font-medium text-white">{r.name}</span>{' '}
                    <span className="text-xs text-zinc-500">{r.code}</span>
                    {r.status === 'ok' && r.local && (
                      <Badge variant="secondary" className="ml-2">
                        ta wersja
                      </Badge>
                    )}
                  </td>
                  {r.status === 'ok' ? (
                    <>
                      <td className="p-2 text-right font-medium text-white">{num(r.stats.companies)}</td>
                      <td className="p-2 text-right">{num(r.stats.companiesNew30)}</td>
                      <td className="p-2 text-right font-medium text-white">{num(r.stats.users)}</td>
                      <td className="p-2 text-right">{num(r.stats.usersNew30)}</td>
                      <td className="p-2 text-right">{num(r.stats.activeUsers30)}</td>
                      <td className="p-2 text-right">
                        {num(r.stats.referrals)} / {num(r.stats.referrers)}
                      </td>
                      <td className="p-2 text-right whitespace-nowrap">
                        {money(r.stats.commissions, r.stats.currency)}
                      </td>
                    </>
                  ) : (
                    <td colSpan={7} className="p-2 text-zinc-500">
                      <Badge variant={r.status === 'error' ? 'destructive' : 'outline'} className="mr-2">
                        {r.status === 'error' ? 'Błąd' : 'Niepołączona'}
                      </Badge>
                      {r.message}
                    </td>
                  )}
                  <td className="p-2 text-right">
                    <a
                      href={`${r.url}/nimda`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-zinc-400 underline"
                    >
                      Otwórz <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {missing.length > 0 && (
        <p className="text-xs text-zinc-500">
          Wersja pokazuje się, gdy ma u siebie tę funkcję (przychodzi z synchronizacją) i ten sam sekret
          MISK_STATS_TOKEN w ustawieniach Vercela. Firmy bez kont demo, usuniętych i firmy MiSK; osoby bez kont demo.
        </p>
      )}
    </div>
  )
}

function Card({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 p-3">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="text-2xl font-semibold text-white">{value}</p>
      <p className="text-xs text-zinc-500">{hint}</p>
    </div>
  )
}
