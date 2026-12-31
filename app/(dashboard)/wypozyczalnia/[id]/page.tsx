'use client'

import { use, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { flushSync } from 'react-dom'
import { ArrowLeft, FileText, Loader2, PackageCheck, PackageOpen, Pencil, Printer, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '@/lib/http/client'
import { useFollowCompany } from '@/lib/use-follow-company'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { fmtDate, fmtMoney, Page } from '@/components/historia-pojazdow/ui'
import { dec, RentalBadge, RentalFields, toForm, type RentalForm } from '@/components/wypozyczalnia/ui'
import {
  billedDays,
  lateDays,
  pricedLines,
  rentalTotals,
  type Equipment,
  type Rental,
} from '@/lib/equipment-rental/core'
import type { CompanyContact } from '@/lib/modules/contact'
import { round2 } from '@/lib/utils'
import { todayLocal } from '@/lib/vehicle-history/core'

interface Details {
  rental: Rental
  company: CompanyContact
  invoice_number: string | null
  equipment: Equipment[]
}
const EMPTY_WORK = { day: '', condition_out: '', condition_in: '', deposit_returned: '', terms: '', notes: '' }
type Work = typeof EMPTY_WORK

/** Karta wypożyczenia: wydanie, zwrot, kaucja, umowa i protokoły do druku, faktura. */
export default function RentalCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const router = useRouter()
  const [d, setD] = useState<Details | null>(null)
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<RentalForm | null>(null)
  const [work, setWork] = useState<Work>(EMPTY_WORK)
  const [paper, setPaper] = useState<'contract' | 'return'>('contract')
  const { mismatch } = useFollowCompany(d?.rental.company_id, '/wypozyczalnia')

  const load = useCallback(
    async (current: () => boolean = () => true) => {
      try {
        const r = await api<Details>(`/api/wypozyczalnia/${id}`)
        if (!current()) return
        setD(r)
        const x = r.rental
        setWork({
          day: todayLocal(),
          condition_out: x.condition_out ?? '',
          condition_in: x.condition_in ?? '',
          deposit_returned: dec(x.deposit_returned),
          terms: x.terms ?? '',
          notes: x.notes ?? '',
        })
      } catch (e) {
        if (current()) setFailed((e as Error).message)
      }
    },
    [id],
  )
  useEffect(() => {
    // Odpowiedź przerwanego wczytania nie może nadpisać tego, co ktoś już wpisał
    let active = true
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])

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
  const patch = (body: object, ok = 'Zapisano.') =>
    act(async () => {
      await api(`/api/wypozyczalnia/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
      await load()
      toast.success(ok)
    })

  if (mismatch) return <p className="p-6 text-sm text-muted-foreground">Przełączam firmę…</p>
  if (failed) return <p className="p-6 text-muted-foreground">{failed}</p>
  if (!d) return <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-muted-foreground" />

  const r = d.rental
  const today = todayLocal()
  const totals = rentalTotals(r)
  const late = lateDays(r, today)
  // Umowa pokazuje umówiony okres także wtedy, gdy drukujesz ją po zwrocie
  const agreed = { ...r, returned_on: null }
  const agreedTotals = rentalTotals(agreed)
  const kept = r.deposit !== null && r.deposit_returned !== null ? round2(r.deposit - r.deposit_returned) : 0
  const mode = r.price_mode === 'net' ? 'netto' : 'brutto'
  const { day, ...texts } = work
  const step = (action: string, ok: string) => patch({ ...texts, day, action }, ok)
  const print = (what: 'contract' | 'return') => {
    flushSync(() => setPaper(what))
    window.print()
  }
  const remove = () => {
    if (!window.confirm(`Usunąć wypożyczenie ${r.number}?`)) return
    void act(async () => {
      await api(`/api/wypozyczalnia/${id}`, { method: 'DELETE' })
      router.push('/wypozyczalnia')
    })
  }
  const area = (k: Exclude<keyof Work, 'day'>, label: string, rows = 2) => (
    <div className="space-y-1">
      <Label htmlFor={`wy-w-${k}`}>{label}</Label>
      <Textarea
        id={`wy-w-${k}`}
        rows={rows}
        value={work[k]}
        onChange={e => setWork(w => ({ ...w, [k]: e.target.value }))}
      />
    </div>
  )
  const dayInput = (label: string) => (
    <div className="space-y-1">
      <Label htmlFor="wy-w-day">{label}</Label>
      <Input id="wy-w-day" type="date" value={work.day} onChange={e => setWork(w => ({ ...w, day: e.target.value }))} />
    </div>
  )
  const customer = [r.customer_address, [r.customer_postal_code, r.customer_city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ')
  const linesTable = (x: Rental) => (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Nazwa</TableHead>
          <TableHead className="text-right">Sztuk</TableHead>
          <TableHead className="text-right">Cena {mode}</TableHead>
          <TableHead className="text-right">Dni</TableHead>
          <TableHead className="text-right">Wartość {mode}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pricedLines(x).map((l, i) => {
          const e = d.equipment.find(x => x.id === l.item_id)
          return (
            <TableRow key={i}>
              <TableCell>
                {l.name}
                <span className="block text-muted-foreground">
                  {[e?.code, e?.replacement_value && `wartość sprzętu ${fmtMoney(e.replacement_value)}`]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{dec(l.qty)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {fmtMoney(l.price)} {l.per === 'day' && '/ dzień'}
              </TableCell>
              <TableCell className="text-right tabular-nums">{l.per === 'day' ? l.days : ''}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtMoney(round2(l.qty * l.days * l.price))}</TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )

  return (
    <>
      <div className="print:hidden">
        <Page>
          <Link
            href="/wypozyczalnia"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Wypożyczalnia sprzętu
          </Link>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
              {r.number} <span className="font-normal">{r.customer_name}</span> <RentalBadge status={r.status} />
            </h1>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => print('contract')}>
                <Printer className="mr-1.5 h-4 w-4" /> Drukuj umowę i protokół wydania
              </Button>
              {r.status === 'returned' && (
                <Button variant="outline" onClick={() => print('return')}>
                  <Printer className="mr-1.5 h-4 w-4" /> Drukuj protokół zwrotu
                </Button>
              )}
              {r.invoice_id ? (
                <Button asChild variant="outline">
                  <Link href={`/invoices/sales/${r.invoice_id}`}>
                    <FileText className="mr-1.5 h-4 w-4" /> Faktura {d.invoice_number ?? '(szkic)'}
                  </Link>
                </Button>
              ) : (
                r.status !== 'cancelled' && (
                  <Button onClick={() => router.push(`/invoices/new?modul=wypozyczenia&ids=${r.id}`)}>
                    <FileText className="mr-1.5 h-4 w-4" /> Wystaw fakturę
                  </Button>
                )
              )}
            </div>
          </div>

          {r.status !== 'cancelled' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {r.status === 'reserved'
                    ? 'Wydanie sprzętu'
                    : r.status === 'out'
                      ? 'Zwrot sprzętu'
                      : 'Zwrot przyjęty'}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {late > 0 && (
                  <p className="text-sm text-destructive">
                    {r.status === 'out' ? 'Sprzęt jest po terminie zwrotu' : 'Zwrot był po terminie'}, dni: {late}.
                  </p>
                )}
                {r.status === 'reserved' ? (
                  <>
                    {area('condition_out', 'Stan przy wydaniu i rzeczy wydane razem')}
                    <div className="flex flex-wrap items-end gap-2">
                      {dayInput('Dzień wydania')}
                      <Button disabled={busy} onClick={() => step('issue', 'Sprzęt wydany.')}>
                        <PackageOpen className="mr-1.5 h-4 w-4" /> Wydaj sprzęt
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-sm">
                      Wydano {fmtDate(r.issued_on)}
                      {r.returned_on && `, zwrócono ${fmtDate(r.returned_on)}`}.
                      {r.condition_out && ` Stan przy wydaniu: ${r.condition_out}`}
                    </p>
                    {area('condition_in', 'Stan przy zwrocie, braki i uszkodzenia')}
                    <div className="flex flex-wrap items-end gap-2">
                      {r.deposit !== null && (
                        <div className="space-y-1">
                          <Label htmlFor="wy-w-deposit">Kaucja oddana klientowi (z {fmtMoney(r.deposit)})</Label>
                          <Input
                            id="wy-w-deposit"
                            inputMode="decimal"
                            value={work.deposit_returned}
                            onChange={e => setWork(w => ({ ...w, deposit_returned: e.target.value }))}
                          />
                        </div>
                      )}
                      {r.status === 'out' ? (
                        <>
                          {dayInput('Dzień zwrotu')}
                          <Button disabled={busy} onClick={() => step('return', 'Zwrot przyjęty.')}>
                            <PackageCheck className="mr-1.5 h-4 w-4" /> Przyjmij zwrot
                          </Button>
                        </>
                      ) : (
                        <Button disabled={busy} variant="outline" onClick={() => patch(texts)}>
                          Zapisz
                        </Button>
                      )}
                    </div>
                    {kept > 0 && (
                      <p className="text-sm text-muted-foreground">Zatrzymano z kaucji: {fmtMoney(kept)}.</p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Sprzęt, okres i klient</CardTitle>
              {!form && (
                <Button size="sm" variant="ghost" onClick={() => setForm(toForm(r))}>
                  <Pencil className="mr-1.5 h-4 w-4" /> Zmień
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {form ? (
                <>
                  <RentalFields value={form} onChange={setForm} equipment={d.equipment} issuedOn={r.issued_on} />
                  <div className="flex gap-2">
                    <Button
                      disabled={busy || !form.lines.length}
                      onClick={async () => {
                        if (await patch({ ...form })) setForm(null)
                      }}
                    >
                      Zapisz zmiany
                    </Button>
                    <Button variant="ghost" onClick={() => setForm(null)}>
                      Anuluj
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid gap-1 text-sm sm:grid-cols-2">
                    <p>
                      Okres: {fmtDate(r.date_from)} – {fmtDate(r.date_to)}
                    </p>
                    <p>{[r.customer_phone, r.customer_email].filter(Boolean).join(', ')}</p>
                    <p>
                      Dni do rozliczenia: {billedDays(r)}
                      {r.days !== null && ' (wpisane ręcznie)'}
                    </p>
                    <p>{[customer, r.customer_nip && `NIP ${r.customer_nip}`].filter(Boolean).join(', ')}</p>
                    {r.deposit !== null && <p>Kaucja: {fmtMoney(r.deposit)}</p>}
                  </div>
                  <div className="overflow-x-auto">{linesTable(r)}</div>
                  <p className="text-right">
                    Razem: <strong>{fmtMoney(totals.gross)}</strong> brutto ({fmtMoney(totals.net)} netto)
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Warunki umowy i notatki</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {area('terms', 'Warunki na umowie (następne wypożyczenia dostaną te same)', 7)}
              {area('notes', 'Notatki wewnętrzne')}
              <Button disabled={busy} variant="outline" onClick={() => patch(texts)}>
                Zapisz warunki i notatki
              </Button>
            </CardContent>
          </Card>

          <div className="flex flex-wrap gap-2">
            {r.status !== 'reserved' && (
              <Button variant="ghost" disabled={busy} onClick={() => patch({ action: 'undo' }, 'Cofnięto.')}>
                <Undo2 className="mr-1.5 h-4 w-4" />
                {r.status === 'out'
                  ? 'Cofnij wydanie'
                  : r.status === 'returned'
                    ? 'Cofnij zwrot'
                    : 'Przywróć rezerwację'}
              </Button>
            )}
            {r.status === 'reserved' && !r.invoice_id && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => patch({ action: 'cancel' }, 'Anulowano rezerwację.')}
              >
                Anuluj rezerwację
              </Button>
            )}
            {r.status !== 'out' && !r.invoice_id && (
              <Button variant="ghost" className="text-destructive" disabled={busy} onClick={remove}>
                <Trash2 className="mr-1.5 h-4 w-4" /> Usuń wypożyczenie
              </Button>
            )}
          </div>
        </Page>
      </div>

      <div className="hidden space-y-4 p-2 text-sm text-black print:block">
        <div className="flex justify-between">
          <div>
            <p className="font-semibold">{d.company.name}</p>
            <p>{d.company.address}</p>
            <p>{d.company.phone}</p>
          </div>
          <p>{fmtDate(paper === 'contract' ? (r.issued_on ?? today) : r.returned_on)}</p>
        </div>
        <p className="text-lg font-semibold">
          {paper === 'contract' ? 'Umowa wypożyczenia i protokół wydania' : 'Protokół zwrotu sprzętu'} {r.number}
        </p>
        <div>
          <p>
            Wynajmujący: {d.company.name}, {d.company.address}
          </p>
          <p>
            Najemca: {[r.customer_name, customer, r.customer_nip && `NIP ${r.customer_nip}`].filter(Boolean).join(', ')}
          </p>
          <p>{[r.customer_phone, r.customer_email].filter(Boolean).join(', ')}</p>
          <p>
            Okres: od {fmtDate(r.issued_on ?? r.date_from)} do {fmtDate(paper === 'return' ? r.returned_on : r.date_to)}
          </p>
        </div>
        {linesTable(paper === 'contract' ? agreed : r)}
        <p>
          Razem: {fmtMoney((paper === 'contract' ? agreedTotals : totals).gross)} brutto (
          {fmtMoney((paper === 'contract' ? agreedTotals : totals).net)} netto).
          {r.deposit !== null && ` Kaucja: ${fmtMoney(r.deposit)}.`}
          {paper === 'return' && r.deposit_returned !== null && ` Oddano z kaucji: ${fmtMoney(r.deposit_returned)}.`}
          {paper === 'return' && kept > 0 && ` Zatrzymano z kaucji: ${fmtMoney(kept)}.`}
        </p>
        {paper === 'contract' ? (
          <>
            <p className="whitespace-pre-line">Stan przy wydaniu: {r.condition_out || 'sprawny, bez uwag'}</p>
            <p className="whitespace-pre-line text-xs">{r.terms}</p>
          </>
        ) : (
          <p className="whitespace-pre-line">Stan przy zwrocie: {r.condition_in || 'sprawny, bez uwag'}</p>
        )}
        <div className="flex justify-between pt-16">
          <p className="border-t px-6 pt-1">Podpis najemcy</p>
          <p className="border-t px-6 pt-1">Podpis wynajmującego</p>
        </div>
      </div>
    </>
  )
}
