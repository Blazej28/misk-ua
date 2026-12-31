'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Camera, Gauge, Loader2, Receipt } from 'lucide-react'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export interface RefuelVehicleOption {
  id: string
  registration: string
  make?: string | null
  model?: string | null
}

function FileField({
  label,
  icon: Icon,
  file,
  onChange,
}: {
  label: string
  icon: typeof Gauge
  file: File | null
  onChange: (f: File | null) => void
}) {
  return (
    <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-4 text-center text-sm transition hover:bg-muted/50">
      <Icon className="h-6 w-6 text-muted-foreground" />
      <span className="font-medium">{label}</span>
      <span className="line-clamp-1 max-w-full break-all text-xs text-muted-foreground">
        {file ? file.name : 'Zrób zdjęcie albo wybierz plik'}
      </span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        capture="environment"
        className="sr-only"
        onChange={e => onChange(e.target.files?.[0] ?? null)}
      />
    </label>
  )
}

/** Tankowanie z aplikacji: zdjęcie licznika + paragon/faktura, odczyt AI jak w WhatsAppie. */
export function RefuelDialog({
  open,
  onOpenChange,
  companyId,
  vehicles,
  vehicleId,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  companyId: string
  vehicles: RefuelVehicleOption[]
  vehicleId?: string | null
  onSaved: () => void
}) {
  const [vehicle, setVehicle] = useState<string>('auto')
  const [odometer, setOdometer] = useState<File | null>(null)
  const [receipt, setReceipt] = useState<File | null>(null)
  const [manual, setManual] = useState({ odometerKm: '', liters: '', amount: '', date: '' })
  const [fullTank, setFullTank] = useState(true)
  const [showManual, setShowManual] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setVehicle(vehicleId ?? (vehicles.length === 1 ? vehicles[0].id : 'auto'))
    setOdometer(null)
    setReceipt(null)
    setManual({ odometerKm: '', liters: '', amount: '', date: '' })
    setFullTank(true)
    setShowManual(false)
  }, [open, vehicleId, vehicles])

  const submit = async () => {
    if (!odometer && !receipt && !manual.odometerKm)
      return toast.error('Dodaj zdjęcie licznika i paragon albo wpisz przebieg')
    setBusy(true)
    try {
      const fd = new FormData()
      fd.set('companyId', companyId)
      if (vehicle !== 'auto') fd.set('vehicleId', vehicle)
      if (odometer) fd.set('odometer', odometer)
      if (receipt) fd.set('receipt', receipt)
      for (const [k, v] of Object.entries(manual)) if (v.trim()) fd.set(k, v.trim())
      fd.set('fullTank', fullTank ? '1' : '0')
      const res = await fetch('/api/vehicles/refuel', { method: 'POST', body: fd })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie zapisano tankowania')
      toast.success(d.message || 'Zapisano tankowanie', { duration: 10_000 })
      onSaved()
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={o => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Dodaj tankowanie</DialogTitle>
          <DialogDescription>
            AI odczyta przebieg z licznika oraz litry, kwotę i stację z paragonu, dopasuje auto i fakturę z KSeF i
            policzy spalanie. To samo działa przez WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Auto</Label>
            <Select value={vehicle} onValueChange={setVehicle}>
              <SelectTrigger aria-label="Auto">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Rozpoznaj automatycznie</SelectItem>
                {vehicles.map(v => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.registration}
                    {v.make || v.model ? ` · ${[v.make, v.model].filter(Boolean).join(' ')}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FileField label="Licznik (przebieg)" icon={Gauge} file={odometer} onChange={setOdometer} />
            <FileField label="Paragon / faktura" icon={Receipt} file={receipt} onChange={setReceipt} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={fullTank} onCheckedChange={v => setFullTank(v === true)} /> Tankowanie do pełna
            (potrzebne do liczenia spalania)
          </label>
          {showManual ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Przebieg (km)</Label>
                <Input
                  aria-label="Przebieg (km)"
                  inputMode="numeric"
                  value={manual.odometerKm}
                  onChange={e => setManual(m => ({ ...m, odometerKm: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Litry</Label>
                <Input
                  aria-label="Litry"
                  inputMode="decimal"
                  value={manual.liters}
                  onChange={e => setManual(m => ({ ...m, liters: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Kwota brutto (грн)</Label>
                <Input
                  aria-label="Kwota brutto (грн)"
                  inputMode="decimal"
                  value={manual.amount}
                  onChange={e => setManual(m => ({ ...m, amount: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Data</Label>
                <Input
                  aria-label="Data"
                  type="date"
                  value={manual.date}
                  onChange={e => setManual(m => ({ ...m, date: e.target.value }))}
                />
              </div>
              <p className="col-span-2 text-xs text-muted-foreground">
                Wpisane pola mają pierwszeństwo przed odczytem AI.
              </p>
            </div>
          ) : (
            <Button variant="link" className="h-auto p-0 text-sm" onClick={() => setShowManual(true)}>
              Wpisz dane ręcznie (bez zdjęć albo z poprawkami)
            </Button>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Anuluj
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Camera className="mr-2 h-4 w-4" />}
            {busy ? 'Odczytuję…' : 'Zapisz tankowanie'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
