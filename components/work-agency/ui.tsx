'use client'

import { AlertTriangle, Info } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { selectCls } from '@/components/zlecenia/ui'
import { COUNTRIES, COUNTRY_GROUP_LABELS, type CountryGroup } from '@/lib/hr/legalization/data'
import { staysFor } from '@/lib/hr/legalization/assess'
import { foreignerCheck, type AgencyData } from '@/lib/work-agency/core'

/** Wykonuje zapis, odświeża dane i pokazuje komunikat; false, gdy się nie udało. */
export type Act = (fn: () => Promise<unknown>, ok: string) => Promise<boolean>
export interface Shared {
  d: AgencyData
  companyId: string
  today: string
  busy: boolean
  act: Act
}

export function Field({
  id,
  label,
  value,
  onChange,
  type,
  placeholder,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  placeholder?: string
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={`ap-${id}`}>{label}</Label>
      <Input
        id={`ap-${id}`}
        type={type}
        inputMode={type === 'number' ? 'decimal' : undefined}
        step={type === 'number' ? 'any' : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    </div>
  )
}

export function Choice({
  id,
  label,
  value,
  onChange,
  options,
  empty,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  options: readonly (readonly [string, string])[]
  empty?: string
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={`ap-${id}`}>{label}</Label>
      <select id={`ap-${id}`} className={selectCls} value={value} onChange={e => onChange(e.target.value)}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map(([k, text]) => (
          <option key={k} value={k}>
            {text}
          </option>
        ))}
      </select>
    </div>
  )
}

/** Obywatelstwo i podstawa pobytu z listy legalizacji (te same klucze co w kartotece Kadr). */
export function CitizenshipFields({
  citizenship,
  stay,
  until,
  onChange,
}: {
  citizenship: string
  stay: string
  until: string
  onChange: (p: { citizenship?: string; stay_basis?: string; stay_valid_until?: string }) => void
}) {
  const stays = staysFor(citizenship).filter(s => s.key !== 'eu')
  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="ap-citizenship">Obywatelstwo</Label>
        <select
          id="ap-citizenship"
          className={selectCls}
          value={citizenship}
          onChange={e => onChange({ citizenship: e.target.value, stay_basis: '', stay_valid_until: '' })}
        >
          <option value="">nie wpisano</option>
          <option value="PL">Polska</option>
          {(Object.keys(COUNTRY_GROUP_LABELS) as CountryGroup[]).map(g => (
            <optgroup key={g} label={COUNTRY_GROUP_LABELS[g]}>
              {COUNTRIES.filter(c => c.group === g).map(c => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      {stays.length > 0 && (
        <>
          <Choice
            id="stay"
            label="Podstawa pobytu"
            value={stay}
            empty="nie wiadomo"
            options={stays.map(s => [s.key, s.label] as const)}
            onChange={v => onChange({ stay_basis: v })}
          />
          <Field
            id="stay-until"
            label="Pobyt legalny do"
            type="date"
            value={until}
            onChange={v => onChange({ stay_valid_until: v })}
          />
        </>
      )}
    </>
  )
}

/** Ostrzeżenie przy cudzoziemcu według wpisu do KRAZ i ustawienia firmy. */
export function ForeignerNote({
  person,
  d,
  today,
}: {
  person: { citizenship: string | null; stay_basis: string | null }
  d: AgencyData
  today: string
}) {
  const c = foreignerCheck(person, d.settings, today)
  if (c.level === 'ok') return null
  const stop = c.level === 'stop'
  const Icon = stop ? AlertTriangle : Info
  return (
    <p
      data-testid="cudzoziemiec"
      className={`flex items-start gap-1.5 text-sm ${stop ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground'}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" /> {c.text}
    </p>
  )
}
