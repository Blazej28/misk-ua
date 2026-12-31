'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  defaultProfile,
  INDUSTRY_TRAITS,
  STAFF,
  TRAITS,
  type DutyProfile,
  type Trait,
} from '@/lib/business-duties/core'
import { INDUSTRIES, type IndustryKey } from '@/lib/onboarding/rules'

const SELECT = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

/** Branża, liczba osób i cechy firmy. Lista pod spodem zmienia się od razu, zapis dopiero po kliknięciu. */
export function ProfileForm({
  value,
  onChange,
  onSave,
  busy,
}: {
  value: DutyProfile
  onChange: (p: DutyProfile) => void
  onSave: () => void
  busy: boolean
}) {
  const [all, setAll] = useState(false)
  const typical = [...INDUSTRY_TRAITS[value.industry].on, ...INDUSTRY_TRAITS[value.industry].more]
  // Zaznaczone cechy spoza typowych też są od razu widoczne
  const shown = [...typical, ...value.traits.filter(t => !typical.includes(t))]
  const others = (Object.keys(TRAITS) as Trait[]).filter(t => !shown.includes(t))
  const toggle = (t: Trait, on: boolean) =>
    onChange({ ...value, traits: on ? [...value.traits, t] : value.traits.filter(x => x !== t) })
  const box = (t: Trait) => (
    <label key={t} className="flex items-start gap-2 text-sm">
      <Checkbox className="mt-0.5" checked={value.traits.includes(t)} onCheckedChange={v => toggle(t, v === true)} />
      <span>{TRAITS[t]}</span>
    </label>
  )
  return (
    <Card data-tour="duties-profile" className="print:hidden">
      <CardContent className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="duty-industry">Branża</Label>
            <select
              id="duty-industry"
              className={SELECT}
              value={value.industry}
              onChange={e => onChange({ ...defaultProfile(e.target.value as IndustryKey), staff: value.staff })}
            >
              {Object.entries(INDUSTRIES).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="duty-staff">Ile osób zatrudniasz na umowę o pracę</Label>
            <select
              id="duty-staff"
              className={SELECT}
              value={value.staff}
              onChange={e => onChange({ ...value, staff: Number(e.target.value) })}
            >
              {STAFF.map(s => (
                <option key={s.min} value={s.min}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">Co jest w Twojej firmie</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map(box)}
            {all && others.map(box)}
          </div>
          {!all && (
            <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setAll(true)}>
              Pokaż inne
            </Button>
          )}
        </fieldset>
        <Button onClick={onSave} disabled={busy}>
          {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Zapisz profil
        </Button>
      </CardContent>
    </Card>
  )
}
