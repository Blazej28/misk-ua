'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { WhatsAppTemplatesCard } from '@/components/nimda/whatsapp-templates-card'
import type { WhatsAppCostReport } from '@/lib/whatsapp/meta-costs'

/**
 * Panel superadmina → „WhatsApp: wiadomości i koszty”: ile wiadomości przeszło przez numer MiSKi
 * (nasza baza i Meta) i ile Meta za nie liczy – kategorie cennika, płatne i bezpłatne, firmy.
 */

const thisMonth = () => new Date().toISOString().slice(0, 7)
const shiftMonth = (m: string, delta: number) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1 + delta, 1)).toISOString().slice(0, 7)
}
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString(APP_LOCALE, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
const num = (n: number) => n.toLocaleString(APP_LOCALE)
const money = (n: number, cur: string, d = 2) =>
  `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: d, maximumFractionDigits: Math.max(d, 4) })} ${cur === 'PLN' ? 'zł' : cur}`
const zl = (n: number) => money(n, 'PLN')

function Card({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

export default function NimdaWhatsAppCostsPage() {
  const [month, setMonth] = useState(thisMonth)
  const [data, setData] = useState<WhatsAppCostReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (m: string) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/nimda/whatsapp-koszty?month=${m}`, { cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Nie udało się pobrać danych')
      setData(json as WhatsAppCostReport)
    } catch (e) {
      setError((e as Error).message)
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(month)
  }, [month, load])

  const meta = data?.meta

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <Link href="/nimda" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="h-4 w-4" /> Panel
      </Link>
      <div>
        <h1 className="text-2xl font-semibold">WhatsApp: wiadomości i koszty</h1>
        <p className="text-sm text-muted-foreground">
          Wiadomości przez numer MiSKi{data?.number ? ` (${data.number})` : ''} w miesiącu: z naszej bazy i według Meta,
          z kosztem, który Meta nalicza. Od 1.10.2026 odpowiedzi w ciągu 24 godzin są bezpłatne tylko do 1000 w miesiącu
          na numer; kolejne odpowiedzi i powiadomienia kosztują 0,0122 USD, wiadomości marketingowe 0,0366 USD (odbiorca
          w Polsce). Koszt Meta jest też w „Koszt własny MiSK” (koszty wspólne).
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            aria-label="Poprzedni miesiąc"
            onClick={() => setMonth(m => shiftMonth(m, -1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-40 text-center font-medium">{monthLabel(month)}</span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Następny miesiąc"
            disabled={month >= thisMonth()}
            onClick={() => setMonth(m => shiftMonth(m, 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <Button variant="outline" onClick={() => void load(month)} disabled={loading}>
          {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 h-4 w-4" />}
          Odśwież
        </Button>
      </div>

      <WhatsAppTemplatesCard />

      {error && <p className="text-sm text-destructive">{error}</p>}

      {data && meta && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Card
              label="Odebrane (nasza baza)"
              value={num(data.ours.incoming)}
              hint={`numerów: ${num(data.ours.phones)}`}
            />
            <Card label="Wysłane (nasza baza)" value={num(data.ours.outgoing)} />
            <Card
              label="Wysłane wg Meta"
              value={meta.sent === null ? '—' : num(meta.sent)}
              hint={meta.delivered === null ? undefined : `dostarczone: ${num(meta.delivered)}`}
            />
            <Card
              label="Koszt Meta"
              value={meta.configured && !meta.error ? zl(meta.cost_pln) : '—'}
              hint={
                meta.configured && !meta.error
                  ? `${money(meta.cost, meta.currency)} · płatnych ${num(meta.paid)}, bezpłatnych ${num(meta.free)}`
                  : undefined
              }
            />
          </div>

          {!meta.configured && (
            <p className="text-sm text-amber-700">
              Brak META_WA_BUSINESS_ACCOUNT_ID albo META_WA_ACCESS_TOKEN w Vercelu – dane Meta są niedostępne.
            </p>
          )}
          {meta.error && <p className="text-sm text-amber-700">Meta nie odpowiedziała: {meta.error}</p>}

          <section className="rounded-lg border">
            <div className="border-b p-3 text-sm font-medium">Kategorie cennika Meta</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">Kategoria</th>
                    <th className="p-2 text-right">Wiadomości</th>
                    <th className="p-2 text-right">Płatne</th>
                    <th className="p-2 text-right">Bezpłatne</th>
                    <th className="p-2 text-right">Koszt ({meta.currency === 'PLN' ? 'zł' : meta.currency})</th>
                    <th className="p-2 text-right">zł</th>
                  </tr>
                </thead>
                <tbody>
                  {meta.categories.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-3 text-center text-muted-foreground">
                        Brak danych od Meta za ten miesiąc.
                      </td>
                    </tr>
                  )}
                  {meta.categories.map(c => (
                    <tr key={c.category} className="border-t">
                      <td className="p-2">{c.label}</td>
                      <td className="p-2 text-right">{num(c.volume)}</td>
                      <td className="p-2 text-right">{num(c.paid)}</td>
                      <td className="p-2 text-right">{num(c.free)}</td>
                      <td className="p-2 text-right">{money(c.cost, meta.currency)}</td>
                      <td className="p-2 text-right">{zl(c.cost * meta.rate_pln)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-lg border">
            <div className="border-b p-3 text-sm font-medium">Firmy</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">Firma</th>
                    <th className="p-2 text-right">Odebrane</th>
                    <th className="p-2 text-right">Wysłane</th>
                    <th className="p-2 text-right" title="Koszt Meta podzielony wg udziału w wiadomościach wysłanych">
                      Część kosztu (szacunek)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.companies.length === 0 && (
                    <tr>
                      <td colSpan={4} className="p-3 text-center text-muted-foreground">
                        Brak wiadomości w tym miesiącu.
                      </td>
                    </tr>
                  )}
                  {data.companies.map(c => (
                    <tr key={c.company_id ?? '-'} className="border-t">
                      <td className="p-2">{c.name}</td>
                      <td className="p-2 text-right">{num(c.incoming)}</td>
                      <td className="p-2 text-right">{num(c.outgoing)}</td>
                      <td className="p-2 text-right">{zl(c.est_cost_pln)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
