'use client'

import { Fragment, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from './api'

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
}

const TYPE_BADGE: Record<string, string> = { KOR: 'korekta', ZAL: 'zaliczkowa', ROZ: 'końcowa', UPR: 'uproszczona' }
const fmtDate = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('pl-PL') : '—')
const fmtMoney = (n: number | null, cur = 'PLN') =>
  n === null || n === undefined
    ? '—'
    : Number(n).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (cur === 'PLN' ? ' zł' : ` ${cur}`)

/** Faktury przeniesione z poprzedniego programu: tylko do wglądu. */
export function ArchivedInvoiceList({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<ArchivedInvoice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [year, setYear] = useState('all')
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const t = setTimeout(async () => {
      setLoading(true)
      try {
        const p = new URLSearchParams({ company_id: companyId })
        if (q.trim()) p.set('q', q.trim())
        if (year !== 'all') p.set('year', year)
        const r = await api<{ invoices: ArchivedInvoice[] }>(`/api/invoicing/archive?${p}`)
        if (!cancelled) {
          setRows(r.invoices)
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
  }, [companyId, q, year])

  const years = useMemo(() => {
    const now = new Date().getFullYear()
    return Array.from({ length: 8 }, (_, i) => String(now - i))
  }, [])
  const totals = useMemo(
    () =>
      rows
        .filter(r => r.currency === 'PLN')
        .reduce((s, r) => ({ net: s.net + Number(r.net_amount), gross: s.gross + Number(r.gross_amount) }), { net: 0, gross: 0 }),
    [rows],
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
        <div>
          <h2 className="text-2xl font-bold">Archiwum faktur</h2>
          <p className="text-muted-foreground">
            Faktury przeniesione z poprzedniego programu. Tylko do wglądu: nie są wysyłane do KSeF i nie zmieniają numeracji.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input placeholder="Szukaj: numer, nabywca, NIP" value={q} onChange={e => setQ(e.target.value)} className="w-72" />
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
        {rows.length > 0 && (
          <span className="text-sm text-muted-foreground">
            {rows.length} faktur · netto {fmtMoney(totals.net)} · brutto {fmtMoney(totals.gross)}
          </span>
        )}
      </div>

      {error && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      {loading ? (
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
              <Link href="/invoices/settings?tab=import" className="underline">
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
                      {r.counterparty_nip && <span className="ml-1 text-xs text-muted-foreground">{r.counterparty_nip}</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtMoney(r.net_amount, r.currency)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtMoney(r.vat_amount, r.currency)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtMoney(r.gross_amount, r.currency)}</TableCell>
                  </TableRow>
                  {open === r.id && (
                    <TableRow className="bg-muted/30 hover:bg-muted/30">
                      <TableCell />
                      <TableCell colSpan={6} className="space-y-2 py-3 text-sm">
                        <p className="text-muted-foreground">
                          {[
                            r.sale_date && `Data sprzedaży: ${fmtDate(r.sale_date)}`,
                            r.counterparty_address && `Adres nabywcy: ${r.counterparty_address}`,
                            r.corrected_number && `Korygowana faktura: ${r.corrected_number}`,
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
                                  <td className="py-1 text-right tabular-nums">{fmtMoney(it.unit_price, r.currency)}</td>
                                  <td className="py-1 text-right tabular-nums">{fmtMoney(it.net, r.currency)}</td>
                                  <td className="py-1 text-right">{it.vat_rate ?? '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <p className="text-xs text-muted-foreground">Plik nie zawierał pozycji tej faktury.</p>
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
