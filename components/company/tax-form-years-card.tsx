'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, Loader2, Trash2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import { refreshCompanyAccess } from '@/lib/use-company-access'
import {
  ACCOUNTING_RECORDS_LABELS,
  COMPANY_TAX_FORM_LABELS,
  defaultRecordsFor,
  isLegalForm,
  LEGAL_FORM_LABELS,
  RYCZALT_RATES,
  recordsFor,
  taxFormsFor,
  type AccountingRecords,
  type CompanyTaxForm,
} from '@/lib/tax-forms'
import { changeDeadlineHint, formForYear, type TaxFormYear } from '@/lib/tax-form-years/core'
import type { Company } from '@/lib/types'

interface Data {
  ready: boolean
  rows: TaxFormYear[]
  year: number
  canEdit: boolean
  company: {
    legal_form: string | null
    tax_form: string | null
    accounting_records: string | null
    ryczalt_rate: number | null
    vat_payer: boolean | null
  } | null
}

const selectCls =
  'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

const rate = (v: number | null) => (v == null ? '' : `${String(v).replace('.', ',')}%`)

/**
 * Ustawienia programu → „Forma opodatkowania w latach”: forma obowiązuje OD roku do następnego wpisu.
 * KPiR, zaliczki PIT, roczny PIT i JPK_PKPIR liczą się wg formy z roku księgi; bieżąca forma ustawia menu.
 */
export function TaxFormYearsCard({ company }: { company: Company }) {
  const { toast } = useToast()
  const [data, setData] = useState<Data | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<{
    year: number
    tax_form: CompanyTaxForm | ''
    accounting_records: AccountingRecords | ''
    ryczalt_rate: number | null
    note: string
  }>({ year: new Date().getFullYear() + 1, tax_form: '', accounting_records: '', ryczalt_rate: null, note: '' })

  const load = useCallback(async () => {
    const res = await fetch(`/api/company-tax-form-years?company_id=${company.id}`, { cache: 'no-store' })
    const j = await res.json().catch(() => null)
    if (res.ok && j) setData(j)
  }, [company.id])
  useEffect(() => {
    load()
  }, [load])

  if (!data) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie formy opodatkowania…
        </CardContent>
      </Card>
    )
  }

  const legal = isLegalForm(data.company?.legal_form) ? data.company!.legal_form : null
  const taxOptions = taxFormsFor(legal as never)
  const recordOptions = form.tax_form ? recordsFor(legal as never, form.tax_form) : []
  const current = formForYear(data.rows, data.year)
  const years = Array.from({ length: 8 }, (_, i) => data.year + 1 - i)
  const hint = form.tax_form ? changeDeadlineHint(form.tax_form, form.year) : null

  const pickTax = (v: string) => {
    const t = v as CompanyTaxForm | ''
    setForm(f => ({
      ...f,
      tax_form: t,
      accounting_records: t ? (defaultRecordsFor(legal as never, t) ?? '') : '',
      ryczalt_rate: t === 'ryczalt' ? (f.ryczalt_rate ?? 8.5) : null,
    }))
  }

  const call = async (method: 'POST' | 'DELETE', body: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      const res = await fetch('/api/company-tax-form-years', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: company.id, ...body }),
      })
      const j = await res.json().catch(() => null)
      if (!res.ok) throw new Error(j?.error || 'Nie udało się zapisać')
      toast({ title: ok })
      await load()
      refreshCompanyAccess(company.id)
      return true
    } catch (e) {
      toast({ title: 'Nie udało się', description: (e as Error).message, variant: 'destructive' })
      return false
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!form.tax_form) return
    const done = await call(
      'POST',
      {
        year: form.year,
        tax_form: form.tax_form,
        accounting_records: form.accounting_records || null,
        ryczalt_rate: form.ryczalt_rate,
        note: form.note,
      },
      `Zapisano formę od ${form.year} r.`,
    )
    if (done) setForm(f => ({ ...f, tax_form: '', accounting_records: '', ryczalt_rate: null, note: '' }))
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="space-y-1 text-sm">
          <p>
            Forma prawna: <span className="font-semibold">{legal ? LEGAL_FORM_LABELS[legal] : 'nie ustawiono'}</span>
          </p>
          <p>
            Forma opodatkowania w {data.year} r.:{' '}
            <span className="font-semibold">
              {current
                ? `${COMPANY_TAX_FORM_LABELS[current.tax_form]}${current.ryczalt_rate != null ? ` (${rate(current.ryczalt_rate)})` : ''}`
                : data.company?.tax_form && data.company.tax_form in COMPANY_TAX_FORM_LABELS
                  ? COMPANY_TAX_FORM_LABELS[data.company.tax_form as CompanyTaxForm]
                  : 'nie ustawiono'}
            </span>
            {current?.accounting_records ? ` · ${ACCOUNTING_RECORDS_LABELS[current.accounting_records]}` : ''}
          </p>
          <p>
            VAT:{' '}
            <span className="font-semibold">
              {data.company?.vat_payer === false ? 'zwolniony z VAT' : 'czynny płatnik VAT'}
            </span>{' '}
            <span className="text-muted-foreground">
              (zmiana w „Moi klienci” → „Edytuj dane”; JPK_V7M albo V7K wybierasz w{' '}
              <Link href="/invoices/vat" className="text-primary underline underline-offset-2">
                Rejestrach VAT i JPK
              </Link>
              ; zaliczki PIT miesięczne lub kwartalne – w{' '}
              <Link href="/ksiegi" className="text-primary underline underline-offset-2">
                KPiR → Ustawienia PIT
              </Link>
              , osobno na każdy rok)
            </span>
          </p>
        </div>

        {!data.ready ? (
          <p className="text-sm text-amber-700">
            Historia formy w latach zacznie działać po uruchomieniu skryptu bazy 318 (dzieje się samo po wdrożeniu).
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-1.5 pr-3 font-medium">Od roku</th>
                  <th className="py-1.5 pr-3 font-medium">Forma opodatkowania</th>
                  <th className="py-1.5 pr-3 font-medium">Ewidencja</th>
                  <th className="py-1.5 pr-3 font-medium">Uwagi</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-2 text-muted-foreground">
                      Brak wpisów – program używa formy z danych firmy dla każdego roku.
                    </td>
                  </tr>
                )}
                {[...data.rows].reverse().map(r => (
                  <tr key={r.year} className="border-b last:border-0">
                    <td className="py-1.5 pr-3 font-medium">
                      {r.year}
                      {current?.year === r.year ? (
                        <span className="ml-1 text-xs font-normal text-emerald-700">obowiązuje</span>
                      ) : null}
                    </td>
                    <td className="py-1.5 pr-3">
                      {COMPANY_TAX_FORM_LABELS[r.tax_form]}
                      {r.ryczalt_rate != null ? ` (${rate(r.ryczalt_rate)})` : ''}
                    </td>
                    <td className="py-1.5 pr-3">
                      {r.accounting_records ? ACCOUNTING_RECORDS_LABELS[r.accounting_records] : '–'}
                    </td>
                    <td className="py-1.5 pr-3 text-xs text-muted-foreground">{r.note || ''}</td>
                    <td className="py-1.5 text-right">
                      {data.canEdit && data.rows.length > 1 && (
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={busy}
                          title={`Usuń wpis od ${r.year} r.`}
                          onClick={() => call('DELETE', { year: r.year }, `Usunięto wpis od ${r.year} r.`)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data.ready && data.canEdit && (
          <div className="space-y-3 rounded-md border bg-muted/30 p-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <CalendarClock className="h-4 w-4" /> Zmień formę od roku
            </p>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="tfy-year">Od roku</Label>
                <select
                  id="tfy-year"
                  className={selectCls}
                  value={form.year}
                  onChange={e => setForm(f => ({ ...f, year: Number(e.target.value) }))}
                >
                  {years.map(y => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="tfy-form">Forma opodatkowania</Label>
                <select
                  id="tfy-form"
                  className={selectCls}
                  value={form.tax_form}
                  onChange={e => pickTax(e.target.value)}
                >
                  <option value="">Wybierz…</option>
                  {taxOptions.map(t => (
                    <option key={t} value={t}>
                      {COMPANY_TAX_FORM_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              {form.tax_form === 'ryczalt' ? (
                <div className="space-y-1">
                  <Label htmlFor="tfy-rate">Stawka ryczałtu</Label>
                  <select
                    id="tfy-rate"
                    className={selectCls}
                    value={form.ryczalt_rate ?? ''}
                    onChange={e => setForm(f => ({ ...f, ryczalt_rate: Number(e.target.value) }))}
                  >
                    {RYCZALT_RATES.map(r => (
                      <option key={r} value={r}>
                        {rate(r)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-1">
                  <Label htmlFor="tfy-records">Ewidencja</Label>
                  <select
                    id="tfy-records"
                    className={selectCls}
                    value={form.accounting_records}
                    disabled={recordOptions.length <= 1}
                    onChange={e => setForm(f => ({ ...f, accounting_records: e.target.value as AccountingRecords }))}
                  >
                    {recordOptions.length === 0 && <option value="">–</option>}
                    {recordOptions.map(r => (
                      <option key={r} value={r}>
                        {ACCOUNTING_RECORDS_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="tfy-note">Uwagi (opcjonalnie)</Label>
              <Input
                id="tfy-note"
                value={form.note}
                maxLength={200}
                placeholder="np. oświadczenie w CEIDG z 12.02"
                onChange={e => setForm(f => ({ ...f, note: e.target.value }))}
              />
            </div>
            {hint && <p className="text-xs text-amber-700">{hint}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" disabled={busy || !form.tax_form} onClick={save}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Zapisz formę od {form.year} r.
              </Button>
              <span className="text-xs text-muted-foreground">
                Obowiązuje od tego roku do następnego wpisu. Wcześniejsze lata zostają bez zmian.
              </span>
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          KPiR, ewidencja przychodów, zaliczki PIT, roczny PIT i pliki JPK_PKPIR / JPK_EWP liczą się wg formy z roku,
          którego dotyczą. Zmiana w „Moi klienci” → „Edytuj dane” dopisuje się tu sama od bieżącego roku.
        </p>
      </CardContent>
    </Card>
  )
}
