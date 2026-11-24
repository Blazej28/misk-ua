'use client'

import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  ACCOUNTING_RECORDS_LABELS,
  COMPANY_TAX_FORM_LABELS,
  LEGAL_FORMS,
  LEGAL_FORM_LABELS,
  RYCZALT_RATES,
  defaultRecordsFor,
  isPartnerTaxed,
  recordsFor,
  ryczaltRateHint,
  taxFormsFor,
  type AccountingRecords,
  type CompanyTaxForm,
  type LegalForm,
} from '@/lib/tax-forms'

export interface TaxFormValue {
  legal_form: LegalForm | null
  tax_form: CompanyTaxForm
  ryczalt_rate: number | null
  accounting_records: AccountingRecords | null
  /** Główny kod PKD, np. 43.33.Z (podpowiedź stawki ryczałtu i analiza AI) */
  pkd_main?: string | null
  /** Ulga IP Box (5% od kwalifikowanego dochodu z praw własności intelektualnej) */
  ip_box?: boolean
}

const NONE = '__none__'

/**
 * Pola: forma prawna, forma opodatkowania (filtrowana wg formy prawnej), stawka ryczałtu, forma ewidencji.
 * Zmiana formy prawnej lub opodatkowania poprawia pozostałe pola, żeby nie zostały sprzeczne wartości.
 */
export function TaxFormFields({
  value,
  onChange,
  idPrefix = 'tax',
}: {
  value: TaxFormValue
  onChange: (next: TaxFormValue) => void
  idPrefix?: string
}) {
  const taxOptions = taxFormsFor(value.legal_form)
  const recordOptions = value.tax_form === 'not_set' ? [] : recordsFor(value.legal_form, value.tax_form)

  const apply = (patch: Partial<TaxFormValue>) => {
    const next = { ...value, ...patch }
    if (next.tax_form !== 'not_set' && !taxFormsFor(next.legal_form).includes(next.tax_form)) {
      next.tax_form = 'not_set'
    }
    if (next.tax_form !== 'ryczalt') next.ryczalt_rate = null
    if (next.tax_form === 'ryczalt' && next.ryczalt_rate == null) {
      const hint = ryczaltRateHint(next.pkd_main)
      if (hint) next.ryczalt_rate = hint.rate
    }
    if (next.tax_form !== 'skala' && next.tax_form !== 'liniowy' && next.tax_form !== 'cit_19' && next.tax_form !== 'cit_9') {
      if (next.ip_box) next.ip_box = false
    }
    if (next.tax_form === 'not_set') {
      // Bez formy opodatkowania zostawiamy ewidencję, jeśli była (np. stare 'kpir').
    } else if (!next.accounting_records || !recordsFor(next.legal_form, next.tax_form).includes(next.accounting_records)) {
      next.accounting_records = defaultRecordsFor(next.legal_form, next.tax_form)
    }
    onChange(next)
  }

  const hint = ryczaltRateHint(value.pkd_main)
  const ipBoxAllowed = ['skala', 'liniowy', 'cit_19', 'cit_9'].includes(value.tax_form)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_9rem] gap-4">
      <div className="space-y-2 min-w-0">
        <Label htmlFor={`${idPrefix}-legal`}>Forma prawna</Label>
        <Select
          value={value.legal_form ?? NONE}
          onValueChange={(v) => apply({ legal_form: v === NONE ? null : (v as LegalForm) })}
        >
          <SelectTrigger id={`${idPrefix}-legal`} className="w-full min-w-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Nie wybrano</SelectItem>
            {LEGAL_FORMS.map((f) => (
              <SelectItem key={f} value={f}>{LEGAL_FORM_LABELS[f]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2 min-w-0">
        <Label htmlFor={`${idPrefix}-pkd`}>Główne PKD</Label>
        <Input
          id={`${idPrefix}-pkd`}
          placeholder="np. 43.33.Z"
          value={value.pkd_main ?? ''}
          maxLength={9}
          onChange={(e) => onChange({ ...value, pkd_main: e.target.value || null })}
        />
      </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
        <div className="space-y-2 min-w-0">
          <Label htmlFor={`${idPrefix}-form`}>Forma opodatkowania</Label>
          <Select
            value={value.tax_form}
            onValueChange={(v) => apply({ tax_form: v as CompanyTaxForm })}
          >
            <SelectTrigger id={`${idPrefix}-form`} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="not_set">{COMPANY_TAX_FORM_LABELS.not_set}</SelectItem>
              {taxOptions.map((f) => (
                <SelectItem key={f} value={f}>{COMPANY_TAX_FORM_LABELS[f]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {isPartnerTaxed(value.legal_form, value.tax_form) && (
            <p className="text-xs text-muted-foreground">
              Spółka nie płaci podatku dochodowego: forma dotyczy wspólników.
            </p>
          )}
        </div>

        {value.tax_form === 'ryczalt' ? (
          <div className="space-y-2 min-w-0">
            <Label htmlFor={`${idPrefix}-rate`}>Stawka ryczałtu</Label>
            <Select
              value={value.ryczalt_rate != null ? String(value.ryczalt_rate) : NONE}
              onValueChange={(v) => apply({ ryczalt_rate: v === NONE ? null : Number(v) })}
            >
              <SelectTrigger id={`${idPrefix}-rate`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Nie wybrano</SelectItem>
                {RYCZALT_RATES.map((r) => (
                  <SelectItem key={r} value={String(r)}>{String(r).replace('.', ',')}%</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <div className="space-y-2 min-w-0">
            <Label htmlFor={`${idPrefix}-records`}>Forma ewidencji</Label>
            <Select
              value={value.accounting_records ?? NONE}
              onValueChange={(v) => apply({ accounting_records: v === NONE ? null : (v as AccountingRecords) })}
              disabled={recordOptions.length <= 1}
            >
              <SelectTrigger id={`${idPrefix}-records`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(value.accounting_records == null || recordOptions.length === 0) && (
                  <SelectItem value={NONE}>Nie wybrano</SelectItem>
                )}
                {value.accounting_records && !recordOptions.includes(value.accounting_records) && (
                  <SelectItem value={value.accounting_records}>
                    {ACCOUNTING_RECORDS_LABELS[value.accounting_records]}
                  </SelectItem>
                )}
                {recordOptions.map((r) => (
                  <SelectItem key={r} value={r}>{ACCOUNTING_RECORDS_LABELS[r]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {value.tax_form === 'ryczalt' && hint && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            PKD {value.pkd_main}: {hint.reason}, zwykle {String(hint.rate).replace('.', ',')}%. Stawkę ustala faktyczny rodzaj usługi.
          </span>
          {value.ryczalt_rate !== hint.rate && (
            <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => apply({ ryczalt_rate: hint.rate })}>
              Ustaw {String(hint.rate).replace('.', ',')}%
            </Button>
          )}
        </div>
      )}

      {ipBoxAllowed && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1 rounded"
            checked={!!value.ip_box}
            onChange={(e) => onChange({ ...value, ip_box: e.target.checked })}
          />
          <span>
            Ulga IP Box (5% od kwalifikowanego dochodu z praw IP)
            <span className="block text-xs text-muted-foreground">Wymaga osobnej ewidencji kwalifikowanych praw (np. programy komputerowe).</span>
          </span>
        </label>
      )}
    </div>
  )
}
