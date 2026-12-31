'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CreditCard, FileUp, Loader2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { APP_LOCALE } from '@/lib/country'
import { useApp } from '@/lib/context'
import { api } from '@/lib/http/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { fmtDate, fmtMoney, Page } from '@/components/historia-pojazdow/ui'
import { MonthPicker, monthRange } from '@/components/modules/month-picker'
import { selectCls } from '@/components/zlecenia/ui'
import { readImportFile } from '@/lib/import/read-file'
import type { Cell } from '@/lib/import/tabular'
import {
  buildRows,
  FIELD_LABEL,
  FIELDS,
  findHeader,
  fuelStats,
  mappingReady,
  secondFills,
  type FuelTx,
  type Mapping,
} from '@/lib/fuel-cards/core'
import type { FuelCard } from '@/lib/fuel-cards/server'
import { todayLocal } from '@/lib/vehicle-history/core'

interface Data {
  cards: FuelCard[]
  vehicles: { id: string; registration: string; name: string; archived: boolean }[]
  transactions: FuelTx[]
}
interface Table_ {
  name: string
  rows: Cell[][]
  header: number
  mapping: Mapping
}

const num = (n: number | null, unit: string) =>
  n === null ? '' : `${n.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })} ${unit}`
const money = (t: FuelTx) =>
  t.amount === null ? '' : t.currency === 'UAH' ? fmtMoney(t.amount) : `${t.amount.toFixed(2)} ${t.currency}`
/** Poprawione ręcznie kolumny pamiętamy w przeglądarce dla tego samego układu pliku. */
const memoryKey = (headers: Cell[]) =>
  `misk-karty-paliwowe:${headers
    .map(h => String(h ?? ''))
    .join('|')
    .slice(0, 400)}`

/** Karty paliwowe: import transakcji od operatora, auta i kierowcy kart, zużycie i koszt kilometra. */
export default function FuelCardsPage() {
  const { activeCompany } = useApp()
  const companyId = activeCompany?.id
  const [month, setMonth] = useState(todayLocal().slice(0, 7))
  const [d, setD] = useState<Data | null>(null)
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<Table_ | null>(null)
  const [provider, setProvider] = useState('')
  const [vehicle, setVehicle] = useState('')

  const load = useCallback(
    async (current: () => boolean = () => true) => {
      if (!companyId) return
      const [od, to] = monthRange(month)
      try {
        const r = await api<Data>(`/api/karty-paliwowe?${new URLSearchParams({ company_id: companyId, od, do: to })}`)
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
    void load(() => active)
    return () => {
      active = false
    }
  }, [load])
  useEffect(() => {
    setFile(null)
  }, [companyId])

  const preview = useMemo(
    () => (file && mappingReady(file.mapping) ? buildRows(file.rows, file.header, file.mapping) : null),
    [file],
  )
  const txs = (d?.transactions ?? []).filter(
    t => !vehicle || (vehicle === 'none' ? !t.vehicle_id : t.vehicle_id === vehicle),
  )
  const imports = [...new Map((d?.transactions ?? []).map(t => [t.import_id, t.created_at])).entries()]
    .map(([id, at]) => ({ id, at, count: (d?.transactions ?? []).filter(t => t.import_id === id).length }))
    .sort((a, b) => b.at.localeCompare(a.at))
  const names = new Map((d?.vehicles ?? []).map(v => [v.id, v.name]))
  const twice = secondFills(d?.transactions ?? [])
  const byVehicle = [...new Set((d?.transactions ?? []).map(t => t.vehicle_id ?? ''))]
    .map(id => ({
      id,
      name: id ? (names.get(id) ?? 'Usunięte auto') : 'Bez auta',
      ...fuelStats((d?.transactions ?? []).filter(t => (t.vehicle_id ?? '') === id)),
    }))
    .sort((a, b) => b.fuel - a.fuel)

  async function pick(f: File | undefined) {
    if (!f) return
    setBusy(true)
    try {
      const r = await readImportFile(f)
      if (r.kind !== 'table') throw new Error('To nie jest zestawienie transakcji. Wgraj plik CSV albo Excel (.xlsx).')
      const h = findHeader(r.rows)
      if (!h) throw new Error('Nie widać w pliku nagłówków kolumn (np. Data, Numer karty, Ilość, Kwota brutto).')
      const saved = localStorage.getItem(memoryKey(r.rows[h.row]))
      setFile({
        name: f.name,
        rows: r.rows,
        header: h.row,
        mapping: saved ? (JSON.parse(saved) as Mapping) : h.mapping,
      })
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function act(fn: () => Promise<unknown>) {
    setBusy(true)
    try {
      await fn()
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const save = () =>
    act(async () => {
      if (!file || !preview) return
      const r = await api<{ added: number; repeated: number; without_vehicle: number }>('/api/karty-paliwowe/import', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, provider, rows: preview.rows }),
      })
      localStorage.setItem(memoryKey(file.rows[file.header]), JSON.stringify(file.mapping))
      setFile(null)
      const last = preview.rows
        .map(x => x.tx_date)
        .sort()
        .at(-1)
      if (last) setMonth(last.slice(0, 7))
      toast.success(
        `Dodano transakcji: ${r.added}.${r.repeated ? ` Pominięto wgrane wcześniej: ${r.repeated}.` : ''}${r.without_vehicle ? ` Bez auta: ${r.without_vehicle}, wybierz auto przy karcie.` : ''}`,
      )
    })
  const undo = (id: string) =>
    act(async () => {
      const r = await api<{ removed: number }>(
        `/api/karty-paliwowe/import?company_id=${encodeURIComponent(companyId!)}&import=${id}`,
        { method: 'DELETE' },
      )
      toast.success(`Cofnięto import: usunięto ${r.removed} transakcji.`)
    })
  const vehicleSelect = (value: string | null, label: string, onChange: (id: string) => void) => (
    <select
      aria-label={label}
      className={selectCls}
      value={value ?? ''}
      disabled={busy}
      onChange={e => onChange(e.target.value)}
    >
      <option value="">bez auta</option>
      {(d?.vehicles ?? [])
        .filter(v => !v.archived || v.id === value)
        .map(v => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
    </select>
  )

  if (!companyId) return <p className="p-6 text-muted-foreground">Wybierz firmę.</p>
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <CreditCard className="h-6 w-6 text-primary" /> Karty paliwowe
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker month={month} onChange={setMonth} />
          <Button asChild disabled={busy}>
            <label className="cursor-pointer">
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileUp className="mr-1.5 h-4 w-4" />} Wgraj
              zestawienie
              <input
                type="file"
                className="sr-only"
                aria-label="Wgraj zestawienie transakcji"
                accept=".csv,.txt,.xlsx"
                onChange={e => {
                  void pick(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
          </Button>
        </div>
      </div>
      {failed && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{failed}</p>}
      {d && !d.vehicles.length && (
        <p className="text-sm">
          Nie ma jeszcze aut. Dodaj je w{' '}
          <Link href="/client/vehicles" className="underline">
            Pojazdach
          </Link>
          , a tankowania same trafią do ich historii.
        </p>
      )}

      {file && (
        <Card className="border-primary">
          <CardHeader>
            <CardTitle className="text-base">Sprawdź kolumny: {file.name}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="kp-provider">Operator karty</Label>
                <Input
                  id="kp-provider"
                  placeholder="np. Orlen, Shell, DKV"
                  value={provider}
                  onChange={e => setProvider(e.target.value)}
                />
              </div>
              {FIELDS.map(f => (
                <div key={f} className="space-y-1">
                  <Label htmlFor={`kp-${f}`}>{FIELD_LABEL[f]}</Label>
                  <select
                    id={`kp-${f}`}
                    className={selectCls}
                    value={file.mapping[f] ?? ''}
                    onChange={e => {
                      const mapping = { ...file.mapping }
                      if (e.target.value === '') delete mapping[f]
                      else mapping[f] = Number(e.target.value)
                      setFile({ ...file, mapping })
                    }}
                  >
                    <option value="">nie ma w pliku</option>
                    {file.rows[file.header].map((h, i) => (
                      <option key={i} value={i}>
                        {String(h ?? '') || `kolumna ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {preview ? (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Karta / auto</TableHead>
                      <TableHead>Produkt</TableHead>
                      <TableHead className="text-right">Ilość</TableHead>
                      <TableHead className="text-right">Kwota brutto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.rows.slice(0, 5).map((r, i) => (
                      <TableRow key={i}>
                        <TableCell>
                          {fmtDate(r.tx_date)} {r.tx_time}
                        </TableCell>
                        <TableCell>{[r.card_number, r.registration].filter(Boolean).join(', ')}</TableCell>
                        <TableCell>
                          {r.product}{' '}
                          {r.kind === 'other' && <span className="text-muted-foreground">(nie paliwo)</span>}
                        </TableCell>
                        <TableCell className="text-right">{num(r.liters, 'l')}</TableCell>
                        <TableCell className="text-right">
                          {r.amount === null ? '' : `${r.amount.toFixed(2).replace('.', ',')} ${r.currency}`}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="text-sm text-muted-foreground">
                  Transakcji: {preview.rows.length}. Pominiętych wierszy bez daty albo kwoty (np. sumy):{' '}
                  {preview.skipped}.
                </p>
              </>
            ) : (
              <p className="text-sm text-amber-700">Wskaż kolumnę z datą oraz z kwotą albo litrami.</p>
            )}
            <div className="flex gap-2">
              <Button disabled={busy || !preview?.rows.length} onClick={save}>
                Zapisz transakcje
              </Button>
              <Button variant="ghost" onClick={() => setFile(null)}>
                Anuluj
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {!d ? (
        !failed && <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <>
          {byVehicle.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Auta w tym miesiącu</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Auto</TableHead>
                      <TableHead className="text-right">Paliwo</TableHead>
                      <TableHead className="text-right">Koszt paliwa</TableHead>
                      <TableHead className="text-right">Inne zakupy</TableHead>
                      <TableHead className="text-right">Przejechane</TableHead>
                      <TableHead className="text-right">Spalanie</TableHead>
                      <TableHead className="text-right">Koszt 1 km</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {byVehicle.map(v => (
                      <TableRow key={v.id}>
                        <TableCell>
                          {v.id && names.has(v.id) ? (
                            <Link className="hover:underline" href={`/client/vehicles/${v.id}`}>
                              {v.name}
                            </Link>
                          ) : (
                            v.name
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{num(v.liters, 'l')}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmtMoney(v.fuel)}</TableCell>
                        <TableCell className="text-right tabular-nums">{v.other ? fmtMoney(v.other) : ''}</TableCell>
                        <TableCell className="text-right tabular-nums">{v.id ? num(v.distance, 'km') : ''}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {v.id ? num(v.per100, 'l/100 km') : ''}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {v.id && v.perKm !== null ? fmtMoney(v.perKm) : ''}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {byVehicle.every(v => v.distance === null) && (
                  <p className="p-4 text-sm text-muted-foreground">
                    Spalanie i koszt kilometra policzą się, gdy w zestawieniu jest stan licznika przy co najmniej dwóch
                    tankowaniach auta.
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {d.cards.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Karty</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Numer karty</TableHead>
                      <TableHead>Operator</TableHead>
                      <TableHead>Auto</TableHead>
                      <TableHead>Kierowca</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.cards.map(c => (
                      <TableRow key={c.id}>
                        <TableCell className="tabular-nums">{c.number}</TableCell>
                        <TableCell>{c.provider}</TableCell>
                        <TableCell className="min-w-48">
                          {vehicleSelect(c.vehicle_id, `Auto karty ${c.number}`, vehicle_id =>
                            act(async () => {
                              const r = await api<{ filled: number }>(`/api/karty-paliwowe/karty/${c.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ vehicle_id }),
                              })
                              toast.success(
                                r.filled
                                  ? `Zapisano. Auto dostało też transakcji: ${r.filled}.`
                                  : 'Zapisano auto karty.',
                              )
                            }),
                          )}
                        </TableCell>
                        <TableCell>
                          <Input
                            aria-label={`Kierowca karty ${c.number}`}
                            key={c.driver ?? ''}
                            defaultValue={c.driver ?? ''}
                            onBlur={e => {
                              const driver = e.target.value.trim()
                              if (driver !== (c.driver ?? ''))
                                void act(async () => {
                                  await api(`/api/karty-paliwowe/karty/${c.id}`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ driver }),
                                  })
                                  toast.success('Zapisano kierowcę.')
                                })
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {!d.transactions.length ? (
            <EmptyState
              title="Nie ma transakcji w tym miesiącu"
              hint="Завантажте звіт про транзакції (CSV або Excel) з кабінету оператора карток і додайте його тут."
            />
          ) : (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Transakcje</CardTitle>
                <select
                  aria-label="Transakcje auta"
                  className="h-9 max-w-72 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                  value={vehicle}
                  onChange={e => setVehicle(e.target.value)}
                >
                  <option value="">Wszystkie auta</option>
                  <option value="none">Bez auta</option>
                  {byVehicle
                    .filter(v => v.id)
                    .map(v => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                </select>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Data</TableHead>
                      <TableHead>Karta i stacja</TableHead>
                      <TableHead>Produkt</TableHead>
                      <TableHead className="text-right">Ilość</TableHead>
                      <TableHead className="text-right">Kwota brutto</TableHead>
                      <TableHead className="text-right">Licznik</TableHead>
                      <TableHead>Auto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {txs.map(t => (
                      <TableRow key={t.id}>
                        <TableCell className="whitespace-nowrap">
                          {fmtDate(t.tx_date)} {t.tx_time}
                          {twice.has(t.id) && (
                            <span className="block text-xs text-amber-700">drugie tankowanie tego dnia</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {t.card_number}
                          <span className="block text-muted-foreground">
                            {[t.driver, t.station].filter(Boolean).join(', ')}
                          </span>
                        </TableCell>
                        <TableCell>{t.product}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(t.liters, 'l')}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(t)}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(t.odometer, 'km')}</TableCell>
                        <TableCell className="min-w-44">
                          {vehicleSelect(t.vehicle_id, `Auto transakcji ${fmtDate(t.tx_date)}`, vehicle_id =>
                            act(() =>
                              api(`/api/karty-paliwowe/${t.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ vehicle_id: vehicle_id || null }),
                              }),
                            ),
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
          {imports.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Wgrane zestawienia</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {imports.map(i => (
                  <div key={i.id} className="flex flex-wrap items-center gap-3 text-sm">
                    <span>
                      Wgrane {new Date(i.at).toLocaleString(APP_LOCALE, { dateStyle: 'short', timeStyle: 'short' })},
                      transakcji w tym miesiącu: {i.count}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        confirm('Cofnąć ten import? Usunie wszystkie jego transakcje i ich wpisy w historii aut.') &&
                        void undo(i.id)
                      }
                    >
                      <Undo2 className="mr-1.5 h-4 w-4" /> Cofnij
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </Page>
  )
}
