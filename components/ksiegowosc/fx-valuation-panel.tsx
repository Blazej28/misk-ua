'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { Coins, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { FxRate, FxValuationRow } from '@/lib/gl/fx-valuation'

const pln = (v: number) => (v ?? 0).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

interface Data {
  rows: FxValuationRow[]
  rates: Record<string, FxRate>
  warnings: string[]
  booked: { id: string; source_key: string; status: string }[]
  canEdit: boolean
}

/** Sprawozdania → Zamknięcie roku: wycena bilansowa rozrachunków walutowych po kursie NBP z 31.12. */
export function FxValuationPanel({ companyId, year }: { companyId: string; year: number }) {
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/ksiegowosc/wycena-walut?company_id=${companyId}&year=${year}`, {
        cache: 'no-store',
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Nie udało się policzyć wyceny')
      setData(j)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId, year])
  useEffect(() => {
    load()
  }, [load])

  const book = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/ksiegowosc/wycena-walut', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: companyId, year }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Nie udało się')
      toast.success('Wycena i jej odwrócenie są w buforze dziennika')
      load()
    } catch (e) {
      toast.error((e as Error).message, { duration: 10000 })
    } finally {
      setBusy(false)
    }
  }

  const gain = data?.rows.filter(r => r.diff > 0).reduce((s, r) => s + r.diff, 0) ?? 0
  const loss = data?.rows.filter(r => r.diff < 0).reduce((s, r) => s - r.diff, 0) ?? 0
  const done = data?.booked.some(b => b.source_key === `fx-val:${year}`)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Coins className="h-4 w-4" /> Wycena walut na 31.12.{year}
        </CardTitle>
        <CardDescription>
          Niezapłacone na koniec roku faktury w walutach obcych (należności 201, zobowiązania 202) wyceniane po kursie
          średnim NBP z dnia bilansowego. Różnice idą na 750-WYC (przychody) i 751-WYC (koszty) ze znacznikami NPNP /
          NKUP, bo nie są podatkowe. Dowód odwrotny z datą 1 stycznia {year + 1} cofa wycenę, żeby zapłata dała właściwą
          różnicę kursową zrealizowaną.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {data?.warnings.map(w => (
          <p key={w} className="text-xs text-amber-700">
            {w}
          </p>
        ))}
        {data && Object.keys(data.rates).length > 0 && (
          <p className="text-xs text-muted-foreground">
            Kursy:{' '}
            {Object.entries(data.rates)
              .map(([c, r]) => `${c} ${r.rate} (tabela ${r.table} z ${r.date})`)
              .join(', ')}
          </p>
        )}
        {data && data.rows.length === 0 && (
          <p className="text-sm text-muted-foreground">Brak niezapłaconych faktur walutowych na koniec roku.</p>
        )}
        {data && data.rows.length > 0 && (
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Konto</TableHead>
                  <TableHead>Faktura</TableHead>
                  <TableHead>Kontrahent</TableHead>
                  <TableHead className="text-right">Do zapłaty</TableHead>
                  <TableHead className="text-right">W księgach</TableHead>
                  <TableHead className="text-right">Po kursie NBP</TableHead>
                  <TableHead className="text-right">Różnica</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map(r => (
                  <TableRow key={`${r.account}-${r.doc}-${r.date}`}>
                    <TableCell>{r.account}</TableCell>
                    <TableCell>
                      {r.doc} <span className="text-muted-foreground">({r.date})</span>
                    </TableCell>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {pln(r.remaining)} {r.currency}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{pln(r.bookValue)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.value == null ? '—' : pln(r.value)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${r.diff < 0 ? 'text-red-600' : ''}`}>
                      {pln(r.diff)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm">
            Przychody finansowe: <b>{pln(gain)}</b> · koszty finansowe: <b>{pln(loss)}</b>
          </span>
          {done ? (
            <Badge>Wycena w dzienniku</Badge>
          ) : (
            <Button onClick={book} disabled={!data?.canEdit || busy || !(gain + loss > 0)}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Zaksięguj wycenę
            </Button>
          )}
          <Button variant="outline" size="icon" onClick={load} disabled={loading} title="Przelicz">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Środki na rachunkach walutowych i kasie walutowej wyceń dowodem PK w Dzienniku (saldo w walucie × kurs NBP z
          31.12).
        </p>
      </CardContent>
    </Card>
  )
}
