'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, ChevronLeft, ChevronRight, Copy, Loader2, Pencil, Plus, Printer, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { TripDialog, type TripDraft } from '@/components/vehicles/trip-dialog'
import { monthLabel, shiftMonth, type MonthSummary, type SavedRoute, type Trip } from '@/lib/vehicles/mileage'
import { todayInCountry } from '@/lib/today'

export interface MileageData {
  month: string
  vehicle: { id: string; usage_kind?: 'company' | 'private'; vat26_date?: string | null; registration: string }
  rate: number
  summary: MonthSummary
  saved: { odometer_start: number | null; odometer_end: number | null }
  suggested: { odometer_start: number | null; odometer_end: number | null }
  routes: SavedRoute[]
  drivers: string[]
}

const pl = (iso: string) => iso.split('-').reverse().join('.')
const km = (n: number | null) => (n === null ? '—' : n.toLocaleString(APP_LOCALE))
const money = (n: number | null) =>
  n === null ? '—' : n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const thisMonth = () => todayInCountry().slice(0, 7)

/** Zakładka „Kilometrówka” w karcie auta: ewidencja przebiegu za miesiąc. */
export function MileageTab({ vehicleId, onEditVehicle }: { vehicleId: string; onEditVehicle: () => void }) {
  const [month, setMonth] = useState(thisMonth)
  const [d, setD] = useState<MileageData | null>(null)
  const [odo, setOdo] = useState({ start: '', end: '' })
  const [savingOdo, setSavingOdo] = useState(false)
  const [dialog, setDialog] = useState<{ open: boolean; trip: Trip | null; draft: TripDraft | null }>({
    open: false,
    trip: null,
    draft: null,
  })

  const load = useCallback(async () => {
    const res = await fetch(`/api/vehicles/${vehicleId}/trips?month=${month}`)
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(j.error || 'Nie udało się pobrać kilometrówki')
    setD(j)
    setOdo({ start: j.saved.odometer_start?.toString() ?? '', end: j.saved.odometer_end?.toString() ?? '' })
  }, [vehicleId, month])
  useEffect(() => {
    setD(null)
    load()
  }, [load])

  const saveOdo = async (next = odo) => {
    setSavingOdo(true)
    const res = await fetch(`/api/vehicles/${vehicleId}/trips?month=${month}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ odometer_start: next.start, odometer_end: next.end }),
    })
    const j = await res.json().catch(() => ({}))
    setSavingOdo(false)
    if (!res.ok) return toast.error(j.error || 'Nie zapisano licznika')
    toast.success('Zapisano stan licznika')
    load()
  }
  const remove = async (t: Trip) => {
    if (
      !window.confirm(
        `Usunąć przejazd z ${pl(t.trip_date)} (${t.route_from} → ${t.route_to})? Numery kolejnych wpisów się przeliczą.`,
      )
    )
      return
    const res = await fetch(`/api/vehicles/trips/${t.id}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Usunięto przejazd')
      load()
    } else toast.error('Nie usunięto przejazdu')
  }
  const removeRoute = async (r: SavedRoute) => {
    if (!window.confirm(`Usunąć stałą trasę ${r.route_from} → ${r.route_to}? Zapisane przejazdy zostają.`)) return
    const res = await fetch(`/api/vehicles/routes?id=${r.id}`, { method: 'DELETE' })
    if (res.ok) load()
    else toast.error('Nie usunięto trasy')
  }
  const today = todayInCountry()
  const newDate = today.startsWith(month) ? today : `${month}-01`
  const openNew = (draft: TripDraft | null = null) =>
    setDialog({ open: true, trip: null, draft: { trip_date: newDate, ...draft } })

  const priv = d?.vehicle.usage_kind === 'private'
  const s = d?.summary
  const cols = priv ? 9 : 7

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => setMonth(m => shiftMonth(m, -1))}
            aria-label="Poprzedni miesiąc"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Input
            type="month"
            value={month}
            onChange={e => e.target.value && setMonth(e.target.value)}
            className="h-8 w-40"
            aria-label="Miesiąc"
          />
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => setMonth(m => shiftMonth(m, 1))}
            aria-label="Następny miesiąc"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="ml-2 text-sm font-medium capitalize">{monthLabel(month)}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/client/vehicles/${vehicleId}/kilometrowka?month=${month}`}>
              <Printer className="mr-2 h-4 w-4" /> Ewidencja do druku / PDF
            </Link>
          </Button>
          <Button size="sm" onClick={() => openNew()}>
            <Plus className="mr-2 h-4 w-4" /> Dodaj przejazd
          </Button>
        </div>
      </div>

      {!d || !s ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {!priv && !d.vehicle.vat26_date && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/30">
              <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400" />
              <span>
                Do odliczenia 100% VAT auto trzeba zgłosić na VAT-26 w ciągu 7 dni od pierwszego wydatku. Wpisz datę
                zgłoszenia w danych auta.
              </span>
              <Button variant="link" size="sm" className="h-auto p-0" onClick={onEditVehicle}>
                Uzupełnij
              </Button>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="space-y-1.5 pt-5">
                <Label className="text-xs text-muted-foreground">Licznik na początek miesiąca</Label>
                <Input
                  aria-label="Licznik na początek miesiąca"
                  inputMode="numeric"
                  value={odo.start}
                  onChange={e => setOdo(o => ({ ...o, start: e.target.value }))}
                  placeholder={d.suggested.odometer_start?.toString() ?? 'km'}
                />
                {!odo.start && d.suggested.odometer_start !== null && (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto p-0 text-xs"
                    onClick={() => setOdo(o => ({ ...o, start: String(d.suggested.odometer_start) }))}
                  >
                    Wstaw {km(d.suggested.odometer_start)} km
                  </Button>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-1.5 pt-5">
                <Label className="text-xs text-muted-foreground">Licznik na koniec miesiąca</Label>
                <Input
                  aria-label="Licznik na koniec miesiąca"
                  inputMode="numeric"
                  value={odo.end}
                  onChange={e => setOdo(o => ({ ...o, end: e.target.value }))}
                  placeholder={d.suggested.odometer_end?.toString() ?? 'km'}
                />
                <div className="flex items-center gap-3">
                  {!odo.end && d.suggested.odometer_end !== null && (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 text-xs"
                      onClick={() => setOdo(o => ({ ...o, end: String(d.suggested.odometer_end) }))}
                    >
                      Wstaw {km(d.suggested.odometer_end)} km
                    </Button>
                  )}
                  {(odo.start !== (d.saved.odometer_start?.toString() ?? '') ||
                    odo.end !== (d.saved.odometer_end?.toString() ?? '')) && (
                    <Button size="sm" className="ml-auto h-7" onClick={() => saveOdo()} disabled={savingOdo}>
                      {savingOdo && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} Zapisz licznik
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5">
                <div className="text-xs text-muted-foreground">Suma km z przejazdów</div>
                <div className="text-2xl font-bold">{km(s.totalKm)} km</div>
                <div className="text-xs text-muted-foreground">
                  {s.rows.length} {s.rows.length === 1 ? 'wpis' : 'wpisów'}
                  {s.odometerKm !== null && ` · z licznika ${km(s.odometerKm)} km`}
                </div>
                {s.difference !== null && Math.abs(s.difference) >= 1 && (
                  <div className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                    {s.difference > 0
                      ? `${km(s.difference)} km z licznika nie ma we wpisach`
                      : `Wpisy mają o ${km(-s.difference)} km więcej niż licznik`}
                  </div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-5">
                {priv ? (
                  <>
                    <div className="text-xs text-muted-foreground">Do zwrotu ({money(d.rate)} грн/km)</div>
                    <div className="text-2xl font-bold">{money(s.amount)} грн</div>
                  </>
                ) : (
                  <>
                    <div className="text-xs text-muted-foreground">Zgłoszenie VAT-26</div>
                    <div className="text-lg font-semibold">
                      {d.vehicle.vat26_date ? pl(d.vehicle.vat26_date) : 'brak daty'}
                    </div>
                    <div className="text-xs text-muted-foreground">Ewidencja przebiegu do 100% VAT</div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {d.routes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Stałe trasy:</span>
              {d.routes.map(r => (
                <span key={r.id} className="inline-flex items-center rounded-md border text-xs">
                  <button
                    type="button"
                    className="px-2 py-1 hover:bg-muted"
                    onClick={() =>
                      openNew({
                        route_from: r.route_from,
                        route_to: r.route_to,
                        purpose: r.purpose ?? '',
                        distance_km: r.distance_km,
                      })
                    }
                  >
                    {r.route_from} → {r.route_to} · {String(r.distance_km).replace('.', ',')} km
                  </button>
                  <button
                    type="button"
                    className="border-l px-1 py-1 text-muted-foreground hover:text-destructive"
                    onClick={() => removeRoute(r)}
                    aria-label="Usuń stałą trasę"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">Nr</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead>Trasa (skąd – dokąd)</TableHead>
                    <TableHead>Cel wyjazdu</TableHead>
                    <TableHead className="text-right">Km</TableHead>
                    <TableHead>Kierowca</TableHead>
                    {priv && <TableHead className="text-right">Stawka</TableHead>}
                    {priv && <TableHead className="text-right">Kwota</TableHead>}
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={cols} className="py-8 text-center text-sm text-muted-foreground">
                        Brak przejazdów w tym miesiącu. Dodaj pierwszy wyjazd.
                      </TableCell>
                    </TableRow>
                  )}
                  {s.rows.map(r => (
                    <TableRow key={r.id}>
                      <TableCell>{r.no}</TableCell>
                      <TableCell className="whitespace-nowrap">{pl(r.trip_date)}</TableCell>
                      <TableCell className="min-w-[12rem]">
                        {r.route_from} – {r.route_to}
                        {r.odometer_start !== null && r.odometer_end !== null && (
                          <div className="text-xs text-muted-foreground">
                            licznik {km(r.odometer_start)} → {km(r.odometer_end)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="min-w-[10rem]">{r.purpose}</TableCell>
                      <TableCell className="whitespace-nowrap text-right">{km(r.km)}</TableCell>
                      <TableCell className="whitespace-nowrap">{r.driver_name ?? '—'}</TableCell>
                      {priv && (
                        <TableCell className="whitespace-nowrap text-right">
                          {money(r.rate_per_km === null ? d.rate : Number(r.rate_per_km))}
                        </TableCell>
                      )}
                      {priv && <TableCell className="whitespace-nowrap text-right">{money(r.amount)} грн</TableCell>}
                      <TableCell className="whitespace-nowrap text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          title="Kopiuj jako nowy wpis"
                          onClick={() =>
                            openNew({
                              route_from: r.route_from,
                              route_to: r.route_to,
                              purpose: r.purpose,
                              distance_km: r.distance_km,
                              driver_name: r.driver_name,
                            })
                          }
                        >
                          <Copy className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label="Popraw"
                          onClick={() => setDialog({ open: true, trip: r, draft: null })}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label="Usuń"
                          onClick={() => remove(r)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                {s.rows.length > 0 && (
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={4} className="text-right font-medium">
                        Razem w miesiącu
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold">{km(s.totalKm)}</TableCell>
                      <TableCell />
                      {priv && <TableCell />}
                      {priv && (
                        <TableCell className="whitespace-nowrap text-right font-semibold">
                          {money(s.amount)} грн
                        </TableCell>
                      )}
                      <TableCell />
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      <TripDialog
        open={dialog.open}
        onOpenChange={o => setDialog(x => ({ ...x, open: o }))}
        vehicleId={vehicleId}
        trip={dialog.trip}
        draft={dialog.draft}
        routes={d?.routes ?? []}
        drivers={d?.drivers ?? []}
        onSaved={load}
      />
    </div>
  )
}
