'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Loader2, RefreshCw, Wrench } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DIFF_LABELS, type DiffRow } from '@/lib/gl/ksef-diff'

const pln = (v: number | null | undefined) =>
  v == null ? '–' : v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const tone: Record<DiffRow['kind'], string> = {
  missing: 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300',
  amount: 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300',
  currency: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  rounding: 'bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300',
  ksef_rounding: 'bg-muted text-muted-foreground',
}

/** Raport różnic między fakturami (KSeF i wystawionymi w aplikacji) a dowodami w dzienniku, z poprawą jednym kliknięciem. */
export function KsefDiffPanel({
  companyId,
  month,
  monthLabel,
  onFixed,
}: {
  companyId: string
  month: string
  monthLabel: string
  onFixed?: () => void
}) {
  const [rows, setRows] = useState<DiffRow[] | null>(null)
  const [checked, setChecked] = useState(0)
  const [canEdit, setCanEdit] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setRows(null)
    try {
      const res = await fetch(`/api/ksiegowosc/roznice-ksef?company_id=${companyId}&month=${month}`, {
        cache: 'no-store',
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się sprawdzić')
      setRows(json.rows)
      setChecked(json.checked)
      setCanEdit(json.canEdit)
    } catch (e) {
      toast.error((e as Error).message)
      setRows([])
    }
  }, [companyId, month])

  useEffect(() => {
    load()
  }, [load])

  const fix = async (sourceKey?: string) => {
    setBusy(sourceKey ?? 'all')
    try {
      const res = await fetch('/api/ksiegowosc/roznice-ksef', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, month, source_key: sourceKey }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się poprawić')
      toast.success(
        json.fixed ? `Poprawiono: ${json.fixed}. Zmiany są w buforze dziennika.` : 'Nie było czego poprawiać',
      )
      for (const s of json.skipped ?? []) toast.warning(s)
      onFixed?.()
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const fixable = (rows ?? []).filter(r => r.fix).length

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Różnice KSeF ↔ księgi, {monthLabel}</CardTitle>
          <CardDescription>
            Faktury z KSeF i wystawione w aplikacji porównane z dowodami w dzienniku: kwota brutto rozrachunku
            (201/202), VAT (222/221), waluta i zaokrąglenia do 5 groszy. Inne konto kosztu czy przychodu wybrane przez
            księgową nie jest różnicą.
          </CardDescription>
        </div>
        <div className="flex gap-2">
          <Button aria-label="Odśwież" variant="outline" size="icon" onClick={load} disabled={!rows}>
            <RefreshCw className={`h-4 w-4 ${!rows ? 'animate-spin' : ''}`} />
          </Button>
          {canEdit && fixable > 1 && (
            <Button onClick={() => fix()} disabled={!!busy}>
              {busy === 'all' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wrench className="mr-2 h-4 w-4" />}{' '}
              Popraw wszystkie ({fixable})
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        {!rows ? (
          <p className="p-4 text-sm text-muted-foreground">
            <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
            Sprawdzanie…
          </p>
        ) : rows.length === 0 ? (
          <p className="flex items-center gap-2 p-4 text-sm text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" /> Bez różnic. Sprawdzono faktur: {checked}.
          </p>
        ) : (
          <Table className="text-xs">
            <TableHeader>
              <TableRow>
                <TableHead>Różnica</TableHead>
                <TableHead>Faktura</TableHead>
                <TableHead>Kontrahent</TableHead>
                <TableHead className="text-right">Brutto wg faktury</TableHead>
                <TableHead className="text-right">Brutto w księgach</TableHead>
                <TableHead className="text-right">VAT wg faktury</TableHead>
                <TableHead className="text-right">VAT w księgach</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(r => (
                <TableRow key={`${r.source_key}-${r.kind}`}>
                  <TableCell>
                    <Badge variant="outline" className={`border-0 ${tone[r.kind]}`}>
                      {DIFF_LABELS[r.kind]}
                      {r.currency && r.kind === 'currency' ? ` (${r.currency})` : ''}
                    </Badge>
                    {r.kind === 'ksef_rounding' && (
                      <div className="mt-1 text-muted-foreground">
                        netto + VAT różni się od brutto o {pln(r.diff)} грн
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{r.doc_number}</div>
                    <div className="text-muted-foreground">
                      {r.doc_date}
                      {r.entry_status ? ` · ${r.entry_status === 'buffer' ? 'w buforze' : 'zaksięgowany'}` : ''}
                    </div>
                  </TableCell>
                  <TableCell>{r.counterparty ?? '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.expected.gross)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.booked?.gross)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.expected.vat)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pln(r.booked?.vat)}</TableCell>
                  <TableCell className="text-right">
                    {canEdit && r.fix && (
                      <Button
                        size="sm"
                        variant="outline"
                        title={r.fix}
                        onClick={() => fix(r.source_key)}
                        disabled={!!busy}
                      >
                        {busy === r.source_key ? (
                          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                        ) : (
                          <Wrench className="mr-1 h-3 w-3" />
                        )}{' '}
                        Popraw
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
