'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { CAR_CATEGORIES, CAR_CATEGORY_LABEL, EMISSIONS, EMISSION_LABEL, LEASE_TYPES, LEASE_TYPE_LABEL, type VehicleLease } from '@/lib/vehicles/lease'
import type { FuelType } from '@/lib/vehicles/core'

const empty = {
  lessor_name: '',
  lessor_nip: '',
  contract_number: '',
  lease_type: 'operating',
  start_date: '',
  end_date: '',
  installments_count: '',
  installment_net: '',
  initial_payment_net: '',
  buyout_net: '',
  vehicle_value_net: '',
  vat_deduction: '50',
  car_category: 'passenger',
  emission: 'other',
  bought_out_at: '',
  notes: '',
}
type Form = typeof empty

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))
const fromLease = (l: VehicleLease): Form => ({
  lessor_name: l.lessor_name,
  lessor_nip: s(l.lessor_nip),
  contract_number: s(l.contract_number),
  lease_type: l.lease_type,
  start_date: s(l.start_date),
  end_date: s(l.end_date),
  installments_count: s(l.installments_count),
  installment_net: s(l.installment_net),
  initial_payment_net: s(l.initial_payment_net),
  buyout_net: s(l.buyout_net),
  vehicle_value_net: s(l.vehicle_value_net),
  vat_deduction: l.vat_deduction,
  car_category: l.car_category,
  emission: l.emission,
  bought_out_at: s(l.bought_out_at),
  notes: s(l.notes),
})

interface Suggestion {
  lessor_name: string
  lessor_nip: string | null
  contracts: string[]
  last_installment_net: number | null
  count: number
}

/** Dodawanie / edycja umowy leasingu auta. */
export function LeaseDialog({
  open,
  onOpenChange,
  vehicleId,
  fuelType,
  lease,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  vehicleId: string
  fuelType: FuelType
  lease?: VehicleLease | null
  onSaved: () => void
}) {
  const [form, setForm] = useState<Form>(empty)
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])

  useEffect(() => {
    if (!open) return
    setFile(null)
    setForm(lease ? fromLease(lease) : { ...empty, emission: fuelType === 'electric' ? 'electric' : 'other' })
    if (!lease) {
      fetch(`/api/vehicles/${vehicleId}/leases`)
        .then(r => (r.ok ? r.json() : { lessors: [] }))
        .then(d => setSuggestions(d.lessors ?? []))
        .catch(() => setSuggestions([]))
    }
  }, [open, lease, vehicleId, fuelType])

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => ({ ...f, [k]: e.target.value }))
  const pick = (k: keyof Form) => (v: string) => setForm(f => ({ ...f, [k]: v }))

  const applySuggestion = (sg: Suggestion, contract?: string) =>
    setForm(f => ({
      ...f,
      lessor_name: sg.lessor_name,
      lessor_nip: sg.lessor_nip ?? '',
      contract_number: contract ?? f.contract_number,
      installment_net: f.installment_net || (sg.last_installment_net !== null ? String(sg.last_installment_net) : ''),
    }))

  const save = async () => {
    if (!form.lessor_name.trim()) return toast.error('Wpisz leasingodawcę')
    setSaving(true)
    try {
      let documentId: string | undefined
      if (file) {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('title', `Umowa leasingu${form.contract_number ? ` ${form.contract_number}` : ''}`)
        const up = await fetch(`/api/vehicles/${vehicleId}/documents`, { method: 'POST', body: fd })
        const ud = await up.json().catch(() => ({}))
        if (!up.ok) throw new Error(ud.error || 'Nie dodano pliku umowy')
        documentId = ud.document?.id
      }
      const res = await fetch(lease ? `/api/vehicles/leases/${lease.id}` : `/api/vehicles/${vehicleId}/leases`, {
        method: lease ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, ...(documentId ? { document_id: documentId } : {}) }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie zapisano umowy')
      toast.success(lease ? 'Zapisano umowę' : 'Dodano leasing', { description: d.linked ? `Przypięto faktur leasingowych z KSeF: ${d.linked}` : undefined })
      onSaved()
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const passenger = form.car_category === 'passenger'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{lease ? 'Edytuj leasing' : 'Dodaj leasing auta'}</DialogTitle>
          <DialogDescription>Faktury leasingowe z KSeF przypną się same: po numerze umowy, numerze rejestracyjnym albo NIP leasingodawcy.</DialogDescription>
        </DialogHeader>

        {!lease && suggestions.length > 0 && (
          <div className="space-y-2 rounded-md border border-dashed p-3">
            <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5" /> Leasingodawcy z Twoich faktur. Kliknij, żeby uzupełnić
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestions.flatMap(sg =>
                (sg.contracts.length ? sg.contracts : [undefined]).map(c => (
                  <Button key={`${sg.lessor_nip ?? sg.lessor_name}-${c ?? ''}`} type="button" variant="outline" size="sm" className="h-auto py-1 text-left" onClick={() => applySuggestion(sg, c)}>
                    <span>
                      {sg.lessor_name}
                      {c ? <span className="text-muted-foreground"> · umowa {c}</span> : null}
                    </span>
                  </Button>
                )),
              )}
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Leasingodawca *</Label>
            <Input value={form.lessor_name} onChange={set('lessor_name')} placeholder="PKO Leasing S.A." />
          </div>
          <div className="space-y-1.5">
            <Label>NIP leasingodawcy</Label>
            <Input inputMode="numeric" value={form.lessor_nip} onChange={set('lessor_nip')} placeholder="10 cyfr" />
          </div>
          <div className="space-y-1.5">
            <Label>Numer umowy</Label>
            <Input value={form.contract_number} onChange={set('contract_number')} placeholder="np. 25/044911" />
          </div>
          <div className="space-y-1.5">
            <Label>Rodzaj leasingu</Label>
            <Select value={form.lease_type} onValueChange={pick('lease_type')}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEASE_TYPES.map(t => (
                  <SelectItem key={t} value={t}>
                    {LEASE_TYPE_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Początek umowy</Label>
            <Input type="date" value={form.start_date} onChange={set('start_date')} />
          </div>
          <div className="space-y-1.5">
            <Label>Koniec umowy (termin wykupu)</Label>
            <Input type="date" value={form.end_date} onChange={set('end_date')} />
            <p className="text-xs text-muted-foreground">Puste: policzę z początku i liczby rat.</p>
          </div>
          <div className="space-y-1.5">
            <Label>Liczba rat</Label>
            <Input inputMode="numeric" value={form.installments_count} onChange={set('installments_count')} placeholder="np. 48" />
          </div>
          <div className="space-y-1.5">
            <Label>Rata netto (zł)</Label>
            <Input inputMode="decimal" value={form.installment_net} onChange={set('installment_net')} placeholder="np. 1850,00" />
          </div>
          <div className="space-y-1.5">
            <Label>Opłata wstępna netto (zł)</Label>
            <Input inputMode="decimal" value={form.initial_payment_net} onChange={set('initial_payment_net')} />
          </div>
          <div className="space-y-1.5">
            <Label>Wykup netto (zł)</Label>
            <Input inputMode="decimal" value={form.buyout_net} onChange={set('buyout_net')} />
          </div>
          <div className="space-y-1.5">
            <Label>Wartość auta netto z umowy (zł)</Label>
            <Input inputMode="decimal" value={form.vehicle_value_net} onChange={set('vehicle_value_net')} />
            <p className="text-xs text-muted-foreground">Potrzebna do limitu kosztów osobówki.</p>
          </div>
          <div className="space-y-1.5">
            <Label>Rodzaj auta</Label>
            <Select value={form.car_category} onValueChange={pick('car_category')}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CAR_CATEGORIES.map(t => (
                  <SelectItem key={t} value={t}>
                    {CAR_CATEGORY_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {passenger && (
            <>
              <div className="space-y-1.5">
                <Label>Napęd / emisja CO₂</Label>
                <Select value={form.emission} onValueChange={pick('emission')}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EMISSIONS.map(t => (
                      <SelectItem key={t} value={t}>
                        {EMISSION_LABEL[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Odliczenie VAT</Label>
                <Select value={form.vat_deduction} onValueChange={pick('vat_deduction')}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="50">50% (auto też prywatnie)</SelectItem>
                    <SelectItem value="100">100% (tylko firma, VAT-26 i ewidencja przebiegu)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
          <div className="space-y-1.5">
            <Label>Plik umowy (PDF lub zdjęcie)</Label>
            <Input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] ?? null)} />
            {lease?.document_id && !file && <p className="text-xs text-muted-foreground">Umowa jest już dodana. Nowy plik ją zastąpi.</p>}
          </div>
          {lease && (
            <div className="space-y-1.5">
              <Label>Data wykupu (gdy auto wykupione)</Label>
              <Input type="date" value={form.bought_out_at} onChange={set('bought_out_at')} />
            </div>
          )}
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
