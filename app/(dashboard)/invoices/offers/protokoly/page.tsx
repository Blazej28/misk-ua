'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Camera, Loader2, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { ListHeader } from '@/components/invoicing/list-layout'
import { matchesSearch } from '@/lib/search-text'
import { vehicleLabel } from '@/lib/invoicing/offers'
import { PROTOCOL_STATUS_LABEL, type WorkProtocol } from '@/lib/invoicing/work-protocols'
import { useUrlState } from '@/lib/use-url-state'

type Row = Pick<
  WorkProtocol,
  'id' | 'offer_id' | 'number' | 'status' | 'work_date' | 'buyer_name' | 'vehicle' | 'photos' | 'works'
>
const pl = (iso: string) => iso.split('-').reverse().join('.')

export default function ProtocolsPage() {
  const { activeCompany } = useApp()
  const router = useRouter()
  const [rows, setRows] = useState<Row[] | null>(null)
  // Wyszukiwanie w adresie: „Wstecz” wraca z tym samym filtrem
  const [q, setQ] = useUrlState('q')
  const companyId = activeCompany?.id

  useEffect(() => {
    if (!companyId) return
    api<{ protocols: Row[] }>(`/api/invoicing/work-protocols?company_id=${companyId}`)
      .then(r => setRows(r.protocols))
      .catch(e => {
        toast.error((e as Error).message)
        setRows([])
      })
  }, [companyId])

  const shown = useMemo(
    () =>
      (rows ?? []).filter(r =>
        matchesSearch(
          [r.number, r.buyer_name, r.vehicle?.registration, r.vehicle?.vin, r.vehicle?.make, r.vehicle?.model],
          q,
        ),
      ),
    [rows, q],
  )

  const create = async () => {
    if (!companyId) return
    try {
      const r = await api<{ id: string }>('/api/invoicing/work-protocols', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId }),
      })
      router.push(`/invoices/offers/protokoly/${r.id}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pt-2 pb-8 sm:px-6 lg:px-8">
      <ListHeader
        title="Protokoły odbioru"
        subtitle="Po zakończeniu prac przy aucie: lista wykonanych prac, zdjęcia przed i po oraz podpis przy wydaniu. Najłatwiej utworzyć protokół z oferty."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/invoices/offers">
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Oferty
              </Link>
            </Button>
            <Button onClick={create} disabled={!companyId}>
              <Plus className="mr-1.5 h-4 w-4" /> Nowy protokół
            </Button>
          </>
        }
      />
      <div className="relative max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          className="pl-8"
          placeholder="Szukaj: numer, klient, rejestracja, VIN"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>
      {!rows ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : shown.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            Nie ma jeszcze protokołów. Otwórz ofertę z autem klienta i kliknij „Protokół odbioru”.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Klient</TableHead>
                  <TableHead>Auto</TableHead>
                  <TableHead className="text-right">Prace</TableHead>
                  <TableHead className="text-right">Zdjęcia</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(r => (
                  <TableRow
                    key={r.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/invoices/offers/protokoly/${r.id}`)}
                  >
                    <TableCell className="whitespace-nowrap font-medium">{r.number}</TableCell>
                    <TableCell className="whitespace-nowrap">{pl(r.work_date)}</TableCell>
                    <TableCell className="max-w-[14rem] truncate">{r.buyer_name}</TableCell>
                    <TableCell className="max-w-[20rem] truncate">{vehicleLabel(r.vehicle)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {r.works.filter(w => w.done).length}/{r.works.length}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Camera className="h-3.5 w-3.5 text-muted-foreground" /> {r.photos.length}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.status === 'done' ? 'default' : 'secondary'}>
                        {PROTOCOL_STATUS_LABEL[r.status]}
                      </Badge>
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
