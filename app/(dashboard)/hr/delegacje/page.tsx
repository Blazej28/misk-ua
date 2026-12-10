'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { InfoTip } from '@/components/personal/info-tip'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { api } from '@/components/invoicing/api'
import { useApp } from '@/lib/context'
import { COUNTRIES, DOMESTIC_DIET, settleTrip, type TripResult } from '@/lib/hr/trips/core'
import { RATE_CLASS_LABEL, RATE_CLASSES, type RateClass } from '@/lib/vehicles/mileage'

interface Employee {
  id: string
  first_name: string
  last_name: string
  status: string | null
}
interface Trip {
  id: string
  employee_id: string | null
  person_name: string
  purpose: string
  destination: string
  country: string
  start_at: string
  end_at: string
  transport: string | null
  meals: Record<string, unknown>
  costs: { description: string; amount: number }[]
  advance: number
  result: TripResult
  total: number
  status: 'draft' | 'settled' | 'paid'
  paid_at: string | null
  notes: string | null
}

const fmt = (v: number) => (Number(v) || 0).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dt = (iso: string) => iso.slice(0, 16).replace('T', ' ')
const n = (v: string) => Number(v.replace(/\s/g, '').replace(',', '.')) || 0

const emptyForm = () => ({
  id: '',
  employee_id: '',
  person_name: '',
  purpose: '',
  destination: '',
  country: 'PL',
  start: '',
  end: '',
  transport: '',
  breakfast: '0',
  lunch: '0',
  dinner: '0',
  lumpNights: '0',
  hotelAmount: '',
  hotelNights: '0',
  localTransport: false,
  km: '',
  rateClass: 'car_gt900' as RateClass,
  rate: '',
  advance: '',
  costs: [{ description: '', amount: '' }],
  notes: '',
})
type Form = ReturnType<typeof emptyForm>

export default function TripsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const docRef = useRef<HTMLDivElement>(null)
  const [trips, setTrips] = useState<Trip[] | null>(null)
  const [employees, setEmployees] = useState<Employee[]>([])
  const [missing, setMissing] = useState('')
  const [f, setF] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [printId, setPrintId] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!companyId) return
    api<{ trips: Trip[]; employees: Employee[] }>(`/api/hr/trips?companyId=${companyId}`)
      .then(r => {
        setTrips(r.trips)
        setEmployees(r.employees)
      })
      .catch(e => {
        setTrips([])
        if ((e as Error & { data?: { missing?: boolean } }).data?.missing) setMissing((e as Error).message)
        else toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(load, [load])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(p => (p ? { ...p, [k]: v } : p))
  const country = COUNTRIES.find(c => c.code === f?.country)

  // Kurs NBP z dnia przed rozpoczęciem podróży (gdy pusty)
  const rateTried = useRef('')
  useEffect(() => {
    if (!f || f.country === 'PL' || f.rate || !f.start || !country) return
    const key = `${country.currency}-${f.start.slice(0, 10)}`
    if (rateTried.current === key) return
    rateTried.current = key
    api<{ rate: number }>(`/api/invoicing/exchange-rate?currency=${country.currency}&date=${f.start.slice(0, 10)}`)
      .then(r => setF(p => (p && !p.rate ? { ...p, rate: String(r.rate).replace('.', ',') } : p)))
      .catch(() => null)
  }, [f, country])

  const preview = useMemo(() => {
    if (!f || !f.start || !f.end) return null
    return settleTrip({
      start: f.start,
      end: f.end,
      country: f.country,
      meals: { breakfast: n(f.breakfast), lunch: n(f.lunch), dinner: n(f.dinner) },
      lumpNights: n(f.lumpNights),
      hotelAmount: n(f.hotelAmount),
      hotelNights: n(f.hotelNights),
      localTransport: f.localTransport,
      mileage: n(f.km) ? [{ km: n(f.km), rateClass: f.rateClass }] : [],
      otherCostsPln: f.costs.reduce((s, c) => s + n(c.amount), 0),
      rate: n(f.rate),
      advancePln: n(f.advance),
    })
  }, [f])

  const edit = (t: Trip) => {
    const m = t.meals as Record<string, never>
    const mil = ((m.mileage ?? []) as { km: number; rateClass: RateClass }[])[0]
    setF({
      ...emptyForm(),
      id: t.id,
      employee_id: t.employee_id ?? '',
      person_name: t.person_name,
      purpose: t.purpose,
      destination: t.destination,
      country: t.country,
      start: (m.start as string) ?? t.start_at.slice(0, 16),
      end: (m.end as string) ?? t.end_at.slice(0, 16),
      transport: t.transport ?? '',
      breakfast: String(m.breakfast ?? 0),
      lunch: String(m.lunch ?? 0),
      dinner: String(m.dinner ?? 0),
      lumpNights: String(m.lumpNights ?? 0),
      hotelAmount: m.hotelAmount ? String(m.hotelAmount) : '',
      hotelNights: String(m.hotelNights ?? 0),
      localTransport: !!m.localTransport,
      km: mil ? String(mil.km) : '',
      rateClass: mil?.rateClass ?? 'car_gt900',
      rate: m.rate ? String(m.rate).replace('.', ',') : '',
      advance: t.advance ? String(t.advance) : '',
      costs: t.costs.length ? t.costs.map(c => ({ description: c.description, amount: String(c.amount) })) : [{ description: '', amount: '' }],
      notes: t.notes ?? '',
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const save = async (status: 'draft' | 'settled') => {
    if (!f || !companyId) return
    setBusy(true)
    try {
      await api('/api/hr/trips', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          id: f.id || undefined,
          employee_id: f.employee_id || null,
          person_name: f.person_name,
          purpose: f.purpose,
          destination: f.destination,
          country: f.country,
          start: f.start,
          end: f.end,
          transport: f.transport,
          meals: { breakfast: f.breakfast, lunch: f.lunch, dinner: f.dinner },
          lumpNights: f.lumpNights,
          hotelAmount: f.hotelAmount,
          hotelNights: f.hotelNights,
          localTransport: f.localTransport,
          mileage: f.km ? [{ km: f.km, rateClass: f.rateClass }] : [],
          rate: f.rate,
          advance: f.advance,
          costs: f.costs,
          notes: f.notes,
          status,
        }),
      })
      toast.success(status === 'settled' ? 'Delegacja rozliczona' : 'Zapisano szkic')
      setF(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const act = async (t: Trip, action: 'paid' | 'unpaid' | 'delete') => {
    if (action === 'delete' && !window.confirm('Usunąć delegację?')) return
    try {
      if (action === 'delete') await api(`/api/hr/trips/${t.id}`, { method: 'DELETE' })
      else await api(`/api/hr/trips/${t.id}`, { method: 'PATCH', body: JSON.stringify({ action }) })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return <div className="p-6 text-center text-muted-foreground">Wybierz firmę.</div>
  const printed = trips?.find(t => t.id === printId) ?? null

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          Delegacje
          <InfoTip icon="help" label="Co tu widać?">
            Rozliczenie podróży służbowych pracowników: diety ({DOMESTIC_DIET} zł za dobę w kraju, za granicą stawka kraju), ryczałty za noclegi
            i dojazdy, przejazd własnym autem po stawkach za km i inne koszty. Diety i zwroty w tych granicach są wolne od PIT i ZUS, a dla firmy
            są kosztem.
          </InfoTip>
        </h1>
        <Button onClick={() => setF(emptyForm())} disabled={!!missing}>
          <Plus className="mr-1.5 h-4 w-4" /> Nowa delegacja
        </Button>
      </div>

      {missing && <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{missing}</div>}

      {f && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="text-base">{f.id ? 'Zmiana delegacji' : 'Nowa delegacja'}</CardTitle>
            <CardDescription>Za granicą wpisz godziny przekroczenia granicy (część krajową rozlicz osobną delegacją krajową).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label>Pracownik</Label>
                <Select
                  value={f.employee_id || 'none'}
                  onValueChange={v => {
                    const e = employees.find(x => x.id === v)
                    setF(p => (p ? { ...p, employee_id: v === 'none' ? '' : v, person_name: e ? `${e.first_name} ${e.last_name}` : p.person_name } : p))
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Wybierz" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Inna osoba (wpisz poniżej)</SelectItem>
                    {employees.map(e => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.last_name} {e.first_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Imię i nazwisko</Label>
                <Input value={f.person_name} onChange={e => set('person_name', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Kraj</Label>
                <Select value={f.country} onValueChange={v => setF(p => (p ? { ...p, country: v, rate: '' } : p))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PL">Polska (dieta {DOMESTIC_DIET} zł)</SelectItem>
                    {COUNTRIES.map(c => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name} ({c.diet} {c.currency})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Miejsce (miejscowość)</Label>
                <Input value={f.destination} onChange={e => set('destination', e.target.value)} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Cel podróży</Label>
                <Input placeholder="np. spotkanie z klientem, montaż na budowie" value={f.purpose} onChange={e => set('purpose', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Wyjazd (data i godzina)</Label>
                <Input type="datetime-local" value={f.start} onChange={e => set('start', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Powrót (data i godzina)</Label>
                <Input type="datetime-local" value={f.end} onChange={e => set('end', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Środek transportu</Label>
                <Input placeholder="np. pociąg, auto służbowe, własne auto" value={f.transport} onChange={e => set('transport', e.target.value)} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <div className="space-y-1">
                <Label>Śniadania zapewnione</Label>
                <Input inputMode="numeric" value={f.breakfast} onChange={e => set('breakfast', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Obiady zapewnione</Label>
                <Input inputMode="numeric" value={f.lunch} onChange={e => set('lunch', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Kolacje zapewnione</Label>
                <Input inputMode="numeric" value={f.dinner} onChange={e => set('dinner', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Noclegi bez rachunku</Label>
                <Input inputMode="numeric" value={f.lumpNights} onChange={e => set('lumpNights', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Hotel z rachunkiem ({country?.currency ?? 'zł'})</Label>
                <Input inputMode="decimal" value={f.hotelAmount} onChange={e => set('hotelAmount', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Nocy w hotelu</Label>
                <Input inputMode="numeric" value={f.hotelNights} onChange={e => set('hotelNights', e.target.value)} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={f.localTransport} onCheckedChange={v => set('localTransport', v)} /> Ryczałt na komunikację miejscową
              </label>
              <div className="space-y-1">
                <Label>Własne auto: km</Label>
                <Input inputMode="decimal" value={f.km} onChange={e => set('km', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Pojazd</Label>
                <Select value={f.rateClass} onValueChange={v => set('rateClass', v as RateClass)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RATE_CLASSES.map(r => (
                      <SelectItem key={r} value={r}>
                        {RATE_CLASS_LABEL[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {f.country !== 'PL' && (
                <div className="space-y-1">
                  <Label>Kurs NBP {country?.currency}</Label>
                  <Input inputMode="decimal" value={f.rate} onChange={e => set('rate', e.target.value)} />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Inne koszty z dokumentami (zł): bilety, paliwo do auta służbowego, parking, opłaty</Label>
              {f.costs.map((c, i) => (
                <div key={i} className="flex gap-2">
                  <Input className="flex-1" placeholder="Opis" value={c.description} onChange={e => set('costs', f.costs.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)))} />
                  <Input className="w-32 text-right" inputMode="decimal" placeholder="Kwota" value={c.amount} onChange={e => set('costs', f.costs.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)))} />
                  <Button type="button" variant="ghost" size="icon" disabled={f.costs.length === 1} onClick={() => set('costs', f.costs.filter((_, k) => k !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => set('costs', [...f.costs, { description: '', amount: '' }])}>
                <Plus className="mr-1 h-4 w-4" /> Koszt
              </Button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Zaliczka wypłacona (zł)</Label>
                <Input inputMode="decimal" value={f.advance} onChange={e => set('advance', e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Uwagi</Label>
                <Input value={f.notes} onChange={e => set('notes', e.target.value)} />
              </div>
            </div>

            {preview && (
              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                {preview.lines.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
                {f.country !== 'PL' && (
                  <div>
                    Razem w walucie: {fmt(preview.foreignTotal)} {preview.currency} = {fmt(preview.foreignPln)} zł
                  </div>
                )}
                <div className="mt-1 font-semibold">
                  Razem: {fmt(preview.total)} zł · {preview.toPay >= 0 ? `do wypłaty ${fmt(preview.toPay)} zł` : `do zwrotu przez pracownika ${fmt(-preview.toPay)} zł`}
                </div>
                {preview.warnings.map((w, i) => (
                  <div key={i} className="text-amber-700 dark:text-amber-400">
                    {w}
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setF(null)}>
                Anuluj
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => save('draft')}>
                Zapisz szkic
              </Button>
              <Button disabled={busy} onClick={() => save('settled')}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Rozlicz
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="print:hidden">
        <CardHeader>
          <CardTitle className="text-base">Delegacje</CardTitle>
        </CardHeader>
        <CardContent>
          {trips === null ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : trips.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nie ma jeszcze delegacji.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Osoba</TableHead>
                  <TableHead>Dokąd</TableHead>
                  <TableHead>Termin</TableHead>
                  <TableHead className="text-right">Razem</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {trips.map(t => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.person_name}</TableCell>
                    <TableCell>
                      {t.destination}
                      {t.country !== 'PL' ? ` (${COUNTRIES.find(c => c.code === t.country)?.name ?? t.country})` : ''}
                    </TableCell>
                    <TableCell className="text-xs">
                      {dt(t.start_at)} – {dt(t.end_at)}
                    </TableCell>
                    <TableCell className="text-right">{fmt(t.total)} zł</TableCell>
                    <TableCell>
                      {t.status === 'paid' ? (
                        <Badge className="bg-green-100 text-green-800">wypłacona</Badge>
                      ) : t.status === 'settled' ? (
                        <Badge variant="outline">rozliczona</Badge>
                      ) : (
                        <Badge variant="secondary">szkic</Badge>
                      )}
                    </TableCell>
                    <TableCell className="space-x-1 whitespace-nowrap text-right">
                      <Button size="sm" variant="ghost" onClick={() => setPrintId(printId === t.id ? null : t.id)}>
                        Druk
                      </Button>
                      {t.status !== 'paid' && (
                        <Button size="icon" variant="ghost" title="Zmień" onClick={() => edit(t)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {t.status === 'settled' && (
                        <Button size="icon" variant="ghost" title="Oznacz jako wypłaconą" onClick={() => act(t, 'paid')}>
                          <CheckCircle2 className="h-4 w-4" />
                        </Button>
                      )}
                      {t.status !== 'paid' && (
                        <Button size="icon" variant="ghost" title="Usuń" onClick={() => act(t, 'delete')}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {printed && (
        <div className="space-y-3">
          <div className="flex justify-end gap-2 print:hidden">
            <PrintPdfButtons target={docRef} fileName={`Delegacja_${printed.person_name}_${printed.start_at.slice(0, 10)}`} />
          </div>
          <div ref={docRef} className="invoice-sheet mx-auto max-w-[210mm] bg-white p-10 text-[13px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none">
            <div className="text-xs text-neutral-500">{activeCompany?.name}</div>
            <div className="mt-4 text-center text-lg font-bold">POLECENIE WYJAZDU SŁUŻBOWEGO I ROZLICZENIE KOSZTÓW PODRÓŻY</div>
            <div className="mt-6 space-y-1">
              <div>
                <b>Pracownik:</b> {printed.person_name}
              </div>
              <div>
                <b>Cel:</b> {printed.purpose}
              </div>
              <div>
                <b>Miejsce:</b> {printed.destination}
                {printed.country !== 'PL' ? `, ${COUNTRIES.find(c => c.code === printed.country)?.name ?? printed.country}` : ''}
              </div>
              <div>
                <b>Termin:</b> {dt(printed.start_at)} – {dt(printed.end_at)} ({printed.result.hours} h)
              </div>
              {printed.transport && (
                <div>
                  <b>Środek transportu:</b> {printed.transport}
                </div>
              )}
            </div>
            <table className="mt-6 w-full border-collapse">
              <tbody>
                {[
                  ['Diety', `${fmt(printed.result.diet)} ${printed.result.currency}`],
                  ['Noclegi – ryczałt', `${fmt(printed.result.lumpNights)} ${printed.result.currency}`],
                  ['Noclegi – rachunki', `${fmt(printed.result.hotel)} ${printed.result.currency}`],
                  ['Ryczałt na komunikację miejscową', `${fmt(printed.result.localTransport)} ${printed.result.currency}`],
                  ...(printed.country !== 'PL' ? [['Razem w walucie po kursie NBP', `${fmt(printed.result.foreignPln)} zł`]] : []),
                  ['Przejazd własnym autem', `${fmt(printed.result.mileage)} zł`],
                  ...printed.costs.map(c => [c.description || 'Inny koszt', `${fmt(c.amount)} zł`]),
                  ['RAZEM', `${fmt(printed.result.total)} zł`],
                  ['Zaliczka', `${fmt(printed.advance)} zł`],
                  [printed.result.toPay >= 0 ? 'Do wypłaty' : 'Do zwrotu przez pracownika', `${fmt(Math.abs(printed.result.toPay))} zł`],
                ].map(([k, v], i) => (
                  <tr key={i} className="border-b border-neutral-200">
                    <td className="py-1.5">{k}</td>
                    <td className="py-1.5 text-right">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 text-xs text-neutral-600">
              {printed.result.lines.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
            <div className="mt-16 grid grid-cols-3 gap-6 text-center text-xs text-neutral-500">
              <div className="border-t border-neutral-400 pt-1">podpis pracownika</div>
              <div className="border-t border-neutral-400 pt-1">sprawdzono pod względem merytorycznym</div>
              <div className="border-t border-neutral-400 pt-1">zatwierdzono do wypłaty</div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
