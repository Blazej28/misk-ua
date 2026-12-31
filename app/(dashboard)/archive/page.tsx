'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Archive, Loader2, Lock, LockOpen, Search } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useApp } from '@/lib/context'
import type { MonthTotals } from '@/lib/closing/state'

interface Closing {
  id: string
  month: string
  status: 'closed' | 'reopened'
  closed_at: string
  closed_by_name: string | null
  reopened_at: string | null
  snapshot: Partial<MonthTotals>
}

const MONTHS = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
]
const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const zl = (n?: number) =>
  `${Number(n ?? 0).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`

/** Archiwum: zamknięte miesiące firmy z wynikiem z chwili zamknięcia; klik otwiera Rozliczenie miesiąca z dokumentami. */
export default function ArchivePage() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [rows, setRows] = useState<Closing[] | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    if (!cid) return
    let alive = true
    setRows(null)
    fetch(`/api/closing?company_id=${cid}&list=1`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { closings: [] }))
      .then(j => alive && setRows(j.closings ?? []))
      .catch(() => alive && setRows([]))
    return () => {
      alive = false
    }
  }, [cid])

  if (!cid) return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę u góry, żeby zobaczyć archiwum.</p>
  const t = q.trim().toLowerCase()
  const shown = (rows ?? []).filter(
    r => !t || label(r.month).includes(t) || r.month.includes(t) || (r.closed_by_name ?? '').toLowerCase().includes(t),
  )

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Archive className="h-6 w-6" /> Archiwum
        </h1>
        <p className="text-sm text-muted-foreground">
          Zamknięte miesiące firmy {activeCompany?.name} z wynikiem zapisanym w chwili zamknięcia. Kliknij miesiąc, żeby
          otworzyć jego rozliczenie z fakturami i dokumentami.
        </p>
      </div>
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Zamknięte okresy</CardTitle>
          <CardDescription>
            Miesiąc zamykasz w Rozliczeniu miesiąca przyciskiem zamknięcia. Faktury z poprzedniego programu są na liście
            Faktury → „Sprzedaż (wystawione)” ze znacznikiem „import”.
          </CardDescription>
          <div className="relative mt-2">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Szukaj w archiwum…" value={q} onChange={e => setQ(e.target.value)} className="pl-8" />
          </div>
        </CardHeader>
        <CardContent>
          {rows === null ? (
            <p className="py-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              Wczytywanie…
            </p>
          ) : shown.length === 0 ? (
            <div className="space-y-2 py-6 text-sm text-muted-foreground">
              <p>{rows.length ? 'Nic nie pasuje do wyszukiwania.' : 'Nie ma jeszcze zamkniętych miesięcy.'}</p>
              <Button size="sm" variant="outline" asChild>
                <Link href="/rozliczenie">Przejdź do Rozliczenia miesiąca</Link>
              </Button>
            </div>
          ) : (
            <ul className="divide-y text-sm">
              {shown.map(r => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Link
                      href={`/rozliczenie?month=${r.month}`}
                      className="font-medium capitalize text-primary hover:underline"
                    >
                      {label(r.month)}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {r.status === 'closed' ? 'Zamknięty' : 'Ponownie otwarty'}{' '}
                      {new Date(
                        r.status === 'closed' ? r.closed_at : (r.reopened_at ?? r.closed_at),
                      ).toLocaleDateString(APP_LOCALE)}
                      {r.closed_by_name ? ` · ${r.closed_by_name}` : ''}
                    </div>
                  </div>
                  <span className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span>Przychód {zl(r.snapshot.revenue)}</span>
                    <span>Koszty {zl(r.snapshot.costs)}</span>
                    <span>VAT do zapłaty {zl(r.snapshot.vat_to_pay)}</span>
                    {r.snapshot.income_tax_label && !r.snapshot.cit_ytd && (
                      <span>
                        {r.snapshot.income_tax_label} {zl(r.snapshot.income_tax)}
                      </span>
                    )}
                    <Badge variant={r.status === 'closed' ? 'secondary' : 'outline'} className="font-normal">
                      {r.status === 'closed' ? (
                        <Lock className="mr-1 h-3 w-3" />
                      ) : (
                        <LockOpen className="mr-1 h-3 w-3" />
                      )}
                      {r.status === 'closed' ? 'zamknięty' : 'otwarty'}
                    </Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
