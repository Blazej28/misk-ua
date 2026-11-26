'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ClipboardList, FileText, Loader2, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/components/invoicing/api'
import { SiteProtocolStatusBadge } from '@/components/protocols/status-badge'
import { matchesSearch } from '@/lib/search-text'
import { fmtMoney, plDateShort, type SiteProtocolStatus } from '@/lib/invoicing/site-protocols'

interface Company {
  company_id: string
  company_name: string
}
interface Row {
  id: string
  company_id: string
  company_name: string
  number: string
  status: SiteProtocolStatus
  protocol_date: string
  site: string | null
  client_name: string | null
  net_total: number
  reject_reason: string | null
  invoice: { number: string | null; gross_total: number | null; currency: string | null } | null
}

/** Panel protokolanta: lista własnych protokołów i faktur do nich. */
export default function ProtocolistHome() {
  const router = useRouter()
  const [data, setData] = useState<{ companies: Company[]; protocols: Row[] } | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    api<{ companies: Company[]; protocols: Row[] }>('/api/protokolant')
      .then(setData)
      .catch(e => {
        toast.error((e as Error).message)
        setData({ companies: [], protocols: [] })
      })
  }, [])

  const shown = useMemo(() => (data?.protocols ?? []).filter(r => matchesSearch([r.number, r.site, r.client_name, r.company_name, r.invoice?.number], q)), [data, q])

  if (!data) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />

  if (!data.companies.length) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>Nie jesteś jeszcze protokolantem żadnej firmy</CardTitle>
          <CardDescription>Poproś firmę, dla której wykonujesz odbiory, o link z zaproszeniem i otwórz go po zalogowaniu.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Moje protokoły</h1>
          <p className="text-sm text-muted-foreground">
            Sporządzasz protokół odbioru robót, firma go zatwierdza i wystawia fakturę. Fakturę zobaczysz tutaj przy protokole.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {data.companies.map(c => (
            <Button key={c.company_id} onClick={() => router.push(`/protokolant/nowy?firma=${encodeURIComponent(c.company_id)}`)}>
              <Plus className="mr-1.5 h-4 w-4" /> Nowy protokół{data.companies.length > 1 ? ` · ${c.company_name}` : ''}
            </Button>
          ))}
        </div>
      </div>
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input className="pl-8" placeholder="Szukaj: numer, budowa, zleceniodawca, faktura" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {shown.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
            <ClipboardList className="h-8 w-8" />
            Nie ma jeszcze protokołów. Kliknij „Nowy protokół”.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Budowa</TableHead>
                  <TableHead>Zleceniodawca</TableHead>
                  {data.companies.length > 1 && <TableHead>Dla firmy</TableHead>}
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Faktura</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(r => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/protokolant/${r.id}`)}>
                    <TableCell className="whitespace-nowrap font-medium">{r.number}</TableCell>
                    <TableCell className="whitespace-nowrap">{plDateShort(r.protocol_date)}</TableCell>
                    <TableCell className="max-w-[14rem] truncate">{r.site}</TableCell>
                    <TableCell className="max-w-[14rem] truncate">{r.client_name}</TableCell>
                    {data.companies.length > 1 && <TableCell className="max-w-[12rem] truncate">{r.company_name}</TableCell>}
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtMoney(r.net_total)} zł</TableCell>
                    <TableCell>
                      <SiteProtocolStatusBadge status={r.status} invoiced={!!r.invoice} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap" onClick={e => e.stopPropagation()}>
                      {r.invoice ? (
                        <Link className="inline-flex items-center gap-1 text-primary hover:underline" href={`/protokolant/${r.id}/faktura`}>
                          <FileText className="h-3.5 w-3.5" /> {r.invoice.number}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
