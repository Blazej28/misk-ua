'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ClipboardCheck, Gavel, ListChecks, Loader2, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/components/invoicing/api'
import { ListHeader, StatCard, StatGrid } from '@/components/invoicing/list-layout'
import { OfferInquiryButton } from '@/components/invoicing/offer-inquiry-dialog'
import { formatMoney } from '@/lib/invoicing/calc'
import { matchesSearch } from '@/lib/search-text'
import { OFFER_STATUS_LABEL, vehicleLabel, type Offer, type OfferStatus } from '@/lib/invoicing/offers'

type Row = Pick<Offer, 'id' | 'number' | 'title' | 'status' | 'issue_date' | 'valid_until' | 'buyer_name' | 'buyer_nip' | 'buyer_city' | 'currency' | 'net_total' | 'gross_total' | 'invoice_id' | 'vehicle'>

const STATUS_CLASS: Record<OfferStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  sent: 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300',
  accepted: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  rejected: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
}
const pl = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')

export default function OffersPage() {
  const { activeCompany } = useApp()
  const router = useRouter()
  const companyId = activeCompany?.id
  const [rows, setRows] = useState<Row[] | null>(null)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<OfferStatus | null>(null)

  useEffect(() => {
    if (!companyId) return
    setRows(null)
    api<{ offers: Row[] }>(`/api/invoicing/offers?company_id=${companyId}`)
      .then(r => setRows(r.offers))
      .catch(e => {
        toast.error((e as Error).message)
        setRows([])
      })
  }, [companyId])

  const shown = useMemo(
    () => (rows ?? []).filter(r => (!status || r.status === status) && matchesSearch([r.number, r.title, r.buyer_name, r.buyer_nip, r.buyer_city, r.vehicle?.registration, r.vehicle?.vin], q)),
    [rows, q, status],
  )
  const sum = (st: OfferStatus) => (rows ?? []).filter(r => r.status === st).reduce((a, r) => a + Number(r.net_total), 0)
  const todayIso = new Date().toISOString().slice(0, 10)

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <ListHeader
        title="Oferty"
        subtitle="Oferty dla klientów z pozycjami z cennika usług. AI przygotuje szkic z e-maila lub załącznika klienta, a z zaakceptowanej oferty wystawisz fakturę jednym kliknięciem."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/invoices/price-list">
                <ListChecks className="mr-1.5 h-4 w-4" /> Cennik usług
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/invoices/offers/przetargi">
                <Gavel className="mr-1.5 h-4 w-4" /> Przetargi
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/invoices/offers/protokoly">
                <ClipboardCheck className="mr-1.5 h-4 w-4" /> Protokoły odbioru
              </Link>
            </Button>
            <OfferInquiryButton companyId={companyId} variant="outline" />
            <Button asChild>
              <Link href="/invoices/offers/new">
                <Plus className="mr-1.5 h-4 w-4" /> Nowa oferta
              </Link>
            </Button>
          </>
        }
      />

      {rows && rows.length > 0 && (
        <StatGrid>
          <StatCard label="Wszystkie oferty" value={String(rows.length)} />
          <StatCard label="Wysłane, czekają (netto)" value={formatMoney(sum('sent'))} />
          <StatCard label="Zaakceptowane (netto)" value={formatMoney(sum('accepted'))} />
          <StatCard label="Odrzucone (netto)" value={formatMoney(sum('rejected'))} />
        </StatGrid>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Szukaj: numer, tytuł, klient…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <Badge variant={status === null ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setStatus(null)}>
          Wszystkie
        </Badge>
        {(Object.keys(OFFER_STATUS_LABEL) as OfferStatus[]).map(k => (
          <Badge key={k} variant={status === k ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setStatus(status === k ? null : k)}>
            {OFFER_STATUS_LABEL[k]}
          </Badge>
        ))}
      </div>

      {rows === null ? (
        <div className="flex justify-center p-10">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="space-y-3 p-8 text-center">
            <p className="font-medium">Nie ma jeszcze ofert</p>
            <p className="text-sm text-muted-foreground">Najpierw uzupełnij cennik usług, potem w ofercie wybierasz pozycje, wpisując fragment nazwy.</p>
            <div className="flex justify-center gap-2">
              <Button variant="outline" asChild>
                <Link href="/invoices/price-list">Cennik usług</Link>
              </Button>
              <Button asChild>
                <Link href="/invoices/offers/new">Nowa oferta</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Dotyczy</TableHead>
                  <TableHead>Klient</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead>Ważna do</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead className="text-right">Brutto</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(r => {
                  const expired = r.status === 'sent' && r.valid_until && r.valid_until < todayIso
                  return (
                    <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/invoices/offers/${r.id}`)}>
                      <TableCell className="whitespace-nowrap font-medium">{r.number}</TableCell>
                      <TableCell className="max-w-[16rem] truncate">
                        {r.title}
                        {r.vehicle?.registration && <div className="truncate text-xs text-muted-foreground">{vehicleLabel(r.vehicle)}</div>}
                      </TableCell>
                      <TableCell className="max-w-[16rem] truncate">{r.buyer_name}</TableCell>
                      <TableCell className="whitespace-nowrap">{pl(r.issue_date)}</TableCell>
                      <TableCell className={`whitespace-nowrap ${expired ? 'text-destructive' : ''}`}>{pl(r.valid_until)}</TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">{formatMoney(Number(r.net_total), r.currency)}</TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">{formatMoney(Number(r.gross_total), r.currency)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[r.status]}`}>{OFFER_STATUS_LABEL[r.status]}</span>
                        {r.invoice_id && <span className="ml-1 text-xs text-muted-foreground">· faktura</span>}
                        {expired && <span className="ml-1 text-xs text-destructive">· po terminie</span>}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            {shown.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nic nie pasuje do wyszukiwania.</p>}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
