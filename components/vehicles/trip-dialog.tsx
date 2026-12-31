'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { SavedRoute, Trip } from '@/lib/vehicles/mileage'
import { todayInCountry } from '@/lib/today'

export type TripDraft = Partial<Pick<Trip, 'trip_date' | 'route_from' | 'route_to' | 'purpose' | 'driver_name'>> & {
  distance_km?: number | string
  odometer_start?: number | null
  odometer_end?: number | null
}

const empty = {
  trip_date: '',
  route_from: '',
  route_to: '',
  purpose: '',
  distance_km: '',
  driver_name: '',
  odometer_start: '',
  odometer_end: '',
}
type Form = typeof empty
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

/** Dodawanie / poprawka przejazdu w kilometrówce (ewidencja przebiegu). */
export function TripDialog({
  open,
  onOpenChange,
  vehicleId,
  trip,
  draft,
  routes,
  drivers,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  vehicleId: string
  /** Edycja istniejącego wpisu */
  trip?: Trip | null
  /** Nowy wpis z podpowiedzią (kopia, stała trasa) */
  draft?: TripDraft | null
  routes: SavedRoute[]
  drivers: string[]
  onSaved: () => void
}) {
  const [form, setForm] = useState<Form>(empty)
  const [saveRoute, setSaveRoute] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    const src = trip ?? draft ?? {}
    setForm({
      trip_date: str(src.trip_date) || todayInCountry(),
      route_from: str(src.route_from),
      route_to: str(src.route_to),
      purpose: str(src.purpose),
      distance_km: str(src.distance_km).replace('.', ','),
      driver_name: str(src.driver_name) || (trip ? '' : (drivers[0] ?? '')),
      odometer_start: str(src.odometer_start),
      odometer_end: str(src.odometer_end),
    })
    setSaveRoute(false)
  }, [open, trip, draft, drivers])
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(f => {
      const next = { ...f, [k]: e.target.value }
      // Licznik początek + koniec → km same się liczą
      if ((k === 'odometer_start' || k === 'odometer_end') && next.odometer_start && next.odometer_end) {
        const d = Number(next.odometer_end.replace(/\s/g, '')) - Number(next.odometer_start.replace(/\s/g, ''))
        if (Number.isFinite(d) && d > 0) next.distance_km = String(d)
      }
      return next
    })
  const applyRoute = (r: SavedRoute) =>
    setForm(f => ({
      ...f,
      route_from: r.route_from,
      route_to: r.route_to,
      purpose: r.purpose ?? f.purpose,
      distance_km: String(r.distance_km).replace('.', ','),
    }))

  const save = async () => {
    setSaving(true)
    try {
      const res = await fetch(trip ? `/api/vehicles/trips/${trip.id}` : `/api/vehicles/${vehicleId}/trips`, {
        method: trip ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, save_route: !trip && saveRoute }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie zapisano przejazdu')
      toast.success(trip ? 'Zapisano zmiany' : 'Dodano przejazd')
      onSaved()
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={e => e.preventDefault()} className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{trip ? 'Popraw przejazd' : 'Dodaj przejazd'}</DialogTitle>
          <DialogDescription>
            Jeden wpis = jeden wyjazd. Kilka przystanków możesz wpisać w jednej trasie, np. „Biuro – Kraków – Wieliczka
            – Biuro”.
          </DialogDescription>
        </DialogHeader>
        {!trip && routes.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {routes.map(r => (
              <Button
                key={r.id}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => applyRoute(r)}
              >
                {r.route_from} → {r.route_to} · {String(r.distance_km).replace('.', ',')} km
              </Button>
            ))}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Data *</Label>
            <Input aria-label="Data" type="date" value={form.trip_date} onChange={set('trip_date')} />
          </div>
          <div className="space-y-1.5">
            <Label>Kierowca</Label>
            <Input
              aria-label="Kierowca"
              value={form.driver_name}
              onChange={set('driver_name')}
              list="trip-drivers"
              placeholder="Imię i nazwisko"
            />
            <datalist id="trip-drivers">
              {drivers.map(d => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </div>
          <div className="space-y-1.5">
            <Label>Skąd *</Label>
            <Input
              aria-label="Skąd"
              value={form.route_from}
              onChange={set('route_from')}
              placeholder="Biuro, Warszawa"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Dokąd *</Label>
            <Input aria-label="Dokąd" value={form.route_to} onChange={set('route_to')} placeholder="Budowa, Kraków" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Cel wyjazdu *</Label>
            <Input
              aria-label="Cel wyjazdu"
              value={form.purpose}
              onChange={set('purpose')}
              placeholder="np. zakup materiałów, spotkanie z klientem"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Licznik: wyjazd</Label>
            <Input
              aria-label="Licznik: wyjazd"
              inputMode="numeric"
              value={form.odometer_start}
              onChange={set('odometer_start')}
              placeholder="opcjonalnie"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Licznik: powrót</Label>
            <Input
              aria-label="Licznik: powrót"
              inputMode="numeric"
              value={form.odometer_end}
              onChange={set('odometer_end')}
              placeholder="opcjonalnie"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Przejechane km *</Label>
            <Input
              aria-label="Przejechane km"
              inputMode="decimal"
              value={form.distance_km}
              onChange={set('distance_km')}
            />
          </div>
          {!trip && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Checkbox checked={saveRoute} onCheckedChange={v => setSaveRoute(v === true)} /> Zapisz jako stałą trasę
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
