'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, BarChart3, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { useApp } from '@/lib/context'
import { currentMonth, monthLabel, shiftMonth } from '@/lib/months'
import { InfoTip } from '@/components/personal/info-tip'

interface UsageCounts {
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

const ROWS: { key: keyof UsageCounts; label: string; hint?: string }[] = [
  { key: 'sales_invoices', label: 'Wystawione faktury sprzedaży' },
  { key: 'ksef_invoices', label: 'Faktury pobrane z KSeF' },
  { key: 'cost_invoices', label: 'Faktury kosztowe odczytane ze zdjęć i PDF (AI)' },
  { key: 'whatsapp_in', label: 'WhatsApp: wiadomości od Ciebie i zespołu' },
  { key: 'whatsapp_out', label: 'WhatsApp: odpowiedzi MiSKi' },
  { key: 'whatsapp_notification', label: 'WhatsApp: powiadomienia i przypomnienia' },
  { key: 'whatsapp_marketing', label: 'WhatsApp: wiadomości marketingowe' },
  { key: 'ai_tokens', label: 'Praca AI (tokeny)', hint: 'Odczyt dokumentów, rozmowy z MiSKą, podpowiedzi kategorii' },
  { key: 'storage_bytes', label: 'Miejsce na dokumenty' },
]

const fmt = (key: keyof UsageCounts, v: number) => {
  if (key === 'storage_bytes') return `${(v / 1024 ** 3).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })} GB`
  if (key === 'ai_tokens') return `${(v / 1000).toLocaleString(APP_LOCALE, { maximumFractionDigits: 1 })} tys.`
  return v.toLocaleString(APP_LOCALE)
}

/** Ustawienia › Zużycie: ile firma wykorzystała w miesiącu (faktury, KSeF, OCR, WhatsApp, AI, miejsce). */
export default function UsagePage() {
  const { activeCompany } = useApp()
  const [month, setMonth] = useState(currentMonth())
  const [usage, setUsage] = useState<UsageCounts | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!activeCompany?.id) return
    let off = false
    setLoading(true)
    setError(null)
    fetch(`/api/billing/usage?company_id=${encodeURIComponent(activeCompany.id)}&month=${month}`, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'Nie udało się wczytać zużycia')
        if (!off) setUsage(j.usage)
      })
      .catch(e => !off && setError((e as Error).message))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [activeCompany?.id, month])

  const isCurrent = month === currentMonth()

  return (
    <div className="flex-1 space-y-6 p-4 sm:p-6">
      <div>
        <Link
          href="/settings"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Ustawienia
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <BarChart3 className="h-6 w-6 text-primary" /> Zużycie
          <InfoTip icon="help" label="Co tu widać?">
            Ile firma wykorzystała w wybranym miesiącu.
          </InfoTip>
        </h1>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">{monthLabel(month)}</CardTitle>
            <CardDescription>{isCurrent ? 'Stan na dziś, liczony na bieżąco.' : 'Cały miesiąc.'}</CardDescription>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              aria-label="Poprzedni miesiąc"
              onClick={() => setMonth(m => shiftMonth(m, -1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Następny miesiąc"
              disabled={isCurrent}
              onClick={() => setMonth(m => shiftMonth(m, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {loading && !usage ? (
            <div className="flex h-32 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : usage ? (
            <Table>
              <TableBody>
                {ROWS.map(r => (
                  <TableRow key={r.key}>
                    <TableCell>
                      <p className="font-medium">{r.label}</p>
                      {r.hint && <p className="text-xs text-muted-foreground">{r.hint}</p>}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {fmt(r.key, Number(usage[r.key]) || 0)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
