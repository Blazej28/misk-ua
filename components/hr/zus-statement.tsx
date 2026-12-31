'use client'

import type { Worker } from '@/lib/hr/attendance/types'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  BUSINESS_BASE_LABELS,
  DISABILITY_LABELS,
  PENSION_LABELS,
  STATEMENT_MODE_LABELS,
  statementEffect,
  type BusinessBase,
  type DisabilityLevel,
  type PensionKind,
  type StatementMode,
  type YesNo,
  type ZusStatement,
} from '@/lib/hr/contracts/templates'

/**
 * Oświadczenie zleceniobiorcy do celów ZUS – wstępnie wypełnione z kartoteki (student, dobrowolne chorobowe,
 * data poprzedniej umowy). Osoba z wcześniejszą umową dostaje domyślnie wariant „bez zmian”.
 */
export function initialStatement(w: Worker | undefined): ZusStatement {
  return {
    mode: w?.contract_number || w?.contract_date ? 'unchanged' : 'new',
    previous_date: w?.contract_date ?? null,
    other_employment: null,
    other_employer: '',
    other_employment_min: null,
    other_civil: null,
    other_civil_min: null,
    business: null,
    business_base: null,
    student: w ? (w.student ? 'yes' : 'no') : null,
    school: '',
    pension: null,
    disability: null,
    unemployed: null,
    parental: null,
    sickness: w ? (w.sickness_insurance ? 'yes' : 'no') : null,
  }
}

function YN({ label, value, onChange }: { label: string; value: YesNo | undefined; onChange: (v: YesNo) => void }) {
  const btn = (v: YesNo, t: string) => (
    <button
      type="button"
      aria-pressed={(value ?? null) === v}
      onClick={() => onChange(v)}
      className={`rounded-md border px-2.5 py-1 text-xs ${(value ?? null) === v ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
    >
      {t}
    </button>
  )
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
      <span className="min-w-0 text-sm">{label}</span>
      <div className="flex shrink-0 items-center gap-1" role="group" aria-label={label}>
        {btn('yes', 'Tak')}
        {btn('no', 'Nie')}
        {btn(null, 'Ręcznie')}
      </div>
    </div>
  )
}

function Choice<K extends string>({
  label,
  value,
  labels,
  onChange,
}: {
  label: string
  value: K | null | undefined
  labels: Record<K, string>
  onChange: (v: K | null) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-1">
      <span className="min-w-0 text-sm">{label}</span>
      <Select value={value ?? 'blank'} onValueChange={v => onChange(v === 'blank' ? null : (v as K))}>
        <SelectTrigger className="h-8 w-full min-w-0 text-xs sm:w-72 [&>span]:truncate" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="blank">Ręcznie (do skreślenia na wydruku)</SelectItem>
          {(Object.keys(labels) as K[]).map(k => (
            <SelectItem key={k} value={k}>
              {labels[k]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function ZusStatementFields({ value, onChange }: { value: ZusStatement; onChange: (s: ZusStatement) => void }) {
  const set =
    <K extends keyof ZusStatement>(k: K) =>
    (v: ZusStatement[K]) =>
      onChange({ ...value, [k]: v })
  const effect = statementEffect(value)
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="space-y-1.5">
        <Label className="text-base">Oświadczenie zleceniobiorcy (ZUS)</Label>
        <p className="text-xs text-muted-foreground">
          Drukuje się na osobnej stronie za umową. Zaznacz „Tak” albo „Nie”. „Ręcznie” drukuje „TAK / NIE” do skreślenia
          przez zleceniobiorcę przy podpisie.
        </p>
        <Select value={value.mode} onValueChange={v => set('mode')(v as StatementMode)}>
          <SelectTrigger
            className="w-full min-w-0 sm:w-auto [&>span]:truncate"
            aria-label="Oświadczenie zleceniobiorcy"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(STATEMENT_MODE_LABELS) as StatementMode[]).map(k => (
              <SelectItem key={k} value={k}>
                {STATEMENT_MODE_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {value.mode === 'unchanged' && (
        <div className="space-y-1.5">
          <Label>Data poprzedniego oświadczenia</Label>
          <Input
            aria-label="Data poprzedniego oświadczenia"
            type="date"
            className="w-44"
            value={value.previous_date ?? ''}
            onChange={e => set('previous_date')(e.target.value || null)}
          />
          <p className="text-xs text-muted-foreground">
            Podpowiada się data poprzedniej umowy z kartoteki. Puste = miejsce na datę do wpisania ręcznie.
          </p>
        </div>
      )}

      {value.mode === 'new' && (
        <div className="divide-y">
          <div>
            <YN
              label="1. Umowa o pracę u innego pracodawcy"
              value={value.other_employment}
              onChange={set('other_employment')}
            />
            {value.other_employment === 'yes' && (
              <div className="space-y-1 pb-1 pl-3">
                <Input
                  className="h-8 text-xs"
                  placeholder="Nazwa pracodawcy (puste = do wpisania ręcznie)"
                  value={value.other_employer ?? ''}
                  onChange={e => set('other_employer')(e.target.value)}
                />
                <YN
                  label="Wynagrodzenie z tej umowy co najmniej minimalne"
                  value={value.other_employment_min}
                  onChange={set('other_employment_min')}
                />
              </div>
            )}
          </div>
          <div>
            <YN
              label="2. Wcześniejsza umowa zlecenia u innego zleceniodawcy"
              value={value.other_civil}
              onChange={set('other_civil')}
            />
            {value.other_civil === 'yes' && (
              <div className="pb-1 pl-3">
                <YN
                  label="Podstawa składek z tej umowy co najmniej minimalna"
                  value={value.other_civil_min}
                  onChange={set('other_civil_min')}
                />
              </div>
            )}
          </div>
          <div>
            <YN label="3. Prowadzi działalność gospodarczą" value={value.business} onChange={set('business')} />
            {value.business === 'yes' && (
              <div className="pb-1 pl-3">
                <Choice
                  label="Składki społeczne opłaca"
                  value={value.business_base}
                  labels={BUSINESS_BASE_LABELS}
                  onChange={v => set('business_base')(v as BusinessBase | null)}
                />
              </div>
            )}
          </div>
          <div>
            <YN label="4. Uczeń lub student do 26 lat (z kartoteki)" value={value.student} onChange={set('student')} />
            {value.student === 'yes' && (
              <div className="pb-1 pl-3">
                <Input
                  className="h-8 text-xs"
                  placeholder="Szkoła lub uczelnia (puste = do wpisania ręcznie)"
                  value={value.school ?? ''}
                  onChange={e => set('school')(e.target.value)}
                />
              </div>
            )}
          </div>
          <Choice
            label="5. Emerytura lub renta"
            value={value.pension}
            labels={PENSION_LABELS}
            onChange={v => set('pension')(v as PensionKind | null)}
          />
          <Choice
            label="6. Stopień niepełnosprawności"
            value={value.disability}
            labels={DISABILITY_LABELS}
            onChange={v => set('disability')(v as DisabilityLevel | null)}
          />
          <YN
            label="7. Zarejestrowany w urzędzie pracy jako bezrobotny"
            value={value.unemployed}
            onChange={set('unemployed')}
          />
          <YN
            label="8. Urlop wychowawczy albo zasiłek macierzyński"
            value={value.parental}
            onChange={set('parental')}
          />
          <YN
            label="9. Chce dobrowolnego ubezpieczenia chorobowego (z kartoteki)"
            value={value.sickness}
            onChange={set('sickness')}
          />
          <p className="pt-2 text-xs text-muted-foreground">
            Po „Zatwierdź do podpisu i pobierz” odpowiedzi o studencie i chorobowym trafiają do kartoteki osoby, więc
            rachunki liczą się według oświadczenia.
          </p>
          {effect && <p className="pt-1 text-xs font-medium text-primary">{effect}</p>}
        </div>
      )}
    </div>
  )
}
