'use client'

import { useProgramPaths } from '@/lib/platform/program-paths'
import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Loader2,
  Receipt,
  RefreshCw,
  Repeat,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PricingForm } from '@/components/billing/pricing-form'
import { CostCalculator } from '@/components/billing/cost-calculator'
import type { UsagePricing } from '@/lib/billing/pricing'
import { prevMonthIso } from '@/lib/utils'

interface Usage {
  subscription: number
  sales_invoices: number
  ksef_invoices: number
  cost_invoices: number
  whatsapp_in: number
  whatsapp_out: number
  whatsapp_notification: number
  whatsapp_marketing: number
  ai_tokens: number
  storage_bytes: number
}
interface Row {
  company: { id: string; name: string; nip: string | null }
  usage: Usage
  amount: number | null
  schedule: { id: string; name: string; active: boolean; next_run: string } | null
}
interface Overview {
  month: string
  seller: { id: string; name: string; nip: string | null } | null
  rows: Row[]
}

const thisMonth = () => new Date().toISOString().slice(0, 7)
const shiftMonth = (m: string, delta: number) => {
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(Date.UTC(y, mo - 1 + delta, 1))
  return d.toISOString().slice(0, 7)
}
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString(APP_LOCALE, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
const pl = (n: number) => n.toLocaleString(APP_LOCALE)
const mb = (b: number) =>
  b <= 0
    ? '0'
    : b < 1024 * 1024
      ? '<1 MB'
      : `${(b / 1024 / 1024).toLocaleString(APP_LOCALE, { maximumFractionDigits: 1 })} MB`

/**
 * Rozliczenia aplikacji (superadmin): firma Goldfish wystawia faktury wszystkim firmom w aplikacji.
 * Tu jest cennik zużycia, licznik każdej firmy w miesiącu i skróty do faktur cyklicznych.
 */
export default function BillingOverviewPage() {
  const P = useProgramPaths()
  const [month, setMonth] = useState(thisMonth())
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(false)
  const [suggested, setSuggested] = useState<Partial<UsagePricing> | null>(null)
  const [calcOpen, setCalcOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await fetch(`/api/billing/overview?month=${month}`, { cache: 'no-store' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || `Błąd ${r.status}`)
      setData(j)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [month])
  useEffect(() => {
    load()
  }, [load])

  const seller = data?.seller ?? null
  const totals = (data?.rows ?? []).reduce(
    (a, r) => ({
      wa:
        a.wa + r.usage.whatsapp_in + r.usage.whatsapp_out + r.usage.whatsapp_notification + r.usage.whatsapp_marketing,
      tokens: a.tokens + r.usage.ai_tokens,
      amount: a.amount + (r.amount ?? 0),
    }),
    { wa: 0, tokens: 0, amount: 0 },
  )

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 text-foreground md:p-8">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <Link
            href={P.href('/nimda')}
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Panel
          </Link>
          <h1 className="text-2xl font-bold">Rozliczenia aplikacji</h1>
          <p className="text-sm text-muted-foreground">
            {seller ? (
              <>
                Wystawca: <span className="text-foreground">{seller.name}</span>
                {seller.nip ? ` · NIP ${seller.nip}` : ''}
              </>
            ) : (
              'Nie znaleziono firmy wystawiającej faktury za MiSK w aplikacji'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex h-9 items-center rounded-md border border-border bg-card"
            role="group"
            aria-label="Miesiąc"
          >
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-foreground/85 hover:text-foreground"
              onClick={() => setMonth(shiftMonth(month, -1))}
              aria-label="Poprzedni miesiąc"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-[9.5rem] px-1 text-center text-sm font-medium capitalize text-foreground tabular-nums">
              {monthLabel(month)}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-foreground/85 hover:text-foreground disabled:opacity-30"
              onClick={() => setMonth(shiftMonth(month, 1))}
              disabled={month >= thisMonth()}
              aria-label="Następny miesiąc"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMonth(month === thisMonth() ? prevMonthIso() : thisMonth())}
            className="border-border bg-card"
          >
            {month === thisMonth() ? 'Poprzedni miesiąc' : 'Bieżący miesiąc'}
          </Button>
          <Button variant="outline" size="sm" onClick={load} className="border-border bg-card">
            <RefreshCw className="mr-2 h-4 w-4" /> Odśwież
          </Button>
          {seller && (
            <Button variant="outline" size="sm" asChild className="border-border bg-card">
              <Link href={`/invoices/recurring?firma=${seller.id}`}>
                <Repeat className="mr-2 h-4 w-4" /> Faktury cykliczne wystawcy
              </Link>
            </Button>
          )}
        </div>
      </div>

      {seller && (
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="mb-1 text-sm font-medium">Cennik aplikacji {seller.name}</p>
          <p className="mb-3 text-xs text-muted-foreground">
            Jedno miejsce na wszystkie ceny netto. Zmiana działa od następnej wystawionej faktury; faktury za poprzednie
            okresy zostają bez zmian.
          </p>
          <PricingForm companyId={seller.id} onSaved={load} suggested={suggested} />
        </div>
      )}

      {seller && (
        <div className="rounded-lg border border-border bg-card p-4">
          <button
            type="button"
            className="flex w-full items-center justify-between text-left text-sm font-medium"
            onClick={() => setCalcOpen(o => !o)}
            aria-expanded={calcOpen}
          >
            <span className="inline-flex items-center gap-2">
              <Calculator className="h-4 w-4 text-muted-foreground" /> Kalkulator cennika z kosztów aplikacji
            </span>
            <ChevronDown
              className={`h-4 w-4 text-muted-foreground transition-transform ${calcOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {calcOpen && (
            <div className="mt-4">
              <CostCalculator
                onApply={p => {
                  setSuggested({ ...p })
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              />
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          ['Wiadomości WhatsApp', pl(totals.wa)],
          ['Tokeny AI', pl(totals.tokens)],
          ['Zużycie do zafakturowania (netto)', `${totals.amount.toFixed(2)} zł`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-semibold">{value}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-card text-left text-xs text-muted-foreground">
            <tr>
              <th className="min-w-[200px] px-3 py-2">Firma</th>
              <th className="whitespace-nowrap px-3 py-2 text-right tabular-nums">Abonament</th>
              <th className="whitespace-nowrap px-3 py-2 text-right tabular-nums">Faktury sprzedaży</th>
              <th className="whitespace-nowrap px-3 py-2 text-right tabular-nums">Z KSeF</th>
              <th className="whitespace-nowrap px-3 py-2 text-right tabular-nums">Kosztowe OCR</th>
              <th className="whitespace-nowrap px-3 py-2 text-right tabular-nums">WhatsApp odebrane</th>
              <th
                className="whitespace-nowrap px-3 py-2 text-right tabular-nums"
                title="w rozmowie / powiadomienia / marketing"
              >
                WhatsApp wysłane
              </th>
              <th className="whitespace-nowrap px-3 py-2 text-right tabular-nums">Tokeny AI</th>
              <th className="whitespace-nowrap px-3 py-2 text-right tabular-nums">Dokumenty</th>
              <th className="whitespace-nowrap px-3 py-2 text-right tabular-nums">Zużycie netto</th>
              <th className="whitespace-nowrap px-3 py-2">Faktura cykliczna</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={11} className="p-6 text-center text-muted-foreground">
                  <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Liczenie zużycia…
                </td>
              </tr>
            ) : (
              (data?.rows ?? []).map(r => (
                <tr key={r.company.id} className="border-t border-border">
                  <td className="px-3 py-2">
                    <p className="line-clamp-2 font-medium" title={r.company.name}>
                      {r.company.name}
                    </p>
                    {r.company.nip && <p className="text-xs text-muted-foreground">NIP {r.company.nip}</p>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    {r.usage.subscription ? 'tak' : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pl(r.usage.sales_invoices)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pl(r.usage.ksef_invoices)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pl(r.usage.cost_invoices)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pl(r.usage.whatsapp_in)}</td>
                  <td
                    className="whitespace-nowrap px-3 py-2 text-right tabular-nums"
                    title="w rozmowie / powiadomienia / marketing"
                  >
                    {pl(r.usage.whatsapp_out)}
                    {r.usage.whatsapp_notification + r.usage.whatsapp_marketing > 0 &&
                      ` / ${pl(r.usage.whatsapp_notification)} / ${pl(r.usage.whatsapp_marketing)}`}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{pl(r.usage.ai_tokens)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{mb(r.usage.storage_bytes)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                    {r.amount === null ? '—' : `${r.amount.toFixed(2)} zł`}
                  </td>
                  <td className="px-3 py-2">
                    {r.company.id === seller?.id ? (
                      <span className="text-xs text-muted-foreground">wystawca</span>
                    ) : r.schedule ? (
                      <Badge variant={r.schedule.active ? 'secondary' : 'outline'}>
                        {r.schedule.active ? `następna ${r.schedule.next_run}` : 'wstrzymana'}
                      </Badge>
                    ) : seller && r.company.nip ? (
                      <Button variant="outline" size="sm" asChild className="h-7 border-border bg-card text-xs">
                        <Link
                          href={`/invoices/new?firma=${seller.id}&nabywca=${(r.company.nip || '').replace(/\D/g, '')}`}
                        >
                          <FilePlus2 className="mr-1 h-3.5 w-3.5" /> Wystaw abonament
                        </Link>
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">brak NIP</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex gap-3 rounded-lg border border-border bg-card p-4 text-sm text-foreground/85">
        <Receipt className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
        <p>
          Jak to działa: wystaw firmie pierwszą fakturę („Wystaw abonament”), potem na tej fakturze kliknij
          „Cyklicznie”. Firma-nabywca jest podpowiadana po NIP, a każda kolejna faktura dolicza abonament i zużycie z
          poprzedniego miesiąca według cennika powyżej, więc abonamentu nie wpisuj już osobno na fakturze wzorcowej.
          Konta demo nie płacą abonamentu. Powiadomienia i marketing WhatsApp liczą się tylko z wiadomości wysłanych
          jako płatny szablon Meta; dziś aplikacja wysyła wyłącznie odpowiedzi w rozmowie.
        </p>
      </div>
    </div>
  )
}
