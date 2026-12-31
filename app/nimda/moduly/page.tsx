'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ModuleUsageReport } from '@/lib/modules/usage-server'
import { suggestModulePrice } from '@/lib/modules/usage-core'

/**
 * Panel superadmina → „Użycie modułów”: ile firm ma moduł, ile go naprawdę używa, ile czasu i AI zużywa,
 * ile to kosztuje i propozycja ceny modułu (koszt na aktywną firmę × narzut).
 */

const thisMonth = () => new Date().toISOString().slice(0, 7)
const shiftMonth = (m: string, delta: number) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1 + delta, 1)).toISOString().slice(0, 7)
}
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString(APP_LOCALE, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
const num = (n: number, d = 0) => n.toLocaleString(APP_LOCALE, { maximumFractionDigits: d })
const zl = (n: number) => `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`

export default function NimdaModuleUsagePage() {
  const [month, setMonth] = useState(thisMonth)
  const [data, setData] = useState<ModuleUsageReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [markup, setMarkup] = useState('3')
  const [minPrice, setMinPrice] = useState('10')

  const load = useCallback(async (m: string) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/nimda/moduly-uzycie?month=${m}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Nie udało się pobrać danych')
      setData(json as ModuleUsageReport)
    } catch (e) {
      setError((e as Error).message)
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(month)
  }, [month, load])

  const opts = { markup: Number(markup.replace(',', '.')), minPrice: Number(minPrice.replace(',', '.')) }

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4">
      <Link href="/nimda" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="h-4 w-4" /> Panel
      </Link>
      <div>
        <h1 className="text-2xl font-semibold">Użycie modułów</h1>
        <p className="text-sm text-muted-foreground">
          Ile firm ma moduł włączony, ile naprawdę go używa, ile czasu i AI zużywa i ile to nas kosztuje. Bez firm demo.
          Koszty wspólne (serwery, baza, inne z „Koszt własny MiSK”) dzielimy według udziału w czasie spędzonym w
          programie. Propozycja ceny = koszt na aktywną firmę × narzut, w górę do pełnych 5 zł – to punkt wyjścia do
          decyzji, nie cena do publikacji.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label="Poprzedni miesiąc"
            onClick={() => setMonth(m => shiftMonth(m, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-40 text-center font-medium">{monthLabel(month)}</span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Następny miesiąc"
            disabled={month >= thisMonth()}
            onClick={() => setMonth(m => shiftMonth(m, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <label className="text-sm">
          Narzut (×)
          <Input className="w-24" inputMode="decimal" value={markup} onChange={e => setMarkup(e.target.value)} />
        </label>
        <label className="text-sm">
          Cena minimalna (zł)
          <Input className="w-28" inputMode="decimal" value={minPrice} onChange={e => setMinPrice(e.target.value)} />
        </label>
        <Button variant="outline" onClick={() => void load(month)} disabled={loading}>
          {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
          Odśwież
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {data && !data.activity_available && (
        <p className="text-sm text-amber-700">Brak tabeli aktywności – czas i wejścia są puste.</p>
      )}

      {data && (
        <>
          <p className="text-sm text-muted-foreground">
            Firm: {num(data.companies)} · czas w programie: {num(data.total_hours, 1)} h · koszty wspólne do podziału:{' '}
            {zl(data.pool_pln)}
          </p>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="p-2">Moduł</th>
                  <th className="p-2 text-right">Włączony w firmach</th>
                  <th className="p-2 text-right">Używa firm</th>
                  <th className="p-2 text-right">Osób</th>
                  <th className="p-2 text-right">Wejść</th>
                  <th className="p-2 text-right">Czas (h)</th>
                  <th className="p-2 text-right">Udział w czasie</th>
                  <th className="p-2 text-right">AI (tys. tokenów)</th>
                  <th className="p-2 text-right">Koszt AI</th>
                  <th className="p-2 text-right">Koszty wspólne</th>
                  <th className="p-2 text-right">Koszt na firmę</th>
                  <th className="p-2 text-right">Propozycja ceny / mies.</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map(r => {
                  const price = suggestModulePrice(r, opts)
                  return (
                    <tr key={r.key} className="border-t">
                      <td className="p-2 font-medium">{r.label}</td>
                      <td className="p-2 text-right">{num(r.enabled_companies)}</td>
                      <td className="p-2 text-right">{num(r.active_companies)}</td>
                      <td className="p-2 text-right">{num(r.active_users)}</td>
                      <td className="p-2 text-right">{num(r.visits)}</td>
                      <td className="p-2 text-right">{num(r.hours, 1)}</td>
                      <td className="p-2 text-right">{num(r.time_share * 100, 1)}%</td>
                      <td className="p-2 text-right">{num(r.ai_tokens / 1000, 1)}</td>
                      <td className="p-2 text-right">{zl(r.ai_pln)}</td>
                      <td className="p-2 text-right">{zl(r.shared_pln)}</td>
                      <td className="p-2 text-right">{r.cost_per_company === null ? '–' : zl(r.cost_per_company)}</td>
                      <td className="p-2 text-right font-medium">
                        {price === null ? (r.key === 'core' ? 'w abonamencie' : 'brak użycia') : `${num(price)} zł`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
