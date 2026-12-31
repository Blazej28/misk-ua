'use client'

import { useProgramPaths } from '@/lib/platform/program-paths'
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, Download, Loader2, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

interface ModelUsage {
  model: string
  label: string
  questions: number
  input_tokens: number
  output_tokens: number
  usd: number | null
}
interface CompanyCost {
  company_id: string
  company_name: string
  questions: number
  whatsapp: number
  app: number
  no_tokens: number
  input_tokens: number
  output_tokens: number
  models: ModelUsage[]
  usd: number
  pln: number
  unpriced: boolean
}
interface Report {
  month: string
  rate: { usd_pln: number; date: string | null; table: string | null; source: 'nbp' | 'fallback' }
  companies: CompanyCost[]
  platform: { questions: number; input_tokens: number; output_tokens: number; usd: number; pln: number }
  totals: { questions: number; input_tokens: number; output_tokens: number; usd: number; pln: number }
  prices: Record<string, { label: string; input: number; output: number }>
}

const int = (n: number) => n.toLocaleString(APP_LOCALE)
const usd = (n: number) => `$${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`
const pln = (n: number) => `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`

function lastMonths(n: number) {
  const out: string[] = []
  const d = new Date()
  d.setUTCDate(1)
  for (let i = 0; i < n; i++) {
    out.push(d.toISOString().slice(0, 7))
    d.setUTCMonth(d.getUTCMonth() - 1)
  }
  return out
}

const monthName = (m: string) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString(APP_LOCALE, { month: 'long', year: 'numeric' })

export default function MiskaCostPage() {
  const P = useProgramPaths()
  const months = lastMonths(12)
  const [month, setMonth] = useState(months[0])
  const [data, setData] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/nimda/koszt-miski?month=${month}`, { cache: 'no-store' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Błąd')
      setData(d)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  const t = data?.totals
  const select = 'h-9 rounded-md border border-border bg-card px-2 text-sm'

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-foreground md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link
            href={P.href('/nimda')}
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="text-2xl font-bold">Koszt MiSKi na firmy</h1>
          <p className="text-sm text-muted-foreground">
            Pytania do MiSKi (WhatsApp i czat w aplikacji), zużyte tokeny i koszt modelu AI dla każdej firmy w miesiącu.
            Do doliczania klientom; sam raport niczego nie fakturuje.{' '}
            <Link href="/nimda/rozmowy-miska" className="underline hover:text-foreground">
              Rozmowy
            </Link>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select value={month} onChange={e => setMonth(e.target.value)} className={select} aria-label="Miesiąc">
            {months.map(m => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
          <Button asChild variant="outline" size="sm" className="border-border bg-card">
            <a href={`/api/nimda/koszt-miski?month=${month}&format=csv`} download>
              <Download className="mr-2 h-4 w-4" /> CSV
            </a>
          </Button>
          <Button variant="outline" size="sm" onClick={load} className="border-border bg-card" aria-label="Odśwież">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{error}</p>
      ) : data && t ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            {[
              ['Pytania', int(t.questions), ''],
              ['Firmy', int(data.companies.length), ''],
              ['Tokeny wejścia', int(t.input_tokens), 'text-sky-700 dark:text-sky-400'],
              ['Tokeny wyjścia', int(t.output_tokens), 'text-sky-700 dark:text-sky-400'],
              ['Koszt USD', usd(t.usd), 'text-violet-700 dark:text-violet-400'],
              ['Koszt PLN', pln(t.pln), 'text-emerald-700 dark:text-emerald-400'],
            ].map(([label, value, cls]) => (
              <Card key={label} className="border-border bg-card">
                <CardContent className="p-4">
                  <div className={`text-xl font-bold ${cls}`}>{value}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">
            Kurs USD/PLN: {data.rate.usd_pln.toLocaleString(APP_LOCALE, { minimumFractionDigits: 4 })}
            {data.rate.source === 'nbp'
              ? ` (średni NBP, tabela ${data.rate.table} z ${data.rate.date})`
              : ' (kurs zastępczy – NBP nie odpowiedział)'}
            .
          </p>

          {!data.companies.length ? (
            <p className="py-8 text-center text-sm text-muted-foreground">W tym miesiącu nikt nie pytał MiSKi.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-card text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Firma</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right">Pytania</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right">Tokeny wejścia</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right">Tokeny wyjścia</th>
                    <th className="px-3 py-2">Model</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right">USD</th>
                    <th className="whitespace-nowrap px-3 py-2 text-right">PLN</th>
                  </tr>
                </thead>
                <tbody>
                  {data.companies.map(c => (
                    <tr key={c.company_id} className="border-t border-border align-top">
                      <td className="px-3 py-2">
                        <div className="font-medium leading-snug">{c.company_name}</div>
                        {c.no_tokens > 0 && (
                          <div className="text-xs text-muted-foreground">
                            {c.no_tokens} bez odpowiedzi modelu (bez kosztu)
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {int(c.questions)}
                        <span className="ml-1.5 text-xs text-muted-foreground">
                          WA {c.whatsapp} · czat {c.app}
                          {c.questions - c.whatsapp - c.app > 0 ? ` · ? ${c.questions - c.whatsapp - c.app}` : ''}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">{int(c.input_tokens)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">{int(c.output_tokens)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-xs">
                        {c.models.map(m => (
                          <div
                            key={m.model}
                            className={m.usd === null ? 'text-amber-700 dark:text-amber-300' : 'text-foreground/85'}
                          >
                            {m.label}
                            {c.models.length > 1 ? ` (${m.questions})` : ''}
                            {m.usd === null && (
                              <span className="ml-1 inline-flex items-center gap-1">
                                <AlertTriangle className="h-3 w-3" /> brak ceny
                              </span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">{usd(c.usd)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-emerald-700 dark:text-emerald-300">
                        {pln(c.pln)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-border bg-card font-medium">
                  <tr>
                    <td className="px-3 py-2">Razem firmy</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{int(t.questions)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{int(t.input_tokens)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{int(t.output_tokens)}</td>
                    <td className="px-3 py-2" />
                    <td className="whitespace-nowrap px-3 py-2 text-right">{usd(t.usd)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-emerald-700 dark:text-emerald-300">
                      {pln(t.pln)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {data.platform.questions > 0 && (
            <p className="text-xs text-muted-foreground">
              Poza firmami: tryb superadmina na WhatsAppie („SA …”) – {int(data.platform.questions)} pytań,{' '}
              {int(data.platform.input_tokens)} / {int(data.platform.output_tokens)} tokenów, {usd(data.platform.usd)} (
              {pln(data.platform.pln)}). To koszt platformy, nie klienta.
            </p>
          )}

          <Card className="border-border bg-card">
            <CardContent className="space-y-1 p-4 text-xs text-muted-foreground">
              <div className="font-medium text-foreground/85">
                Cennik modeli (USD za 1 mln tokenów, plik lib/si-msk/pricing.ts)
              </div>
              {Object.entries(data.prices).map(([k, p]) => (
                <div key={k}>
                  {p.label}: wejście ${p.input}, wyjście ${p.output}
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  )
}
