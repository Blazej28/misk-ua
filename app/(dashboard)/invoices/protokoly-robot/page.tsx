'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileCheck2, Link2, Loader2, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/components/invoicing/api'
import { ListHeader } from '@/components/invoicing/list-layout'
import { ProtocolWritersPanel } from '@/components/protocols/protocol-writers-panel'
import { SiteProtocolStatusBadge } from '@/components/protocols/status-badge'
import { matchesSearch } from '@/lib/search-text'
import { useUrlState } from '@/lib/use-url-state'
import { fmtMoney, plDateShort, type SiteProtocolStatus } from '@/lib/invoicing/site-protocols'

interface Row {
  id: string
  number: string
  status: SiteProtocolStatus
  protocol_date: string
  site: string | null
  contract_number: string | null
  client_name: string | null
  net_total: number
  writer_name: string | null
  has_signed_file: boolean
  invoice: { number: string | null; status: string } | null
}

/** Protokoły odbioru robót od protokolantów: do zatwierdzenia i zafakturowania. */
export default function SiteProtocolsPage() {
  const { activeCompany } = useApp()
  const router = useRouter()
  const companyId = activeCompany?.id
  const [rows, setRows] = useState<Row[] | null>(null)
  // Wyszukiwanie w adresie: „Wstecz” z protokołu wraca z tym samym filtrem
  const [q, setQ] = useUrlState('q')

  useEffect(() => {
    if (!companyId) return
    api<{ protocols: Row[] }>(`/api/invoicing/site-protocols?company_id=${companyId}`)
      .then(r => setRows(r.protocols))
      .catch(e => {
        toast.error((e as Error).message)
        setRows([])
      })
  }, [companyId])

  // „Usuń protokół” z listy (np. dubel) – tylko bez wystawionej faktury
  const remove = async (r: Row) => {
    if (!window.confirm(`Usunąć protokół ${r.number}? Tego nie da się cofnąć.`)) return
    try {
      await api(`/api/invoicing/site-protocols/${r.id}`, { method: 'DELETE' })
      setRows(prev => (prev ?? []).filter(x => x.id !== r.id))
      toast.success(`Usunięto protokół ${r.number}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const shown = useMemo(() => (rows ?? []).filter(r => matchesSearch([r.number, r.site, r.client_name, r.writer_name, r.contract_number, r.invoice?.number], q)), [rows, q])
  const waiting = (rows ?? []).filter(r => r.status === 'submitted').length

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <ListHeader
        title="Protokoły od protokolantów"
        subtitle={`Protokolant sporządza protokół odbioru robót w programie, Ty go zatwierdzasz i jednym kliknięciem robisz z niego fakturę.${waiting ? ` Czeka na zatwierdzenie: ${waiting}.` : ''}`}
        actions={null}
      />
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input className="pl-8" placeholder="Szukaj: numer, budowa, zleceniodawca, protokolant" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : shown.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">Nie ma jeszcze protokołów. Zaproś protokolanta poniżej.</CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Budowa i zleceniodawca</TableHead>
                  <TableHead>Protokolant</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Faktura</TableHead>
                  <TableHead className="w-0" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(r => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/invoices/protokoly-robot/${r.id}`)}>
                    <TableCell className="whitespace-nowrap font-medium">
                      <span className="inline-flex items-center gap-1">
                        {r.number}
                        {r.has_signed_file && <FileCheck2 className="h-3.5 w-3.5 text-muted-foreground" aria-label="z podpisanym skanem" />}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{plDateShort(r.protocol_date)}</TableCell>
                    <TableCell className="min-w-[10rem] whitespace-normal">
                      <div className="line-clamp-1 font-medium">{r.site || '—'}</div>
                      <div className="line-clamp-1 text-xs text-muted-foreground">{r.client_name}</div>
                    </TableCell>
                    <TableCell className="max-w-[9rem] truncate">{r.writer_name ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtMoney(r.net_total)} грн</TableCell>
                    <TableCell>
                      <SiteProtocolStatusBadge status={r.status} invoiced={['issued', 'paid'].includes(r.invoice?.status ?? '')} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {r.invoice ? (r.invoice.status === 'draft' ? 'szkic' : r.invoice.number) : '—'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right" onClick={e => e.stopPropagation()}>
                      {(!r.invoice || r.invoice.status === 'cancelled') && (
                        <Button variant="ghost" size="sm" title="Podepnij fakturę" onClick={() => router.push(`/invoices/protokoly-robot/${r.id}?podepnij=1`)}>
                          <Link2 className="h-4 w-4" />
                          <span className="sr-only sm:not-sr-only sm:ml-1">Podepnij fakturę</span>
                        </Button>
                      )}
                      {!['issued', 'paid'].includes(r.invoice?.status ?? '') && (
                        <Button variant="ghost" size="sm" title="Usuń protokół" onClick={() => void remove(r)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      {companyId && <ProtocolWritersPanel companyId={companyId} companyName={activeCompany?.name} />}
    </div>
  )
}
