'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { FUEL_LABEL, FUEL_TYPES, type Vehicle } from '@/lib/vehicles/core'
import { shrinkPhoto } from '@/lib/vehicles/shrink-photo'
import type { RegistrationReading } from '@/lib/vehicles/registration-doc'
import { RATE_CLASSES, RATE_CLASS_LABEL, USAGE_KINDS, USAGE_LABEL } from '@/lib/vehicles/mileage'
import { VAT_CLASSES, VAT_CLASS_LABEL } from '@/lib/vehicles/vat'

const empty = {
  registration: '',
  make: '',
  model: '',
  production_year: '',
  vin: '',
  fuel_type: 'diesel',
  initial_odometer: '',
  inspection_due_date: '',
  oil_interval_km: '15000',
  oil_interval_months: '12',
  last_oil_change_km: '',
  last_oil_change_date: '',
  driver_name: '',
  notes: '',
  usage_kind: 'company',
  vat26_date: '',
  vat_class: 'passenger',
  rate_class: 'car_gt900',
  rate_per_km: '',
}
type Form = typeof empty

const fromVehicle = (v: Vehicle): Form => ({
  registration: v.registration,
  make: v.make ?? '',
  model: v.model ?? '',
  production_year: v.production_year?.toString() ?? '',
  vin: v.vin ?? '',
  fuel_type: v.fuel_type,
  initial_odometer: String(v.initial_odometer ?? ''),
  inspection_due_date: v.inspection_due_date ?? '',
  oil_interval_km: String(v.oil_interval_km),
  oil_interval_months: String(v.oil_interval_months),
  last_oil_change_km: v.last_oil_change_km?.toString() ?? '',
  last_oil_change_date: v.last_oil_change_date ?? '',
  driver_name: v.driver_name ?? '',
  notes: v.notes ?? '',
  usage_kind: v.usage_kind ?? 'company',
  vat26_date: v.vat26_date ?? '',
  vat_class: v.vat_class ?? 'passenger',
  rate_class: v.rate_class ?? 'car_gt900',
  rate_per_km: v.rate_per_km === null || v.rate_per_km === undefined ? '' : String(v.rate_per_km).replace('.', ','),
})

/** Dodawanie / edycja auta w kartotece. */
export function VehicleFormDialog({
  open,
  onOpenChange,
  companyId,
  vehicle,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  companyId: string
  vehicle?: Vehicle | null
  onSaved: (v: Vehicle) => void
}) {
  const [form, setForm] = useState<Form>(empty)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) setForm(vehicle ? fromVehicle(vehicle) : empty)
  }, [open, vehicle])
  const [scanning, setScanning] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const scan = async (files: FileList | null) => {
    if (!files?.length) return
    setScanning(true)
    try {
      const fd = new FormData()
      fd.append('company_id', companyId)
      for (const f of Array.from(files).slice(0, 4)) fd.append('file', await shrinkPhoto(f))
      const res = await fetch('/api/vehicles/read-registration', { method: 'POST', body: fd })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie odczytano dowodu')
      const r = d.reading as RegistrationReading
      // Uzupełnia tylko to, co odczytano; resztę zostawia jak w formularzu
      setForm(f => ({
        ...f,
        registration: r.registration ?? f.registration,
        make: r.make ?? f.make,
        model: r.model ?? f.model,
        vin: r.vin ?? f.vin,
        production_year: r.production_year?.toString() ?? f.production_year,
        fuel_type: r.fuel_type ?? f.fuel_type,
        inspection_due_date: r.inspection_due_date ?? f.inspection_due_date,
        rate_class: r.rate_class ?? f.rate_class,
        notes:
          f.notes ||
          [r.category ? `Kategoria ${r.category}` : null, r.engine_cc ? `${r.engine_cc} cm³` : null]
            .filter(Boolean)
            .join(', '),
      }))
      toast.success(
        r.note ? `Odczytano dowód. ${r.note}` : 'Odczytano dowód rejestracyjny. Sprawdź dane przed zapisem.',
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setScanning(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const save = async () => {
    if (!form.registration.trim()) return toast.error('Wpisz numer rejestracyjny')
    setSaving(true)
    try {
      const res = await fetch(vehicle ? `/api/vehicles/${vehicle.id}` : '/api/vehicles', {
        method: vehicle ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, company_id: companyId }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie zapisano auta')
      toast.success(vehicle ? 'Zapisano zmiany' : 'Dodano auto')
      onSaved(d.vehicle)
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onOpenAutoFocus={e => e.preventDefault()} className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{vehicle ? 'Edytuj auto' : 'Dodaj auto'}</DialogTitle>
          <DialogDescription>
            Numer rejestracyjny pozwala AI dopasować tankowania, faktury i polisy do auta.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => fileRef.current?.click()}
            disabled={scanning}
          >
            {scanning ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ScanLine className="mr-2 h-4 w-4" />}
            {scanning ? 'Czytam dowód…' : 'Zeskanuj dowód rejestracyjny'}
          </Button>
          <span className="text-xs text-muted-foreground">
            Zdjęcie obu stron (możesz zaznaczyć 2 pliki) albo PDF. Uzupełnimy numer, markę, model, VIN, paliwo i
            przegląd.
          </span>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            className="hidden"
            onChange={e => scan(e.target.files)}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Numer rejestracyjny *</Label>
            <Input
              aria-label="Numer rejestracyjny"
              value={form.registration}
              onChange={set('registration')}
              placeholder="WX 12345"
              className="uppercase"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Paliwo</Label>
            <Select value={form.fuel_type} onValueChange={v => setForm(f => ({ ...f, fuel_type: v }))}>
              <SelectTrigger aria-label="Paliwo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FUEL_TYPES.map(t => (
                  <SelectItem key={t} value={t}>
                    {FUEL_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Marka</Label>
            <Input aria-label="Marka" value={form.make} onChange={set('make')} placeholder="Toyota" />
          </div>
          <div className="space-y-1.5">
            <Label>Model</Label>
            <Input aria-label="Model" value={form.model} onChange={set('model')} placeholder="Proace" />
          </div>
          <div className="space-y-1.5">
            <Label>Rok produkcji</Label>
            <Input
              aria-label="Rok produkcji"
              inputMode="numeric"
              value={form.production_year}
              onChange={set('production_year')}
            />
          </div>
          <div className="space-y-1.5">
            <Label>VIN</Label>
            <Input aria-label="VIN" value={form.vin} onChange={set('vin')} className="uppercase" />
          </div>
          <div className="space-y-1.5">
            <Label>Przebieg przy dodaniu (km)</Label>
            <Input
              aria-label="Przebieg przy dodaniu (km)"
              inputMode="numeric"
              value={form.initial_odometer}
              onChange={set('initial_odometer')}
              placeholder="np. 125000"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Kierowca</Label>
            <Input aria-label="Kierowca" value={form.driver_name} onChange={set('driver_name')} />
          </div>
          <div className="space-y-1.5">
            <Label>Termin przeglądu (badania technicznego)</Label>
            <Input
              aria-label="Termin przeglądu (badania technicznego)"
              type="date"
              value={form.inspection_due_date}
              onChange={set('inspection_due_date')}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Wymiana oleju co</Label>
            <div className="flex gap-2">
              <Input
                inputMode="numeric"
                value={form.oil_interval_km}
                onChange={set('oil_interval_km')}
                aria-label="km"
              />
              <span className="self-center text-sm text-muted-foreground">km lub</span>
              <Input
                inputMode="numeric"
                className="w-20"
                value={form.oil_interval_months}
                onChange={set('oil_interval_months')}
                aria-label="miesięcy"
              />
              <span className="self-center text-sm text-muted-foreground">mies.</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Ostatnia wymiana oleju: przebieg</Label>
            <Input
              aria-label="Ostatnia wymiana oleju: przebieg"
              inputMode="numeric"
              value={form.last_oil_change_km}
              onChange={set('last_oil_change_km')}
              placeholder="km"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Ostatnia wymiana oleju: data</Label>
            <Input
              aria-label="Ostatnia wymiana oleju: data"
              type="date"
              value={form.last_oil_change_date}
              onChange={set('last_oil_change_date')}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Rodzaj auta do VAT (paliwo i koszty auta)</Label>
            <Select value={form.vat_class} onValueChange={v => setForm(f => ({ ...f, vat_class: v }))}>
              <SelectTrigger aria-label="Rodzaj auta do VAT (paliwo i koszty auta)">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {VAT_CLASSES.map(k => (
                  <SelectItem key={k} value={k}>
                    {VAT_CLASS_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Faktury za paliwo z numerem rejestracyjnym tego auta księgują się same z odliczeniem{' '}
              {form.vat_class === 'truck' || form.vat26_date ? '100%' : '50%'} VAT.
            </p>
          </div>
          <div className="space-y-2 rounded-md border p-3 sm:col-span-2">
            <Label>Kilometrówka</Label>
            <Select value={form.usage_kind} onValueChange={v => setForm(f => ({ ...f, usage_kind: v }))}>
              <SelectTrigger aria-label="Kilometrówka">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {USAGE_KINDS.map(k => (
                  <SelectItem key={k} value={k}>
                    {USAGE_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {form.usage_kind === 'company' ? (
              <div className="space-y-1.5">
                <Label className="text-xs font-normal text-muted-foreground">
                  Data złożenia VAT-26 (zgłoszenie auta do 100% odliczenia VAT)
                </Label>
                <Input
                  aria-label="Data złożenia VAT-26 (zgłoszenie auta do 100% odliczenia VAT)"
                  type="date"
                  value={form.vat26_date}
                  onChange={set('vat26_date')}
                />
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                <Select value={form.rate_class} onValueChange={v => setForm(f => ({ ...f, rate_class: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RATE_CLASSES.map(k => (
                      <SelectItem key={k} value={k}>
                        {RATE_CLASS_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  inputMode="decimal"
                  value={form.rate_per_km}
                  onChange={set('rate_per_km')}
                  placeholder="Własna stawka грн/km (opcjonalnie)"
                  aria-label="Własna stawka za km"
                />
              </div>
            )}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Uwagi</Label>
            <Textarea aria-label="Uwagi" rows={2} value={form.notes} onChange={set('notes')} />
          </div>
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
