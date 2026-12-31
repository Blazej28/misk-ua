'use client'

import { DEFAULT_VAT_RATE } from '@/lib/country'
import { use, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Copy, FileText, Loader2, MessageCircle, Pencil, Plus, Printer, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import { useFollowCompany } from '@/lib/use-follow-company'
import { waPhone } from '@/lib/hr/contracts/esign'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { fmtDate, fmtKm, fmtMoney, Page } from '@/components/historia-pojazdow/ui'
import { EMPTY_ORDER, OrderFields, selectCls, StatusBadge, type OrderForm } from '@/components/zlecenia/ui'
import {
  approvalAmount,
  approvalState,
  firmVat,
  LINE_VAT_RATES,
  orderTotals,
  STATUS_LABEL,
  STATUSES,
  type LineKind,
  type OrderStatus,
  type PriceMode,
  lineVatLabel,
} from '@/lib/service-orders/core'

interface Order {
  id: string
  company_id: string
  number: string
  status: OrderStatus
  item_kind: 'vehicle' | 'device'
  item_name: string
  item_serial: string | null
  mileage: number | null
  accessories: string | null
  problem: string | null
  diagnosis: string | null
  notes: string | null
  technician: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  received_on: string
  due_on: string | null
  warranty_until: string | null
  price_mode: PriceMode
  estimate: number | null
  approval: 'accepted' | 'rejected' | null
  approval_amount: number | null
  approval_at: string | null
  public_token: string
  invoice_id: string | null
}
interface Line {
  id: string
  kind: LineKind
  name: string
  unit: string
  qty: number
  unit_price: number
  vat_rate: string
  move_id: string | null
}
interface Details {
  order: Order
  lines: Line[]
  stock: { id: string; name: string; unit: string; stock: number }[]
  invoice_number: string | null
  company: { name: string; address: string; phone: string | null }
}

const EMPTY_LINE = {
  kind: 'labor' as LineKind,
  item_id: '',
  name: '',
  unit: 'godz.',
  qty: '1',
  unit_price: '',
  vat_rate: DEFAULT_VAT_RATE,
}

const toForm = (o: Order): OrderForm =>
  Object.fromEntries(
    Object.keys(EMPTY_ORDER).map(k => [k, String((o as unknown as Record<string, unknown>)[k] ?? '')]),
  ) as unknown as OrderForm

/** Karta zlecenia: status, diagnoza, części i robocizna, link dla klienta, wydruk i faktura. */
export default function ServiceOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [d, setD] = useState<Details | null>(null)
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<OrderForm | null>(null)
  const { activeCompany } = useApp()
  const [draft, setLine] = useState<typeof EMPTY_LINE | null>(null)
  const line = draft ?? { ...EMPTY_LINE, vat_rate: firmVat(activeCompany?.vat_payer) }
  const [work, setWork] = useState({ diagnosis: '', notes: '', estimate: '', warranty_until: '' })

  const { mismatch } = useFollowCompany(d?.order.company_id, '/zlecenia')

  // Diagnozę w trakcie pisania zostawiamy: zmiana statusu albo nowa pozycja nie może jej skasować
  const load = useCallback(
    async (keepWork = false) => {
      try {
        const r = await api<Details>(`/api/zlecenia/${id}`)
        setD(r)
        if (keepWork) return
        setWork({
          diagnosis: r.order.diagnosis ?? '',
          notes: r.order.notes ?? '',
          estimate: r.order.estimate == null ? '' : String(r.order.estimate),
          warranty_until: r.order.warranty_until ?? '',
        })
      } catch (e) {
        setFailed((e as Error).message)
      }
    },
    [id],
  )
  useEffect(() => {
    void load()
  }, [load])

  async function run(url: string, method: string, body?: unknown, ok?: string): Promise<boolean> {
    setBusy(true)
    try {
      await api(url, { method, body: body === undefined ? undefined : JSON.stringify(body) })
      await load(body !== work)
      if (ok) toast.success(ok)
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    } finally {
      setBusy(false)
    }
  }
  const patch = (body: unknown, ok = 'Zapisano.') => run(`/api/zlecenia/${id}`, 'PATCH', body, ok)

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (failed) return <p className="p-6 text-muted-foreground">{failed}</p>
  if (!d) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />

  const { order: o, lines } = d
  const totals = orderTotals(lines, o.price_mode)
  const amount = approvalAmount(o, lines)
  const approval = approvalState(o, amount)
  const locked = !!o.invoice_id || o.status === 'cancelled'
  const link = `${window.location.origin}/z/${o.public_token}`
  const message = `${d.company.name}: status naprawy ${o.item_name} (zlecenie ${o.number}): ${link}`
  const phone = o.customer_phone ? waPhone(o.customer_phone) : ''
  const stockItem = d.stock.find(s => s.id === line.item_id)

  const addLine = async () => {
    const ok = await run(`/api/zlecenia/${id}/lines`, 'POST', { ...line, item_id: line.item_id || undefined })
    if (ok)
      setLine({
        ...EMPTY_LINE,
        kind: line.kind,
        unit: line.kind === 'labor' ? 'godz.' : 'szt.',
        vat_rate: line.vat_rate,
      })
  }
  const remove = async () => {
    if (!window.confirm(`Usunąć zlecenie ${o.number}?`)) return
    setBusy(true)
    try {
      await api(`/api/zlecenia/${id}`, { method: 'DELETE' })
      router.push('/zlecenia')
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }
  const info = (label: string, value: React.ReactNode) =>
    value ? (
      <p>
        <span className="text-muted-foreground">{label}:</span> {value}
      </p>
    ) : null

  return (
    <>
      <div className="print:hidden">
        <Page>
          <Link
            href="/zlecenia"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Zlecenia serwisowe
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
              {o.number} <span className="font-normal">{o.item_name}</span> <StatusBadge status={o.status} />
            </h1>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => window.print()}>
                <Printer className="mr-1.5 h-4 w-4" /> Drukuj kartę
              </Button>
              {o.invoice_id ? (
                <Button asChild variant="outline">
                  <Link href={`/invoices/sales/${o.invoice_id}`}>
                    <FileText className="mr-1.5 h-4 w-4" /> {d.invoice_number ?? 'Szkic faktury'}
                  </Link>
                </Button>
              ) : (
                <Button
                  disabled={!lines.length || o.status === 'cancelled'}
                  onClick={() => router.push(`/invoices/new?modul=zlecenia&ids=${o.id}`)}
                >
                  <FileText className="mr-1.5 h-4 w-4" /> Wystaw fakturę
                </Button>
              )}
            </div>
          </div>

          <Card>
            <CardContent className="grid gap-4 p-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="zs-status">Status</Label>
                <select
                  id="zs-status"
                  className={selectCls}
                  value={o.status}
                  disabled={busy}
                  onChange={e =>
                    patch({ status: e.target.value }, `Status: ${STATUS_LABEL[e.target.value as OrderStatus]}.`)
                  }
                >
                  {STATUSES.map(s => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
                {o.status === 'waiting_approval' && (
                  <p className="text-sm">
                    {approval === 'accepted'
                      ? `Klient zgodził się na ${fmtMoney(o.approval_amount)}.`
                      : approval === 'rejected'
                        ? 'Klient nie zgodził się na koszt naprawy.'
                        : approval === 'outdated'
                          ? `Klient zgodził się na ${fmtMoney(o.approval_amount)}, a koszt wzrósł do ${fmtMoney(amount)}. Link pyta go ponownie.`
                          : amount > 0
                            ? `Link pyta klienta o zgodę na ${fmtMoney(amount)}.`
                            : 'Wpisz wycenę albo dodaj pozycje, żeby link mógł zapytać o zgodę.'}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">Link dla klienta</p>
                <p className="text-sm text-muted-foreground">
                  Klient widzi status, termin i kwotę do zatwierdzenia, bez logowania.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      navigator.clipboard.writeText(link).then(
                        () => toast.success('Skopiowano link.'),
                        () => toast.error('Nie udało się skopiować linku.'),
                      )
                    }
                  >
                    <Copy className="mr-1.5 h-4 w-4" /> Kopiuj link
                  </Button>
                  {phone && (
                    <Button asChild size="sm" variant="outline">
                      <a
                        href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <MessageCircle className="mr-1.5 h-4 w-4" /> Wyślij na WhatsAppie
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Przyjęcie i klient</CardTitle>
              {!form && (
                <Button size="sm" variant="ghost" onClick={() => setForm(toForm(o))}>
                  <Pencil className="mr-1.5 h-4 w-4" /> Zmień
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {form ? (
                <div className="space-y-4">
                  <OrderFields value={form} onChange={setForm} />
                  <div className="flex gap-2">
                    <Button
                      disabled={busy || !form.item_name.trim()}
                      onClick={async () => (await patch(form)) && setForm(null)}
                    >
                      Zapisz dane
                    </Button>
                    <Button variant="ghost" onClick={() => setForm(null)}>
                      Anuluj
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-4 text-sm sm:grid-cols-2">
                  <div className="space-y-1">
                    {info(o.item_kind === 'vehicle' ? 'Numer rejestracyjny' : 'Numer seryjny', o.item_serial)}
                    {info('Przebieg', fmtKm(o.mileage))}
                    {info('Przyjęto', fmtDate(o.received_on))}
                    {info('Termin odbioru', fmtDate(o.due_on))}
                    {info('Kto naprawia', o.technician)}
                    {info('Usterka', o.problem)}
                    {info('Stan i rzeczy przyjęte razem', o.accessories)}
                  </div>
                  <div className="space-y-1">
                    {info('Klient', o.customer_name)}
                    {info('Telefon', o.customer_phone && <a href={`tel:${o.customer_phone}`}>{o.customer_phone}</a>)}
                    {info('E-mail', o.customer_email)}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Diagnoza i wycena</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="zs-diagnosis">Diagnoza (klient widzi ją przy pytaniu o zgodę)</Label>
                <Textarea
                  id="zs-diagnosis"
                  rows={3}
                  value={work.diagnosis}
                  onChange={e => setWork({ ...work, diagnosis: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="zs-notes">Notatki wewnętrzne</Label>
                <Textarea
                  id="zs-notes"
                  rows={3}
                  value={work.notes}
                  onChange={e => setWork({ ...work, notes: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="zs-estimate">Wycena brutto (puste = suma pozycji)</Label>
                <Input
                  id="zs-estimate"
                  inputMode="decimal"
                  value={work.estimate}
                  onChange={e => setWork({ ...work, estimate: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="zs-warranty">Gwarancja na naprawę do</Label>
                <Input
                  id="zs-warranty"
                  type="date"
                  value={work.warranty_until}
                  onChange={e => setWork({ ...work, warranty_until: e.target.value })}
                />
              </div>
              <Button className="w-fit" disabled={busy} onClick={() => patch(work)}>
                Zapisz diagnozę i wycenę
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Części i robocizna</CardTitle>
              <label className="flex items-center gap-2 text-sm">
                Ceny
                <select
                  className="h-8 rounded-md border border-input bg-transparent px-2 text-sm"
                  value={o.price_mode}
                  disabled={busy || locked}
                  onChange={e => patch({ price_mode: e.target.value })}
                >
                  <option value="gross">brutto</option>
                  <option value="net">netto</option>
                </select>
              </label>
            </CardHeader>
            <CardContent className="space-y-3">
              {lines.length > 0 && (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Nazwa</TableHead>
                        <TableHead className="w-28">Ilość</TableHead>
                        <TableHead className="w-32">Cena</TableHead>
                        <TableHead>VAT</TableHead>
                        <TableHead className="text-right">Wartość</TableHead>
                        <TableHead />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lines.map(l => (
                        <TableRow key={l.id}>
                          <TableCell>
                            {l.name}
                            <span className="ml-1 text-xs text-muted-foreground">
                              {l.kind === 'labor' ? 'robocizna' : l.move_id ? 'część z magazynu' : 'część'}
                            </span>
                          </TableCell>
                          {(['qty', 'unit_price'] as const).map(k => (
                            <TableCell key={k}>
                              <Input
                                key={`${l.id}-${l[k]}`}
                                aria-label={`${k === 'qty' ? 'Ilość' : 'Cena'}: ${l.name}`}
                                className="h-8"
                                inputMode="decimal"
                                defaultValue={String(l[k])}
                                disabled={busy || locked}
                                onBlur={e => {
                                  if (e.target.value !== String(l[k]))
                                    void run(`/api/zlecenia/lines/${l.id}`, 'PATCH', { [k]: e.target.value })
                                }}
                              />
                            </TableCell>
                          ))}
                          <TableCell>{lineVatLabel(l.vat_rate)}</TableCell>
                          <TableCell className="text-right tabular-nums">{fmtMoney(l.qty * l.unit_price)}</TableCell>
                          <TableCell>
                            {!locked && (
                              <Button
                                aria-label={`Usuń: ${l.name}`}
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                disabled={busy}
                                onClick={() => run(`/api/zlecenia/lines/${l.id}`, 'DELETE')}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {!locked && (
                <div className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-6">
                  <div className="space-y-1">
                    <Label htmlFor="zs-line-kind">Rodzaj</Label>
                    <select
                      id="zs-line-kind"
                      className={selectCls}
                      value={line.kind}
                      onChange={e => {
                        const kind = e.target.value as LineKind
                        setLine({ ...line, kind, item_id: '', unit: kind === 'labor' ? 'godz.' : 'szt.' })
                      }}
                    >
                      <option value="labor">Robocizna</option>
                      <option value="part">Część</option>
                    </select>
                  </div>
                  {line.kind === 'part' && d.stock.length > 0 && (
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="zs-line-item">Z magazynu</Label>
                      <select
                        id="zs-line-item"
                        className={selectCls}
                        value={line.item_id}
                        onChange={e => {
                          const it = d.stock.find(s => s.id === e.target.value)
                          setLine({ ...line, item_id: e.target.value, name: it?.name ?? '', unit: it?.unit ?? 'szt.' })
                        }}
                      >
                        <option value="">spoza magazynu</option>
                        {d.stock.map(s => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.stock} {s.unit})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {!line.item_id && (
                    <div className="space-y-1 sm:col-span-2">
                      <Label htmlFor="zs-line-name">Nazwa</Label>
                      <Input
                        id="zs-line-name"
                        value={line.name}
                        placeholder={line.kind === 'labor' ? 'np. wymiana klocków' : 'np. klocki hamulcowe'}
                        onChange={e => setLine({ ...line, name: e.target.value })}
                      />
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label htmlFor="zs-line-qty">Ilość ({line.unit})</Label>
                    <Input
                      id="zs-line-qty"
                      inputMode="decimal"
                      value={line.qty}
                      onChange={e => setLine({ ...line, qty: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="zs-line-price">{o.price_mode === 'gross' ? 'Cena brutto' : 'Cena netto'}</Label>
                    <Input
                      id="zs-line-price"
                      inputMode="decimal"
                      value={line.unit_price}
                      onChange={e => setLine({ ...line, unit_price: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="zs-line-vat">VAT</Label>
                    <select
                      id="zs-line-vat"
                      className={selectCls}
                      value={line.vat_rate}
                      onChange={e => setLine({ ...line, vat_rate: e.target.value })}
                    >
                      {LINE_VAT_RATES.map(v => (
                        <option key={v} value={v}>
                          {lineVatLabel(v)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button disabled={busy || !line.name.trim()} onClick={addLine}>
                    <Plus className="mr-1 h-4 w-4" /> Dodaj pozycję
                  </Button>
                  {stockItem && Number(line.qty.replace(',', '.')) > stockItem.stock && (
                    <p className="text-sm text-amber-700 sm:col-span-6">
                      W magazynie jest {stockItem.stock} {stockItem.unit}. Po dodaniu stan będzie ujemny.
                    </p>
                  )}
                </div>
              )}
              <p className="text-right text-sm">
                Części {fmtMoney(totals.parts)}, robocizna {fmtMoney(totals.labor)}. Razem netto {fmtMoney(totals.net)},{' '}
                <strong>brutto {fmtMoney(totals.gross)}</strong>
              </p>
            </CardContent>
          </Card>
          {!o.invoice_id && (
            <Button variant="ghost" className="text-destructive" disabled={busy} onClick={remove}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Usuń zlecenie
            </Button>
          )}
        </Page>
      </div>

      {/* Wydruk: potwierdzenie przyjęcia i karta naprawy na jednej stronie */}
      <div className="hidden space-y-4 p-2 text-sm text-black print:block">
        <div className="flex justify-between">
          <div>
            <p className="font-semibold">{d.company.name}</p>
            <p>{d.company.address}</p>
            <p>{d.company.phone}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-semibold">Zlecenie serwisowe {o.number}</p>
            <p>Przyjęto: {fmtDate(o.received_on)}</p>
            {o.due_on && <p>Termin odbioru: {fmtDate(o.due_on)}</p>}
          </div>
        </div>
        <div className="space-y-1">
          {info('Przyjęto do naprawy', [o.item_name, o.item_serial, fmtKm(o.mileage)].filter(Boolean).join(', '))}
          {info('Klient', [o.customer_name, o.customer_phone].filter(Boolean).join(', '))}
          {info('Usterka', o.problem)}
          {info('Stan i rzeczy przyjęte razem', o.accessories)}
          {info('Diagnoza', o.diagnosis)}
          {info('Wycena brutto', o.estimate == null ? null : fmtMoney(o.estimate))}
          {info('Gwarancja na naprawę do', fmtDate(o.warranty_until))}
        </div>
        {lines.length > 0 && (
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b text-left">
                <th>Nazwa</th>
                <th className="text-right">Ilość</th>
                <th className="text-right">Cena</th>
                <th className="text-right">Wartość</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(l => (
                <tr key={l.id} className="border-b">
                  <td>{l.name}</td>
                  <td className="text-right">
                    {l.qty} {l.unit}
                  </td>
                  <td className="text-right">{fmtMoney(l.unit_price)}</td>
                  <td className="text-right">{fmtMoney(l.qty * l.unit_price)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} className="text-right font-semibold">
                  Razem brutto
                </td>
                <td className="text-right font-semibold">{fmtMoney(totals.gross)}</td>
              </tr>
            </tfoot>
          </table>
        )}
        <div className="flex justify-between pt-16">
          <p className="border-t px-6 pt-1">Podpis klienta</p>
          <p className="border-t px-6 pt-1">Podpis serwisu</p>
        </div>
      </div>
    </>
  )
}
