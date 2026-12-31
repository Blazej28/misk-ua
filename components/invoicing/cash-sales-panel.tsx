'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Calculator, FileImage, Loader2, Pencil, Plus, ScanLine, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  CASH_RATES,
  CASH_RATE_LABEL,
  CASH_REPORT_TYPE_LABEL,
  completeLine,
  sumCashReports,
  type CashRate,
  type CashReport,
  type CashReportType,
} from '@/lib/cash-register/core'
import { api } from './api'
import { monthRange, type MonthValue } from './month-picker'
import { appendUploadFile } from '@/lib/storage/staged-upload'
import { todayInCountry } from '@/lib/today'

const money = (v: number) =>
  new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v)) + ' грн'
const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(APP_LOCALE)
const period = (r: Pick<CashReport, 'date_from' | 'date_to'>) =>
  r.date_from === r.date_to ? fmtDate(r.date_from) : `${fmtDate(r.date_from)} – ${fmtDate(r.date_to)}`
const numIn = (s: string) => {
  const t = s.replace(/\s/g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}
const show = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','))

export interface CashTotals {
  count: number
  receipts: number
  net: number
  vat: number
  gross: number
}

interface FormState {
  id: string | null
  report_type: CashReportType
  date_from: string
  date_to: string
  report_number: string
  register_number: string
  receipts_count: string
  notes: string
  lines: Record<CashRate, string>
}

const emptyLines = (): Record<CashRate, string> => ({ '20': '', '14': '', '7': '', '0': '', zw: '' })

function emptyForm(month: MonthValue): FormState {
  const range = monthRange(month) ?? monthRange(todayInCountry().slice(0, 7))!
  return {
    id: null,
    report_type: 'monthly',
    date_from: range.from,
    date_to: range.to,
    report_number: '',
    register_number: '',
    receipts_count: '',
    notes: '',
    lines: emptyLines(),
  }
}

function formFrom(r: CashReport): FormState {
  const lines = emptyLines()
  for (const l of r.vat_breakdown) lines[l.rate] = show(l.gross)
  return {
    id: r.id,
    report_type: r.report_type,
    date_from: r.date_from,
    date_to: r.date_to,
    report_number: r.report_number ?? '',
    register_number: r.register_number ?? '',
    receipts_count: r.receipts_count == null ? '' : String(r.receipts_count),
    notes: r.notes ?? '',
    lines,
  }
}

/**
 * Sprzedaż z kasy fiskalnej na liście sprzedaży: raporty z wybranego miesiąca, wgrywanie skanu (odczyt AI),
 * dopisanie ręczne i poprawki. Sumy przekazuje wyżej (kafelki statystyk listy).
 */
export function CashSalesPanel({
  companyId,
  month,
  onTotals,
}: {
  companyId: string
  month: MonthValue
  onTotals?: (t: CashTotals) => void
}) {
  const [reports, setReports] = useState<CashReport[]>([])
  const [loading, setLoading] = useState(true)
  const [ready, setReady] = useState(true)
  const [canEdit, setCanEdit] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [form, setForm] = useState<FormState | null>(null)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const p = new URLSearchParams({ company_id: companyId })
      if (month !== 'all') {
        p.set('from', month)
        p.set('to', month)
      }
      const r = await api<{ reports: CashReport[]; ready: boolean; canEdit: boolean }>(
        `/api/invoicing/cash-reports?${p}`,
      )
      setReports(r.reports)
      setReady(r.ready)
      setCanEdit(r.canEdit)
    } catch {
      setReports([])
    } finally {
      setLoading(false)
    }
  }, [companyId, month])

  useEffect(() => {
    load()
  }, [load])

  const sum = sumCashReports(reports)
  useEffect(() => {
    onTotals?.({ count: sum.count, receipts: sum.receipts, net: sum.net, vat: sum.vat, gross: sum.gross })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sum.count, sum.receipts, sum.net, sum.vat, sum.gross])

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData()
        await appendUploadFile(fd, companyId, file)
        fd.append('companyId', companyId)
        fd.append('documentType', 'cash_report')
        const res = await fetch('/api/documents/upload', { method: 'POST', body: fd })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.success) {
          toast.error(`${file.name}: ${data.error || 'nie udało się przesłać'}`)
          continue
        }
        if (data.duplicate) {
          toast.info(data.message)
          continue
        }
        const c = data.cash as {
          saved: number
          duplicates: number
          gross: number
          months: string[]
          error: string | null
        } | null
        if (c?.saved)
          toast.success(
            `${file.name}: odczytano sprzedaż ${money(c.gross)} brutto (${c.months.map(m => `${m.slice(5)}/${m.slice(0, 4)}`).join(', ')}). Sprawdź kwoty.`,
          )
        if (c?.duplicates) toast.info(`${file.name}: raport już był zapisany, nie dodano drugi raz.`)
        if (c?.error) toast.warning(`${file.name}: ${c.error}`, { duration: 10000 })
      }
      await load()
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const formTotals = (() => {
    if (!form) return null
    const lines = CASH_RATES.map(rate => {
      const g = numIn(form.lines[rate])
      return g == null || Number.isNaN(g) ? null : completeLine({ rate, gross: g })
    }).filter(Boolean) as NonNullable<ReturnType<typeof completeLine>>[]
    return sumCashReports([{ net_total: 0, vat_total: 0, gross_total: 0, receipts_count: 0, vat_breakdown: lines }])
      .breakdown
  })()

  const save = async () => {
    if (!form) return
    const bad = CASH_RATES.find(r => Number.isNaN(numIn(form.lines[r]) as number))
    if (bad) return toast.error(`Nieprawidłowa kwota w stawce ${CASH_RATE_LABEL[bad]}`)
    // Kwoty brutto ze stawek; przy poprawce zachowujemy odczytane netto i VAT, jeśli brutto się nie zmieniło
    const prev = form.id ? reports.find(r => r.id === form.id) : null
    const vat_breakdown = CASH_RATES.filter(r => numIn(form.lines[r]) != null).map(rate => {
      const gross = numIn(form.lines[rate]) as number
      const old = prev?.vat_breakdown.find(l => l.rate === rate)
      return old && Math.abs(old.gross - gross) < 0.005 ? old : { rate, gross }
    })
    const body = {
      company_id: companyId,
      report_type: form.report_type,
      date_from: form.date_from,
      date_to: form.report_type === 'daily' ? form.date_from : form.date_to,
      report_number: form.report_number,
      register_number: form.register_number,
      receipts_count: form.receipts_count,
      notes: form.notes,
      vat_breakdown,
    }
    setSaving(true)
    try {
      if (form.id) await api(`/api/invoicing/cash-reports/${form.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      else await api('/api/invoicing/cash-reports', { method: 'POST', body: JSON.stringify(body) })
      toast.success(form.id ? 'Zapisano poprawki' : 'Dodano sprzedaż z kasy')
      setForm(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (r: CashReport) => {
    if (!window.confirm(`Usunąć sprzedaż z kasy ${period(r)} (${money(r.gross_total)})? Skan zostanie w dokumentach.`))
      return
    try {
      await api(`/api/invoicing/cash-reports/${r.id}`, { method: 'DELETE' })
      setReports(list => list.filter(x => x.id !== r.id))
      toast.success('Usunięto')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!ready) return null
  const hidden = !loading && !reports.length && !canEdit
  if (hidden) return null

  return (
    <section id="sprzedaz-z-kasy" className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-[14rem] flex-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Calculator className="h-5 w-5 text-muted-foreground" /> Sprzedaż z kasy fiskalnej
          </h2>
          <p className="text-sm text-muted-foreground">
            {reports.length
              ? `${money(sum.gross)} brutto · ${money(sum.net)} netto · VAT ${money(sum.vat)}${sum.receipts ? ` · ${sum.receipts} paragonów` : ''}`
              : 'Raz w miesiącu wgraj zdjęcie raportu miesięcznego z kasy albo raportów dobowych. Liczy się w VAT, JPK i księdze.'}
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileRef}
              type="file"
              hidden
              multiple
              accept="image/*,.pdf"
              onChange={e => upload(e.target.files)}
            />
            <Button size="sm" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ScanLine className="mr-2 h-4 w-4" />}
              {uploading ? 'Odczytuję raport…' : 'Wgraj raport z kasy'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setForm(emptyForm(month))}>
              <Plus className="mr-2 h-4 w-4" /> Wpisz ręcznie
            </Button>
          </div>
        )}
      </div>

      {loading && !reports.length ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </div>
      ) : reports.length > 0 ? (
        <>
          {sum.breakdown.length > 1 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {sum.breakdown.map(l => (
                <span key={l.rate} className="rounded-md bg-muted px-2 py-1 tabular-nums">
                  {CASH_RATE_LABEL[l.rate]}: {money(l.gross)} brutto, VAT {money(l.vat)}
                </span>
              ))}
            </div>
          )}
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Raport</TableHead>
                  <TableHead>Okres</TableHead>
                  <TableHead className="text-right">Paragony</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead className="text-right">VAT</TableHead>
                  <TableHead className="text-right">Brutto</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {reports.map(r => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="font-medium capitalize">{CASH_REPORT_TYPE_LABEL[r.report_type]}</div>
                      <div className="text-xs text-muted-foreground">
                        {[
                          r.report_number,
                          r.register_number ? `kasa ${r.register_number}` : null,
                          r.source === 'ai' ? 'odczyt AI' : r.source === 'demo' ? 'demo' : 'wpisane ręcznie',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      {r.status === 'to_verify' && (
                        <div className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                          <span>Do sprawdzenia{r.verification_note ? `: ${r.verification_note}` : ''}</span>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{period(r)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.receipts_count ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{money(r.net_total)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{money(r.vat_total)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                      {money(r.gross_total)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {r.document?.file_url && (
                        <Button variant="ghost" size="icon" className="h-8 w-8" asChild title="Skan raportu">
                          <a href={r.document.file_url} target="_blank" rel="noreferrer">
                            <FileImage className="h-4 w-4" />
                          </a>
                        </Button>
                      )}
                      {canEdit && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title="Popraw kwoty"
                            onClick={() => setForm(formFrom(r))}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title="Usuń"
                            onClick={() => remove(r)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                      {r.status === 'to_verify' && !canEdit && <Badge variant="outline">do sprawdzenia</Badge>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}

      <Dialog open={!!form} onOpenChange={o => !o && !saving && setForm(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Popraw sprzedaż z kasy' : 'Sprzedaż z kasy fiskalnej'}</DialogTitle>
            <DialogDescription>
              Wpisz sprzedaż brutto z raportu w każdej stawce. Netto i VAT policzymy tak jak kasa.
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs text-muted-foreground" htmlFor="cashType">
                    Rodzaj
                  </label>
                  <select
                    id="cashType"
                    className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                    value={form.report_type}
                    onChange={e => setForm({ ...form, report_type: e.target.value as CashReportType })}
                  >
                    {(Object.keys(CASH_REPORT_TYPE_LABEL) as CashReportType[]).map(k => (
                      <option key={k} value={k}>
                        {CASH_REPORT_TYPE_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">
                    {form.report_type === 'daily' ? 'Dzień sprzedaży' : 'Sprzedaż od'}
                  </label>
                  <Input
                    type="date"
                    value={form.date_from}
                    onChange={e => setForm({ ...form, date_from: e.target.value })}
                  />
                </div>
                {form.report_type !== 'daily' && (
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Sprzedaż do</label>
                    <Input
                      type="date"
                      value={form.date_to}
                      onChange={e => setForm({ ...form, date_to: e.target.value })}
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Liczba paragonów</label>
                  <Input
                    inputMode="numeric"
                    value={form.receipts_count}
                    onChange={e => setForm({ ...form, receipts_count: e.target.value.replace(/\D/g, '') })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Numer raportu (opcjonalnie)</label>
                  <Input
                    value={form.report_number}
                    maxLength={100}
                    onChange={e => setForm({ ...form, report_number: e.target.value })}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs text-muted-foreground">Numer kasy (opcjonalnie)</label>
                  <Input
                    value={form.register_number}
                    maxLength={100}
                    onChange={e => setForm({ ...form, register_number: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-2 rounded-md border p-3">
                <p className="text-sm font-medium">Sprzedaż brutto wg stawek</p>
                {CASH_RATES.map(rate => {
                  const line = formTotals?.find(l => l.rate === rate)
                  return (
                    <div
                      key={rate}
                      className="grid grid-cols-[5rem_1fr] items-center gap-2 sm:grid-cols-[5rem_10rem_1fr]"
                    >
                      <span className="text-sm">{CASH_RATE_LABEL[rate]}</span>
                      <Input
                        inputMode="decimal"
                        placeholder="0,00"
                        value={form.lines[rate]}
                        onChange={e => setForm({ ...form, lines: { ...form.lines, [rate]: e.target.value } })}
                      />
                      <span className="col-span-2 text-xs text-muted-foreground tabular-nums sm:col-span-1">
                        {line ? `netto ${money(line.net)}, VAT ${money(line.vat)}` : ''}
                      </span>
                    </div>
                  )
                })}
                {formTotals && formTotals.length > 0 && (
                  <p className="pt-1 text-sm font-medium tabular-nums">
                    Razem {money(formTotals.reduce((s, l) => s + l.gross, 0))} brutto
                  </p>
                )}
              </div>
              <Input
                placeholder="Uwagi (opcjonalnie)"
                value={form.notes}
                maxLength={1000}
                onChange={e => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)} disabled={saving}>
              Anuluj
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Zapisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
