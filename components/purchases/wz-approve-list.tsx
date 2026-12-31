'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/http/client'
import { WZ_LOCALE, WZ_T as T } from '@/lib/purchases/wz-texts'

interface Row {
  id: string
  invoice_number: string
  issue_date: string | null
  seller_name: string | null
  net_amount: number
  currency: string | null
  issues: number | null
  notes: { id: string; number: string }[]
}

const money = (n: number) => Number(n).toLocaleString(WZ_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Zakładka „Do zatwierdzenia”: faktury z WZ, których rozliczenie czeka na księgową. */
export function WzApproveList({ companyId }: { companyId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  useEffect(() => {
    api<{ invoices: Row[] }>(`/api/purchases/wz/approve?companyId=${companyId}`)
      .then(r => setRows(r.invoices))
      .catch(e => {
        setRows([])
        toast.error((e as Error).message)
      })
  }, [companyId])

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{T.approveDesc}</p>
      {!rows ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{T.approveEmpty}</p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{T.colInvoiceNo}</TableHead>
                <TableHead>{T.colDate}</TableHead>
                <TableHead>{T.colSeller}</TableHead>
                <TableHead className="text-right">{T.colNet}</TableHead>
                <TableHead>{T.colWz}</TableHead>
                <TableHead>{T.colCheck}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(r => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/ksef/${r.id}`} className="font-medium text-primary hover:underline">
                      {r.invoice_number}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{r.issue_date ?? ''}</TableCell>
                  <TableCell>{r.seller_name ?? ''}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">
                    {money(r.net_amount)} {r.currency && r.currency !== 'UAH' ? r.currency : ''}
                  </TableCell>
                  <TableCell className="text-xs">{r.notes.map(n => n.number).join(', ')}</TableCell>
                  <TableCell>
                    {r.issues == null ? null : r.issues === 0 ? (
                      <Badge variant="secondary">{T.checkOk}</Badge>
                    ) : (
                      <Badge variant="destructive">{T.checkIssues(r.issues)}</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
