'use client'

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

const fmtDate = (d: string | null) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('pl-PL') : '')

/**
 * „Fakturuję tylko w MiSKA”: po przeniesieniu historii z poprzedniego programu.
 * Zmienia: numeracja idzie dalej od ostatniej faktury z poprzedniego programu (także z archiwum),
 * a faktury sprzedaży, które pojawią się w KSeF spoza MiSKA, oznaczamy jako „spoza MiSKA”.
 * Zawsze można wyłączyć.
 */
export function OnlyAppSetting({ companyId, compact, onChange }: { companyId: string; compact?: boolean; onChange?: (on: boolean) => void }) {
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
      await api('/api/invoicing/settings/only-app', { method: 'POST', body: JSON.stringify({ company_id: companyId, enabled }) })
      toast.success(enabled ? 'Od teraz fakturujesz tylko w MiSKA' : 'Wyłączono: możesz znów używać innego programu')
      onChange?.(enabled)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać')
    } finally {
      setSaving(false)
    }
  }

  if (!data) return null
  return (
    <Card className={data.only_this_app ? 'border-emerald-500/40' : undefined}>
      <CardHeader className={compact ? 'pb-2' : undefined}>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              {data.only_this_app && <BadgeCheck className="h-5 w-5 text-emerald-600" />}
              Fakturuję tylko w MiSKA
            </CardTitle>
            <CardDescription>
              {data.only_this_app
                ? `Włączone od ${fmtDate(data.since)}. Nie używasz już innego programu do faktur.`
                : 'Włącz, gdy przeniesiesz historię faktur i nie będziesz już wystawiać faktur w innym programie.'}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            <Switch checked={data.only_this_app} disabled={saving} onCheckedChange={toggle} aria-label="Fakturuję tylko w MiSKA" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!compact && (
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Numeracja faktur idzie dalej od ostatniej faktury z poprzedniego programu, także tej sprzed KSeF.</li>
            <li>Faktura sprzedaży, która pojawi się w KSeF, a nie została wystawiona w MiSKA, dostaje znacznik „spoza MiSKA”.</li>
            <li>Historia z poprzedniego programu zostaje na liście Sprzedaż (znacznik „import”), razem z wpłatami i kaucjami.</li>
            <li>Możesz to wyłączyć w każdej chwili, np. gdy wrócisz do innego programu.</li>
          </ul>
        )}
        {data.only_this_app && data.outside > 0 && (
          <p className="flex items-start gap-2 rounded-md bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              W KSeF jest {data.outside} faktur sprzedaży z {fmtDate(data.since)} lub później, wystawionych poza MiSKA.{' '}
              <Link href="/invoices?tab=sales" className="underline">
                Zobacz faktury
              </Link>
            </span>
          </p>
        )}
        {!data.only_this_app && data.archived === 0 && !compact && (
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
