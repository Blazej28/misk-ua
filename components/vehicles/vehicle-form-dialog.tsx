'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { FUEL_LABEL, FUEL_TYPES, type Vehicle } from '@/lib/vehicles/core'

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
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{vehicle ? 'Edytuj auto' : 'Dodaj auto'}</DialogTitle>
          <DialogDescription>Numer rejestracyjny pozwala AI dopasować tankowania, faktury i polisy do auta.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Numer rejestracyjny *</Label>
            <Input value={form.registration} onChange={set('registration')} placeholder="WX 12345" className="uppercase" />
          </div>
          <div className="space-y-1.5">
            <Label>Paliwo</Label>
            <Select value={form.fuel_type} onValueChange={v => setForm(f => ({ ...f, fuel_type: v }))}>
              <SelectTrigger>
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
            <Input value={form.make} onChange={set('make')} placeholder="Toyota" />
          </div>
          <div className="space-y-1.5">
            <Label>Model</Label>
            <Input value={form.model} onChange={set('model')} placeholder="Proace" />
          </div>
          <div className="space-y-1.5">
            <Label>Rok produkcji</Label>
            <Input inputMode="numeric" value={form.production_year} onChange={set('production_year')} />
          </div>
          <div className="space-y-1.5">
            <Label>VIN</Label>
            <Input value={form.vin} onChange={set('vin')} className="uppercase" />
          </div>
          <div className="space-y-1.5">
            <Label>Przebieg przy dodaniu (km)</Label>
            <Input inputMode="numeric" value={form.initial_odometer} onChange={set('initial_odometer')} placeholder="np. 125000" />
          </div>
          <div className="space-y-1.5">
            <Label>Kierowca</Label>
            <Input value={form.driver_name} onChange={set('driver_name')} />
          </div>
          <div className="space-y-1.5">
            <Label>Termin przeglądu (badania technicznego)</Label>
            <Input type="date" value={form.inspection_due_date} onChange={set('inspection_due_date')} />
          </div>
          <div className="space-y-1.5">
            <Label>Wymiana oleju co</Label>
            <div className="flex gap-2">
              <Input inputMode="numeric" value={form.oil_interval_km} onChange={set('oil_interval_km')} aria-label="km" />
              <span className="self-center text-sm text-muted-foreground">km lub</span>
              <Input inputMode="numeric" className="w-20" value={form.oil_interval_months} onChange={set('oil_interval_months')} aria-label="miesięcy" />
              <span className="self-center text-sm text-muted-foreground">mies.</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Ostatnia wymiana oleju: przebieg</Label>
            <Input inputMode="numeric" value={form.last_oil_change_km} onChange={set('last_oil_change_km')} placeholder="km" />
          </div>
          <div className="space-y-1.5">
            <Label>Ostatnia wymiana oleju: data</Label>
            <Input type="date" value={form.last_oil_change_date} onChange={set('last_oil_change_date')} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Uwagi</Label>
            <Textarea rows={2} value={form.notes} onChange={set('notes')} />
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
