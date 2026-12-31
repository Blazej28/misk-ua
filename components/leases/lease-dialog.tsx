'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { FileUp, Loader2, Sparkles } from 'lucide-react'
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
import {
  CAR_CATEGORIES,
  CAR_CATEGORY_LABEL,
  EMISSIONS,
  EMISSION_LABEL,
  LEASE_TYPES,
  LEASE_TYPE_LABEL,
  SUBJECT_KINDS,
  SUBJECT_KIND_LABEL,
  type Lease,
} from '@/lib/leases/core'
import { formatRegistration, type FuelType } from '@/lib/vehicles/core'

const NONE = '__none__'

const empty = {
  subject_kind: 'vehicle',
  subject_name: '',
  vehicle_id: '',
  fixed_asset_id: '',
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
  subject_value_net: '',
  vat_deduction: '50',
  car_category: 'passenger',
  emission: 'other',
  bought_out_at: '',
  notes: '',
}
type Form = typeof empty

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v))
const fromLease = (l: Lease): Form => ({
  subject_kind: l.subject_kind,
  subject_name: s(l.subject_name),
  vehicle_id: s(l.vehicle_id),
  fixed_asset_id: s(l.fixed_asset_id),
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
  subject_value_net: s(l.subject_value_net),
  vat_deduction: l.vat_deduction,
  car_category: l.car_category ?? 'passenger',
  emission: l.emission ?? 'other',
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

/** Dodawanie / edycja umowy leasingu (auto, maszyna, drukarka…). Z karty auta: auto wybrane z góry. */
export function LeaseDialog({
  open,
  onOpenChange,
  companyId,
  lease,
  preset,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  companyId: string
  lease?: Lease | null
  preset?: { vehicleId: string; fuelType: FuelType } | null
  onSaved: () => void
}) {
  const [form, setForm] = useState<Form>(empty)
  const [file, setFile] = useState<File | null>(null)
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [vehicles, setVehicles] = useState<
    { id: string; registration: string; make: string | null; model: string | null }[]
  >([])
  const [assets, setAssets] = useState<{ id: string; name: string; inventory_number: string | null }[]>([])

  useEffect(() => {
    if (!open) return
    setFile(null)
    setForm(
      lease
        ? fromLease(lease)
        : preset
          ? {
              ...empty,
              subject_kind: 'vehicle',
              vehicle_id: preset.vehicleId,
              emission: preset.fuelType === 'electric' ? 'electric' : 'other',
            }
          : empty,
    )
    fetch(`/api/leases/suggestions?company_id=${companyId}`)
      .then(r => (r.ok ? r.json() : {}))
      .then((d: { lessors?: Suggestion[]; vehicles?: typeof vehicles; assets?: typeof assets }) => {
        setSuggestions(d.lessors ?? [])
        setVehicles(d.vehicles ?? [])
        setAssets(d.assets ?? [])
      })
      .catch(() => setSuggestions([]))
  }, [open, lease, preset, companyId])

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))
  const pick = (k: keyof Form) => (v: string) => setForm(f => ({ ...f, [k]: v === NONE ? '' : v }))

  const applySuggestion = (sg: Suggestion, contract?: string) =>
    setForm(f => ({
      ...f,
      lessor_name: sg.lessor_name,
      lessor_nip: sg.lessor_nip ?? '',
      contract_number: contract ?? f.contract_number,
      installment_net: f.installment_net || (sg.last_installment_net !== null ? String(sg.last_installment_net) : ''),
    }))

  /** Plik umowy / harmonogramu → AI odczytuje dane i wypełnia formularz (wpisane już pola zostają). */
  const readFile = async (f: File | null) => {
    setFile(f)
    if (!f) return
    setReading(true)
    try {
      const fd = new FormData()
      fd.append('company_id', companyId)
      fd.append('file', f)
      const res = await fetch('/api/leases/read', { method: 'POST', body: fd })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie odczytano umowy')
      const r = d.reading as Record<string, unknown> & {
        vehicle?: {
          make?: string | null
          model?: string | null
          registration?: string | null
          fuel?: string | null
          passenger?: boolean | null
        } | null
      }
      const val = (v: unknown) => (v === null || v === undefined ? '' : String(v))
      setForm(cur => {
        const next = { ...cur }
        const fill = (k: keyof Form, v: unknown) => {
          if (val(v) && (!cur[k] || (!lease && k !== 'vehicle_id'))) next[k] = val(v)
        }
        for (const k of [
          'lessor_name',
          'lessor_nip',
          'contract_number',
          'lease_type',
          'start_date',
          'end_date',
          'installments_count',
          'installment_net',
          'initial_payment_net',
          'buyout_net',
          'subject_value_net',
          'notes',
        ] as const)
          fill(k, r[k])
        if (!preset && !lease) fill('subject_kind', r.subject_kind)
        if (!cur.vehicle_id && d.vehicle_id) next.vehicle_id = d.vehicle_id
        const car = r.vehicle
        fill(
          'subject_name',
          r.subject_name ?? (car ? [car.make, car.model, car.registration].filter(Boolean).join(' ') : null),
        )
        if (car && !lease) {
          next.car_category = car.passenger === false ? 'truck' : 'passenger'
          if (car.fuel === 'electric') next.emission = 'electric'
          else if (car.fuel === 'plugin') next.emission = 'low'
        }
        return next
      })
      toast.success('Odczytano umowę', { description: d.warning ?? 'Sprawdź pola przed zapisaniem.' })
    } catch (e) {
      toast.error((e as Error).message, { description: 'Plik i tak dołączę do umowy po zapisaniu.' })
    } finally {
      setReading(false)
    }
  }

  const save = async () => {
    if (!form.lessor_name.trim()) return toast.error('Wpisz leasingodawcę')
    if (form.subject_kind !== 'vehicle' && !form.subject_name.trim())
      return toast.error('Wpisz, co jest w leasingu (np. drukarka Konica C300)')
    setSaving(true)
    try {
      const vehicle = form.subject_kind === 'vehicle'
      const body = {
        ...form,
        company_id: companyId,
        vehicle_id: vehicle ? form.vehicle_id || null : null,
        fixed_asset_id: form.fixed_asset_id || null,
        car_category: vehicle ? form.car_category : null,
        emission: vehicle ? form.emission : null,
        vat_deduction: vehicle && form.car_category === 'passenger' ? form.vat_deduction : '100',
      }
      const res = await fetch(lease ? `/api/leases/${lease.id}` : '/api/leases', {
        method: lease ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Nie zapisano umowy')
      if (file) {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('kind', 'contract')
        const up = await fetch(`/api/leases/${d.lease.id}/files`, { method: 'POST', body: fd })
        if (!up.ok) toast.error('Umowa zapisana, ale plik się nie dodał. Spróbuj w „Edytuj”.')
      }
      toast.success(lease ? 'Zapisano umowę' : 'Dodano leasing', {
        description: d.linked ? `Przypięto faktur leasingowych z KSeF: ${d.linked}` : undefined,
      })
      onSaved()
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const isVehicle = form.subject_kind === 'vehicle'
  const passenger = isVehicle && form.car_category === 'passenger'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{lease ? 'Edytuj leasing' : 'Dodaj leasing'}</DialogTitle>
          <DialogDescription>
            Auto, maszyna, drukarka albo inny sprzęt. Faktury leasingowe z KSeF przypną się same: po numerze umowy,
            numerze rejestracyjnym albo NIP leasingodawcy.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 rounded-md border border-primary/30 bg-primary/5 p-3">
          <Label className="flex items-center gap-1">
            <FileUp className="h-4 w-4" />{' '}
            {lease ? 'Wczytaj umowę albo harmonogram' : 'Masz umowę? Wczytaj ją, a AI wypełni pola'}
          </Label>
          <Input
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={e => readFile(e.target.files?.[0] ?? null)}
            disabled={reading}
          />
          {reading ? (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> Czytam umowę… (do minuty)
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              PDF albo zdjęcie umowy lub harmonogramu. Plik zapisze się przy umowie. Harmonogram, aneksy i inne pliki
              dodasz też później na liście umów.
            </p>
          )}
        </div>

        {!lease && suggestions.length > 0 && (
          <div className="space-y-2 rounded-md border border-dashed p-3">
            <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5" /> Leasingodawcy z Twoich faktur. Kliknij, żeby uzupełnić
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestions.flatMap(sg =>
                (sg.contracts.length ? sg.contracts : [undefined]).map(c => (
                  <Button
                    key={`${sg.lessor_nip ?? sg.lessor_name}-${c ?? ''}`}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto py-1 text-left"
                    onClick={() => applySuggestion(sg, c)}
                  >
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
            <Label>Co jest w leasingu</Label>
            <Select value={form.subject_kind} onValueChange={pick('subject_kind')} disabled={!!preset}>
              <SelectTrigger aria-label="Co jest w leasingu">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SUBJECT_KINDS.map(t => (
                  <SelectItem key={t} value={t}>
                    {SUBJECT_KIND_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {isVehicle ? (
            <div className="space-y-1.5">
              <Label>Auto z „Pojazdy”</Label>
              <Select value={form.vehicle_id || NONE} onValueChange={pick('vehicle_id')} disabled={!!preset}>
                <SelectTrigger aria-label="Auto z „Pojazdy”">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>— bez przypięcia do auta —</SelectItem>
                  {vehicles.map(v => (
                    <SelectItem key={v.id} value={v.id}>
                      {[formatRegistration(v.registration), v.make, v.model].filter(Boolean).join(' ')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label>Przedmiot leasingu *</Label>
              <Input
                aria-label="Przedmiot leasingu"
                value={form.subject_name}
                onChange={set('subject_name')}
                placeholder="np. drukarka Konica C300, koparka JCB"
              />
            </div>
          )}
          {isVehicle && !form.vehicle_id && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Opis auta (gdy nie ma go w „Pojazdy”)</Label>
              <Input
                aria-label="Opis auta (gdy nie ma go w „Pojazdy”)"
                value={form.subject_name}
                onChange={set('subject_name')}
                placeholder="np. Toyota Proace WX 12345"
              />
            </div>
          )}
          {assets.length > 0 && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Środek trwały (opcjonalnie)</Label>
              <Select value={form.fixed_asset_id || NONE} onValueChange={pick('fixed_asset_id')}>
                <SelectTrigger aria-label="Środek trwały (opcjonalnie)">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>— brak —</SelectItem>
                  {assets.map(a => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                      {a.inventory_number ? ` (${a.inventory_number})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Leasing finansowy albo przedmiot po wykupie, gdy jest w ewidencji środków trwałych.
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Leasingodawca *</Label>
            <Input
              aria-label="Leasingodawca"
              value={form.lessor_name}
              onChange={set('lessor_name')}
              placeholder="PKO Leasing S.A."
            />
          </div>
          <div className="space-y-1.5">
            <Label>NIP leasingodawcy</Label>
            <Input
              aria-label="NIP leasingodawcy"
              inputMode="numeric"
              value={form.lessor_nip}
              onChange={set('lessor_nip')}
              placeholder="10 cyfr"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Numer umowy</Label>
            <Input
              aria-label="Numer umowy"
              value={form.contract_number}
              onChange={set('contract_number')}
              placeholder="np. 25/044911"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Rodzaj leasingu</Label>
            <Select value={form.lease_type} onValueChange={pick('lease_type')}>
              <SelectTrigger aria-label="Rodzaj leasingu">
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
            <Input aria-label="Początek umowy" type="date" value={form.start_date} onChange={set('start_date')} />
          </div>
          <div className="space-y-1.5">
            <Label>Koniec umowy (termin wykupu)</Label>
            <Input
              aria-label="Koniec umowy (termin wykupu)"
              type="date"
              value={form.end_date}
              onChange={set('end_date')}
            />
            <p className="text-xs text-muted-foreground">Puste: policzę z początku i liczby rat.</p>
          </div>
          <div className="space-y-1.5">
            <Label>Liczba rat</Label>
            <Input
              aria-label="Liczba rat"
              inputMode="numeric"
              value={form.installments_count}
              onChange={set('installments_count')}
              placeholder="np. 48"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Rata netto (грн)</Label>
            <Input
              aria-label="Rata netto (грн)"
              inputMode="decimal"
              value={form.installment_net}
              onChange={set('installment_net')}
              placeholder="np. 1850,00"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Opłata wstępna netto (грн)</Label>
            <Input
              aria-label="Opłata wstępna netto (грн)"
              inputMode="decimal"
              value={form.initial_payment_net}
              onChange={set('initial_payment_net')}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Wykup netto (грн)</Label>
            <Input
              aria-label="Wykup netto (грн)"
              inputMode="decimal"
              value={form.buyout_net}
              onChange={set('buyout_net')}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Wartość przedmiotu netto z umowy (грн)</Label>
            <Input
              aria-label="Wartość przedmiotu netto z umowy (грн)"
              inputMode="decimal"
              value={form.subject_value_net}
              onChange={set('subject_value_net')}
            />
            {isVehicle && <p className="text-xs text-muted-foreground">Potrzebna do limitu kosztów osobówki.</p>}
          </div>
          {isVehicle && (
            <div className="space-y-1.5">
              <Label>Rodzaj auta</Label>
              <Select value={form.car_category} onValueChange={pick('car_category')}>
                <SelectTrigger aria-label="Rodzaj auta">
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
          )}
          {passenger && (
            <>
              <div className="space-y-1.5">
                <Label>Napęd / emisja CO₂</Label>
                <Select value={form.emission} onValueChange={pick('emission')}>
                  <SelectTrigger aria-label="Napęd / emisja CO₂">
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
                  <SelectTrigger aria-label="Odliczenie VAT">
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
          {lease && (
            <div className="space-y-1.5">
              <Label>Data wykupu (gdy auto wykupione)</Label>
              <Input
                aria-label="Data wykupu (gdy auto wykupione)"
                type="date"
                value={form.bought_out_at}
                onChange={set('bought_out_at')}
              />
            </div>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Uwagi</Label>
            <Textarea aria-label="Uwagi" rows={2} value={form.notes} onChange={set('notes')} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Anuluj
          </Button>
          <Button onClick={save} disabled={saving || reading}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
