'use client'

import { APP_LOCALE } from '@/lib/country'
import { useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Car, CheckCircle2, FileSignature, Info, Pencil, Plus, Receipt, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { LeaseDialog } from './lease-dialog'
import { LeaseFiles, type LeaseFile } from './lease-files'
import {
  LEASE_INVOICE_KIND_LABEL,
  LEASE_STATUS_LABEL,
  LEASE_TYPE_LABEL,
  SUBJECT_KIND_LABEL,
  type Lease,
  type LeaseInvoiceKind,
  type LeaseProgress,
  type LeaseTax,
} from '@/lib/leases/core'
import { formatRegistration, type FuelType } from '@/lib/vehicles/core'
import { todayInCountry } from '@/lib/today'

export interface LeaseView extends Lease {
  invoices: {
    id: string
    invoice_number: string | null
    issue_date: string | null
    net_amount: number | string | null
    gross_amount: number | string | null
    payment_status: string | null
    kind: LeaseInvoiceKind
    number: number | null
    capital: number | null
    interest: number | null
    description: string
  }[]
  progress: LeaseProgress
  tax: LeaseTax
  document: { id: string; file_name: string | null; file_url: string | null } | null
  vehicle: { id: string; registration: string; make: string | null; model: string | null } | null
  asset: { id: string; name: string } | null
  files?: LeaseFile[]
}

const money = (n: number | string | null | undefined) =>
  n === null || n === undefined || n === ''
    ? '—'
    : Number(n).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pl = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '—')
const STATUS_VARIANT = {
  planned: 'secondary',
  active: 'default',
  ending: 'destructive',
  ended: 'destructive',
  bought_out: 'secondary',
} as const

/** Lista umów leasingu (strona „Leasingi” i zakładka „Leasing” w karcie auta): postęp spłaty, faktury z KSeF, wskazówki podatkowe. */
export function LeaseList({
  companyId,
  leases,
  year,
  onChanged,
  vehicle,
}: {
  companyId: string
  leases: LeaseView[]
  year: string
  onChanged: () => void
  /** Z karty auta: nowa umowa od razu przy tym aucie. */
  vehicle?: { id: string; fuelType: FuelType }
}) {
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState<Lease | null>(null)
  const preset = useMemo(
    () => (vehicle ? { vehicleId: vehicle.id, fuelType: vehicle.fuelType } : null),
    [vehicle?.id, vehicle?.fuelType],
  ) // eslint-disable-line react-hooks/exhaustive-deps
  const taxYear = /^\d{4}$/.test(year) ? year : String(new Date().getFullYear())

  const remove = async (l: LeaseView) => {
    if (
      !window.confirm(
        `Usunąć umowę leasingu ${l.contract_number ?? ''} (${l.lessor_name})? Faktury zostają w systemie.`,
      )
    )
      return
    const res = await fetch(`/api/leases/${l.id}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Usunięto umowę')
      onChanged()
    } else toast.error('Nie usunięto umowy')
  }
  const boughtOut = async (l: LeaseView) => {
    const today = todayInCountry()
    const res = await fetch(`/api/leases/${l.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bought_out_at: today }),
    })
    if (res.ok) {
      toast.success('Oznaczono jako wykupione', {
        description: 'Wykup na firmę: dodaj przedmiot do środków trwałych (amortyzacja od ceny wykupu).',
      })
      onChanged()
    } else toast.error('Nie zapisano')
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {vehicle ? (
            <>
              Leasing tego auta. Wszystkie umowy (też maszyny i sprzęt) są w{' '}
              <Link href="/client/leases" className="text-primary hover:underline">
                Leasingi
              </Link>
              .
            </>
          ) : (
            'Raty, wykup i faktury leasingowe z KSeF w jednym miejscu: auta, maszyny, drukarki i inny sprzęt.'
          )}
        </p>
        <Button
          size="sm"
          onClick={() => {
            setEdit(null)
            setOpen(true)
          }}
        >
          <Plus className="mr-2 h-4 w-4" /> Dodaj leasing
        </Button>
      </div>

      {leases.length === 0 && (
        <Card>
          <CardContent className="space-y-2 py-8 text-center text-sm text-muted-foreground">
            <FileSignature className="mx-auto h-8 w-8" />
            <p>{vehicle ? 'To auto nie ma jeszcze umowy leasingu.' : 'Nie ma jeszcze żadnej umowy leasingu.'}</p>
            <p>Dodaj umowę, a faktury od leasingodawcy z KSeF przypną się same.</p>
          </CardContent>
        </Card>
      )}

      {leases.map(l => {
        const p = l.progress
        const pct =
          l.installments_count && p.currentInstallment !== null
            ? Math.round((p.currentInstallment / l.installments_count) * 100)
            : null
        const t = l.tax
        return (
          <Card key={l.id}>
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <CardTitle className="space-y-1 text-base">
                  {!vehicle && (
                    <div className="flex flex-wrap items-center gap-2 text-sm font-normal">
                      <Badge variant="outline">{SUBJECT_KIND_LABEL[l.subject_kind]}</Badge>
                      {l.vehicle ? (
                        <Link
                          href={`/client/vehicles/${l.vehicle.id}`}
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <Car className="h-3.5 w-3.5" />{' '}
                          {[formatRegistration(l.vehicle.registration), l.vehicle.make, l.vehicle.model]
                            .filter(Boolean)
                            .join(' ')}
                        </Link>
                      ) : (
                        <span className="font-medium">{l.subject_name ?? '—'}</span>
                      )}
                      {l.asset && <span className="text-muted-foreground">· środek trwały: {l.asset.name}</span>}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <FileSignature className="h-4 w-4" />
                    {l.lessor_name}
                    {l.contract_number && (
                      <span className="font-normal text-muted-foreground">umowa {l.contract_number}</span>
                    )}
                    <Badge variant={STATUS_VARIANT[p.status]}>{LEASE_STATUS_LABEL[p.status]}</Badge>
                  </div>
                  <div className="text-xs font-normal text-muted-foreground">
                    Leasing {LEASE_TYPE_LABEL[l.lease_type].toLowerCase()} · {pl(l.start_date)} – {pl(p.endDate)}
                    {p.status !== 'bought_out' && p.daysToEnd !== null && p.daysToEnd >= 0
                      ? ` (za ${p.daysToEnd} dni)`
                      : ''}
                    {l.bought_out_at ? ` · wykupione ${pl(l.bought_out_at)}` : ''}
                  </div>
                </CardTitle>
                <div className="flex flex-wrap gap-1">
                  {!l.bought_out_at && (p.status === 'ending' || p.status === 'ended') && (
                    <Button variant="outline" size="sm" onClick={() => boughtOut(l)}>
                      <CheckCircle2 className="mr-1 h-4 w-4" /> Wykupione
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label="Edytuj"
                    onClick={() => {
                      setEdit(l)
                      setOpen(true)
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Usuń" onClick={() => remove(l)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">Rata netto</div>
                  <div className="font-semibold">{money(l.installment_net)} грн</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Raty</div>
                  <div className="font-semibold">
                    {p.currentInstallment ?? '—'} z {l.installments_count ?? '—'}
                    {p.installmentsLeft !== null && p.status !== 'bought_out' ? (
                      <span className="font-normal text-muted-foreground"> (zostało {p.installmentsLeft})</span>
                    ) : null}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Wykup netto</div>
                  <div className="font-semibold">{money(l.buyout_net)} грн</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Zostało do zapłaty netto</div>
                  <div className="font-semibold">{p.remainingNet !== null ? `${money(p.remainingNet)} грн` : '—'}</div>
                  {p.totalNet !== null && (
                    <div className="text-xs text-muted-foreground">cała umowa {money(p.totalNet)} грн</div>
                  )}
                </div>
              </div>
              {pct !== null && <Progress value={pct} className="h-2" />}

              {p.invoiced.unpaid > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-300">Niezapłacone faktury: {p.invoiced.unpaid}</p>
              )}

              <LeaseFiles leaseId={l.id} files={l.files ?? []} onChanged={onChanged} />

              <div className="space-y-2 rounded-md bg-muted/50 p-3">
                <div className="flex items-center gap-1 font-medium">
                  <Info className="h-4 w-4" /> Podatki
                </div>
                {l.lease_type === 'operating' && (t.year.capital > 0 || t.year.interest > 0 || t.year.other > 0) && (
                  <p>
                    Faktury z {taxYear}: kapitał {money(t.year.capital)} грн, odsetki {money(t.year.interest)} грн
                    {t.year.other ? `, inne opłaty ${money(t.year.other)} грн` : ''}.
                    {t.year.deductible !== null ? (
                      <>
                        {' '}
                        W kosztach ok. <span className="font-semibold">{money(t.year.deductible)} грн netto</span>.
                      </>
                    ) : null}
                  </p>
                )}
                <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                  {t.hints.map(h => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Faktura</TableHead>
                      <TableHead>Rodzaj</TableHead>
                      <TableHead className="text-right">Netto</TableHead>
                      <TableHead className="text-right">Kapitał / odsetki</TableHead>
                      <TableHead>Płatność</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {l.invoices.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                          Brak przypiętych faktur. Wpisz numer umowy albo NIP leasingodawcy, a faktury z KSeF przypną
                          się same.
                        </TableCell>
                      </TableRow>
                    )}
                    {l.invoices.map(i => (
                      <TableRow key={i.id}>
                        <TableCell className="whitespace-nowrap">{pl(i.issue_date)}</TableCell>
                        <TableCell>
                          <Link
                            href={`/ksef/${i.id}`}
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            <Receipt className="h-3.5 w-3.5" /> {i.invoice_number}
                          </Link>
                          {i.description && (
                            <div className="max-w-[18rem] truncate text-xs text-muted-foreground">{i.description}</div>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {LEASE_INVOICE_KIND_LABEL[i.kind]}
                          {i.number !== null ? ` ${i.number}` : ''}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">{money(i.net_amount)} грн</TableCell>
                        <TableCell className="whitespace-nowrap text-right text-muted-foreground">
                          {i.capital !== null ? `${money(i.capital)} / ${money(i.interest)}` : '—'}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {i.payment_status === 'paid' ? (
                            <Badge variant="secondary">zapłacona</Badge>
                          ) : (
                            <Badge variant="outline">do zapłaty</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        )
      })}

      <LeaseDialog
        open={open}
        onOpenChange={setOpen}
        companyId={companyId}
        lease={edit}
        preset={preset}
        onSaved={onChanged}
      />
    </div>
  )
}
