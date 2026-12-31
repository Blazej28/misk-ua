'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Download, Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { ViuDoSummary } from '@/lib/invoicing/oss'
import { noFormula } from '@/lib/security/csv-safe'

interface Data extends ViuDoSummary {
  deadline: string
  rateDate: string
  rates: { currency: string; rate: number | null; date: string | null; manual: boolean; error?: string }[]
}

const eur = (v: number) => v.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dpl = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const pct = (v: number) => `${String(v).replace('.', ',')}%`

/** Kwartał poprzedni względem miesiąca „RRRR-MM” (VIU-DO składa się po kwartale). */
function quarterFor(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}`
}

const QUARTERS = (() => {
  const out: string[] = []
  const now = new Date()
  let y = now.getUTCFullYear()
  let q = Math.floor(now.getUTCMonth() / 3) + 1
  for (let i = 0; i < 8; i++) {
    out.push(`${y}-Q${q}`)
    q -= 1
    if (q === 0) {
      q = 4
      y -= 1
    }
  }
  return out
})()

const csvDownload = (name: string, rows: (string | number)[][]) => {
  const csv = '﻿' + rows.map(r => r.map(c => `"${noFormula(String(c)).replace(/"/g, '""')}"`).join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

export function ViuDoPanel({ companyId, month }: { companyId: string; month: string }) {
  const [quarter, setQuarter] = useState(() => quarterFor(month))
  const [manual, setManual] = useState<Record<string, string>>({})
  const [data, setData] = useState<Data | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams({ company_id: companyId, quarter })
      for (const [c, v] of Object.entries(manual))
        if (Number(v.replace(',', '.')) > 0) qs.set(`rate_${c}`, v.replace(',', '.'))
      const res = await fetch(`/api/vat-oss?${qs}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Nie udało się wczytać')
      setData(json)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [companyId, quarter, manual])
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, quarter])

  const qLabel = quarter.replace(/^(\d{4})-Q(\d)$/, '$2 kw. $1')
  const services = data?.lines.filter(l => l.supply === 'services') ?? []
  const goods = data?.lines.filter(l => l.supply === 'goods') ?? []

  const table = (title: string, rows: Data['lines']) => (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Kraj konsumpcji</TableHead>
              <TableHead>Rodzaj stawki</TableHead>
              <TableHead className="text-right">Stawka</TableHead>
              <TableHead className="text-right">Wartość netto (EUR)</TableHead>
              <TableHead className="text-right">VAT (EUR)</TableHead>
              <TableHead className="text-right">Faktur</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(l => (
              <TableRow key={`${l.country}${l.rate}`}>
                <TableCell>
                  {l.countryName} ({l.country})
                </TableCell>
                <TableCell>{l.rateType === 'standard' ? 'podstawowa' : 'obniżona'}</TableCell>
                <TableCell className="text-right tabular-nums">{pct(l.rate)}</TableCell>
                <TableCell className="text-right tabular-nums">{eur(l.net)}</TableCell>
                <TableCell className="text-right tabular-nums">{eur(l.vat)}</TableCell>
                <TableCell className="text-right tabular-nums">{l.invoices}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={3}>Razem</TableCell>
              <TableCell className="text-right tabular-nums">{eur(rows.reduce((s, l) => s + l.net, 0))}</TableCell>
              <TableCell className="text-right tabular-nums">{eur(rows.reduce((s, l) => s + l.vat, 0))}</TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </CardContent>
    </Card>
  )

  const exportCsv = () => {
    if (!data) return
    csvDownload(`VIU-DO-${quarter}.csv`, [
      ['Część', 'Kraj', 'Rodzaj stawki', 'Stawka %', 'Wartość netto EUR', 'VAT EUR'],
      ...data.lines.map(l => [
        l.supply === 'services' ? 'C.1 usługi' : 'C.2 towary (sprzedaż na odległość z Polski)',
        l.country,
        l.rateType === 'standard' ? 'podstawowa' : 'obniżona',
        String(l.rate).replace('.', ','),
        eur(l.net),
        eur(l.vat),
      ]),
      ...data.corrections.map(c => ['Korekta', c.country, `za ${c.period}`, '', '', eur(c.vat)]),
      [],
      ['Faktura', 'Kraj', 'Waluta', 'Netto (waluta)', 'VAT (waluta)', 'Netto EUR', 'VAT EUR'],
      ...data.invoices.map(i => [
        i.number ?? '',
        i.country,
        i.currency,
        eur(i.net),
        eur(i.vat),
        eur(i.netEur),
        eur(i.vatEur),
      ]),
    ])
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div>
          <Label className="text-xs">Kwartał</Label>
          <select
            aria-label="Kwartał"
            className="h-9 w-40 rounded-md border border-input bg-transparent px-2 text-sm"
            value={quarter}
            onChange={e => setQuarter(e.target.value)}
          >
            {[...new Set([quarter, ...QUARTERS])].map(q => (
              <option key={q} value={q}>
                {q.replace(/^(\d{4})-Q(\d)$/, '$2 kw. $1')}
              </option>
            ))}
          </select>
        </div>
        <Button aria-label="Odśwież" variant="outline" size="icon" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </Button>
        <Button
          variant="outline"
          disabled={!data || (!data.lines.length && !data.corrections.length)}
          onClick={exportCsv}
        >
          <Download className="mr-2 h-4 w-4" /> CSV
        </Button>
      </div>

      {data && (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">VIU-DO za {qLabel}</CardTitle>
              <CardDescription>
                Procedura OSS: sprzedaż konsumentom z innych krajów UE ze stawką VAT ich kraju. Deklarację składasz w
                e-Urzędzie Skarbowym (VIU-DO) i wpłacasz VAT w euro do {dpl(data.deadline)}, także deklarację zerową,
                gdy w kwartale nie było sprzedaży OSS. Kwoty przeliczone kursem EBC z {dpl(data.rateDate)} (gdy tego
                dnia nie było kursu: z następnego dnia publikacji). Do VIU-DO trafiają tylko faktury z aplikacji
                oznaczone „Procedura OSS”.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p>
                VAT do wpłaty: <span className="font-semibold tabular-nums">{eur(data.totalVat)} EUR</span>
              </p>
              {data.rates.map(r => (
                <div key={r.currency} className="flex flex-wrap items-center gap-2">
                  <span>
                    Kurs EBC 1 EUR = {r.rate ? `${r.rate} ${r.currency}` : '—'}{' '}
                    {r.date ? `(${dpl(r.date)})` : r.manual ? '(wpisany ręcznie)' : ''}
                  </span>
                  {r.error && <span className="text-amber-700">{r.error}</span>}
                  <Input
                    className="h-8 w-28 print:hidden"
                    placeholder={`kurs ${r.currency}`}
                    value={manual[r.currency] ?? ''}
                    onChange={e => setManual(m => ({ ...m, [r.currency]: e.target.value }))}
                  />
                  <Button size="sm" variant="outline" className="print:hidden" onClick={load}>
                    Przelicz
                  </Button>
                </div>
              ))}
              {data.missingRates.length > 0 && (
                <p className="flex items-start gap-2 text-amber-700">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Brak kursu EBC dla:{' '}
                  {data.missingRates.join(', ')}. Faktury w tych walutach pominięto; wpisz kurs ręcznie i kliknij
                  „Przelicz”.
                </p>
              )}
            </CardContent>
          </Card>

          {!data.lines.length && !data.corrections.length && (
            <p className="rounded-md border p-6 text-center text-sm text-muted-foreground">
              Brak faktur OSS w tym kwartale. Jeśli firma jest zarejestrowana w OSS, złóż deklarację zerową. Fakturę OSS
              wystawisz w Faktury → Wystaw fakturę → „Procedura OSS”.
            </p>
          )}
          {services.length > 0 && table('Część C.1: świadczenie usług', services)}
          {goods.length > 0 && table('Część C.2: sprzedaż towarów na odległość wysyłanych z Polski', goods)}

          {data.corrections.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Korekty wcześniejszych kwartałów</CardTitle>
                <CardDescription>
                  Faktury korygujące do faktur OSS z poprzednich kwartałów. W VIU-DO wpisujesz je w części „Korekty”
                  (okres, kraj, kwota VAT), nie w sprzedaży bieżącego kwartału.
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Okres</TableHead>
                      <TableHead>Kraj</TableHead>
                      <TableHead>Faktury</TableHead>
                      <TableHead className="text-right">Zmiana VAT (EUR)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.corrections.map(c => (
                      <TableRow key={`${c.period}${c.country}`}>
                        <TableCell>{c.period.replace(/^(\d{4})-Q(\d)$/, '$2 kw. $1')}</TableCell>
                        <TableCell>
                          {c.countryName} ({c.country})
                        </TableCell>
                        <TableCell>{c.invoices.join(', ')}</TableCell>
                        <TableCell className="text-right tabular-nums">{eur(c.vat)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {data.invoices.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Faktury w zestawieniu</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Faktura</TableHead>
                      <TableHead>Kraj</TableHead>
                      <TableHead className="text-right">Netto</TableHead>
                      <TableHead className="text-right">VAT</TableHead>
                      <TableHead className="text-right">Netto EUR</TableHead>
                      <TableHead className="text-right">VAT EUR</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.invoices.map(i => (
                      <TableRow key={i.id}>
                        <TableCell>
                          <Link href={`/invoices/sales/${i.id}`} className="text-primary hover:underline">
                            {i.number ?? '(bez numeru)'}
                          </Link>
                        </TableCell>
                        <TableCell>{i.country}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {eur(i.net)} {i.currency}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {eur(i.vat)} {i.currency}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{eur(i.netEur)}</TableCell>
                        <TableCell className="text-right tabular-nums">{eur(i.vatEur)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
          <p className="text-xs text-muted-foreground">
            Stawki i rodzaj stawki (podstawowa / obniżona) pochodzą z faktur. Sprzedaż OSS nie trafia do JPK_V7 ani do
            KSeF. Przed złożeniem porównaj kwoty z księgową.
          </p>
        </>
      )}
    </div>
  )
}
