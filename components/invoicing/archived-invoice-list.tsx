'use client'

import { APP_LOCALE } from '@/lib/country'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useModuleEnabled } from '@/lib/use-company-access'
import { api } from './api'
import { InvoicePaymentsPanel, paymentBadge } from './invoice-payments-panel'
import { round2 } from '@/lib/utils'

interface ArchivedItem {
  name: string
  unit: string | null
  quantity: number | null
  unit_price: number | null
  net: number | null
  vat_rate: string | null
}
interface ArchivedInvoice {
  id: string
  invoice_type: string
  number: string
  issue_date: string
  sale_date: string | null
  counterparty_name: string | null
  counterparty_nip: string | null
  counterparty_address: string | null
  net_amount: number
  vat_amount: number
  gross_amount: number
  currency: string
  corrected_number: string | null
  items: ArchivedItem[]
  source_format: string
  file_name: string | null
  ksef_number: string | null
  notes: string | null
  /** null: nie wiadomo (plik bez informacji o wpłatach) */
  payment_status: string | null
  paid_amount: number
  retention_amount: number
  retention_released_at: string | null
}

/** Ile zostało do zapłaty i ile z tego to zatrzymana kaucja. */
function dues(r: ArchivedInvoice) {
  const gross = Number(r.gross_amount)
  const paid = Number(r.paid_amount ?? 0)
  const retention = Math.min(Number(r.retention_amount ?? 0), gross)
  const remaining = round2(Math.max(0, gross - paid))
  const retentionHeld = r.retention_released_at ? 0 : round2(Math.min(retention, remaining))
  return { remaining, retentionHeld, withheld: retentionHeld > 0 && round2(remaining - retentionHeld) <= 0 }
}

const TYPE_BADGE: Record<string, string> = { KOR: 'korekta', ZAL: 'zaliczkowa', ROZ: 'końcowa', UPR: 'uproszczona' }
const fmtDate = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(APP_LOCALE) : '—')
const fmtMoney = (n: number | null, cur = 'UAH') =>
  n === null || n === undefined
    ? '—'
    : Number(n).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      (cur === 'UAH' ? ' грн' : ` ${cur}`)

/** Faktury przeniesione z poprzedniego programu: tylko do wglądu. */
export function ArchivedInvoiceList({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<ArchivedInvoice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const retentionOn = useModuleEnabled(companyId, 'retention')
  // Z listy sprzedaży: /invoices?tab=archive&q=<numer> otwiera tę fakturę
  const urlQ = useSearchParams().get('q') ?? ''
  const [q, setQ] = useState(urlQ)
  useEffect(() => {
    if (urlQ) setQ(urlQ)
  }, [urlQ])
  const [year, setYear] = useState('all')
  const [open, setOpen] = useState<string | null>(null)
  const [pay, setPay] = useState('all')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const p = new URLSearchParams({ company_id: companyId })
        if (q.trim()) p.set('q', q.trim())
        if (year !== 'all') p.set('year', year)
        if (pay !== 'all') p.set('payment', pay)
        const r = await api<{ invoices: ArchivedInvoice[] }>(`/api/invoicing/archive?${p}`)
        if (!cancelled) {
          setRows(r.invoices)
          if (urlQ && q === urlQ) {
            const hit = r.invoices.find(x => x.number === urlQ)
            if (hit) setOpen(hit.id)
          }
          setError(null)
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Błąd')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [companyId, q, year, pay, reload, urlQ])

  const years = useMemo(() => {
    const now = new Date().getFullYear()
    return Array.from({ length: 8 }, (_, i) => String(now - i))
  }, [])
  const totals = useMemo(
    () =>
      rows
        .filter(r => r.currency === 'UAH')
        .reduce(
          (s, r) => {
            const d = r.payment_status ? dues(r) : { remaining: 0, retentionHeld: 0 }
            return {
              net: s.net + Number(r.net_amount),
              gross: s.gross + Number(r.gross_amount),
              due: s.due + (r.gross_amount > 0 ? d.remaining - d.retentionHeld : 0),
              retention: s.retention + (r.gross_amount > 0 ? d.retentionHeld : 0),
            }
          },
          { net: 0, gross: 0, due: 0, retention: 0 },
        ),
    [rows],
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h2 className="text-2xl font-bold">Archiwum faktur</h2>
          <p className="text-muted-foreground">
            {retentionOn
              ? 'Faktury przeniesione z poprzedniego programu, z wpłatami i kaucjami. Nie są wysyłane do KSeF.'
              : 'Faktury przeniesione z poprzedniego programu, z wpłatami. Nie są wysyłane do KSeF.'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="Szukaj: numer, nabywca, NIP"
          value={q}
          onChange={e => setQ(e.target.value)}
          className="w-72"
        />
        <Select value={year} onValueChange={setYear}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Wszystkie lata</SelectItem>
            {years.map(y => (
              <SelectItem key={y} value={y}>
                {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={pay} onValueChange={setPay}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Wszystkie</SelectItem>
            <SelectItem value="unpaid">Do zapłaty</SelectItem>
            {retentionOn && <SelectItem value="retention">Kaucje do odzyskania</SelectItem>}
          </SelectContent>
        </Select>
        {rows.length > 0 && (
          <span className="text-sm text-muted-foreground">
            {rows.length} faktur · netto {fmtMoney(totals.net)} · brutto {fmtMoney(totals.gross)}
            {totals.due > 0.005 && ` · do zapłaty ${fmtMoney(totals.due)}`}
            {totals.retention > 0.005 && ` · kaucje ${fmtMoney(totals.retention)}`}
          </span>
        )}
      </div>

      {error && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      {loading && rows.length === 0 ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">
          {q || year !== 'all' ? (
            'Brak faktur dla wybranych filtrów.'
          ) : (
            <>
              Nie przeniesiono jeszcze faktur z innego programu. Zrobisz to w{' '}
              <Link href="/settings/invoices?tab=import" className="underline">
                Ustawieniach faktur
              </Link>
              .
            </>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Numer</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Nabywca</TableHead>
                <TableHead className="text-right">Netto</TableHead>
                <TableHead className="text-right">VAT</TableHead>
                <TableHead className="text-right">Brutto</TableHead>
                <TableHead>Płatność</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(r => (
                <Fragment key={r.id}>
                  <TableRow className="cursor-pointer" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    <TableCell>
                      {open === r.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-medium">
                      {r.number}
                      {TYPE_BADGE[r.invoice_type] && (
                        <Badge variant="outline" className="ml-2">
                          {TYPE_BADGE[r.invoice_type]}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{fmtDate(r.issue_date)}</TableCell>
                    <TableCell className="max-w-[280px] truncate">
                      {r.counterparty_name ?? '—'}
                      {r.counterparty_nip && (
                        <span className="ml-1 text-xs text-muted-foreground">{r.counterparty_nip}</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {fmtMoney(r.net_amount, r.currency)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {fmtMoney(r.vat_amount, r.currency)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {fmtMoney(r.gross_amount, r.currency)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <PaymentCell r={r} />
                    </TableCell>
                  </TableRow>
                  {open === r.id && (
                    <TableRow className="bg-muted/30 hover:bg-muted/30">
                      <TableCell />
                      <TableCell colSpan={7} className="space-y-2 py-3 text-sm">
                        <p className="text-muted-foreground">
                          {[
                            r.sale_date && `Data sprzedaży: ${fmtDate(r.sale_date)}`,
                            r.counterparty_address && `Adres nabywcy: ${r.counterparty_address}`,
                            r.corrected_number && `Korygowana faktura: ${r.corrected_number}`,
                            r.ksef_number && `Numer KSeF: ${r.ksef_number}`,
                            `Źródło: ${r.file_name ?? r.source_format}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {r.items?.length ? (
                          <table className="w-full text-xs">
                            <thead className="text-muted-foreground">
                              <tr>
                                <th className="py-1 text-left font-normal">Pozycja</th>
                                <th className="py-1 text-right font-normal">Ilość</th>
                                <th className="py-1 text-right font-normal">Cena netto</th>
                                <th className="py-1 text-right font-normal">Wartość netto</th>
                                <th className="py-1 text-right font-normal">VAT</th>
                              </tr>
                            </thead>
                            <tbody>
                              {r.items.map((it, i) => (
                                <tr key={i} className="border-t">
                                  <td className="py-1">{it.name}</td>
                                  <td className="py-1 text-right tabular-nums">
                                    {it.quantity ?? '—'} {it.unit ?? ''}
                                  </td>
                                  <td className="py-1 text-right tabular-nums">
                                    {fmtMoney(it.unit_price, r.currency)}
                                  </td>
                                  <td className="py-1 text-right tabular-nums">{fmtMoney(it.net, r.currency)}</td>
                                  <td className="py-1 text-right">{it.vat_rate ?? '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <p className="text-xs text-muted-foreground">Plik nie zawierał pozycji tej faktury.</p>
                        )}
                        {r.notes && <p className="text-xs text-muted-foreground">Uwagi: {r.notes}</p>}
                        {r.gross_amount > 0 && (
                          <div className="pt-2" onClick={e => e.stopPropagation()}>
                            <InvoicePaymentsPanel source="archive" id={r.id} onChanged={() => setReload(x => x + 1)} />
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function PaymentCell({ r }: { r: ArchivedInvoice }) {
  if (!r.payment_status || r.gross_amount <= 0) return <span className="text-xs text-muted-foreground">—</span>
  const d = dues(r)
  const b = paymentBadge(r.payment_status, { retentionWithheld: d.withheld })
  return (
    <div className="flex flex-col items-start gap-0.5">
      <Badge variant="outline" className={`border-0 ${b.className}`}>
        {b.label}
      </Badge>
      {r.payment_status !== 'paid' && d.remaining > 0 && (
        <span className="text-[11px] text-muted-foreground">
          {d.withheld ? 'kaucja' : 'zostało'} {fmtMoney(d.remaining, r.currency)}
        </span>
      )}
    </div>
  )
}
