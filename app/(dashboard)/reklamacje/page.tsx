'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, Search, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { useOpenFirst } from '@/lib/modules/use-open-first'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { fmtDate, Page } from '@/components/historia-pojazdow/ui'
import {
  ComplaintBadge,
  ComplaintFields,
  DeadlineText,
  EMPTY_COMPLAINT,
  type ComplaintForm,
} from '@/components/reklamacje/ui'
import {
  responseDeadline,
  STATUS_LABEL,
  STATUSES,
  type ComplaintBasis,
  type ComplaintStatus,
} from '@/lib/complaints/core'
import { matchesQuery, todayLocal } from '@/lib/vehicle-history/core'

interface Row {
  id: string
  number: string
  status: ComplaintStatus
  basis: ComplaintBasis
  product: string
  serial: string | null
  purchase_doc: string | null
  customer_name: string | null
  customer_phone: string | null
  received_on: string
  respond_by: string | null
  answered_on: string | null
}
type Filter = 'open' | 'due' | 'all' | ComplaintStatus

/** Gwarancje i reklamacje – lista z terminami odpowiedzi i zgłoszenie nowej reklamacji. */
export default function ComplaintsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('open')
  const [form, setForm] = useState<ComplaintForm | null>(null)
  const [busy, setBusy] = useState(false)

  const needAll = filter === 'all' || filter === 'closed'
  const { data, all, failed } = useOpenFirst<{ complaints: Row[] }>('/api/reklamacje', companyId, needAll)
  const rows = data?.complaints ?? null

  const today = todayLocal()
  const waits = (r: Row) => ['overdue', 'soon', 'ok'].includes(responseDeadline(r, today).state)
  const fits = (r: Row, f: Filter) =>
    f === 'all' || (f === 'open' ? r.status !== 'closed' : f === 'due' ? waits(r) : r.status === f)
  const count = (f: Filter) => (rows ?? []).filter(r => fits(r, f)).length
  const view = (rows ?? []).filter(
    r =>
      fits(r, filter) &&
      matchesQuery([r.number, r.product, r.serial, r.purchase_doc, r.customer_name, r.customer_phone], q),
  )

  async function save() {
    if (!companyId || !form) return
    setBusy(true)
    try {
      const c = await api<{ id: string }>('/api/reklamacje', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...form }),
      })
      router.push(`/reklamacje/${c.id}`)
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <ShieldCheck className="h-6 w-6 text-primary" /> Gwarancje i reklamacje
        </h1>
        <Button onClick={() => setForm({ ...EMPTY_COMPLAINT, received_on: today })}>
          <Plus className="mr-1.5 h-4 w-4" /> Nowa reklamacja
        </Button>
      </div>
      {failed && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>}
      {form && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">Zgłoszenie reklamacji</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ComplaintFields companyId={companyId} value={form} onChange={setForm} />
            <div className="flex gap-2">
              <Button onClick={save} disabled={busy || !form.product.trim()}>
                {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz reklamację
              </Button>
              <Button variant="ghost" onClick={() => setForm(null)}>
                Anuluj
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-96">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            aria-label="Szukaj reklamacji"
            placeholder="Szukaj: numer, towar, faktura, klient, telefon"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <select
          aria-label="Które reklamacje"
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
          value={filter}
          onChange={e => setFilter(e.target.value as Filter)}
        >
          <option value="open">Otwarte ({count('open')})</option>
          <option value="due">Czekają na odpowiedź ({count('due')})</option>
          <option value="all">Wszystkie{all && ` (${count('all')})`}</option>
          {STATUSES.map(s => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
              {(all || s !== 'closed') && ` (${count(s)})`}
            </option>
          ))}
        </select>
      </div>
      {!rows ? (
        !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : view.length === 0 ? (
        <EmptyState
          title={rows.length ? 'Nic nie pasuje do wyszukiwania' : 'Nie ma jeszcze reklamacji'}
          hint={
            rows.length ? undefined : 'Kliknij „Nowa reklamacja”. Program policzy termin odpowiedzi i przypomni o nim.'
          }
        />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Towar</TableHead>
                  <TableHead>Klient</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Otrzymano</TableHead>
                  <TableHead>Odpowiedź do</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.map(r => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/reklamacje/${r.id}`)}>
                    <TableCell className="font-medium">
                      <button type="button" className="hover:underline">
                        {r.number}
                      </button>
                      <span className="mt-1 block space-y-1 text-xs font-normal sm:hidden">
                        <ComplaintBadge status={r.status} />
                        <DeadlineText d={responseDeadline(r, today)} basis={r.basis} />
                      </span>
                    </TableCell>
                    <TableCell>
                      {r.product}
                      {r.serial && <span className="ml-1 text-muted-foreground">{r.serial}</span>}
                    </TableCell>
                    <TableCell>{r.customer_name}</TableCell>
                    <TableCell>
                      <ComplaintBadge status={r.status} />
                    </TableCell>
                    <TableCell>{fmtDate(r.received_on)}</TableCell>
                    <TableCell>
                      {fmtDate(r.respond_by)}{' '}
                      <span className="block text-xs">
                        <DeadlineText d={responseDeadline(r, today)} basis={r.basis} />
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </Page>
  )
}
