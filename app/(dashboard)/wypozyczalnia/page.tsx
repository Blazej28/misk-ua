'use client'

import { DEFAULT_VAT_RATE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CalendarClock, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { useOpenFirst } from '@/lib/modules/use-open-first'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { fmtDate, fmtMoney, Page } from '@/components/historia-pojazdow/ui'
import { dec, EMPTY_RENTAL, RentalBadge, RentalFields, type RentalForm } from '@/components/wypozyczalnia/ui'
import { selectCls } from '@/components/zlecenia/ui'
import {
  addDays,
  freeQty,
  lateDays,
  rentalTotals,
  STATUS_LABEL,
  STATUSES,
  type Equipment,
  type Rental,
  type RentalStatus,
} from '@/lib/equipment-rental/core'
import { firmVat, LINE_VAT_RATES, lineVatLabel } from '@/lib/service-orders/core'
import { matchesQuery, todayLocal } from '@/lib/vehicle-history/core'

type Filter = 'open' | 'late' | 'all' | RentalStatus
const EMPTY_ITEM = {
  id: '',
  name: '',
  code: '',
  qty: '1',
  daily_rate: '',
  deposit: '',
  replacement_value: '',
  vat_rate: DEFAULT_VAT_RATE,
  active: true,
  notes: '',
}
type ItemForm = typeof EMPTY_ITEM

/** Wypożyczalnia sprzętu: wypożyczenia z terminami zwrotu i lista sprzętu z wolnymi sztukami. */
export default function RentalPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const [tab, setTab] = useState<'rentals' | 'equipment'>('rentals')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('open')
  const [form, setForm] = useState<RentalForm | null>(null)
  const [item, setItem] = useState<ItemForm | null>(null)
  const [busy, setBusy] = useState(false)

  const isDone = (f: Filter) => f === 'returned' || f === 'cancelled'
  const {
    data: d,
    all,
    failed,
    reload,
  } = useOpenFirst<{ rentals: Rental[]; equipment: Equipment[] }>(
    '/api/wypozyczalnia',
    companyId,
    filter === 'all' || isDone(filter),
  )
  useEffect(() => {
    setForm(null)
    setItem(null)
  }, [companyId])

  const today = todayLocal()
  const rentals = d?.rentals ?? []
  const fits = (r: Rental, f: Filter) =>
    f === 'all' ||
    (f === 'open'
      ? r.status === 'reserved' || r.status === 'out'
      : f === 'late'
        ? r.status === 'out' && lateDays(r, today) > 0
        : r.status === f)
  const count = (f: Filter) => rentals.filter(r => fits(r, f)).length
  const view = rentals.filter(
    r =>
      fits(r, filter) &&
      matchesQuery([r.number, r.customer_name, r.customer_phone, r.customer_nip, ...r.lines.map(l => l.name)], q),
  )
  const equipment = (d?.equipment ?? []).filter(e => tab === 'rentals' || matchesQuery([e.name, e.code, e.notes], q))

  async function act(fn: () => Promise<unknown>) {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const save = () =>
    act(async () => {
      const r = await api<{ id: string }>('/api/wypozyczalnia', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, ...form }),
      })
      router.push(`/wypozyczalnia/${r.id}`)
    })
  const saveItem = () =>
    act(async () => {
      if (!item) return
      await api(item.id ? `/api/wypozyczalnia/sprzet/${item.id}` : '/api/wypozyczalnia/sprzet', {
        method: item.id ? 'PATCH' : 'POST',
        body: JSON.stringify({ company_id: companyId, ...item }),
      })
      setItem(null)
      await reload()
      toast.success('Zapisano sprzęt.')
    })
  const removeItem = (e: Equipment) => {
    if (!window.confirm(`Usunąć sprzęt: ${e.name}?`)) return
    void act(async () => {
      await api(`/api/wypozyczalnia/sprzet/${e.id}`, { method: 'DELETE' })
      await reload()
      toast.success('Usunięto sprzęt.')
    })
  }
  const field = (k: Exclude<keyof ItemForm, 'active' | 'id' | 'vat_rate'>, label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`ws-${k}`}>{label}</Label>
      <Input id={`ws-${k}`} value={item![k]} onChange={e => setItem({ ...item!, [k]: e.target.value })} />
    </div>
  )

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <CalendarClock className="h-6 w-6 text-primary" /> Wypożyczalnia sprzętu
        </h1>
        {tab === 'rentals' ? (
          <Button
            onClick={() =>
              setForm({
                ...EMPTY_RENTAL,
                date_from: today,
                date_to: addDays(today, 1),
                // Sposób liczenia dni i cen jak przy ostatnim wypożyczeniu
                day_count: rentals[0]?.day_count ?? 'each',
                price_mode: rentals[0]?.price_mode ?? 'net',
              })
            }
          >
            <Plus className="mr-1.5 h-4 w-4" /> Nowe wypożyczenie
          </Button>
        ) : (
          <Button onClick={() => setItem({ ...EMPTY_ITEM, vat_rate: firmVat(activeCompany?.vat_payer) })}>
            <Plus className="mr-1.5 h-4 w-4" /> Dodaj sprzęt
          </Button>
        )}
      </div>
      <div className="flex gap-2">
        {(
          [
            ['rentals', 'Wypożyczenia'],
            ['equipment', 'Sprzęt'],
          ] as const
        ).map(([k, label]) => (
          <Button key={k} size="sm" variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>
            {label}
          </Button>
        ))}
      </div>
      {failed && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>}

      {tab === 'rentals' && form && d && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">Nowe wypożyczenie</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!d.equipment.length && (
              <p className="text-sm text-amber-700">Najpierw dodaj sprzęt w zakładce „Sprzęt”.</p>
            )}
            <RentalFields value={form} onChange={setForm} equipment={d.equipment} rentals={d.rentals} />
            <div className="flex gap-2">
              <Button onClick={save} disabled={busy || !form.lines.length}>
                {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Zapisz rezerwację
              </Button>
              <Button variant="ghost" onClick={() => setForm(null)}>
                Anuluj
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {tab === 'equipment' && item && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">Sprzęt do wypożyczania</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              {field('name', 'Nazwa')}
              {field('code', 'Numer inwentarzowy albo seryjny')}
              {field('qty', 'Ile sztuk')}
              {field('daily_rate', 'Stawka za dzień')}
              <div className="space-y-1">
                <Label htmlFor="ws-vat">Stawka VAT</Label>
                <select
                  id="ws-vat"
                  className={selectCls}
                  value={item.vat_rate}
                  onChange={e => setItem({ ...item, vat_rate: e.target.value })}
                >
                  {LINE_VAT_RATES.map(v => (
                    <option key={v} value={v}>
                      {lineVatLabel(v)}
                    </option>
                  ))}
                </select>
              </div>
              {field('deposit', 'Kaucja')}
              {field('replacement_value', 'Wartość sprzętu (na umowę)')}
              {field('notes', 'Uwagi')}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={item.active}
                onChange={e => setItem({ ...item, active: e.target.checked })}
              />
              Do wypożyczenia
            </label>
            <div className="flex gap-2">
              <Button onClick={saveItem} disabled={busy || !item.name.trim()}>
                Zapisz sprzęt
              </Button>
              <Button variant="ghost" onClick={() => setItem(null)}>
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
            aria-label="Szukaj w wypożyczalni"
            placeholder={tab === 'rentals' ? 'Szukaj: numer, klient, telefon, sprzęt' : 'Szukaj: nazwa, numer'}
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        {tab === 'rentals' && (
          <select
            aria-label="Które wypożyczenia"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
            value={filter}
            onChange={e => setFilter(e.target.value as Filter)}
          >
            <option value="open">Trwające i rezerwacje ({count('open')})</option>
            <option value="late">Po terminie zwrotu ({count('late')})</option>
            <option value="all">Wszystkie{all && ` (${count('all')})`}</option>
            {STATUSES.map(s => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
                {(all || !isDone(s)) && ` (${count(s)})`}
              </option>
            ))}
          </select>
        )}
      </div>

      {!d ? (
        !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : tab === 'rentals' ? (
        !view.length ? (
          <EmptyState
            title={rentals.length ? 'Nic nie pasuje do wyszukiwania' : 'Nie ma jeszcze wypożyczeń'}
            hint={rentals.length ? undefined : 'Dodaj sprzęt w zakładce „Sprzęt”, a potem kliknij „Nowe wypożyczenie”.'}
          />
        ) : (
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Numer</TableHead>
                    <TableHead>Klient</TableHead>
                    <TableHead>Sprzęt</TableHead>
                    <TableHead className="hidden sm:table-cell">Status</TableHead>
                    <TableHead className="hidden sm:table-cell">Okres</TableHead>
                    <TableHead className="text-right">Razem brutto</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {view.map(r => {
                    const late = lateDays(r, today)
                    const period = (
                      <>
                        {fmtDate(r.issued_on ?? r.date_from)} – {fmtDate(r.returned_on ?? r.date_to)}
                        {r.status === 'out' && late > 0 && (
                          <span className="block text-xs text-destructive">po terminie, dni: {late}</span>
                        )}
                      </>
                    )
                    return (
                      <TableRow
                        key={r.id}
                        className="cursor-pointer"
                        onClick={() => router.push(`/wypozyczalnia/${r.id}`)}
                      >
                        <TableCell className="font-medium">
                          <button type="button" className="hover:underline">
                            {r.number}
                          </button>
                          {/* Na telefonie status i okres pod numerem: inaczej chowają się za prawą krawędzią */}
                          <span className="mt-1 block space-y-1 text-xs font-normal sm:hidden">
                            <RentalBadge status={r.status} />
                            <span className="block">{period}</span>
                          </span>
                        </TableCell>
                        <TableCell>
                          {r.customer_name}
                          <span className="block text-muted-foreground">{r.customer_phone}</span>
                        </TableCell>
                        <TableCell>
                          {r.lines
                            .filter(l => l.per === 'day')
                            .map(l => (l.qty === 1 ? l.name : `${l.name} × ${dec(l.qty)}`))
                            .join(', ')}
                        </TableCell>
                        <TableCell className="hidden sm:table-cell">
                          <RentalBadge status={r.status} />
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap sm:table-cell">{period}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtMoney(rentalTotals(r).gross)}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )
      ) : !equipment.length ? (
        <EmptyState
          title={d.equipment.length ? 'Nic nie pasuje do wyszukiwania' : 'Nie ma jeszcze sprzętu'}
          hint={d.equipment.length ? undefined : 'Kliknij „Dodaj sprzęt” i wpisz stawkę za dzień oraz liczbę sztuk.'}
        />
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Sprzęt</TableHead>
                  <TableHead className="text-right">Wolne dziś</TableHead>
                  <TableHead className="text-right">Stawka za dzień</TableHead>
                  <TableHead className="text-right">Kaucja</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {equipment.map(e => (
                  <TableRow key={e.id} className={e.active ? '' : 'text-muted-foreground'}>
                    <TableCell>
                      {e.name}
                      <span className="block text-muted-foreground">
                        {[e.code, e.active ? '' : 'nie do wypożyczenia'].filter(Boolean).join(', ')}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {Math.max(0, freeQty(e, rentals, today, today, today).free)} z {e.qty}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {e.daily_rate === null ? '' : fmtMoney(e.daily_rate)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {e.deposit === null ? '' : fmtMoney(e.deposit)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Zmień ${e.name}`}
                        onClick={() =>
                          setItem({
                            id: e.id,
                            name: e.name,
                            code: e.code ?? '',
                            qty: String(e.qty),
                            daily_rate: dec(e.daily_rate),
                            deposit: dec(e.deposit),
                            replacement_value: dec(e.replacement_value),
                            vat_rate: e.vat_rate,
                            active: e.active,
                            notes: e.notes ?? '',
                          })
                        }
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Usuń ${e.name}`}
                        disabled={busy}
                        onClick={() => removeItem(e)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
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
