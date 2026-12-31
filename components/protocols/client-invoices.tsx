'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { FileText, Loader2, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/http/client'
import { fmtMoney, plDateShort } from '@/lib/invoicing/site-protocols'
import type { ClientInvoice } from '@/lib/invoicing/writer-invoices-core'

const FIRST = 10

/** Panel protokolanta: faktury wystawione jego zleceniodawcy, pogrupowane po projektach. */
export function ClientInvoices({
  companyId,
  companyName,
  clientName,
}: {
  companyId: string
  companyName: string | null
  clientName: string | null
}) {
  const [rows, setRows] = useState<ClientInvoice[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})

  useEffect(() => {
    api<{ invoices: ClientInvoice[] }>(`/api/protokolant/invoices?company_id=${encodeURIComponent(companyId)}`)
      .then(r => setRows(r.invoices))
      .catch(e => setError((e as Error).message))
  }, [companyId])

  // Najpierw projekty (z najnowszą fakturą na górze), na końcu faktury bez projektu
  const groups = useMemo(() => {
    const m = new Map<string, { name: string | null; rows: ClientInvoice[] }>()
    for (const r of rows ?? []) {
      const g = m.get(r.project_id ?? '') ?? { name: r.project_name, rows: [] }
      g.rows.push(r)
      m.set(r.project_id ?? '', g)
    }
    return [...m.entries()].sort(([a], [b]) => Number(!a) - Number(!b))
  }, [rows])

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="h-4 w-4 text-primary" /> Wystawione faktury
          {companyName ? ` · ${companyName}` : ''}
        </CardTitle>
        <CardDescription>
          Faktury dla {clientName || 'Twojego zleceniodawcy'}. „Protokół” przy fakturze zaczyna nowy protokół z tymi
          samymi pracami.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <p className="text-sm text-muted-foreground">{error}</p>
        ) : !rows ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : !rows.length ? (
          <p className="text-sm text-muted-foreground">Nie ma jeszcze faktur do pokazania.</p>
        ) : (
          groups.map(([id, g]) => {
            const shown = open[id] ? g.rows : g.rows.slice(0, FIRST)
            return (
              <div key={id} className="space-y-1.5">
                <div className="text-sm font-medium">
                  {g.name ?? 'Bez projektu'} <span className="text-muted-foreground">({g.rows.length})</span>
                </div>
                <ul className="divide-y rounded-md border">
                  {shown.map(r => (
                    <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                      <div className="min-w-0 flex-1 basis-56">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            className="font-medium text-primary hover:underline"
                            href={`/protokolant/faktury/${r.id}`}
                          >
                            {r.number ?? 'Faktura'}
                          </Link>
                          <span className="text-muted-foreground">{plDateShort(r.issue_date)}</span>
                          {r.correction && <Badge variant="outline">Korekta</Badge>}
                        </div>
                        {r.title && <div className="line-clamp-2 text-xs text-muted-foreground">{r.title}</div>}
                      </div>
                      <span className="whitespace-nowrap tabular-nums">
                        {fmtMoney(r.net_total)} {r.currency === 'UAH' ? 'грн' : r.currency} netto
                      </span>
                      {!r.correction && (
                        <Button size="sm" variant="ghost" asChild>
                          <Link
                            href={`/protokolant/nowy?firma=${encodeURIComponent(companyId)}${
                              r.project_id ? `&projekt=${encodeURIComponent(r.project_id)}` : ''
                            }&faktura=${encodeURIComponent(r.id)}`}
                          >
                            <Plus className="mr-1 h-4 w-4" /> Protokół
                          </Link>
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                {g.rows.length > FIRST && (
                  <Button variant="ghost" size="sm" onClick={() => setOpen(o => ({ ...o, [id]: !o[id] }))}>
                    {open[id] ? 'Pokaż mniej' : `Pokaż wszystkie (${g.rows.length})`}
                  </Button>
                )}
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}
