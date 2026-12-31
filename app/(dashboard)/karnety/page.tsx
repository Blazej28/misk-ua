'use client'

import { DEFAULT_VAT_RATE } from '@/lib/country'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, FileText, Loader2, Pencil, Plus, Ticket, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { fmtDate, fmtMoney, Page } from '@/components/historia-pojazdow/ui'
import { VatSelect } from '@/components/najem/ui'
import { dec } from '@/components/wypozyczalnia/ui'
import { firmVat } from '@/lib/service-orders/core'
import { selectCls } from '@/components/zlecenia/ui'
import {
  addDays,
  daysLeft,
  entriesLeft,
  passStatus,
  STATUS_LABEL,
  summary,
  usedEntries,
  validTo,
  type Pass,
  type PassStatus,
  type PassType,
} from '@/lib/service-passes/core'
import { matchesQuery, todayLocal } from '@/lib/vehicle-history/core'

type SoldPass = Pass & { sold_on: string }
interface Data {
  passes: SoldPass[]
  types: PassType[]
}
interface TypeForm {
  id: string
  name: string
  entries: string
  valid_days: string
  price: string
  vat_rate: string
  active: boolean
}
const EMPTY_TYPE: TypeForm = {
  id: '',
  name: '',
  entries: '',
  valid_days: '',
  price: '',
  vat_rate: DEFAULT_VAT_RATE,
  active: true,
}

const CUSTOMER = {
  customer_name: '',
  customer_phone: '',
  customer_email: '',
  customer_nip: '',
  customer_address: '',
  customer_postal_code: '',
  customer_city: '',
}
const EMPTY_SALE = { id: '', type_id: '', valid_from: '', valid_to: '', price: '', paid_on: '', notes: '', ...CUSTOMER }
type SaleForm = typeof EMPTY_SALE
const customerOf = (p: Pass) =>
  Object.fromEntries(Object.keys(CUSTOMER).map(k => [k, p[k as keyof typeof CUSTOMER] ?? ''])) as typeof CUSTOMER

const TONE: Record<PassStatus, string> = {
  active: 'bg-emerald-100 text-emerald-900',
  future: 'bg-sky-100 text-sky-900',
  used: 'bg-muted text-muted-foreground',
  expired: 'bg-amber-100 text-amber-900',
  cancelled: 'bg-muted text-muted-foreground line-through',
}

/** Karnety i pakiety usług: rodzaje, sprzedaż, licznik wejść, ważność, wpłata i faktura. */
export default function PassesPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [d, setD] = useState<Data | null>(null)
  const [failed, setFailed] = useState('')
  const [tab, setTab] = useState<'passes' | 'types'>('passes')
  const [show, setShow] = useState<'current' | 'all'>('current')
  const [query, setQuery] = useState('')
  const [sale, setSale] = useState<SaleForm | null>(null)
  const [type, setType] = useState<TypeForm | null>(null)
  const [open, setOpen] = useState('')
  const [use, setUse] = useState({ on: todayLocal(), qty: '1', note: '' })
  const [busy, setBusy] = useState(false)

  const load = useCallback(
    async (current: () => boolean = () => true) => {
      if (!companyId) return
      try {
        const r = await api<Data>(`/api/karnety?company_id=${encodeURIComponent(companyId)}`)
        if (!current()) return
        setD(r)
        setFailed('')
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [companyId],
  )
  useEffect(() => {
    let active = true
    setD(null)
    setSale(null)
    setType(null)
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])

  const today = todayLocal()
  const rows = useMemo(
    () =>
      (d?.passes ?? []).filter(p => {
        const s = passStatus(p, today)
        return (
          (show === 'all' || s === 'active' || s === 'future') &&
          matchesQuery([p.customer_name, p.customer_phone, p.customer_email, p.number, p.name], query)
        )
      }),
    [d, query, show, today],
  )

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true)
    try {
      await fn()
      await load()
      toast.success(ok)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const patch = (p: Pass, body: object, ok: string) =>
    act(() => api(`/api/karnety/${p.id}`, { method: 'PATCH', body: JSON.stringify(body) }), ok)
  const saveType = () =>
    act(async () => {
      if (!type) return
      await api(type.id ? `/api/karnety/rodzaje/${type.id}` : '/api/karnety/rodzaje', {
        method: type.id ? 'PATCH' : 'POST',
        body: JSON.stringify({ company_id: companyId, ...type }),
      })
      setType(null)
    }, 'Zapisano rodzaj karnetu.')
  const saveSale = () =>
    act(
      async () => {
        if (!sale) return
        const { id, type_id, valid_to, ...rest } = sale
        await api(id ? `/api/karnety/${id}` : '/api/karnety', {
          method: id ? 'PATCH' : 'POST',
          body: JSON.stringify(id ? { ...rest, valid_to } : { company_id: companyId, type_id, ...rest }),
        })
        setSale(null)
      },
      sale?.id ? 'Zapisano zmiany.' : 'Sprzedano karnet.',
    )
  function startSale(p?: Pass) {
    // Kolejny karnet zaczyna się dzień po końcu poprzedniego, jeśli ten jeszcze trwa
    const next = p?.valid_to && p.valid_to >= today && entriesLeft(p) !== 0 ? addDays(p.valid_to, 1) : today
    const t = d?.types.find(x => x.active && (!p || x.id === p.type_id)) ?? d?.types.find(x => x.active)
    setSale({
      ...EMPTY_SALE,
      ...(p && customerOf(p)),
      type_id: t?.id ?? '',
      price: dec(t?.price ?? null),
      valid_from: next,
      paid_on: today,
    })
    window.scrollTo({ top: 0 })
  }
  function editSale(p: Pass) {
    setSale({
      ...customerOf(p),
      id: p.id,
      type_id: p.type_id ?? '',
      valid_from: p.valid_from,
      valid_to: p.valid_to ?? '',
      price: dec(p.price),
      paid_on: p.paid_on ?? '',
      notes: p.notes ?? '',
    })
    window.scrollTo({ top: 0 })
  }

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  const types = (d?.types ?? []).filter(t => t.active)
  const chosen = d?.types.find(t => t.id === sale?.type_id)
  const s = summary(d?.passes ?? [], today)
  const field = (k: Exclude<keyof SaleForm, 'id' | 'type_id'>, label: string, date = false) => (
    <div className="space-y-1">
      <Label htmlFor={`kn-${k}`}>{label}</Label>
      <Input
        id={`kn-${k}`}
        type={date ? 'date' : undefined}
        list={k === 'customer_name' ? 'kn-klienci' : undefined}
        value={sale![k]}
        onChange={e => {
          const v = e.target.value
          // Znany klient: reszta danych z jego ostatniego karnetu
          const known =
            k === 'customer_name' && !sale!.id && !sale!.customer_phone && d?.passes.find(p => p.customer_name === v)
          setSale({ ...sale!, ...(known && customerOf(known)), [k]: v })
        }}
      />
    </div>
  )
  const typeField = (k: 'name' | 'entries' | 'valid_days' | 'price', label: string, placeholder?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`kt-${k}`}>{label}</Label>
      <Input
        id={`kt-${k}`}
        placeholder={placeholder}
        value={type![k]}
        onChange={e => setType({ ...type!, [k]: e.target.value })}
      />
    </div>
  )
  const terms = (t: Pick<PassType, 'entries' | 'valid_days'>) =>
    `${t.entries ? `wejść: ${t.entries}` : 'bez limitu wejść'}, ${t.valid_days ? `ważny dni: ${t.valid_days}` : 'bezterminowo'}`

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Ticket className="h-6 w-6 text-primary" /> Karnety i pakiety usług
        </h1>
        {tab === 'types' ? (
          <Button onClick={() => setType({ ...EMPTY_TYPE, vat_rate: firmVat(activeCompany?.vat_payer) })}>
            <Plus className="mr-1.5 h-4 w-4" /> Nowy rodzaj
          </Button>
        ) : (
          types.length > 0 && (
            <Button onClick={() => startSale()}>
              <Plus className="mr-1.5 h-4 w-4" /> Sprzedaj karnet
            </Button>
          )
        )}
      </div>
      <div className="flex gap-2">
        {(
          [
            ['passes', 'Karnety klientów'],
            ['types', 'Rodzaje karnetów'],
          ] as const
        ).map(([k, label]) => (
          <Button key={k} size="sm" variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>
            {label}
          </Button>
        ))}
      </div>
      {failed && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>}

      {!d ? (
        !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : tab === 'types' ? (
        <>
          {type && (
            <Card className="border-primary">
              <CardHeader>
                <CardTitle className="text-base">Rodzaj karnetu</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  {typeField('name', 'Nazwa karnetu', 'np. 10 wejść na zajęcia')}
                  {typeField('entries', 'Liczba wejść lub zabiegów', 'puste = bez limitu')}
                  {typeField('valid_days', 'Ważność w dniach', 'puste = bezterminowo')}
                  {typeField('price', 'Cena brutto')}
                  <div className="space-y-1">
                    <Label htmlFor="kt-vat">Stawka VAT</Label>
                    <VatSelect
                      id="kt-vat"
                      value={type.vat_rate}
                      onChange={vat_rate => setType({ ...type, vat_rate })}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={type.active}
                    onChange={e => setType({ ...type, active: e.target.checked })}
                  />
                  W sprzedaży
                </label>
                <p className="text-sm text-muted-foreground">
                  Zmiana ceny lub liczby wejść dotyczy tylko nowych karnetów. Sprzedane zostają bez zmian.
                </p>
                <div className="flex gap-2">
                  <Button disabled={busy || !type.name.trim()} onClick={saveType}>
                    Zapisz rodzaj
                  </Button>
                  <Button variant="ghost" onClick={() => setType(null)}>
                    Anuluj
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
          {!d.types.length ? (
            <EmptyState
              title="Nie ma jeszcze rodzajów karnetów"
              hint="Kliknij „Nowy rodzaj”, np. 10 wejść ważnych 60 dni albo miesiąc bez limitu."
            />
          ) : (
            <Card>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Rodzaj</TableHead>
                      <TableHead className="text-right">Cena brutto</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.types.map(t => (
                      <TableRow key={t.id} className={t.active ? '' : 'text-muted-foreground'}>
                        <TableCell>
                          {t.name}
                          <span className="block text-muted-foreground">
                            {terms(t)}
                            {!t.active && ', poza sprzedażą'}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{fmtMoney(t.price)}</TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Zmień rodzaj ${t.name}`}
                            onClick={() =>
                              setType({
                                ...t,
                                entries: dec(t.entries),
                                valid_days: dec(t.valid_days),
                                price: dec(t.price),
                              })
                            }
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={`Usuń rodzaj ${t.name}`}
                            onClick={() => {
                              if (window.confirm(`Usunąć rodzaj: ${t.name}? Sprzedane karnety zostaną.`))
                                void act(
                                  () => api(`/api/karnety/rodzaje/${t.id}`, { method: 'DELETE' }),
                                  'Usunięto rodzaj karnetu.',
                                )
                            }}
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
        </>
      ) : (
        <>
          {sale && (
            <Card className="border-primary">
              <CardHeader>
                <CardTitle className="text-base">{sale.id ? 'Zmiana karnetu' : 'Sprzedaż karnetu'}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  {!sale.id && (
                    <div className="space-y-1">
                      <Label htmlFor="kn-type">Rodzaj karnetu</Label>
                      <select
                        id="kn-type"
                        className={selectCls}
                        value={sale.type_id}
                        onChange={e =>
                          setSale({
                            ...sale,
                            type_id: e.target.value,
                            price: dec(types.find(t => t.id === e.target.value)?.price ?? null),
                          })
                        }
                      >
                        {types.map(t => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {field('valid_from', 'Ważny od', true)}
                  {sale.id && field('valid_to', 'Ważny do (puste = bezterminowo)', true)}
                  {field('price', 'Cena brutto')}
                  {field('paid_on', 'Zapłacono dnia (puste = nie zapłacono)', true)}
                </div>
                {!sale.id && chosen && sale.valid_from && (
                  <p className="text-sm text-muted-foreground">
                    {chosen.entries ? `Wejść: ${chosen.entries}` : 'Bez limitu wejść'},{' '}
                    {chosen.valid_days
                      ? `ważny do ${fmtDate(validTo(sale.valid_from, chosen.valid_days)!)}`
                      : 'bezterminowo'}
                    .
                  </p>
                )}
                <p className="text-sm font-medium">Klient</p>
                <datalist id="kn-klienci">
                  {[...new Set(d.passes.map(p => p.customer_name))].map(x => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
                <div className="grid gap-3 sm:grid-cols-3">
                  {field('customer_name', 'Imię i nazwisko albo firma')}
                  {field('customer_phone', 'Telefon')}
                  {field('customer_email', 'E-mail')}
                  {field('customer_nip', 'NIP (gdy faktura na firmę)')}
                  {field('customer_address', 'Ulica i numer')}
                  {field('customer_postal_code', 'Kod pocztowy')}
                  {field('customer_city', 'Miejscowość')}
                  {field('notes', 'Uwagi')}
                </div>
                <div className="flex gap-2">
                  <Button disabled={busy || !sale.customer_name.trim()} onClick={saveSale}>
                    {sale.id ? 'Zapisz zmiany' : 'Zapisz sprzedaż karnetu'}
                  </Button>
                  <Button variant="ghost" onClick={() => setSale(null)}>
                    Anuluj
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
          {!d.passes.length ? (
            !sale && (
              <EmptyState
                title="Nie ma jeszcze karnetów"
                hint={
                  types.length
                    ? 'Kliknij „Sprzedaj karnet”.'
                    : 'Najpierw dodaj rodzaj w zakładce „Rodzaje karnetów”, np. 10 wejść ważnych 60 dni.'
                }
              />
            )
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ['Aktywne karnety', String(s.active)],
                  [`Sprzedaż w tym miesiącu (${s.sold})`, fmtMoney(s.soldValue)],
                  ['Niezapłacone', fmtMoney(s.unpaid)],
                ].map(([label, value]) => (
                  <Card key={label}>
                    <CardContent>
                      <p className="text-sm text-muted-foreground">{label}</p>
                      <p className="text-xl font-semibold tabular-nums">{value}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  aria-label="Szukaj karnetu"
                  placeholder="Nazwisko, telefon albo numer karnetu"
                  className="max-w-xs"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                />
                <select
                  aria-label="Które karnety"
                  className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                  value={show}
                  onChange={e => setShow(e.target.value as typeof show)}
                >
                  <option value="current">Aktywne</option>
                  <option value="all">Wszystkie</option>
                </select>
              </div>
              {!rows.length && <EmptyState title="Nie ma takich karnetów" />}
              {rows.map(p => {
                const status = passStatus(p, today)
                const left = entriesLeft(p)
                const days = daysLeft(p, today)
                const shown = open === p.id
                return (
                  <Card key={p.id} data-testid="karnet">
                    <CardContent className="space-y-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="mr-auto min-w-0">
                          <p className="font-medium">
                            {p.customer_name}{' '}
                            <Badge variant="secondary" className={TONE[status]}>
                              {STATUS_LABEL[status]}
                            </Badge>
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {[p.name, p.number, p.customer_phone].filter(Boolean).join(', ')}
                          </p>
                          <p className="text-sm">
                            {p.valid_to
                              ? `Ważny od ${fmtDate(p.valid_from)} do ${fmtDate(p.valid_to)}`
                              : `Ważny od ${fmtDate(p.valid_from)}, bezterminowo`}
                            {days !== null && days <= 7 && (
                              <span className="text-amber-700">
                                {days === 0 ? ', ostatni dzień' : `, dni do końca: ${days}`}
                              </span>
                            )}
                            {!p.paid_on && !p.cancelled && (
                              <span className="text-destructive">, do zapłaty {fmtMoney(p.price)}</span>
                            )}
                          </p>
                        </div>
                        <p className="text-right text-sm">
                          {left === null ? 'Wykorzystano wejść' : 'Zostało wejść'}
                          <span className="block text-xl font-semibold tabular-nums">
                            {left === null ? usedEntries(p) : `${left} z ${p.entries}`}
                          </span>
                        </p>
                        {status === 'active' && (
                          <Button disabled={busy} onClick={() => patch(p, { action: 'use' }, 'Zapisano wejście.')}>
                            Zapisz wejście
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          aria-expanded={shown}
                          onClick={() => {
                            setOpen(shown ? '' : p.id)
                            setUse({ on: today, qty: '1', note: '' })
                          }}
                        >
                          Szczegóły <ChevronDown className={`ml-1.5 h-4 w-4 ${shown ? 'rotate-180' : ''}`} />
                        </Button>
                      </div>
                      {shown && (
                        <div className="space-y-3 border-t pt-3">
                          <div className="flex flex-wrap gap-2">
                            {!p.paid_on && !p.cancelled && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => patch(p, { paid_on: today }, 'Zapisano wpłatę.')}
                              >
                                Zapłacono dziś
                              </Button>
                            )}
                            {p.invoice_id ? (
                              <Button size="sm" variant="outline" asChild>
                                <Link href={`/invoices/sales/${p.invoice_id}`}>
                                  <FileText className="mr-1.5 h-4 w-4" /> Otwórz fakturę
                                </Link>
                              </Button>
                            ) : (
                              !p.cancelled && (
                                <Button size="sm" variant="outline" asChild>
                                  <Link href={`/invoices/new?modul=karnety&ids=${p.id}`}>
                                    <FileText className="mr-1.5 h-4 w-4" /> Wystaw fakturę
                                  </Link>
                                </Button>
                              )
                            )}
                            {types.length > 0 && (
                              <Button size="sm" variant="outline" onClick={() => startSale(p)}>
                                <Plus className="mr-1.5 h-4 w-4" /> Kolejny karnet
                              </Button>
                            )}
                            <Button size="sm" variant="outline" onClick={() => editSale(p)}>
                              <Pencil className="mr-1.5 h-4 w-4" /> Zmień dane lub ważność
                            </Button>
                            {!p.cancelled && !p.invoice_id && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => {
                                  if (window.confirm(`Anulować karnet ${p.number}?`))
                                    void patch(p, { action: 'cancel' }, 'Anulowano karnet.')
                                }}
                              >
                                Anuluj karnet
                              </Button>
                            )}
                            {p.cancelled && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => patch(p, { action: 'restore' }, 'Przywrócono karnet.')}
                              >
                                Przywróć
                              </Button>
                            )}
                            {!p.invoice_id && !p.uses.length && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => {
                                  if (window.confirm(`Usunąć karnet ${p.number}?`))
                                    void act(
                                      () => api(`/api/karnety/${p.id}`, { method: 'DELETE' }),
                                      'Usunięto karnet.',
                                    )
                                }}
                              >
                                <Trash2 className="mr-1.5 h-4 w-4" /> Usuń
                              </Button>
                            )}
                          </div>
                          {p.notes && <p className="text-sm">{p.notes}</p>}
                          {!p.cancelled && left !== 0 && (
                            <div className="flex flex-wrap items-end gap-2">
                              <div className="space-y-1">
                                <Label htmlFor="kn-u-on">Dzień wejścia</Label>
                                <Input
                                  id="kn-u-on"
                                  type="date"
                                  value={use.on}
                                  onChange={e => setUse({ ...use, on: e.target.value })}
                                />
                              </div>
                              <div className="w-24 space-y-1">
                                <Label htmlFor="kn-u-qty">Ile wejść</Label>
                                <Input
                                  id="kn-u-qty"
                                  inputMode="numeric"
                                  value={use.qty}
                                  onChange={e => setUse({ ...use, qty: e.target.value })}
                                />
                              </div>
                              <div className="space-y-1">
                                <Label htmlFor="kn-u-note">Opis (np. zabieg)</Label>
                                <Input
                                  id="kn-u-note"
                                  value={use.note}
                                  onChange={e => setUse({ ...use, note: e.target.value })}
                                />
                              </div>
                              <Button
                                variant="outline"
                                disabled={busy}
                                onClick={() => patch(p, { action: 'use', ...use }, 'Zapisano wejście.')}
                              >
                                Dodaj wejście
                              </Button>
                            </div>
                          )}
                          {p.uses.length > 0 && (
                            <ul className="divide-y rounded-md border text-sm">
                              {[...p.uses].reverse().map(u => (
                                <li key={u.id} className="flex items-center gap-2 px-3 py-1">
                                  <span className="mr-auto">
                                    {fmtDate(u.on)}
                                    {u.qty > 1 && `, wejść: ${u.qty}`}
                                    {u.note && `, ${u.note}`}
                                  </span>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={busy}
                                    aria-label={`Usuń wejście z ${fmtDate(u.on)}`}
                                    onClick={() => patch(p, { action: 'undo', use_id: u.id }, 'Usunięto wejście.')}
                                  >
                                    <X className="h-4 w-4" />
                                  </Button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )
              })}
            </>
          )}
        </>
      )}
    </Page>
  )
}
