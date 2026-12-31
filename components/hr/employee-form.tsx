'use client'

import { AddressAutocomplete } from '@/components/ui/address-autocomplete'
import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Employee } from '@/lib/types'
import { PeselHint } from '@/components/hr/pesel-hint'
import { PO } from '@/lib/hr/person-overlap/texts'
import { birthDateAfterPeselChange } from '@/lib/hr/pesel'
import { ZusPersonFields } from '@/components/hr/zus-person-fields'
import { Switch } from '@/components/ui/switch'
import { EDUCATION_LEVELS } from '@/lib/hr/vacation'
import { todayInCountry } from '@/lib/today'
import { IS_UA } from '@/lib/country'

export type EmployeeFormValues = {
  first_name: string
  last_name: string
  email: string
  phone: string
  pesel: string
  position: string
  department: string
  hire_date: string
  birth_date: string
  street_address: string
  city: string
  postal_code: string
  status: Employee['status']
  contract_type: Employee['contract_type']
  notes: string
  zus_pension_right: string
  zus_disability: string
  fp_relief: string
  fp_relief_until: string
  id_doc_type: string
  id_doc_number: string
  nip: string
  bank_account: string
  pit2: boolean
  ppk: boolean
  elevated_costs: boolean
  youth_relief: boolean
  student: boolean
  voluntary_sickness: boolean
  education: string
}

export function emptyEmployeeForm(): EmployeeFormValues {
  return {
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    pesel: '',
    position: '',
    department: '',
    hire_date: todayInCountry(),
    birth_date: '',
    street_address: '',
    city: '',
    postal_code: '',
    status: 'active',
    contract_type: 'employment_contract',
    notes: '',
    zus_pension_right: '',
    zus_disability: '',
    fp_relief: '',
    fp_relief_until: '',
    id_doc_type: '',
    id_doc_number: '',
    nip: '',
    bank_account: '',
    pit2: true,
    ppk: false,
    elevated_costs: false,
    youth_relief: true,
    student: false,
    voluntary_sickness: true,
    education: '',
  }
}

export function employeeToForm(e: Partial<Employee>): EmployeeFormValues {
  const base = emptyEmployeeForm()
  return {
    first_name: e.first_name ?? '',
    last_name: e.last_name ?? '',
    email: e.email ?? '',
    phone: e.phone ?? '',
    pesel: e.pesel ?? '',
    position: e.position ?? '',
    department: e.department ?? '',
    hire_date: e.hire_date ? e.hire_date.slice(0, 10) : '',
    birth_date: e.birth_date ? e.birth_date.slice(0, 10) : '',
    street_address: e.street_address ?? '',
    city: e.city ?? '',
    postal_code: e.postal_code ?? '',
    status: e.status ?? base.status,
    contract_type: e.contract_type ?? base.contract_type,
    notes: e.notes ?? '',
    zus_pension_right: e.zus_pension_right ?? '',
    zus_disability: e.zus_disability ?? '',
    fp_relief: e.fp_relief ?? '',
    fp_relief_until: e.fp_relief_until ? e.fp_relief_until.slice(0, 10) : '',
    id_doc_type: e.id_doc_type ?? '',
    id_doc_number: e.id_doc_number ?? '',
    nip: (e as { nip?: string | null }).nip ?? '',
    bank_account: (e as { bank_account?: string | null }).bank_account ?? '',
    pit2: e.pit2 ?? true,
    ppk: e.ppk ?? false,
    elevated_costs: e.elevated_costs ?? false,
    youth_relief: e.youth_relief ?? true,
    student: e.student ?? false,
    voluntary_sickness: e.voluntary_sickness ?? true,
    education: e.education ?? '',
  }
}

export function EmployeeForm({
  initial,
  submitLabel,
  saving,
  onSubmit,
  onCancel,
  showStatus = false,
}: {
  initial: EmployeeFormValues
  submitLabel: string
  saving: boolean
  onSubmit: (values: EmployeeFormValues) => void
  onCancel: () => void
  showStatus?: boolean
}) {
  const [v, setV] = useState<EmployeeFormValues>(initial)
  const set = <K extends keyof EmployeeFormValues>(key: K, value: EmployeeFormValues[K]) =>
    setV(prev => ({ ...prev, [key]: value }))

  const text = (key: keyof EmployeeFormValues, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-2">
      <Label htmlFor={key}>{label}</Label>
      <Input id={key} value={v[key] as string} onChange={e => set(key, e.target.value as never)} {...props} />
    </div>
  )

  return (
    <form
      onSubmit={e => {
        e.preventDefault()
        onSubmit(v)
      }}
      className="space-y-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>Dane osobowe</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {text('first_name', 'Imię *', { required: true })}
          {text('last_name', 'Nazwisko *', { required: true })}
          {/* PESEL, PIT-2, PPK i ZUS są tylko w Polsce; w UA osobę identyfikuje РНОКПП (pole niżej) */}
          {!IS_UA && (
            <div className="space-y-2">
              {text('pesel', 'PESEL', {
                inputMode: 'numeric',
                maxLength: 11,
                pattern: '\\d{11}',
                title: '11 cyfr',
                onChange: e => {
                  const pesel = e.target.value.replace(/\s/g, '')
                  setV(prev => ({
                    ...prev,
                    pesel,
                    birth_date: birthDateAfterPeselChange(prev.pesel, pesel, prev.birth_date),
                  }))
                },
              })}
              <PeselHint pesel={v.pesel} birthDate={v.birth_date} />
            </div>
          )}
          {text('birth_date', IS_UA ? 'Data urodzenia' : 'Data urodzenia (uzupełnia się z PESEL)', { type: 'date' })}
          {text('email', 'E-mail', { type: 'email' })}
          {text('phone', 'Telefon', { type: 'tel' })}
          {text('nip', PO.fieldNip, { inputMode: 'numeric', maxLength: 13 })}
          <div className="space-y-2">
            {text('bank_account', PO.fieldBank, { inputMode: 'numeric', maxLength: 40 })}
            <p className="text-xs text-muted-foreground">{PO.fieldHint}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Zatrudnienie</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {text('position', 'Stanowisko')}
          {text('department', 'Dział')}
          {text('hire_date', 'Data zatrudnienia', { type: 'date' })}
          <div className="space-y-2">
            <Label>Rodzaj umowy</Label>
            <Select
              value={v.contract_type}
              onValueChange={x => set('contract_type', x as EmployeeFormValues['contract_type'])}
            >
              <SelectTrigger aria-label="Rodzaj umowy">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="employment_contract">Umowa o pracę</SelectItem>
                <SelectItem value="civil_law">Umowa zlecenie</SelectItem>
                <SelectItem value="task_order">Umowa o dzieło</SelectItem>
                <SelectItem value="b2b">Podwykonawca (B2B)</SelectItem>
                <SelectItem value="other">Inna</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {showStatus && (
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={v.status} onValueChange={x => set('status', x as EmployeeFormValues['status'])}>
                <SelectTrigger aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Aktywny</SelectItem>
                  <SelectItem value="on_leave">Na urlopie</SelectItem>
                  <SelectItem value="suspended">Zawieszony</SelectItem>
                  <SelectItem value="terminated">Rozwiązany</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Adres i uwagi</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="street_address">Ulica i numer</Label>
            <AddressAutocomplete
              id="street_address"
              value={v.street_address}
              onChange={x => set('street_address', x)}
              fill="line1"
              placeholder="np. Grójecka 127/5 Warszawa"
              onPick={s =>
                setV(prev => ({
                  ...prev,
                  street_address: s.line1 || s.city,
                  postal_code: s.postalCode || prev.postal_code,
                  city: s.city || prev.city,
                }))
              }
            />
          </div>
          {text('postal_code', 'Kod pocztowy', { placeholder: '00-000' })}
          {text('city', 'Miejscowość')}
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="notes">Uwagi</Label>
            <Textarea id="notes" value={v.notes} onChange={e => set('notes', e.target.value)} rows={3} />
          </div>
          {!IS_UA && (
            <div className="md:col-span-2">
              <ZusPersonFields
                value={v}
                onChange={(k, x) => set(k as keyof EmployeeFormValues, (typeof x === 'string' ? x : '') as never)}
              />
            </div>
          )}
          <div className="space-y-2 rounded-lg border p-3 md:col-span-2">
            <p className="font-medium">Ustawienia do list płac i urlopów</p>
            <div className="max-w-md space-y-1">
              <Label className="text-xs">Wykształcenie (wlicza się do stażu przy wymiarze urlopu)</Label>
              <Select value={v.education || 'none'} onValueChange={x => set('education', x === 'none' ? '' : x)}>
                <SelectTrigger aria-label="Wykształcenie (wlicza się do stażu przy wymiarze urlopu)">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">nie wpisano</SelectItem>
                  {EDUCATION_LEVELS.map(l => (
                    <SelectItem key={l.value} value={l.value}>
                      {l.label} ({l.years} lat)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!IS_UA &&
              (
                [
                  ['pit2', 'PIT-2 złożony (kwota zmniejszająca podatek co miesiąc)'],
                  ['ppk', 'Uczestniczy w PPK (pracownik 2%, pracodawca 1,5%)'],
                  ['elevated_costs', 'Podwyższone koszty 300 грн (dojazd z innej miejscowości)'],
                  ['youth_relief', 'Ulga dla młodych do 26 lat (gdy wiek się zgadza)'],
                  ['student', 'Student lub uczeń do 26 lat (zlecenie bez składek ZUS)'],
                  ['voluntary_sickness', 'Dobrowolne chorobowe na zleceniu (2,45%)'],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <Switch checked={v[k]} onCheckedChange={x => set(k, x)} />
                  {label}
                </label>
              ))}
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Anuluj
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? 'Zapisywanie...' : submitLabel}
        </Button>
      </div>
    </form>
  )
}
