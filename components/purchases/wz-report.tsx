'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { WZ_BASE_CURRENCY, WZ_CURRENCY, WZ_LOCALE, WZ_T as T } from '@/lib/purchases/wz-texts'
import { noFormula } from '@/lib/security/csv-safe'

interface WzLineRow {
  note_id: string
  number: string
  issue_date: string | null
  supplier_name: string | null
  has_invoice: boolean
  line_no: number | null
  name: string
  quantity: number | null
  unit: string | null
}
interface InvLineRow {
  invoice_id: string
  invoice_number: string
  issue_date: string
  seller_name: string | null
  currency: string | null
  line_no: number | null
  name: string
  net: number
  gross: number
  from_wz: boolean
}

const money = (n: number) =>
  Number(n ?? 0).toLocaleString(WZ_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const csvCell = (v: unknown) => {
  const s = v == null ? '' : noFormula(String(v))
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Raport na koniec miesiąca: pozycje WZ i faktur zakupowych bez projektu. */
export function WzReport({
  companyId,
  month,
  onOpenNote,
}: {
  companyId: string
  month: string
  onOpenNote: (id: string) => void
}) {
  const [data, setData] = useState<{ wzLines: WzLineRow[]; invoiceLines: InvLineRow[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [onlyWz, setOnlyWz] = useState(false)

  useEffect(() => {
    let off = false
    setData(null)
    setError(null)
    api<{ wzLines: WzLineRow[]; invoiceLines: InvLineRow[] }>(
      `/api/purchases/wz/report?companyId=${encodeURIComponent(companyId)}&month=${month}`,
    )
      .then(d => !off && setData(d))
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
  }, [companyId, month])

  const inv = useMemo(() => (data?.invoiceLines ?? []).filter(l => !onlyWz || l.from_wz), [data, onlyWz])

  const downloadCsv = () => {
    if (!data) return
    const rows: unknown[][] = [
      [T.reportWz],
      [T.colNumber, T.colDate, T.colSupplier, T.colItem, T.colQty],
      ...data.wzLines.map(l => [
        l.number,
        l.issue_date,
        l.supplier_name,
        l.name,
        l.quantity == null ? '' : `${l.quantity} ${l.unit ?? ''}`.trim(),
      ]),
      [],
      [T.reportInvoices],
      [T.colInvoiceNo, T.colDate, T.colSeller, T.colItem, T.colNet, T.colGross, T.colFromWz],
      ...inv.map(l => [
        l.invoice_number,
        l.issue_date,
        l.seller_name,
        l.name,
        money(l.net),
        money(l.gross),
        l.from_wz ? T.yes : '',
      ]),
    ]
    const blob = new Blob(['﻿' + rows.map(r => r.map(csvCell).join(';')).join('\n')], {
      type: 'text/csv;charset=utf-8',
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `wz-nieopisane-${month}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  if (error) return <p className="py-4 text-sm text-destructive">{error}</p>
  if (!data)
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">{T.reportDesc}</p>
        <div className="flex items-center gap-3">
          <Badge variant={data.wzLines.length + inv.length ? 'destructive' : 'secondary'}>
            {T.reportSummary(data.wzLines.length, inv.length)}
          </Badge>
          <Button size="sm" variant="outline" onClick={downloadCsv}>
            <Download className="mr-1 h-4 w-4" /> {T.reportCsv}
          </Button>
        </div>
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{T.reportWz}</h3>
        {data.wzLines.length === 0 ? (
          <p className="text-sm text-muted-foreground">{T.reportNone}</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{T.colNumber}</TableHead>
                  <TableHead>{T.colDate}</TableHead>
                  <TableHead>{T.colSupplier}</TableHead>
                  <TableHead>{T.colItem}</TableHead>
                  <TableHead className="text-right">{T.colQty}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.wzLines.map((l, i) => (
                  <TableRow
                    key={`${l.note_id}-${l.line_no ?? i}`}
                    className="cursor-pointer"
                    onClick={() => onOpenNote(l.note_id)}
                  >
                    <TableCell className="font-medium text-primary">
                      {l.number || T.noNumber}
                      {l.has_invoice && <span className="ml-2 text-xs text-muted-foreground">({T.hasInvoice})</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{l.issue_date ?? ''}</TableCell>
                    <TableCell>{l.supplier_name ?? ''}</TableCell>
                    <TableCell>{l.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {l.quantity == null ? '' : `${l.quantity} ${l.unit ?? ''}`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{T.reportInvoices}</h3>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={onlyWz} onCheckedChange={v => setOnlyWz(v === true)} /> {T.reportOnlyWz}
          </label>
        </div>
        {inv.length === 0 ? (
          <p className="text-sm text-muted-foreground">{T.reportNone}</p>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{T.colInvoiceNo}</TableHead>
                  <TableHead>{T.colDate}</TableHead>
                  <TableHead>{T.colSeller}</TableHead>
                  <TableHead>{T.colItem}</TableHead>
                  <TableHead className="text-right">{T.colNet}</TableHead>
                  <TableHead className="text-right">{T.colGross}</TableHead>
                  <TableHead>{T.colFromWz}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inv.map(l => (
                  <TableRow key={`${l.invoice_id}-${l.line_no ?? 'all'}`}>
                    <TableCell className="font-medium">
                      <Link href={`/ksef/${l.invoice_id}`} className="text-primary hover:underline">
                        {l.invoice_number}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{l.issue_date}</TableCell>
                    <TableCell>{l.seller_name ?? ''}</TableCell>
                    <TableCell className={l.line_no == null ? 'text-muted-foreground' : ''}>{l.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{money(l.net)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {money(l.gross)} {l.currency && l.currency !== WZ_BASE_CURRENCY ? l.currency : WZ_CURRENCY}
                    </TableCell>
                    <TableCell>{l.from_wz ? T.yes : ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  )
}
