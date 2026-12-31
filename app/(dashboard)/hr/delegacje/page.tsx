'use client'

import { scrollPageToTop } from '@/lib/page-scroll'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { InfoTip } from '@/components/personal/info-tip'
import { PrintPdfButtons } from '@/components/invoicing/print-pdf-buttons'
import { api } from '@/lib/http/client'
import { useApp } from '@/lib/context'
import {
  COUNTRIES,
  countryName,
  DOMESTIC_LIMIT,
  FOREIGN_LIMIT_EUR,
  settleTrip,
  type TripResult,
} from '@/lib/hr/trips/core'
import { itemTotals, type TripItem } from '@/lib/hr/trips/docs-core'
import { TRIP_DOC_T, TripDocuments, previewBase } from '@/components/hr/trip-documents'

/**
 * Відрядження (UA): наказ, добові (864,70 грн по Україні / 80 EUR за кордоном без оподаткування у 2026 р.),
 * квитки й готелі з документів, аванс і звіт про використання коштів, наданих на відрядження.
 */

interface Person {
  id: string
  first_name: string
  last_name: string
}
interface Trip {
  id: string
  employee_id: string | null
  worker_id?: string | null
  items?: TripItem[]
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

const fmt = (v: number) =>
  (Number(v) || 0).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dt = (iso: string) => iso.slice(0, 16).replace('T', ' ')
const n = (v: string) => Number(String(v).replace(/\s/g, '').replace(',', '.')) || 0

const emptyForm = () => ({
  id: '',
  employee_id: '',
  worker_id: '',
  person_name: '',
  purpose: '',
  destination: '',
  country: 'UA',
  start: '',
  end: '',
  transport: '',
  dailyUah: String(DOMESTIC_LIMIT).replace('.', ','),
  dailyEur: String(FOREIGN_LIMIT_EUR),
  rate: '',
  breakfast: '0',
  lunch: '0',
  dinner: '0',
  hotelAmount: '',
  hotelNights: '0',
  advance: '',
  costs: [{ description: '', amount: '' }],
  notes: '',
  items: [] as TripItem[],
})
type Form = ReturnType<typeof emptyForm>

export default function TripsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const docRef = useRef<HTMLDivElement>(null)
  const [trips, setTrips] = useState<Trip[] | null>(null)
  const [employees, setEmployees] = useState<Person[]>([])
  const [workers, setWorkers] = useState<Person[]>([])
  const [missing, setMissing] = useState('')
  const [f, setF] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [printId, setPrintId] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!companyId) return
    api<{ trips: Trip[]; employees: Person[]; workers?: Person[] }>(`/api/hr/trips?companyId=${companyId}`)
      .then(r => {
        setTrips(r.trips)
        setEmployees(r.employees)
        setWorkers(r.workers ?? [])
      })
      .catch(e => {
        setTrips([])
        if ((e as Error & { data?: { missing?: boolean } }).data?.missing) setMissing((e as Error).message)
        else toast.error((e as Error).message)
      })
  }, [companyId])
  useEffect(load, [load])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(p => (p ? { ...p, [k]: v } : p))
  const foreign = !!f && f.country !== 'UA'

  // Курс НБУ EUR на дату вибуття (коли порожньо)
  const rateTried = useRef('')
  useEffect(() => {
    if (!f || f.country === 'UA' || f.rate || !f.start) return
    const key = f.start.slice(0, 10)
    if (rateTried.current === key) return
    rateTried.current = key
    api<{ rate: number }>(`/api/invoicing/exchange-rate?currency=EUR&date=${key}`)
      .then(r => setF(p => (p && !p.rate ? { ...p, rate: String(r.rate).replace('.', ',') } : p)))
      .catch(() => null)
  }, [f])

  const preview = useMemo(() => {
    if (!f || !f.start || !f.end) return null
    return settleTrip({
      start: f.start,
      end: f.end,
      country: f.country,
      dailyUah: n(f.dailyUah),
      dailyEur: n(f.dailyEur),
      rate: n(f.rate),
      meals: { breakfast: n(f.breakfast), lunch: n(f.lunch), dinner: n(f.dinner) },
      hotelAmount: n(f.hotelAmount),
      hotelNights: n(f.hotelNights),
      otherCostsUah: f.costs.reduce((s, c) => s + n(c.amount), 0),
      advanceUah: n(f.advance),
      docs: itemTotals(f.items.map(i => ({ ...i, amount_base: previewBase(i, 'UAH', 'EUR', n(f.rate)) }))),
    })
  }, [f])

  const edit = (t: Trip) => {
    const m = t.meals as Record<string, never>
    setF({
      ...emptyForm(),
      id: t.id,
      employee_id: t.employee_id ?? '',
      worker_id: t.worker_id ?? '',
      items: t.items ?? [],
      person_name: t.person_name,
      purpose: t.purpose,
      destination: t.destination,
      country: t.country,
      start: (m.start as string) ?? t.start_at.slice(0, 16),
      end: (m.end as string) ?? t.end_at.slice(0, 16),
      transport: t.transport ?? '',
      dailyUah: m.dailyUah ? String(m.dailyUah).replace('.', ',') : emptyForm().dailyUah,
      dailyEur: m.dailyEur ? String(m.dailyEur).replace('.', ',') : emptyForm().dailyEur,
      rate: m.rate ? String(m.rate).replace('.', ',') : '',
      breakfast: String(m.breakfast ?? 0),
      lunch: String(m.lunch ?? 0),
      dinner: String(m.dinner ?? 0),
      hotelAmount: m.hotelAmount ? String(m.hotelAmount) : '',
      hotelNights: String(m.hotelNights ?? 0),
      advance: t.advance ? String(t.advance) : '',
      costs: t.costs.length
        ? t.costs.map(c => ({ description: c.description, amount: String(c.amount) }))
        : [{ description: '', amount: '' }],
      notes: t.notes ?? '',
    })
    scrollPageToTop()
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
          worker_id: f.worker_id || null,
          items: f.items.map(i => ({
            source: i.source,
            ref_id: i.ref_id,
            kind: i.kind,
            paid_by: i.paid_by,
            nights: i.nights,
          })),
          person_name: f.person_name,
          purpose: f.purpose,
          destination: f.destination,
          country: f.country,
          start: f.start,
          end: f.end,
          transport: f.transport,
          dailyUah: f.dailyUah,
          dailyEur: f.dailyEur,
          rate: f.rate,
          meals: { breakfast: f.breakfast, lunch: f.lunch, dinner: f.dinner },
          hotelAmount: f.hotelAmount,
          hotelNights: f.hotelNights,
          advance: f.advance,
          costs: f.costs,
          notes: f.notes,
          status,
        }),
      })
      toast.success(status === 'settled' ? 'Звіт про відрядження складено' : 'Чернетку збережено')
      setF(null)
      load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const act = async (t: Trip, action: 'paid' | 'unpaid' | 'delete') => {
    if (action === 'delete' && !window.confirm('Видалити відрядження?')) return
    try {
      if (action === 'delete') await api(`/api/hr/trips/${t.id}`, { method: 'DELETE' })
      else await api(`/api/hr/trips/${t.id}`, { method: 'PATCH', body: JSON.stringify({ action }) })
      load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!companyId) return <div className="p-6 text-center text-muted-foreground">Оберіть фірму.</div>
  const printed = trips?.find(t => t.id === printId) ?? null
  const personValue = f ? (f.employee_id ? `e:${f.employee_id}` : f.worker_id ? `w:${f.worker_id}` : 'none') : 'none'

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pt-2 pb-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          Відрядження
          <InfoTip icon="help" label="Що тут?">
            Наказ і звіт про використання коштів, наданих на відрядження: добові за кожен календарний день (без
            оподаткування у 2026 р. до {fmt(DOMESTIC_LIMIT)} грн по Україні і до {FOREIGN_LIMIT_EUR} EUR за кордоном),
            квитки й готелі з документів, інші витрати, аванс – доплата працівнику або повернення залишку. Звіт
            подається до 5 банківських днів після повернення.
          </InfoTip>
        </h1>
        <Button onClick={() => setF(emptyForm())} disabled={!!missing}>
          <Plus className="mr-1.5 h-4 w-4" /> Нове відрядження
        </Button>
      </div>

      {missing && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {missing}
        </div>
      )}

      {f && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="text-base">{f.id ? 'Зміна відрядження' : 'Нове відрядження'}</CardTitle>
            <CardDescription>
              Дні вибуття і прибуття рахуються як повні дні відрядження. За кордоном день повернення в Україну – за
              нормою України. Квитки й готелі прикріпіть нижче із Закупівель або «Моїх документів».
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label>Працівник</Label>
                <Select
                  value={personValue}
                  onValueChange={v => {
                    const e = v.startsWith('e:') ? employees.find(x => x.id === v.slice(2)) : null
                    const w = v.startsWith('w:') ? workers.find(x => x.id === v.slice(2)) : null
                    const who = e ?? w
                    setF(p =>
                      p
                        ? {
                            ...p,
                            employee_id: e ? e.id : '',
                            worker_id: w ? w.id : '',
                            person_name: who ? `${who.first_name} ${who.last_name}` : p.person_name,
                          }
                        : p,
                    )
                  }}
                >
                  <SelectTrigger aria-label="Працівник">
                    <SelectValue placeholder="Оберіть" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Інша особа (впишіть нижче)</SelectItem>
                    {employees.map(e => (
                      <SelectItem key={e.id} value={`e:${e.id}`}>
                        {e.last_name} {e.first_name}
                      </SelectItem>
                    ))}
                    {workers
                      .filter(w => !employees.some(e => e.first_name === w.first_name && e.last_name === w.last_name))
                      .map(w => (
                        <SelectItem key={w.id} value={`w:${w.id}`}>
                          {w.last_name} {w.first_name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Прізвище та ім’я</Label>
                <Input
                  aria-label="Прізвище та ім’я"
                  value={f.person_name}
                  onChange={e => set('person_name', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Країна</Label>
                <Select value={f.country} onValueChange={v => setF(p => (p ? { ...p, country: v, rate: '' } : p))}>
                  <SelectTrigger aria-label="Країна">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UA">Україна</SelectItem>
                    {COUNTRIES.map(c => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Місце (населений пункт)</Label>
                <Input
                  aria-label="Місце (населений пункт)"
                  value={f.destination}
                  onChange={e => set('destination', e.target.value)}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Мета відрядження</Label>
                <Input
                  aria-label="Мета відрядження"
                  placeholder="напр. переговори з клієнтом, монтаж на об’єкті"
                  value={f.purpose}
                  onChange={e => set('purpose', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Вибуття (дата і час)</Label>
                <Input
                  aria-label="Вибуття (дата і час)"
                  type="datetime-local"
                  value={f.start}
                  onChange={e => set('start', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Прибуття (дата і час)</Label>
                <Input
                  aria-label="Прибуття (дата і час)"
                  type="datetime-local"
                  value={f.end}
                  onChange={e => set('end', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Вид транспорту</Label>
                <Input
                  aria-label="Вид транспорту"
                  placeholder="напр. потяг, літак, службове авто"
                  value={f.transport}
                  onChange={e => set('transport', e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <div className="space-y-1">
                <Label>Добові по Україні (грн/день)</Label>
                <Input
                  aria-label="Добові по Україні (грн/день)"
                  inputMode="decimal"
                  value={f.dailyUah}
                  onChange={e => set('dailyUah', e.target.value)}
                />
              </div>
              {foreign && (
                <>
                  <div className="space-y-1">
                    <Label>Добові за кордоном (EUR/день)</Label>
                    <Input
                      aria-label="Добові за кордоном (EUR/день)"
                      inputMode="decimal"
                      value={f.dailyEur}
                      onChange={e => set('dailyEur', e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Курс НБУ EUR</Label>
                    <Input
                      aria-label="Курс НБУ EUR"
                      inputMode="decimal"
                      value={f.rate}
                      onChange={e => set('rate', e.target.value)}
                    />
                  </div>
                </>
              )}
              <div className="space-y-1">
                <Label>Сніданків у вартості</Label>
                <Input
                  aria-label="Сніданків у вартості"
                  inputMode="numeric"
                  value={f.breakfast}
                  onChange={e => set('breakfast', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Обідів у вартості</Label>
                <Input
                  aria-label="Обідів у вартості"
                  inputMode="numeric"
                  value={f.lunch}
                  onChange={e => set('lunch', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Вечер у вартості</Label>
                <Input
                  aria-label="Вечер у вартості"
                  inputMode="numeric"
                  value={f.dinner}
                  onChange={e => set('dinner', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Проживання без прикріпленого документа (грн)</Label>
                <Input
                  aria-label="Проживання без прикріпленого документа (грн)"
                  inputMode="decimal"
                  value={f.hotelAmount}
                  onChange={e => set('hotelAmount', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Ночей</Label>
                <Input
                  aria-label="Ночей"
                  inputMode="numeric"
                  value={f.hotelNights}
                  onChange={e => set('hotelNights', e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Інші витрати з документами без прикріплення (грн): віза, страховка, збори</Label>
              {f.costs.map((c, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    className="flex-1"
                    placeholder="Опис"
                    value={c.description}
                    onChange={e =>
                      set(
                        'costs',
                        f.costs.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)),
                      )
                    }
                  />
                  <Input
                    className="w-32 text-right"
                    inputMode="decimal"
                    placeholder="Сума"
                    value={c.amount}
                    onChange={e =>
                      set(
                        'costs',
                        f.costs.map((x, k) => (k === i ? { ...x, amount: e.target.value } : x)),
                      )
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={f.costs.length === 1}
                    onClick={() =>
                      set(
                        'costs',
                        f.costs.filter((_, k) => k !== i),
                      )
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => set('costs', [...f.costs, { description: '', amount: '' }])}
              >
                <Plus className="mr-1 h-4 w-4" /> Витрата
              </Button>
            </div>

            <TripDocuments
              companyId={companyId}
              tripId={f.id || null}
              start={f.start}
              end={f.end}
              personKey={f.employee_id ? `e:${f.employee_id}` : f.worker_id ? `w:${f.worker_id}` : null}
              items={f.items}
              onChange={items => set('items', items)}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Виданий аванс (грн)</Label>
                <Input
                  aria-label="Виданий аванс (грн)"
                  inputMode="decimal"
                  value={f.advance}
                  onChange={e => set('advance', e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Примітки</Label>
                <Input aria-label="Примітки" value={f.notes} onChange={e => set('notes', e.target.value)} />
              </div>
            </div>

            {preview && (
              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                {preview.lines.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
                <div className="mt-1 font-semibold">
                  Витрати працівника: {fmt(preview.total)} грн ·{' '}
                  {preview.toPay >= 0
                    ? `доплатити працівнику ${fmt(preview.toPay)} грн`
                    : `працівник повертає залишок авансу ${fmt(-preview.toPay)} грн`}
                </div>
                {preview.companyPaid > 0 && (
                  <div>
                    Повна вартість відрядження (з квитками й готелями, оплаченими фірмою): {fmt(preview.tripCost)} грн
                  </div>
                )}
                {preview.reportDue && (
                  <div className="text-xs text-muted-foreground">
                    Звіт подати до {preview.reportDue} (5 банківських днів після повернення).
                  </div>
                )}
                {f.items.some(i => !previewBase(i, 'UAH', 'EUR', n(f.rate))) && (
                  <div className="text-xs text-muted-foreground">
                    Документи в іншій валюті: {TRIP_DOC_T.convertLater}.
                  </div>
                )}
                {preview.warnings.map((w, i) => (
                  <div key={i} className="text-amber-700 dark:text-amber-400">
                    {w}
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setF(null)}>
                Скасувати
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => save('draft')}>
                Зберегти чернетку
              </Button>
              <Button disabled={busy} onClick={() => save('settled')}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Скласти звіт
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="print:hidden">
        <CardHeader>
          <CardTitle className="text-base">Відрядження</CardTitle>
        </CardHeader>
        <CardContent>
          {trips === null ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : trips.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Відряджень ще немає.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Працівник</TableHead>
                  <TableHead>Куди</TableHead>
                  <TableHead>Строк</TableHead>
                  <TableHead className="text-right">Витрати</TableHead>
                  <TableHead>Статус</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {trips.map(t => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.person_name}</TableCell>
                    <TableCell>
                      {t.destination}
                      {t.country !== 'UA' ? ` (${countryName(t.country)})` : ''}
                    </TableCell>
                    <TableCell className="text-xs">
                      {dt(t.start_at)} – {dt(t.end_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      {fmt(t.total)} грн
                      {(t.items?.length ?? 0) > 0 && (
                        <div className="text-xs text-muted-foreground">документів: {t.items!.length}</div>
                      )}
                    </TableCell>
                    <TableCell>
                      {t.status === 'paid' ? (
                        <Badge className="bg-green-100 text-green-800">розраховано</Badge>
                      ) : t.status === 'settled' ? (
                        <Badge variant="outline">звіт складено</Badge>
                      ) : (
                        <Badge variant="secondary">чернетка</Badge>
                      )}
                    </TableCell>
                    <TableCell className="space-x-1 whitespace-nowrap text-right">
                      <Button size="sm" variant="ghost" onClick={() => setPrintId(printId === t.id ? null : t.id)}>
                        Друк
                      </Button>
                      {t.status !== 'paid' && (
                        <Button size="icon" variant="ghost" title="Змінити" onClick={() => edit(t)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {t.status === 'settled' && (
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Позначити як розраховане"
                          onClick={() => act(t, 'paid')}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                        </Button>
                      )}
                      {t.status !== 'paid' && (
                        <Button size="icon" variant="ghost" title="Видалити" onClick={() => act(t, 'delete')}>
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
            <PrintPdfButtons
              target={docRef}
              fileName={`Vidriadzhennia_${printed.person_name}_${printed.start_at.slice(0, 10)}`}
            />
          </div>
          <div
            ref={docRef}
            className="invoice-sheet mx-auto max-w-[210mm] bg-white p-10 text-[13px] leading-relaxed text-neutral-900 shadow-sm print:max-w-none print:p-0 print:shadow-none"
          >
            <div className="text-xs text-neutral-500">{activeCompany?.name}</div>
            <div className="mt-4 text-center text-lg font-bold">
              ЗВІТ ПРО ВИКОРИСТАННЯ КОШТІВ, НАДАНИХ НА ВІДРЯДЖЕННЯ
            </div>
            <div className="mt-6 space-y-1">
              <div>
                <b>Працівник:</b> {printed.person_name}
              </div>
              <div>
                <b>Мета:</b> {printed.purpose}
              </div>
              <div>
                <b>Місце:</b> {printed.destination}
                {printed.country !== 'UA' ? `, ${countryName(printed.country)}` : ''}
              </div>
              <div>
                <b>Строк:</b> {dt(printed.start_at)} – {dt(printed.end_at)} ({printed.result.days} дн.)
              </div>
              {printed.transport && (
                <div>
                  <b>Вид транспорту:</b> {printed.transport}
                </div>
              )}
            </div>
            <table className="mt-6 w-full border-collapse">
              <tbody>
                {[
                  ['Добові', `${fmt(printed.result.diet)} грн`],
                  ...(printed.result.taxableExcess
                    ? [
                        [
                          'у т. ч. понад неоподатковувану суму (дохід працівника)',
                          `${fmt(printed.result.taxableExcess)} грн`,
                        ],
                      ]
                    : []),
                  ...(printed.result.hotel
                    ? [['Проживання (без прикріпленого документа)', `${fmt(printed.result.hotel)} грн`]]
                    : []),
                  ...printed.costs.map(c => [c.description || 'Інші витрати', `${fmt(c.amount)} грн`]),
                  ...(printed.items ?? [])
                    .filter(i => i.paid_by === 'employee')
                    .map(i => [
                      `${TRIP_DOC_T.kinds[i.kind]}: ${i.label}`,
                      `${fmt(i.amount_base)} грн${i.currency !== 'UAH' ? ` (${fmt(i.amount)} ${i.currency})` : ''}`,
                    ]),
                  ['ВИТРАЧЕНО РАЗОМ', `${fmt(printed.result.total)} грн`],
                  ['Отримано авансу', `${fmt(printed.advance)} грн`],
                  [
                    printed.result.toPay >= 0 ? 'Перевитрата – доплатити працівнику' : 'Залишок авансу – повернути',
                    `${fmt(Math.abs(printed.result.toPay))} грн`,
                  ],
                ].map(([k, v], i) => (
                  <tr key={i} className="border-b border-neutral-200">
                    <td className="py-1.5">{k}</td>
                    <td className="py-1.5 text-right">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(printed.items ?? []).some(i => i.paid_by === 'company') && (
              <div className="mt-6">
                <div className="font-semibold">Оплачено безпосередньо фірмою (працівнику не відшкодовується)</div>
                <table className="mt-1 w-full border-collapse">
                  <tbody>
                    {(printed.items ?? [])
                      .filter(i => i.paid_by === 'company')
                      .map(i => (
                        <tr key={i.ref_id} className="border-b border-neutral-200">
                          <td className="py-1.5">
                            {TRIP_DOC_T.kinds[i.kind]}: {i.label}
                          </td>
                          <td className="py-1.5 text-right">
                            {fmt(i.amount_base)} грн{i.currency !== 'UAH' ? ` (${fmt(i.amount)} ${i.currency})` : ''}
                          </td>
                        </tr>
                      ))}
                    <tr className="font-semibold">
                      <td className="py-1.5">Повна вартість відрядження</td>
                      <td className="py-1.5 text-right">{fmt(printed.result.tripCost ?? printed.result.total)} грн</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-3 text-xs text-neutral-600">
              {printed.result.lines.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
              {printed.result.reportDue && <div>Строк подання звіту: до {printed.result.reportDue}.</div>}
            </div>
            <div className="mt-16 grid grid-cols-3 gap-6 text-center text-xs text-neutral-500">
              <div className="border-t border-neutral-400 pt-1">підпис працівника</div>
              <div className="border-t border-neutral-400 pt-1">звіт перевірив (бухгалтер)</div>
              <div className="border-t border-neutral-400 pt-1">затверджую (керівник)</div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
