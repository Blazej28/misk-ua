'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Download, Loader2, Search } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { InfoTip } from '@/components/personal/info-tip'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { SalesReport } from '@/lib/reports/sales'
import { noFormula } from '@/lib/security/csv-safe'

const money = (n: number) => `${n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} грн`
const amount = (n: number) =>
  n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })

/** Pobranie tabeli jako CSV (średnik, przecinek dziesiętny, BOM dla Excela). */
function downloadCsv(name: string, head: string[], rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    const s = typeof v === 'number' ? amount(v) : noFormula(v ?? '')
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = '﻿' + [head, ...rows].map(r => r.map(cell).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <p className="truncate text-xs text-muted-foreground">{label}</p>
      <p className="text-base font-semibold leading-tight tabular-nums sm:text-lg">{value}</p>
      {hint && <p className="truncate text-[11px] leading-tight text-muted-foreground">{hint}</p>}
    </div>
  )
}

function CsvButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={onClick}>
      <Download className="mr-1.5 h-3.5 w-3.5" /> CSV
    </Button>
  )
}

type Data = SalesReport & { period: { from: string; to: string } }

export function SalesReportView({
  companyId,
  from,
  to,
  controls,
}: {
  companyId: string
  from: string
  to: string
  controls?: ReactNode
}) {
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    if (!companyId || !from || !to) return
    let off = false
    setLoading(true)
    setError(null)
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = async (round: number): Promise<void> => {
      // Pierwsze wczytanie uruchamia w tle pobieranie paczkowe brakującej treści faktur; potem tylko odświeżamy
      const qs = new URLSearchParams({ company_id: companyId, from, to, ...(round === 0 ? { fetch: '1' } : {}) })
      const r = await fetch(`/api/client/reports/sales?${qs}`, { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Nie udało się wczytać zestawienia sprzedaży')
      if (off) return
      setData(d)
      setLoading(false)
      // Dopóki pobieranie trwa: odświeżaj co 15 s (najwyżej ~30 min)
      const more = d.details?.missing > 0 && d.details?.running && round < 120
      setFetching(more)
      if (more) await new Promise<void>(res => (timer = setTimeout(res, 15_000)))
      if (more && !off) return load(round + 1)
    }
    load(0)
      .catch(e => !off && setError((e as Error).message))
      .finally(() => !off && (setLoading(false), setFetching(false)))
    return () => {
      off = true
      if (timer) clearTimeout(timer)
    }
  }, [companyId, from, to])

  const buyers = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data?.buyers ?? []).filter(b => !s || b.name.toLowerCase().includes(s) || (b.nip ?? '').includes(s))
  }, [data, q])
  const period = data ? `${data.period.from}_${data.period.to}` : ''

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {controls}
        {(loading || fetching) && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>
      {error && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Stat
              label="Sprzedaż netto"
              value={money(data.totals.net)}
              hint={`${data.totals.count} faktur sprzedażowych`}
            />
            <Stat label="VAT należny" value={money(data.totals.vat)} />
            <Stat label="Sprzedaż brutto" value={money(data.totals.gross)} />
            <Stat
              label="Kontrahenci"
              value={String(data.totals.buyers)}
              hint={data.totals.corrections ? `w tym ${data.totals.corrections} korekt` : undefined}
            />
          </div>

          {data.details.missing > 0 && (
            <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              {fetching
                ? `Pobieram z KSeF paczką treść faktur, żeby rozbić sprzedaż na rodzaje: zostało ${data.details.missing}. Zestawienie odświeża się samo.`
                : `${data.details.missing} faktur nie ma jeszcze pobranej treści z KSeF, więc są w pozycji „bez szczegółów”. Dociągnie je nocne pobieranie.`}
            </p>
          )}

          {data.totals.count === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                Brak faktur sprzedażowych w wybranym okresie.
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="grid gap-4 xl:grid-cols-5">
                <Card className="xl:col-span-3">
                  <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                    <div>
                      <CardTitle className="flex items-center gap-1.5 text-base">
                        Rodzaj sprzedaży{' '}
                        <InfoTip icon="help" label="Co tu widać?">
                          Z pozycji na fakturach. Kwoty dopasowane do sum faktur.
                        </InfoTip>
                      </CardTitle>
                    </div>
                    <CsvButton
                      onClick={() =>
                        downloadCsv(
                          `sprzedaz-rodzaj_${period}.csv`,
                          ['Rodzaj sprzedaży', 'Netto', 'VAT', 'Brutto', 'Udział %', 'Faktur'],
                          data.kinds.map(k => [k.name, k.net, k.vat, k.gross, k.share, k.count]),
                        )
                      }
                    />
                  </CardHeader>
                  <CardContent className="overflow-x-auto p-0 sm:px-6 sm:pb-6">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Rodzaj</TableHead>
                          <TableHead className="text-right">Netto</TableHead>
                          <TableHead className="hidden text-right md:table-cell">VAT</TableHead>
                          <TableHead className="hidden text-right md:table-cell">Brutto</TableHead>
                          <TableHead className="text-right">Udział</TableHead>
                          <TableHead className="hidden text-right sm:table-cell">Faktur</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.kinds.map(k => (
                          <TableRow key={k.name}>
                            <TableCell className="whitespace-normal">{k.name}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{money(k.net)}</TableCell>
                            <TableCell className="hidden text-right tabular-nums md:table-cell">
                              {money(k.vat)}
                            </TableCell>
                            <TableCell className="hidden text-right tabular-nums md:table-cell">
                              {money(k.gross)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-muted-foreground">
                              {k.share.toLocaleString(APP_LOCALE)}%
                            </TableCell>
                            <TableCell className="hidden text-right tabular-nums sm:table-cell">{k.count}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                <Card className="xl:col-span-2">
                  <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                    <div>
                      <CardTitle className="flex items-center gap-1.5 text-base">
                        Stawki VAT{' '}
                        <InfoTip icon="help" label="Co tu widać?">
                          Z podsumowań faktur z pobraną treścią.
                        </InfoTip>
                      </CardTitle>
                    </div>
                    {data.rates.length > 0 && (
                      <CsvButton
                        onClick={() =>
                          downloadCsv(
                            `sprzedaz-stawki-vat_${period}.csv`,
                            ['Stawka', 'Netto', 'VAT', 'Brutto'],
                            data.rates.map(r => [r.rate, r.net, r.vat, r.gross]),
                          )
                        }
                      />
                    )}
                  </CardHeader>
                  <CardContent className="overflow-x-auto p-0 sm:px-6 sm:pb-6">
                    {data.rates.length === 0 ? (
                      <p className="p-4 text-sm text-muted-foreground">Brak danych.</p>
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Stawka</TableHead>
                            <TableHead className="text-right">Netto</TableHead>
                            <TableHead className="text-right">VAT</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {data.rates.map(r => (
                            <TableRow key={r.rate}>
                              <TableCell>{r.rate}</TableCell>
                              <TableCell className="text-right tabular-nums">{money(r.net)}</TableCell>
                              <TableCell className="text-right tabular-nums">{money(r.vat)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
                  <div>
                    <CardTitle className="flex items-center gap-1.5 text-base">
                      Sprzedaż według kontrahentów{' '}
                      <InfoTip icon="help" label="Co tu widać?">
                        Pod nazwą: jaki rodzaj sprzedaży kupował dany kontrahent.
                      </InfoTip>
                    </CardTitle>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        value={q}
                        onChange={e => setQ(e.target.value)}
                        placeholder="Szukaj kontrahenta lub NIP"
                        className="h-8 w-[14rem] pl-7"
                      />
                    </div>
                    <CsvButton
                      onClick={() =>
                        downloadCsv(
                          `sprzedaz-kontrahenci_${period}.csv`,
                          [
                            'Kontrahent',
                            'NIP',
                            'Faktur',
                            'Netto',
                            'VAT',
                            'Brutto',
                            'Udział %',
                            ...data.kinds.map(k => `Netto: ${k.name}`),
                          ],
                          data.buyers.map(b => [
                            b.name,
                            b.nip,
                            b.count,
                            b.net,
                            b.vat,
                            b.gross,
                            b.share,
                            ...data.kinds.map(k => b.kinds[k.name] ?? 0),
                          ]),
                        )
                      }
                    />
                  </div>
                </CardHeader>
                <CardContent className="overflow-x-auto p-0 sm:px-6 sm:pb-6">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Kontrahent</TableHead>
                        <TableHead className="hidden text-right sm:table-cell">Faktur</TableHead>
                        <TableHead className="text-right">Netto</TableHead>
                        <TableHead className="hidden text-right md:table-cell">VAT</TableHead>
                        <TableHead className="hidden text-right md:table-cell">Brutto</TableHead>
                        <TableHead className="text-right">Udział</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {buyers.map(b => {
                        const mix = Object.entries(b.kinds)
                          .filter(([, v]) => Math.abs(v) >= 0.01)
                          .sort((x, y) => y[1] - x[1])
                          .map(([k, v]) => `${k.replace(/ \(.*\)$/, '')} ${b.net ? Math.round((v / b.net) * 100) : 0}%`)
                          .join(' · ')
                        return (
                          <TableRow key={b.key}>
                            <TableCell className="whitespace-normal">
                              <p className="font-medium">{b.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {b.nip ? `NIP ${b.nip}` : 'bez NIP'}
                                {mix ? ` · ${mix}` : ''}
                              </p>
                            </TableCell>
                            <TableCell className="hidden text-right tabular-nums sm:table-cell">{b.count}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{money(b.net)}</TableCell>
                            <TableCell className="hidden text-right tabular-nums md:table-cell">
                              {money(b.vat)}
                            </TableCell>
                            <TableCell className="hidden text-right tabular-nums md:table-cell">
                              {money(b.gross)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-muted-foreground">
                              {b.share.toLocaleString(APP_LOCALE)}%
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                    <TableFooter>
                      <TableRow>
                        <TableCell>Razem</TableCell>
                        <TableCell className="hidden text-right tabular-nums sm:table-cell">
                          {data.totals.count}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(data.totals.net)}</TableCell>
                        <TableCell className="hidden text-right tabular-nums md:table-cell">
                          {money(data.totals.vat)}
                        </TableCell>
                        <TableCell className="hidden text-right tabular-nums md:table-cell">
                          {money(data.totals.gross)}
                        </TableCell>
                        <TableCell className="text-right">100%</TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </CardContent>
              </Card>

              {data.products.length > 0 && (
                <Card>
                  <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                    <div>
                      <CardTitle className="flex items-center gap-1.5 text-base">
                        Najlepiej sprzedające się pozycje{' '}
                        <InfoTip icon="help" label="Co tu widać?">
                          Według wartości netto z faktur sprzedażowych.
                        </InfoTip>
                      </CardTitle>
                    </div>
                    <CsvButton
                      onClick={() =>
                        downloadCsv(
                          `sprzedaz-pozycje_${period}.csv`,
                          ['Pozycja', 'Rodzaj sprzedaży', 'Ilość', 'Jednostka', 'Netto', 'Na fakturach'],
                          data.products.map(p => [p.name, p.kind, p.qty, p.unit, p.net, p.count]),
                        )
                      }
                    />
                  </CardHeader>
                  <CardContent className="max-h-[32rem] overflow-auto p-0 sm:px-6 sm:pb-6">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Pozycja</TableHead>
                          <TableHead className="hidden md:table-cell">Rodzaj</TableHead>
                          <TableHead className="text-right">Ilość</TableHead>
                          <TableHead className="text-right">Netto</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.products.slice(0, 50).map(p => (
                          <TableRow key={`${p.name}|${p.unit}`}>
                            <TableCell className="whitespace-normal">{p.name}</TableCell>
                            <TableCell className="hidden whitespace-normal text-muted-foreground md:table-cell">
                              {p.kind}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {p.qty.toLocaleString(APP_LOCALE, { maximumFractionDigits: 3 })} {p.unit ?? ''}
                            </TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{money(p.net)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
