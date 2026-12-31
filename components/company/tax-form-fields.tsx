'use client'

import { useState } from 'react'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  ACCOUNTING_RECORDS_LABELS,
  COMPANY_TAX_FORM_LABELS,
  UA_LEGAL_FORMS,
  UA_TAX_FORMS,
  LEGAL_FORM_LABELS,
  RYCZALT_RATES,
  defaultRecordsFor,
  isPartnerTaxed,
  mustKeepBooks,
  booksRecordsFor,
  recordsFor,
  recordsRuleText,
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
  /** Główny kod PKD, np. 43.33 */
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
  companyId,
}: {
  value: TaxFormValue
  onChange: (next: TaxFormValue) => void
  idPrefix?: string
  /** Zapisana firma (edycja danych): przycisk „Sprawdź formę ewidencji” porównuje przychody z limitem ksiąg */
  companyId?: string | null
}) {
  const taxOptions = taxFormsFor(value.legal_form).filter(f => UA_TAX_FORMS.includes(f) || f === value.tax_form)
  const legalOptions = UA_LEGAL_FORMS.includes(value.legal_form ?? 'jdg')
    ? UA_LEGAL_FORMS
    : [...UA_LEGAL_FORMS, value.legal_form!]
  const recordOptions = mustKeepBooks(value.legal_form)
    ? (booksRecordsFor(value.legal_form) ?? (['pelna_ksiegowosc'] as AccountingRecords[]))
    : value.tax_form === 'not_set'
      ? []
      : recordsFor(value.legal_form, value.tax_form)
  const [check, setCheck] = useState<{
    required: AccountingRecords | null
    ok: boolean
    lines: string[]
    nextYear?: string
  } | null>(null)
  const [checking, setChecking] = useState(false)
  const runCheck = async () => {
    if (!companyId) return
    setChecking(true)
    try {
      const q = new URLSearchParams({
        legal_form: value.legal_form ?? '',
        tax_form: value.tax_form,
        accounting_records: value.accounting_records ?? '',
      })
      const r = await fetch(`/api/companies/${encodeURIComponent(companyId)}/records-check?${q}`)
      const d = await r.json().catch(() => null)
      setCheck(
        r.ok && d ? d : { required: null, ok: true, lines: [d?.error || 'Nie udało się sprawdzić formy ewidencji'] },
      )
    } finally {
      setChecking(false)
    }
  }
  const ruleText = recordsRuleText(value.legal_form, value.tax_form)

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
    if (
      next.tax_form !== 'skala' &&
      next.tax_form !== 'liniowy' &&
      next.tax_form !== 'cit_19' &&
      next.tax_form !== 'cit_9'
    ) {
      if (next.ip_box) next.ip_box = false
    }
    if (mustKeepBooks(next.legal_form)) {
      // Spółka z o.o. i inne osoby prawne: zawsze księgi rachunkowe (NGO może wybrać uproszczoną ewidencję)
      if (!next.accounting_records || !(booksRecordsFor(next.legal_form) ?? []).includes(next.accounting_records))
        next.accounting_records = 'pelna_ksiegowosc'
    } else if (next.tax_form === 'not_set') {
      // Bez formy opodatkowania zostawiamy ewidencję, jeśli była (np. stare 'kpir').
    } else if (
      !next.accounting_records ||
      !recordsFor(next.legal_form, next.tax_form).includes(next.accounting_records)
    ) {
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
            onValueChange={v => apply({ legal_form: v === NONE ? null : (v as LegalForm) })}
          >
            <SelectTrigger id={`${idPrefix}-legal`} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Nie wybrano</SelectItem>
              {legalOptions.map(f => (
                <SelectItem key={f} value={f}>
                  {LEGAL_FORM_LABELS[f]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2 min-w-0">
          <Label htmlFor={`${idPrefix}-pkd`}>Основний КВЕД</Label>
          <Input
            id={`${idPrefix}-pkd`}
            placeholder="напр. 43.33"
            value={value.pkd_main ?? ''}
            maxLength={9}
            onChange={e => onChange({ ...value, pkd_main: e.target.value || null })}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
        <div className="space-y-2 min-w-0">
          <Label htmlFor={`${idPrefix}-form`}>Forma opodatkowania</Label>
          <Select value={value.tax_form} onValueChange={v => apply({ tax_form: v as CompanyTaxForm })}>
            <SelectTrigger id={`${idPrefix}-form`} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="not_set">{COMPANY_TAX_FORM_LABELS.not_set}</SelectItem>
              {taxOptions.map(f => (
                <SelectItem key={f} value={f}>
                  {COMPANY_TAX_FORM_LABELS[f]}
                </SelectItem>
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
            <Label htmlFor={`${idPrefix}-rate`}>Ставка єдиного податку</Label>
            <Select
              value={value.ryczalt_rate != null ? String(value.ryczalt_rate) : NONE}
              onValueChange={v => apply({ ryczalt_rate: v === NONE ? null : Number(v) })}
            >
              <SelectTrigger id={`${idPrefix}-rate`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>1–2 група (фіксована сума)</SelectItem>
                {RYCZALT_RATES.map(r => (
                  <SelectItem key={r} value={String(r)}>
                    {String(r).replace('.', ',')}%
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <div className="space-y-2 min-w-0">
            <Label htmlFor={`${idPrefix}-records`}>Forma ewidencji</Label>
            <Select
              value={value.accounting_records ?? NONE}
              onValueChange={v => apply({ accounting_records: v === NONE ? null : (v as AccountingRecords) })}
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
                {recordOptions.map(r => (
                  <SelectItem key={r} value={r}>
                    {ACCOUNTING_RECORDS_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {(ruleText || companyId) && value.tax_form !== 'karta_podatkowa' && (
        <div className="space-y-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          {ruleText && <p>{ruleText}</p>}
          {companyId && value.legal_form && (
            <Button type="button" size="sm" variant="outline" className="h-7" disabled={checking} onClick={runCheck}>
              {checking ? 'Sprawdzam…' : 'Sprawdź formę ewidencji'}
            </Button>
          )}
          {check && (
            <div className="space-y-1 text-foreground">
              {check.lines.map(l => (
                <p key={l}>{l}</p>
              ))}
              {check.nextYear && <p className="text-amber-700 dark:text-amber-300">{check.nextYear}</p>}
              {check.required && (
                <p
                  className={check.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}
                >
                  {check.ok
                    ? 'Forma ewidencji w kartotece się zgadza.'
                    : `Powinno być: ${ACCOUNTING_RECORDS_LABELS[check.required]}.`}
                </p>
              )}
              {check.required && !check.ok && value.accounting_records !== check.required && (
                <Button
                  type="button"
                  size="sm"
                  className="h-7"
                  onClick={() => {
                    onChange({ ...value, accounting_records: check.required })
                    setCheck({ ...check, ok: true })
                  }}
                >
                  Ustaw: {ACCOUNTING_RECORDS_LABELS[check.required]}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {value.tax_form === 'ryczalt' && hint && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            PKD {value.pkd_main}: {hint.reason}, zwykle {String(hint.rate).replace('.', ',')}%. Stawkę ustala faktyczny
            rodzaj usługi.
          </span>
          {value.ryczalt_rate !== hint.rate && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7"
              onClick={() => apply({ ryczalt_rate: hint.rate })}
            >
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
            onChange={e => onChange({ ...value, ip_box: e.target.checked })}
          />
          <span>
            Ulga IP Box (5% od kwalifikowanego dochodu z praw IP)
            <span className="block text-xs text-muted-foreground">
              Wymaga osobnej ewidencji kwalifikowanych praw (np. programy komputerowe).
            </span>
          </span>
        </label>
      )}
    </div>
  )
}
