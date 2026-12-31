'use client'

import { APP_LOCALE } from '@/lib/country'
import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { FilePlus2, Loader2, Search, Users } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApp } from '@/lib/context'
import type { ContractorRow } from '@/app/api/invoicing/contractors/route'
import { CC_T } from '@/lib/client-comm/texts'
import { CLIENT_COMM_ENABLED } from '@/lib/client-comm/enabled'

const zl = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`

/** Kontrahenci: odbiorcy i dostawcy z faktur sprzedaży, zakupu (KSeF, zdjęcia) i z importu z innego programu. */
function ContractorsList() {
  const { activeCompany } = useApp()
  const cid = activeCompany?.id
  const [rows, setRows] = useState<ContractorRow[] | null>(null)
  const [q, setQ] = useState(useSearchParams().get('q') ?? '')
  const [kind, setKind] = useState<'all' | 'buyers' | 'suppliers'>('all')

  useEffect(() => {
    if (!cid) return
    let alive = true
    setRows(null)
    fetch(`/api/invoicing/contractors?company_id=${cid}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { contractors: [] }))
      .then(j => alive && setRows(j.contractors ?? []))
      .catch(() => alive && setRows([]))
    return () => {
      alive = false
    }
  }, [cid])

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    const tn = t.replace(/\D/g, '')
    return (rows ?? []).filter(
      r =>
        (kind === 'all' || (kind === 'buyers' ? r.sales > 0 : r.purchases > 0)) &&
        (!t ||
          r.name.toLowerCase().includes(t) ||
          (tn.length >= 3 && (r.nip ?? '').includes(tn)) ||
          (r.city ?? '').toLowerCase().includes(t)),
    )
  }, [rows, q, kind])

  if (!cid)
    return <p className="p-6 text-sm text-muted-foreground">Wybierz firmę u góry, żeby zobaczyć kontrahentów.</p>
  const buyers = (rows ?? []).filter(r => r.sales > 0).length
  const suppliers = (rows ?? []).filter(r => r.purchases > 0).length

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Users className="h-6 w-6" /> Kontrahenci
          </h1>
          <p className="text-sm text-muted-foreground">
            Odbiorcy i dostawcy firmy {activeCompany?.name}, zebrani z faktur sprzedaży, faktur zakupu (KSeF, zdjęcia) i
            z importu z innego programu.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/ksiegowosc/rozrachunki">Rozrachunki i windykacja</Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/ksiegowosc/potwierdzenia-sald">Potwierdzenia sald</Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/invoices/new" data-tour="contractors-new">
              <FilePlus2 className="mr-2 h-4 w-4" /> Wystaw fakturę
            </Link>
          </Button>
        </div>
      </div>
      <Card data-tour="contractors-list">
        <CardHeader className="space-y-2 pb-2">
          <Tabs value={kind} onValueChange={v => setKind(v as typeof kind)}>
            <TabsList>
              <TabsTrigger value="all">Wszyscy ({rows?.length ?? 0})</TabsTrigger>
              <TabsTrigger value="buyers">Odbiorcy ({buyers})</TabsTrigger>
              <TabsTrigger value="suppliers">Dostawcy ({suppliers})</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Szukaj po nazwie, NIP albo mieście…"
              value={q}
              onChange={e => setQ(e.target.value)}
              className="pl-8"
            />
          </div>
          <CardDescription>
            Nowy odbiorca pojawi się tu po wystawieniu mu pierwszej faktury (dane z GUS podpowiada pole NIP na
            fakturze). Kontrahentów z innego programu przeniesiesz w Ustawienia faktur → „Import”.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rows === null ? (
            <p className="py-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              Wczytywanie…
            </p>
          ) : shown.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              {rows.length
                ? 'Nic nie pasuje do wyszukiwania.'
                : 'Brak kontrahentów. Wystaw pierwszą fakturę albo pobierz faktury z KSeF.'}
            </p>
          ) : (
            <ul className="divide-y text-sm">
              {shown.slice(0, 500).map(r => (
                <li key={r.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Link
                      href={`/invoices/contractors/${encodeURIComponent(r.key)}`}
                      className="font-medium hover:underline"
                    >
                      {r.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {r.nip ? `NIP ${r.nip}` : r.tax_id ? `ID ${r.tax_id}` : 'bez NIP'}
                      {r.address || r.city ? ` · ${[r.address, r.city].filter(Boolean).join(' ')}` : ''}
                      {r.email ? ` · ${r.email}` : ''}
                    </div>
                  </div>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {r.sales > 0 && (
                      <Badge variant="outline" className="font-normal">
                        sprzedaż: {r.sales} fakt. · {zl(r.sales_gross)}
                      </Badge>
                    )}
                    {r.purchases > 0 && (
                      <Badge variant="outline" className="font-normal">
                        zakupy: {r.purchases} fakt. · {zl(r.purchases_gross)}
                      </Badge>
                    )}
                    {r.last_date && <span>ostatnia {new Date(r.last_date).toLocaleDateString(APP_LOCALE)}</span>}
                    {CLIENT_COMM_ENABLED && (
                      <Link
                        href={`/invoices/contractors/${encodeURIComponent(r.key)}?tab=komunikacja`}
                        className="underline"
                      >
                        {CC_T.card.tabComm}
                      </Link>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {shown.length > 500 && (
            <p className="pt-2 text-xs text-muted-foreground">Pokazujemy 500 pierwszych. Zawęź wyszukiwanie.</p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default function ContractorsPage() {
  return (
    <Suspense fallback={null}>
      <ContractorsList />
    </Suspense>
  )
}
