'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { flushSync } from 'react-dom'
import { Check, FileText, KeyRound, Loader2, Pencil, Plus, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { firmVat, lineVatLabel } from '@/lib/service-orders/core'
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
import { MonthPicker, monthLabel } from '@/components/modules/month-picker'
import {
  EMPTY_TENANCY,
  formLines,
  lineForms,
  MonthLines,
  TenancyFields,
  tenancyForm,
  type LineForm,
  type TenancyForm,
} from '@/components/najem/ui'
import { dec } from '@/components/wypozyczalnia/ui'
import type { CompanyContact } from '@/lib/modules/contact'
import {
  activeIn,
  daysToEnd,
  defaultLines,
  lineValue,
  monthTotals,
  PAY_LABEL,
  payState,
  rentDue,
  waitsForReading,
  type MonthInvoice,
  type PayState,
  type Premises,
  type RentMonth,
  type Tenancy,
} from '@/lib/premises-rental/core'
import { todayLocal } from '@/lib/vehicle-history/core'

interface Data {
  premises: Premises[]
  tenancies: Tenancy[]
  months: RentMonth[]
  invoices: Record<string, MonthInvoice | undefined>
  company: CompanyContact
}
type Tab = 'month' | 'tenancies' | 'premises'
const EMPTY_PREMISES = { id: '', name: '', address: '', area: '', notes: '', active: true }

const TONE: Record<PayState, string> = {
  paid: 'bg-emerald-100 text-emerald-900',
  overdue: 'bg-red-100 text-red-900',
  due: 'bg-amber-100 text-amber-900',
  none: 'bg-slate-100 text-slate-900',
}

/** Najem lokali: rozliczenie miesiąca (czynsz i media), umowy z najemcami, lokale. */
export default function PremisesRentalPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const router = useRouter()
  const [month, setMonth] = useState(todayLocal().slice(0, 7))
  const [d, setD] = useState<Data | null>(null)
  const [failed, setFailed] = useState('')
  const [tab, setTab] = useState<Tab>('month')
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState<{ tenancy: string; lines: LineForm[] } | null>(null)
  const [tenancy, setTenancy] = useState<{ id: string; form: TenancyForm } | null>(null)
  const [place, setPlace] = useState<typeof EMPTY_PREMISES | null>(null)
  const [paper, setPaper] = useState<string | null>(null)

  const load = useCallback(
    async (current: () => boolean = () => true) => {
      if (!companyId) return
      try {
        const r = await api<Data>(`/api/najem?${new URLSearchParams({ company_id: companyId, miesiac: month })}`)
        if (!current()) return
        setD(r)
        setFailed('')
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [companyId, month],
  )
  useEffect(() => {
    let active = true
    setEdit(null)
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])
  useEffect(() => {
    setD(null)
    setTenancy(null)
    setPlace(null)
  }, [companyId])

  async function act(fn: () => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    try {
      await fn()
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  const post = <T,>(url: string, body: object, method = 'POST') =>
    api<T>(url, { method, body: JSON.stringify({ company_id: companyId, ...body }) })

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>

  const today = todayLocal()
  const premises = d?.premises ?? []
  const nameOf = (id: string) => premises.find(p => p.id === id)?.name ?? ''
  const rows = (d?.tenancies ?? [])
    .filter(t => activeIn(t, month) || d!.months.some(m => m.tenancy_id === t.id && m.month === month))
    .map(t => {
      const saved = d!.months.find(m => m.tenancy_id === t.id && m.month === month) ?? null
      const before = d!.months.find(m => m.tenancy_id === t.id && m.month < month)
      const lines = saved?.lines ?? defaultLines(t, month, before?.lines)
      const invoice = (saved?.invoice_id && d!.invoices[saved.invoice_id]) || null
      const debts = d!.months.filter(
        m =>
          m.tenancy_id === t.id &&
          m.month < month &&
          payState(m, (m.invoice_id && d!.invoices[m.invoice_id]) || null, t.due_day, m.month, today) === 'overdue',
      )
      return {
        t,
        saved,
        lines,
        invoice,
        mode: saved?.price_mode ?? t.price_mode,
        state: payState(saved, invoice, t.due_day, month, today),
        debt: debts.reduce((s, m) => s + monthTotals(m.lines, m.price_mode).gross, 0),
      }
    })
    .sort((a, b) => nameOf(a.t.premises_id).localeCompare(nameOf(b.t.premises_id)))
  const total = rows.reduce((s, r) => s + monthTotals(r.lines, r.mode).gross, 0)
  const paid = rows.filter(r => r.state === 'paid').reduce((s, r) => s + monthTotals(r.lines, r.mode).gross, 0)
  type Row = (typeof rows)[number]

  /** Zapis miesiąca z pozycjami z ekranu (gdy jeszcze go nie ma w bazie). */
  const ensure = async (r: Row) =>
    r.saved ?? (await post<RentMonth>('/api/najem/miesiac', { tenancy_id: r.t.id, month, lines: r.lines }))
  const invoice = (r: Row) =>
    act(async () => {
      if (waitsForReading(r.lines)) throw new Error('Najpierw uzupełnij odczyty liczników.')
      router.push(`/invoices/new?modul=najem&ids=${(await ensure(r)).id}`)
    })
  const setPaid = (r: Row, paid_on: string | null) =>
    act(async () => {
      await ensure(r)
      await post('/api/najem/miesiac', { tenancy_id: r.t.id, month, paid_on })
      await load()
      toast.success(paid_on ? 'Zapisano wpłatę.' : 'Cofnięto wpłatę.')
    })
  const saveLines = () =>
    act(async () => {
      if (!edit) return
      await post('/api/najem/miesiac', { tenancy_id: edit.tenancy, month, lines: formLines(edit.lines) })
      setEdit(null)
      await load()
      toast.success('Zapisano rozliczenie.')
    })
  const print = (id: string) => {
    flushSync(() => setPaper(id))
    window.print()
  }
  const saveTenancy = () =>
    act(async () => {
      if (!tenancy) return
      const url = tenancy.id ? `/api/najem/umowy/${tenancy.id}` : '/api/najem/umowy'
      await post(url, tenancy.form, tenancy.id ? 'PATCH' : 'POST')
      setTenancy(null)
      await load()
      toast.success('Zapisano umowę.')
    })
  const savePlace = () =>
    act(async () => {
      if (!place) return
      await post(place.id ? `/api/najem/lokale/${place.id}` : '/api/najem/lokale', place, place.id ? 'PATCH' : 'POST')
      setPlace(null)
      await load()
      toast.success('Zapisano lokal.')
    })
  const remove = (url: string, question: string) => {
    if (!window.confirm(question)) return
    void act(async () => {
      await api(url, { method: 'DELETE' })
      await load()
      toast.success('Usunięto.')
    })
  }
  const printed = rows.find(r => r.t.id === paper)
  const placeInput = (k: 'name' | 'address' | 'area' | 'notes', label: string) => (
    <div className="space-y-1">
      <Label htmlFor={`np-${k}`}>{label}</Label>
      <Input id={`np-${k}`} value={place![k]} onChange={e => setPlace({ ...place!, [k]: e.target.value })} />
    </div>
  )

  return (
    <>
      <div className="print:hidden">
        <Page>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              <KeyRound className="h-6 w-6 text-primary" /> Najem lokali
            </h1>
            {tab === 'month' && <MonthPicker month={month} onChange={setMonth} />}
            {tab === 'tenancies' && (
              <Button
                disabled={!premises.length}
                onClick={() =>
                  setTenancy({
                    id: '',
                    form: {
                      ...EMPTY_TENANCY,
                      vat_rate: firmVat(activeCompany?.vat_payer),
                      date_from: today,
                      premises_id: premises.length === 1 ? premises[0].id : '',
                    },
                  })
                }
              >
                <Plus className="mr-1.5 h-4 w-4" /> Nowa umowa
              </Button>
            )}
            {tab === 'premises' && (
              <Button onClick={() => setPlace(EMPTY_PREMISES)}>
                <Plus className="mr-1.5 h-4 w-4" /> Dodaj lokal
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['month', 'Rozliczenie miesiąca'],
                ['tenancies', 'Najemcy i umowy'],
                ['premises', 'Lokale'],
              ] as const
            ).map(([k, label]) => (
              <Button key={k} size="sm" variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>
                {label}
              </Button>
            ))}
          </div>
          {failed && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>
          )}

          {!d ? (
            !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : tab === 'month' ? (
            !rows.length ? (
              <EmptyState
                title="Nie ma najmów w tym miesiącu"
                hint="Dodaj lokal w zakładce „Lokale”, a potem umowę w zakładce „Najemcy i umowy”."
              />
            ) : (
              <>
                <p className="text-sm">
                  Do zapłaty w tym miesiącu: <strong>{fmtMoney(total)}</strong> brutto, zapłacone: {fmtMoney(paid)}
                </p>
                {rows.map(r => (
                  <Card key={r.t.id}>
                    <CardHeader className="flex flex-row flex-wrap items-center gap-2">
                      <CardTitle className="mr-auto text-base">
                        {nameOf(r.t.premises_id)} <span className="font-normal">{r.t.tenant_name}</span>
                      </CardTitle>
                      <Badge variant="secondary" className={TONE[r.state]}>
                        {PAY_LABEL[r.state]}
                      </Badge>
                      <span className="font-semibold tabular-nums">{fmtMoney(monthTotals(r.lines, r.mode).gross)}</span>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {edit?.tenancy === r.t.id ? (
                        <>
                          <MonthLines
                            value={edit.lines}
                            mode={r.mode}
                            onChange={lines => setEdit({ tenancy: r.t.id, lines })}
                          />
                          <div className="flex gap-2">
                            <Button disabled={busy || !edit.lines.length} onClick={saveLines}>
                              Zapisz rozliczenie
                            </Button>
                            <Button variant="ghost" onClick={() => setEdit(null)}>
                              Anuluj
                            </Button>
                          </div>
                        </>
                      ) : (
                        <>
                          <p className="text-sm text-muted-foreground">
                            {r.lines
                              .map(l => `${l.name}: ${l.qty === null ? 'brak odczytu' : fmtMoney(lineValue(l))}`)
                              .join(', ')}{' '}
                            ({r.mode === 'net' ? 'netto' : 'brutto'}). Termin płatności:{' '}
                            {fmtDate(r.invoice?.due_date ?? rentDue(r.t.due_day, month))}
                            {r.saved?.paid_on && `, zapłacono ${fmtDate(r.saved.paid_on)}`}
                          </p>
                          {r.debt > 0 && (
                            <p className="text-sm text-destructive">
                              Zaległość z poprzednich miesięcy: {fmtMoney(r.debt)}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {r.invoice ? (
                              <Button asChild size="sm" variant="outline">
                                <Link href={`/invoices/sales/${r.invoice.id}`}>
                                  <FileText className="mr-1.5 h-4 w-4" /> Faktura {r.invoice.number ?? '(szkic)'}
                                </Link>
                              </Button>
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setEdit({ tenancy: r.t.id, lines: lineForms(r.lines) })}
                                >
                                  <Pencil className="mr-1.5 h-4 w-4" /> Media i pozycje
                                </Button>
                                <Button size="sm" disabled={busy} onClick={() => invoice(r)}>
                                  <FileText className="mr-1.5 h-4 w-4" /> Wystaw fakturę
                                </Button>
                              </>
                            )}
                            <Button size="sm" variant="outline" onClick={() => print(r.t.id)}>
                              <Printer className="mr-1.5 h-4 w-4" /> Drukuj dla najemcy
                            </Button>
                            {!r.invoice &&
                              (r.saved?.paid_on ? (
                                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPaid(r, null)}>
                                  Cofnij wpłatę
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy || waitsForReading(r.lines)}
                                  onClick={() => setPaid(r, today)}
                                >
                                  <Check className="mr-1.5 h-4 w-4" /> Zapłacone dziś
                                </Button>
                              ))}
                          </div>
                        </>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </>
            )
          ) : tab === 'tenancies' ? (
            <>
              {tenancy && (
                <Card className="border-primary">
                  <CardHeader>
                    <CardTitle className="text-base">Umowa najmu</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <TenancyFields
                      value={tenancy.form}
                      premises={premises}
                      onChange={form => setTenancy({ ...tenancy, form })}
                    />
                    <div className="flex gap-2">
                      <Button disabled={busy} onClick={saveTenancy}>
                        Zapisz umowę
                      </Button>
                      <Button variant="ghost" onClick={() => setTenancy(null)}>
                        Anuluj
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
              {!d.tenancies.length ? (
                <EmptyState
                  title="Nie ma jeszcze umów"
                  hint={premises.length ? 'Kliknij „Nowa umowa”.' : 'Najpierw dodaj lokal w zakładce „Lokale”.'}
                />
              ) : (
                <Card>
                  <CardContent className="overflow-x-auto p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Lokal</TableHead>
                          <TableHead>Najemca</TableHead>
                          <TableHead>Umowa</TableHead>
                          <TableHead className="text-right">Czynsz</TableHead>
                          <TableHead className="text-right">Kaucja</TableHead>
                          <TableHead />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {d.tenancies.map(t => {
                          const left = daysToEnd(t.date_to, today)
                          return (
                            <TableRow key={t.id} className={left !== null && left < 0 ? 'text-muted-foreground' : ''}>
                              <TableCell>{nameOf(t.premises_id)}</TableCell>
                              <TableCell>
                                {t.tenant_name}
                                <span className="block text-muted-foreground">{t.tenant_phone}</span>
                              </TableCell>
                              <TableCell>
                                {fmtDate(t.date_from)} – {t.date_to ? fmtDate(t.date_to) : 'bezterminowo'}
                                {left !== null && left <= 30 && (
                                  <span className="block text-xs text-amber-700">
                                    {left < 0 ? 'zakończona' : `kończy się, dni: ${left}`}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {fmtMoney(t.rent)} {t.price_mode === 'net' ? 'netto' : 'brutto'}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {t.deposit !== null && fmtMoney(t.deposit)}
                                {t.deposit !== null && (
                                  <span className="block text-xs text-muted-foreground">
                                    {t.deposit_returned_on
                                      ? `oddana ${fmtMoney(t.deposit_returned)}`
                                      : t.deposit_received_on
                                        ? 'wpłacona'
                                        : 'niewpłacona'}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Zmień umowę: ${t.tenant_name}`}
                                  onClick={() => setTenancy({ id: t.id, form: tenancyForm(t) })}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  aria-label={`Usuń umowę: ${t.tenant_name}`}
                                  onClick={() =>
                                    remove(`/api/najem/umowy/${t.id}`, `Usunąć umowę najmu: ${t.tenant_name}?`)
                                  }
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
            </>
          ) : (
            <>
              {place && (
                <Card className="border-primary">
                  <CardHeader>
                    <CardTitle className="text-base">Lokal</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-4">
                      {placeInput('name', 'Nazwa lokalu')}
                      {placeInput('address', 'Adres lokalu')}
                      {placeInput('area', 'Powierzchnia (m²)')}
                      {placeInput('notes', 'Uwagi (np. numery liczników)')}
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={place.active}
                        onChange={e => setPlace({ ...place, active: e.target.checked })}
                      />
                      Na wynajem
                    </label>
                    <div className="flex gap-2">
                      <Button disabled={busy || !place.name.trim()} onClick={savePlace}>
                        Zapisz lokal
                      </Button>
                      <Button variant="ghost" onClick={() => setPlace(null)}>
                        Anuluj
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
              {!premises.length ? (
                <EmptyState title="Nie ma jeszcze lokali" hint="Kliknij „Dodaj lokal”." />
              ) : (
                <Card>
                  <CardContent className="overflow-x-auto p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Lokal</TableHead>
                          <TableHead>Adres</TableHead>
                          <TableHead>Dziś</TableHead>
                          <TableHead />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {premises.map(p => {
                          const now = d.tenancies.filter(
                            t => t.premises_id === p.id && t.date_from <= today && (!t.date_to || t.date_to >= today),
                          )
                          return (
                            <TableRow key={p.id}>
                              <TableCell>
                                {p.name}
                                <span className="block text-muted-foreground">
                                  {[p.area !== null && `${dec(p.area)} m²`, p.notes].filter(Boolean).join(', ')}
                                </span>
                              </TableCell>
                              <TableCell>{p.address}</TableCell>
                              <TableCell>
                                {now.length
                                  ? `wynajęty: ${now.map(t => t.tenant_name).join(', ')}`
                                  : p.active
                                    ? 'wolny'
                                    : 'nie na wynajem'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Zmień lokal ${p.name}`}
                                  onClick={() =>
                                    setPlace({
                                      id: p.id,
                                      name: p.name,
                                      address: p.address ?? '',
                                      area: dec(p.area),
                                      notes: p.notes ?? '',
                                      active: p.active,
                                    })
                                  }
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  aria-label={`Usuń lokal ${p.name}`}
                                  onClick={() => remove(`/api/najem/lokale/${p.id}`, `Usunąć lokal ${p.name}?`)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </Page>
      </div>

      {printed && d && (
        <div className="hidden space-y-4 p-2 text-sm text-black print:block">
          <div>
            <p className="font-semibold">{d.company.name}</p>
            <p>{d.company.address}</p>
            <p>{d.company.phone}</p>
          </div>
          <p className="text-lg font-semibold">Rozliczenie najmu, {monthLabel(month)}</p>
          <div>
            <p>
              Lokal:{' '}
              {[nameOf(printed.t.premises_id), premises.find(p => p.id === printed.t.premises_id)?.address]
                .filter(Boolean)
                .join(', ')}
            </p>
            <p>Najemca: {printed.t.tenant_name}</p>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Pozycja</TableHead>
                <TableHead>Licznik</TableHead>
                <TableHead className="text-right">Ilość</TableHead>
                <TableHead className="text-right">Cena</TableHead>
                <TableHead className="text-right">VAT</TableHead>
                <TableHead className="text-right">Wartość {printed.mode === 'net' ? 'netto' : 'brutto'}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {printed.lines.map((l, i) => (
                <TableRow key={i}>
                  <TableCell>{l.name}</TableCell>
                  <TableCell>{l.meter_to !== null && `${dec(l.meter_from)} – ${dec(l.meter_to)}`}</TableCell>
                  <TableCell className="text-right">
                    {l.qty === null ? 'brak odczytu' : `${dec(l.qty)} ${l.unit}`}
                  </TableCell>
                  <TableCell className="text-right">{dec(l.price)}</TableCell>
                  <TableCell className="text-right">{lineVatLabel(l.vat_rate)}</TableCell>
                  <TableCell className="text-right">{fmtMoney(lineValue(l))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-right font-semibold">
            Do zapłaty: {fmtMoney(monthTotals(printed.lines, printed.mode).gross)} brutto
          </p>
          <p className="text-right">
            Termin płatności: {fmtDate(printed.invoice?.due_date ?? rentDue(printed.t.due_day, month))}
          </p>
          {printed.debt > 0 && <p>Zaległość z poprzednich miesięcy: {fmtMoney(printed.debt)}</p>}
        </div>
      )}
    </>
  )
}
