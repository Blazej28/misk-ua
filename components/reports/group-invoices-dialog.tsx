'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CATEGORY_DOT_CLASS } from '@/components/invoicing/category-ui'

export type DrillPart = 'all' | 'project' | 'overhead'
export interface DrillTarget {
  key: string
  name: string
  color: string
  part: DrillPart
}

interface Row {
  invoice_id: string
  invoice_number: string | null
  seller_name: string | null
  date: string
  net: number
  lines: number
  split: boolean
  overhead: boolean
  projects: string[]
}

const money = (n: number) => `${n.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`
const fmtDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

/**
 * Lista faktur jednego wiersza zestawienia wydatków (kategorii albo zakresu) w wybranym okresie i zakresie.
 * Każda faktura prowadzi do swojego podglądu.
 */
export function GroupInvoicesDialog({
  companyId,
  target,
  group,
  from,
  to,
  scope,
  onClose,
}: {
  companyId: string
  target: DrillTarget | null
  group: 'category' | 'scope'
  from: string
  to: string
  scope: string
  onClose: () => void
}) {
  const [part, setPart] = useState<DrillPart>('all')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (target) setPart(target.part)
  }, [target])

  useEffect(() => {
    if (!target) return
    let off = false
    setRows(null)
    setError(null)
    const q = new URLSearchParams({ company_id: companyId, from, to, scope, group, key: target.key, part })
    fetch(`/api/client/reports/invoices?${q}`, { cache: 'no-store' })
      .then(async r => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Nie udało się wczytać faktur')
        if (!off) {
          setRows(d.invoices ?? [])
          setTotal(Number(d.total) || 0)
        }
      })
      .catch(e => !off && setError((e as Error).message))
    return () => {
      off = true
    }
  }, [companyId, target, group, from, to, scope, part])

  return (
    <Dialog open={!!target} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-hidden sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {target && <span className={`inline-block h-2.5 w-2.5 rounded-full ${CATEGORY_DOT_CLASS[target.color] ?? CATEGORY_DOT_CLASS.slate}`} />}
            {target?.name}
          </DialogTitle>
          <DialogDescription>
            Faktury zakupowe od {fmtDate(from)} do {fmtDate(to)}, kwoty netto. Kliknij fakturę, żeby ją otworzyć.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup type="single" variant="outline" size="sm" value={part} onValueChange={v => v && setPart(v as DrillPart)}>
            <ToggleGroupItem value="all" className="px-3">Wszystkie</ToggleGroupItem>
            <ToggleGroupItem value="project" className="px-3">Na projekty</ToggleGroupItem>
            <ToggleGroupItem value="overhead" className="px-3">Ogólne</ToggleGroupItem>
          </ToggleGroup>
          {rows && (
            <p className="text-sm text-muted-foreground">
              {rows.length} faktur · <span className="font-medium text-foreground tabular-nums">{money(total)}</span>
            </p>
          )}
        </div>

        <div className="-mx-6 max-h-[60vh] overflow-y-auto px-6">
          {error ? (
            <p className="py-8 text-center text-sm text-destructive">{error}</p>
          ) : rows === null ? (
            <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
            </p>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Brak faktur.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="hidden w-[6.5rem] sm:table-cell">Data</TableHead>
                  <TableHead>Sprzedawca i numer</TableHead>
                  <TableHead className="hidden md:table-cell">Projekt</TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(r => (
                  <TableRow key={r.invoice_id} className="group">
                    <TableCell className="hidden tabular-nums text-muted-foreground sm:table-cell">{fmtDate(r.date)}</TableCell>
                    <TableCell className="min-w-0 whitespace-normal">
                      <Link href={`/ksef/${r.invoice_id}`} className="font-medium hover:underline" onClick={onClose}>
                        {r.seller_name || 'Sprzedawca'}
                        <ExternalLink className="ml-1 inline h-3 w-3 opacity-0 group-hover:opacity-60" />
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        <span className="sm:hidden">{fmtDate(r.date)} · </span>
                        {r.invoice_number || 'bez numeru'}
                        {r.split && ` · część faktury (${r.lines} poz.)`}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground md:hidden">
                        {r.projects.length ? r.projects.join(', ') : 'Koszt ogólny'}
                      </div>
                    </TableCell>
                    <TableCell className="hidden whitespace-normal md:table-cell">
                      {r.projects.length ? (
                        <span className="flex flex-wrap gap-1">
                          {r.projects.map(p => (
                            <Badge key={p} variant="outline" className="font-normal">
                              {p}
                            </Badge>
                          ))}
                          {r.overhead && <span className="text-xs text-muted-foreground">+ ogólne</span>}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Koszt ogólny</span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right align-top font-medium tabular-nums sm:align-middle">{money(r.net)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
