'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, ListChecks, Loader2, RefreshCw } from 'lucide-react'
import { ClientsPageTabs } from '@/components/nav/page-tabs'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useApp } from '@/lib/context'
import { APP_LOCALE, HOME_CURRENCY } from '@/lib/country'
import { api } from '@/lib/http/client'
import { monthLabelLower } from '@/lib/months'
import { OBLIGATION_LABEL } from '@/lib/office/core'
import { isQueueKind, type QueueKind, type TaxDueItem } from '@/lib/office/queue-core'
import type { ChangeQueueRow, KsefQueueRow } from '@/lib/office/queue-server'

interface Resp {
  kind: QueueKind
  month: string
  count: number
  amount: number | null
  companies: { id: string; name: string; nip: string | null }[]
  rows: (KsefQueueRow | ChangeQueueRow | TaxDueItem | { id: string; company_id: string })[]
}

const TABS: { kind: QueueKind; label: string }[] = [
  { kind: 'ksef', label: 'Faktury z KSeF' },
  { kind: 'zmiany', label: 'Zmiany po zamknięciu' },
  { kind: 'zamkniecie', label: 'Do zamknięcia' },
  { kind: 'podatki', label: 'Podatki i ZUS' },
]
const CHANGE: Record<ChangeQueueRow['kind'], string> = { added: 'Nowy', changed: 'Zmieniony', removed: 'Usunięty' }

const money = (v: number | string | null, currency?: string | null) =>
  Number(v ?? 0).toLocaleString(APP_LOCALE, { style: 'currency', currency: currency || HOME_CURRENCY })
const datePl = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('.') : 'bez daty')

/** Co to za lista, za jaki okres i ile spraw (liczba jak na kafelku). */
function summary(d: Resp): string {
  switch (d.kind) {
    case 'ksef':
      return `Nowe faktury z KSeF, których nikt jeszcze nie przejrzał: ${d.count}`
    case 'zmiany':
      return `Zmiany w dokumentach zamkniętych miesięcy, jeszcze nieprzyjęte: ${d.count}`
    case 'zamkniecie':
      return `Firmy z otwartym miesiącem ${monthLabelLower(d.month)}: ${d.count} z ${d.companies.length}`
    case 'podatki':
      return `Po terminie i płatne w ciągu 5 dni roboczych: ${d.count}, razem ${money(d.amount)}`
  }
}

/** Opis sprawy w wierszu i ekran, na którym się ją załatwia. */
function describe(d: Resp, r: Resp['rows'][number]): { title: string; detail: string; warn?: boolean; href: string } {
  const company = encodeURIComponent(r.company_id)
  switch (d.kind) {
    case 'ksef': {
      const k = r as KsefQueueRow
      const other = k.subject_type === 'Subject1' ? k.buyer_name : k.seller_name
      return {
        title: `${k.invoice_number ?? 'Faktura'}${other ? `, ${other}` : ''}`,
        detail: `${datePl(k.issue_date)} · ${money(k.gross_amount, k.currency)}`,
        href: `/ksef/${k.id}`,
      }
    }
    case 'zmiany': {
      const c = r as ChangeQueueRow
      return {
        title: `${CHANGE[c.kind]}: ${c.label}`,
        detail: `${monthLabelLower(c.month)} · VAT ${money(c.vat_delta)} · podatek ${money(c.tax_delta)}`,
        href: `/rozliczenie?month=${c.month}&company=${company}`,
      }
    }
    case 'zamkniecie':
      return {
        title: `Miesiąc otwarty: ${monthLabelLower(d.month)}`,
        detail: 'Kroki zamknięcia zobaczysz w Rozliczeniu miesiąca',
        href: `/rozliczenie?month=${d.month}&company=${company}`,
      }
    case 'podatki': {
      const t = r as TaxDueItem
      return {
        title: `${OBLIGATION_LABEL[t.tax_type] ?? t.tax_type} za ${monthLabelLower(t.month)}: ${money(t.left)}`,
        detail: `termin ${datePl(t.due_date)}${t.overdue ? ', po terminie' : ''}`,
        warn: t.overdue,
        href: '/tax-obligations',
      }
    }
  }
}

function QueueView() {
  const router = useRouter()
  const params = useSearchParams()
  const { userCompanies, setActiveCompany } = useApp()
  const wanted = params.get('lista')
  const kind: QueueKind = isQueueKind(wanted) ? wanted : 'ksef'
  const [state, setState] = useState<{ kind: QueueKind; data?: Resp; error?: string } | null>(null)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const seq = ++latest.current
    setState(null)
    try {
      const data = await api<Resp>(`/api/office/queue?kind=${kind}`)
      if (seq === latest.current) setState({ kind, data })
    } catch (e) {
      if (seq === latest.current) setState({ kind, error: (e as Error).message })
    }
  }, [kind])
  useEffect(() => {
    load()
  }, [load])

  const data = state?.kind === kind ? state.data : undefined
  const error = state?.kind === kind ? state.error : undefined
  const companies = useMemo(() => new Map((data?.companies ?? []).map(c => [c.id, c])), [data])

  const open = (companyId: string, href: string) => {
    const c = userCompanies.find(x => x.id === companyId)
    if (c) setActiveCompany(c)
    router.push(href)
  }

  return (
    <div className="space-y-5">
      <ClientsPageTabs />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <ListChecks className="h-6 w-6" /> Do zrobienia u wszystkich klientów
          </h1>
          <p className="text-sm text-muted-foreground">
            Wszyscy klienci naraz, nie tylko firma wybrana u góry. „Otwórz” przełącza na firmę z wiersza.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={!state}>
          <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
        </Button>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Lista">
        {TABS.map(t => (
          <Button
            key={t.kind}
            size="sm"
            variant={t.kind === kind ? 'default' : 'outline'}
            aria-pressed={t.kind === kind}
            onClick={() => router.replace(`/companies/do-zrobienia?lista=${t.kind}`)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex flex-wrap items-center gap-2 p-4 text-sm">
            <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden />
            Nie udało się wczytać listy: {error}
          </CardContent>
        </Card>
      ) : !data ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <Card>
          <CardContent className="space-y-3 p-4">
            <p className="text-sm font-medium">{summary(data)}</p>
            {data.rows.length < data.count && (
              <p className="text-xs text-muted-foreground">
                Pokazujemy pierwsze {data.rows.length}. Kolejne pojawią się, gdy załatwisz te.
              </p>
            )}
            {data.rows.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Sprawdzone: nic do zrobienia.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Firma</TableHead>
                    <TableHead>Sprawa</TableHead>
                    <TableHead className="w-24" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rows.map(r => {
                    const c = companies.get(r.company_id)
                    const d = describe(data, r)
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="whitespace-normal align-top">
                          <div className="font-medium">{c?.name ?? r.company_id}</div>
                          {c?.nip && <div className="text-xs text-muted-foreground">NIP {c.nip}</div>}
                        </TableCell>
                        <TableCell className="whitespace-normal align-top">
                          <div>{d.title}</div>
                          <div className={`text-xs ${d.warn ? 'font-medium text-rose-600' : 'text-muted-foreground'}`}>
                            {d.detail}
                          </div>
                        </TableCell>
                        <TableCell className="text-right align-top">
                          <Button size="sm" variant="outline" onClick={() => open(r.company_id, d.href)}>
                            Otwórz
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

export default function OfficeQueuePage() {
  return (
    <Suspense fallback={null}>
      <QueueView />
    </Suspense>
  )
}
