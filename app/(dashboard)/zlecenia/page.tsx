'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, Search, Wrench } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { useOpenFirst } from '@/lib/modules/use-open-first'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EmptyState } from '@/components/ui/empty-state'
import { fmtDate, fmtMoney, Page } from '@/components/historia-pojazdow/ui'
import { EMPTY_ORDER, OrderFields, StatusBadge, type OrderForm } from '@/components/zlecenia/ui'
import { matchesQuery, todayLocal } from '@/lib/vehicle-history/core'
import { isClosed, STATUS_LABEL, STATUSES, type OrderStatus } from '@/lib/service-orders/core'

interface Row {
  id: string
  number: string
  status: OrderStatus
  item_name: string
  item_serial: string | null
  customer_name: string | null
  customer_phone: string | null
  technician: string | null
  received_on: string
  due_on: string | null
  approval: 'accepted' | 'rejected' | null
  invoice_id: string | null
  gross: number
}

type Filter = 'open' | 'all' | OrderStatus

/** Zlecenia serwisowe – lista napraw, wyszukiwarka, przyjęcie nowego auta albo sprzętu. */
export default function ServiceOrdersPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('open')
  const [form, setForm] = useState<OrderForm | null>(null)
  const [busy, setBusy] = useState(false)

  const needAll = filter === 'all' || (filter !== 'open' && isClosed(filter))
  const { data, all, failed } = useOpenFirst<{ orders: Row[] }>('/api/zlecenia', companyId, needAll)
  const rows = data?.orders ?? null

  const today = todayLocal()
  const counts = useMemo(() => {
    const c = new Map<Filter, number>()
    for (const r of rows ?? []) {
      c.set(r.status, (c.get(r.status) ?? 0) + 1)
      if (!isClosed(r.status)) c.set('open', (c.get('open') ?? 0) + 1)
    }
    return c.set('all', rows?.length ?? 0)
  }, [rows])
  const view = (rows ?? []).filter(
    r =>
      (filter === 'all' || (filter === 'open' ? !isClosed(r.status) : r.status === filter)) &&
      matchesQuery([r.number, r.item_name, r.item_serial, r.customer_name, r.customer_phone, r.technician], q),
  )

  async function save() {
    if (!companyId || !form) return
    setBusy(true)
    try {
      const o = await api<{ id: string }>('/api/zlecenia', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...form }),
      })
      router.push(`/zlecenia/${o.id}`)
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
          <Wrench className="h-6 w-6 text-primary" /> Zlecenia serwisowe
        </h1>
        <Button onClick={() => setForm({ ...EMPTY_ORDER, received_on: today })}>
          <Plus className="mr-1.5 h-4 w-4" /> Przyjmij do naprawy
        </Button>
      </div>
      {failed && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>}
      {form && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">Nowe zlecenie</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <OrderFields value={form} onChange={setForm} />
            <div className="flex gap-2">
              <Button onClick={save} disabled={busy || !form.item_name.trim()}>
                {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz zlecenie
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
            aria-label="Szukaj zlecenia"
            placeholder="Szukaj: numer, auto, sprzęt, klient, telefon"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <select
          aria-label="Status zleceń"
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
          value={filter}
          onChange={e => setFilter(e.target.value as Filter)}
        >
          <option value="open">Otwarte ({counts.get('open') ?? 0})</option>
          <option value="all">Wszystkie{all && ` (${counts.get('all')})`}</option>
          {STATUSES.map(s => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
              {(all || !isClosed(s)) && ` (${counts.get(s) ?? 0})`}
            </option>
          ))}
        </select>
      </div>
      {!rows ? (
        !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : view.length === 0 ? (
        <EmptyState
          title={rows.length ? 'Nic nie pasuje do wyszukiwania' : 'Nie ma jeszcze zleceń'}
          hint={rows.length ? undefined : 'Kliknij „Przyjmij do naprawy”, żeby założyć pierwszą kartę zlecenia.'}
        />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Numer</TableHead>
                  <TableHead>Auto / sprzęt</TableHead>
                  <TableHead>Klient</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Termin odbioru</TableHead>
                  <TableHead className="text-right">Kwota brutto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.map(r => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/zlecenia/${r.id}`)}>
                    <TableCell className="font-medium">
                      <button type="button" className="hover:underline">
                        {r.number}
                      </button>
                      <span className="mt-1 block sm:hidden">
                        <StatusBadge status={r.status} />
                      </span>
                    </TableCell>
                    <TableCell>
                      {r.item_name}
                      {r.item_serial && <span className="ml-1 text-muted-foreground">{r.item_serial}</span>}
                    </TableCell>
                    <TableCell>{r.customer_name}</TableCell>
                    <TableCell className="space-x-1">
                      <StatusBadge status={r.status} />
                      {r.status === 'waiting_approval' && r.approval && (
                        <span className={r.approval === 'accepted' ? 'text-emerald-700' : 'text-destructive'}>
                          {r.approval === 'accepted' ? 'klient się zgodził' : 'klient odmówił'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell
                      className={r.due_on && r.due_on < today && !isClosed(r.status) ? 'text-destructive' : ''}
                    >
                      {fmtDate(r.due_on)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.gross ? fmtMoney(r.gross) : ''}</TableCell>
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
