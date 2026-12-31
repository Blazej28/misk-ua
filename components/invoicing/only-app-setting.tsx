'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, BadgeCheck, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { api } from './api'

interface OnlyApp {
  only_this_app: boolean
  since: string | null
  archived: number
  outside: number
}

const fmtDate = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(APP_LOCALE) : '')

/**
 * „Fakturuję tylko w MiSKa”: po przeniesieniu historii z poprzedniego programu.
 * Zmienia: numeracja idzie dalej od ostatniej faktury z poprzedniego programu (także z archiwum),
 * a faktury sprzedaży, które pojawią się w KSeF spoza MiSKa, oznaczamy jako „spoza MiSKa”.
 * Zawsze można wyłączyć.
 */
export function OnlyAppSetting({
  companyId,
  compact,
  onChange,
}: {
  companyId: string
  compact?: boolean
  onChange?: (on: boolean) => void
}) {
  const [data, setData] = useState<OnlyApp | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await api<OnlyApp>(`/api/invoicing/settings/only-app?company_id=${encodeURIComponent(companyId)}`))
    } catch {
      setData(null)
    }
  }, [companyId])
  useEffect(() => {
    load()
  }, [load])

  const toggle = async (enabled: boolean) => {
    setSaving(true)
    try {
      await api('/api/invoicing/settings/only-app', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, enabled }),
      })
      toast.success(enabled ? 'Od teraz fakturujesz tylko w MiSKa' : 'Wyłączono: możesz znów używać innego programu')
      onChange?.(enabled)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setSaving(false)
    }
  }

  if (!data) return null
  const on = data.only_this_app
  return (
    <Card
      className={
        on
          ? 'border-2 border-emerald-500/60 bg-emerald-50/60 shadow-sm dark:bg-emerald-950/20'
          : 'border-2 border-primary/50 bg-primary/5 shadow-sm'
      }
    >
      <CardHeader className={compact ? 'pb-2' : undefined}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                on ? 'bg-emerald-700 text-white' : 'bg-primary/15 text-primary'
              }`}
            >
              <BadgeCheck className="h-6 w-6" />
            </span>
            <div className="space-y-1">
              <CardTitle className="text-lg font-semibold">Fakturuję tylko w MiSKa</CardTitle>
              <CardDescription className="text-sm">
                {on
                  ? `Włączone od ${fmtDate(data.since)}. Nie używasz już innego programu do faktur.`
                  : 'Włącz, gdy przeniesiesz historię faktur i nie będziesz już wystawiać faktur w innym programie.'}
              </CardDescription>
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-full border bg-background px-4 py-2 shadow-sm">
            {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            <span className={`text-sm font-semibold ${on ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>
              {on ? 'Włączone' : 'Wyłączone'}
            </span>
            <Switch
              checked={on}
              disabled={saving}
              onCheckedChange={toggle}
              aria-label="Fakturuję tylko w MiSKa"
              className="scale-125 data-[state=checked]:bg-emerald-600"
            />
          </label>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!compact && (
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Numeracja faktur idzie dalej od ostatniej faktury z poprzedniego programu, także tej sprzed KSeF.</li>
            <li>
              Faktura sprzedaży, która pojawi się w KSeF, a nie została wystawiona w MiSKa, dostaje znacznik „spoza
              MiSKa”.
            </li>
            <li>
              Historia z poprzedniego programu zostaje na liście Sprzedaż (znacznik „import”), razem z wpłatami i
              kaucjami.
            </li>
            <li>Możesz to wyłączyć w każdej chwili, np. gdy wrócisz do innego programu.</li>
          </ul>
        )}
        {on && data.outside > 0 && (
          <p className="flex items-start gap-2 rounded-md bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              W KSeF jest {data.outside} faktur sprzedaży z {fmtDate(data.since)} lub później, wystawionych poza MiSKa.{' '}
              <Link href="/invoices?tab=sales" className="underline">
                Zobacz faktury
              </Link>
            </span>
          </p>
        )}
        {!on && data.archived === 0 && !compact && (
          <p className="text-xs text-muted-foreground">
            Najpierw przenieś historię faktur:{' '}
            <Link href="/invoices/import" className="underline">
              Przenieś z innego programu
            </Link>
            .
          </p>
        )}
      </CardContent>
    </Card>
  )
}
