'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Building2, Calendar, FileText, FileDown, Receipt, Loader2, ArrowRight } from 'lucide-react'
import { JDG_MONTH_STATUS_LABELS, type JDGMonthStatus } from '@/lib/types'
import { monthLabel } from '@/lib/months'

type Row = {
  month: string
  month_status: JDGMonthStatus | null
  confirmed: boolean
  vat: number
  pit: number
  zus: number
  taxes_count: number
  taxes_paid: boolean
  taxes_overdue: boolean
  sales_count: number
  purchases_count: number
}

const pln = (v: number) => new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(v || 0)

function StatusBadge({ row }: { row: Row }) {
  if (row.taxes_overdue) return <Badge className="border-0 bg-red-100 text-red-700">Podatki po terminie</Badge>
  if (row.taxes_paid) return <Badge className="border-0 bg-emerald-100 text-emerald-700">Opłacone</Badge>
  if (row.month_status) {
    return <Badge className="border-0 bg-sky-100 text-sky-700">{JDG_MONTH_STATUS_LABELS[row.month_status] ?? row.month_status}</Badge>
  }
  return <Badge variant="outline">Brak danych</Badge>
}

export default function ClientSettlementsPage() {
  const { activeCompany } = useApp()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!activeCompany?.id) return
    let cancelled = false
    setRows(null)
    setError(null)
    fetch(`/api/client/settlements?company_id=${encodeURIComponent(activeCompany.id)}&months=12`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || `Błąd ${r.status}`)
        if (!cancelled) setRows(j.months)
      })
      .catch(e => !cancelled && setError(e instanceof Error ? e.message : 'Nie udało się wczytać rozliczeń'))
    return () => {
      cancelled = true
    }
  }, [activeCompany?.id])

  if (!activeCompany) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <div className="text-center">
          <Building2 className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
          <h2 className="mb-2 text-xl font-semibold">Brak aktywnej firmy</h2>
          <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
        </div>
      </div>
    )
  }

  const current = rows?.[0]
  const history = rows?.slice(1).filter(r => r.month_status || r.taxes_count || r.sales_count || r.purchases_count) ?? []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Rozliczenia</h1>
        <p className="text-muted-foreground">Historia rozliczeń firmy {activeCompany.name}</p>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{error}</div>
      )}
      {!rows && !error && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </div>
      )}

      {current && (
        <Card className="border-primary/20">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-primary" />
                  Bieżący miesiąc: {monthLabel(current.month)}
                </CardTitle>
                <CardDescription className="mt-1">Kwoty do zapłaty w tym miesiącu wyliczone przez księgową</CardDescription>
              </div>
              <StatusBadge row={current} />
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { label: 'Faktury sprzedaży', value: String(current.sales_count), icon: FileText, tone: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10' },
                { label: 'Zakupy z KSeF', value: String(current.purchases_count), icon: FileDown, tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10' },
                { label: 'VAT', value: current.vat ? pln(current.vat) : '—', icon: Receipt, tone: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10' },
                { label: 'PIT', value: current.pit ? pln(current.pit) : '—', icon: Receipt, tone: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10' },
                { label: 'ZUS', value: current.zus ? pln(current.zus) : '—', icon: Receipt, tone: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10' },
              ].map(({ label, value, icon: Icon, tone }) => (
                <div key={label} className="flex items-center gap-3">
                  <div className={`rounded-xl p-2.5 ${tone}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">{label}</p>
                    <p className="text-lg font-semibold tabular-nums">{value}</p>
                  </div>
                </div>
              ))}
            </div>
            <Link href="/client" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              Szczegóły miesiąca na pulpicie <ArrowRight className="h-4 w-4" />
            </Link>
          </CardContent>
        </Card>
      )}

      {rows && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Historia rozliczeń</h2>
          {history.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-10 text-center">
              <Calendar className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="mt-2 font-medium">Brak wcześniejszych rozliczeń</p>
              <p className="text-sm text-muted-foreground">Kolejne miesiące pojawią się tutaj, gdy księgowa je rozliczy.</p>
            </div>
          ) : (
            history.map(r => (
              <Card key={r.month} className="py-0">
                <CardContent className="py-5">
                  <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                    <div className="flex items-center gap-4">
                      <div className="rounded-xl bg-muted p-3">
                        <Calendar className="h-6 w-6 text-muted-foreground" />
                      </div>
                      <div>
                        <h3 className="font-semibold">{monthLabel(r.month)}</h3>
                        <p className="text-sm text-muted-foreground">
                          {r.sales_count} sprzedaży · {r.purchases_count} zakupów
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-6">
                      {(['vat', 'pit', 'zus'] as const).map(k => (
                        <div key={k} className="text-right">
                          <p className="text-sm uppercase text-muted-foreground">{k}</p>
                          <p className="font-medium tabular-nums">{r[k] ? pln(r[k]) : '—'}</p>
                        </div>
                      ))}
                      <StatusBadge row={r} />
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}
    </div>
  )
}
