'use client'

import Link from 'next/link'
import { Globe } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { COUNTRIES, COUNTRY_GROUP_LABELS, WORK_BASES, type CountryGroup } from '@/lib/hr/legalization/data'
import { needsLegalization, staysFor } from '@/lib/hr/legalization/assess'
import type { Worker } from '@/lib/hr/attendance/types'

type Field = 'citizenship' | 'stay_basis' | 'stay_valid_until' | 'work_basis' | 'work_valid_until'
const NONE = '__none'

/** Sekcja „Obywatelstwo i legalizacja” w kartotece osoby (Listy obecności → Kartoteka). */
export function LegalizationFields({
  value,
  onChange,
}: {
  value: Partial<Worker>
  onChange: (k: Field, v: string | null) => void
}) {
  const citizenship = value.citizenship ?? ''
  const foreign = needsLegalization({ citizenship })
  const groups = Object.keys(COUNTRY_GROUP_LABELS) as CountryGroup[]
  const workBases = Object.values(WORK_BASES).filter(b => b.key !== 'free_movement')

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center gap-2 font-medium">
        <Globe className="h-4 w-4" /> Obywatelstwo i legalizacja
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label>Obywatelstwo</Label>
          <Select value={citizenship || NONE} onValueChange={v => onChange('citizenship', v === NONE ? null : v)}>
            <SelectTrigger aria-label="Obywatelstwo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Nie wpisano</SelectItem>
              <SelectItem value="PL">Polska</SelectItem>
              {groups.map(g => (
                <SelectGroup key={g}>
                  <SelectLabel>{COUNTRY_GROUP_LABELS[g]}</SelectLabel>
                  {COUNTRIES.filter(c => c.group === g).map(c => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </div>
        {foreign && (
          <>
            <div className="space-y-1">
              <Label>Podstawa pobytu</Label>
              <Select
                value={value.stay_basis || NONE}
                onValueChange={v => onChange('stay_basis', v === NONE ? null : v)}
              >
                <SelectTrigger aria-label="Podstawa pobytu">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nie wpisano</SelectItem>
                  {staysFor(citizenship).map(s => (
                    <SelectItem key={s.key} value={s.key}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Pobyt legalny do</Label>
              <Input
                aria-label="Pobyt legalny do"
                type="date"
                value={value.stay_valid_until ?? ''}
                onChange={e => onChange('stay_valid_until', e.target.value || null)}
              />
            </div>
            <div className="space-y-1">
              <Label>Podstawa pracy</Label>
              <Select
                value={value.work_basis || NONE}
                onValueChange={v => onChange('work_basis', v === NONE ? null : v)}
              >
                <SelectTrigger aria-label="Podstawa pracy">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nie wpisano</SelectItem>
                  {workBases.map(b => (
                    <SelectItem key={b.key} value={b.key}>
                      {b.short}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Prawo do pracy do</Label>
              <Input
                aria-label="Prawo do pracy do"
                type="date"
                value={value.work_valid_until ?? ''}
                onChange={e => onChange('work_valid_until', e.target.value || null)}
              />
            </div>
          </>
        )}
      </div>
      {foreign && (
        <p className="text-xs text-muted-foreground">
          Przy ruchu bezwizowym wpisz ostatni dzień z kalkulatora 90/180. Przypomnienie w aplikacji i e-mailem przyjdzie
          30 i 7 dni przed końcem pobytu lub prawa do pracy. Skan paszportu, karty pobytu i zezwolenia dodasz niżej w
          dokumentach jako „Dokument tożsamości / pobytu”.{' '}
          <Link href="/hr/legalizacja" target="_blank" className="underline hover:text-primary">
            Otwórz przewodnik legalizacji
          </Link>
          .
        </p>
      )}
    </div>
  )
}
