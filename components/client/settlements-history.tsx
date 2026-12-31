'use client'

import { APP_LOCALE, HOME_CURRENCY } from '@/lib/country'
import { scrollPageToTop } from '@/lib/page-scroll'
import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Calendar, ChevronRight, History, Loader2 } from 'lucide-react'
import { JDG_MONTH_STATUS_LABELS, type JDGMonthStatus } from '@/lib/types'
import { monthLabel } from '@/lib/months'

type Row = {
  month: string
  month_status: JDGMonthStatus | null
  confirmed: boolean
  vat: number
  pit: number
  cit: number
  zus: number
  taxes_count: number
  taxes_paid: boolean
  taxes_overdue: boolean
  sales_count: number
  purchases_count: number
}
const COLUMN = { vat: 'ПДВ', pit: 'Податок і ВЗ', cit: 'Прибуток', zus: 'ЄСВ' } as const

const pln = (v: number) => new Intl.NumberFormat('uk-UA', { style: 'currency', currency: 'UAH' }).format(v || 0)

function StatusBadge({ row }: { row: Row }) {
  if (row.taxes_overdue) return <Badge className="border-0 bg-red-100 text-red-700">Podatki po terminie</Badge>
  if (row.taxes_paid) return <Badge className="border-0 bg-emerald-100 text-emerald-700">Opłacone</Badge>
  if (row.month_status) {
    return (
      <Badge className="border-0 bg-sky-100 text-sky-700">
        {JDG_MONTH_STATUS_LABELS[row.month_status] ?? row.month_status}
      </Badge>
    )
  }
  return <Badge variant="outline">Brak danych</Badge>
}

/**
 * Historia rozliczeń (12 miesięcy) na pulpicie klienta. Dawniej osobna
 * zakładka „Rozliczenia”. Kliknięcie miesiąca przełącza pulpit na ten miesiąc.
 */
export function SettlementsHistory({
  companyId,
  selectedMonth,
  onSelectMonth,
}: {
  companyId: string
  selectedMonth: string
  onSelectMonth: (month: string) => void
}) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setRows(null)
    setError(null)
    fetch(`/api/client/settlements?company_id=${encodeURIComponent(companyId)}&months=12`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || `Błąd ${r.status}`)
        if (!cancelled) setRows(j.months)
      })
      .catch(e => !cancelled && setError(e instanceof Error ? e.message : 'Nie udało się wczytać rozliczeń'))
    return () => {
      cancelled = true
    }
  }, [companyId])

  const history = rows?.filter(r => r.month_status || r.taxes_count || r.sales_count || r.purchases_count) ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <History className="h-5 w-5 text-primary" />
          Historia rozliczeń
        </CardTitle>
        <CardDescription>Ostatnie 12 miesięcy. Kliknij miesiąc, aby zobaczyć jego szczegóły powyżej.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {error && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
            {error}
          </div>
        )}
        {!rows && !error && (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
          </div>
        )}
        {rows && history.length === 0 && (
          <div className="py-6 text-center text-muted-foreground">
            <Calendar className="mx-auto mb-2 h-8 w-8 opacity-50" />
            <p className="text-sm">Rozliczone miesiące pojawią się tutaj, gdy księgowa je rozliczy.</p>
          </div>
        )}
        {history.map(r => {
          const selected = r.month === selectedMonth
          return (
            <button
              key={r.month}
              type="button"
              onClick={() => {
                onSelectMonth(r.month)
                scrollPageToTop()
              }}
              className={`flex w-full flex-col justify-between gap-3 rounded-xl border p-4 text-left transition-colors hover:bg-muted/50 md:flex-row md:items-center ${
                selected ? 'border-primary/40 bg-primary/[0.04]' : ''
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-muted p-2.5">
                  <Calendar className="h-5 w-5 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-semibold">{monthLabel(r.month)}</p>
                  <p className="text-sm text-muted-foreground">
                    {r.sales_count} sprzedaży · {r.purchases_count} zakupów
                  </p>
                </div>
              </div>
              {/* Kolumny o stałej szerokości: kwoty stoją równo pod nagłówkami we wszystkich wierszach */}
              <div className="flex items-center gap-3 md:gap-4">
                <div className="grid flex-1 grid-cols-4 gap-2 md:w-[30rem] md:flex-none md:gap-4">
                  {(['vat', 'pit', 'cit', 'zus'] as const).map(k => (
                    <div key={k} className="min-w-0 text-right">
                      <p className="truncate text-xs text-muted-foreground" title={COLUMN[k]}>
                        {COLUMN[k]}
                      </p>
                      <p className="truncate text-sm font-medium tabular-nums md:text-base">{r[k] ? pln(r[k]) : '—'}</p>
                    </div>
                  ))}
                </div>
                <div className="hidden w-40 justify-end md:flex">
                  <StatusBadge row={r} />
                </div>
                <ChevronRight className="hidden h-4 w-4 shrink-0 text-muted-foreground md:block" />
              </div>
              <div className="md:hidden">
                <StatusBadge row={r} />
              </div>
            </button>
          )
        })}
      </CardContent>
    </Card>
  )
}
