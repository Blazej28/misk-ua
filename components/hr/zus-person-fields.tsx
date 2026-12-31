'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DISABILITY_LEVELS, FP_RELIEFS, ID_DOC_TYPES, PENSION_RIGHTS } from '@/lib/zus/person-fields'

export interface ZusPersonValues {
  zus_pension_right?: string | null
  zus_disability?: string | null
  fp_relief?: string | null
  fp_relief_until?: string | null
  other_title?: boolean | null
  id_doc_type?: string | null
  id_doc_number?: string | null
}

/** Sekcja „Dane do ZUS” w kartotece osoby (pracownik albo zleceniobiorca). */
export function ZusPersonFields({
  value,
  onChange,
  civil,
  employer,
}: {
  value: ZusPersonValues
  onChange: (k: keyof ZusPersonValues, v: string | boolean | null) => void
  /** zleceniobiorca – pokazuje „Ma inny tytuł do ubezpieczeń” */
  civil?: boolean
  /** osoba, za którą płaci się FP i FGŚP (pracownik, zleceniobiorca) */
  employer?: boolean
}) {
  const sel = (
    k: keyof ZusPersonValues,
    label: string,
    opts: readonly { value: string; label: string }[],
    empty = '0',
  ) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Select
        value={(value[k] as string | null | undefined) || empty}
        onValueChange={v => onChange(k, v === 'none' || v === '0' ? null : v)}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {empty === 'none' && <SelectItem value="none">brak</SelectItem>}
          {opts.map(o => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <p className="font-medium">Dane do ZUS</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {sel('zus_pension_right', 'Prawo do emerytury lub renty', PENSION_RIGHTS)}
        {sel('zus_disability', 'Stopień niepełnosprawności', DISABILITY_LEVELS)}
        {employer !== false && sel('fp_relief', 'Ulga w FP i FGŚP', FP_RELIEFS, 'none')}
        {employer !== false && value.fp_relief && (
          <div className="space-y-1">
            <Label className="text-xs">Ulga do (ostatni miesiąc)</Label>
            <Input
              aria-label="Ulga do (ostatni miesiąc)"
              type="date"
              value={value.fp_relief_until ?? ''}
              onChange={e => onChange('fp_relief_until', e.target.value || null)}
            />
          </div>
        )}
        {sel('id_doc_type', 'Dokument, gdy brak PESEL (cudzoziemiec)', ID_DOC_TYPES, 'none')}
        {value.id_doc_type && (
          <div className="space-y-1">
            <Label className="text-xs">Seria i numer dokumentu</Label>
            <Input
              aria-label="Seria i numer dokumentu"
              value={value.id_doc_number ?? ''}
              maxLength={11}
              onChange={e => onChange('id_doc_number', e.target.value.toUpperCase() || null)}
            />
          </div>
        )}
      </div>
      {civil && (
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={!!value.other_title} onCheckedChange={v => onChange('other_title', v)} />
          Ma inny tytuł do ubezpieczeń (etat co najmniej za minimalne wynagrodzenie, własna firma) – tylko składka
          zdrowotna, zgłoszenie ZZA
        </label>
      )}
      <p className="text-[11px] italic text-muted-foreground">
        Trafia do plików KEDU w ZUS klientów: kod tytułu w RCA i zgłoszeniach (cyfry emerytury/renty i
        niepełnosprawności), bez FP i FGŚP w miesiącach ulgi, identyfikacja numerem dokumentu, gdy osoba nie ma PESEL.
      </p>
    </div>
  )
}
