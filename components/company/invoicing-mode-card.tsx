'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { FileDown, FilePlus2, RefreshCw } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { INVOICING_MODE_LABELS, type InvoicingMode } from '@/lib/ksef/inbox-types'
import { cn } from '@/lib/utils'

interface State {
  invoicing_mode: InvoicingMode
  integration: {
    connection_status: string
    auto_sync_enabled: boolean
    auto_sync_days_back: number
    last_auto_sync_at: string | null
    last_auto_sync_status: string | null
    last_auto_sync_message: string | null
  } | null
}

/**
 * Karta klienta: „sam fakturuje w innym programie” / „wystawia w SuperKsięgowej”
 * + ustawienia automatycznego pobierania z KSeF.
 */
export function InvoicingModeCard({ companyId, canEdit = true }: { companyId: string; canEdit?: boolean }) {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    const res = await fetch(`/api/companies/${companyId}/invoicing-mode`, { cache: 'no-store' })
    const json = await res.json()
    if (!res.ok) setError([json.error, json.hint].filter(Boolean).join(' — '))
    else {
      setError(null)
      setState(json)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId])

  const save = async (body: Record<string, unknown>, msg: string) => {
    setSaving(true)
    const res = await fetch(`/api/companies/${companyId}/invoicing-mode`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) {
      toast.error(json.error ?? 'Nie udało się zapisać')
      return
    }
    toast.success(msg)
    load()
  }

  return (
    <Card id="ksef">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Faktury i KSeF</CardTitle>
        <CardDescription>Jak ten klient wystawia faktury</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {!state && !error && <p className="text-sm text-muted-foreground">Ładowanie…</p>}
        {state && (
          <>
            <div role="radiogroup" className="space-y-2">
              {(Object.keys(INVOICING_MODE_LABELS) as InvoicingMode[]).map(m => {
                const Icon = m === 'external' ? FileDown : FilePlus2
                const active = state.invoicing_mode === m
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={!canEdit || saving || active}
                    onClick={() =>
                      save({ invoicing_mode: m }, `Zapisano: ${INVOICING_MODE_LABELS[m].title.toLowerCase()}`)
                    }
                    className={cn(
                      'flex w-full gap-3 rounded-lg border p-3 text-left transition disabled:cursor-default',
                      active ? 'border-primary bg-primary/5' : 'hover:border-foreground/30',
                    )}
                  >
                    <Icon
                      className={cn('mt-0.5 h-4 w-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')}
                    />
                    <span>
                      <span className="block text-sm font-medium">{INVOICING_MODE_LABELS[m].title}</span>
                      <span className="block text-xs text-muted-foreground">{INVOICING_MODE_LABELS[m].text}</span>
                    </span>
                  </button>
                )
              })}
            </div>

            {state.integration ? (
              <div className="space-y-3 border-t pt-4">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="auto-sync" className="text-sm">
                    Pobieraj z KSeF codziennie
                  </Label>
                  <Switch
                    id="auto-sync"
                    checked={state.integration.auto_sync_enabled}
                    disabled={!canEdit || saving}
                    onCheckedChange={v =>
                      save(
                        { auto_sync_enabled: v },
                        v ? 'Włączono automatyczne pobieranie' : 'Wyłączono automatyczne pobieranie',
                      )
                    }
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <Label className="text-sm text-muted-foreground">Zakres przy każdym pobraniu</Label>
                  <Select
                    value={String(state.integration.auto_sync_days_back)}
                    disabled={!canEdit || saving}
                    onValueChange={v => save({ auto_sync_days_back: Number(v) }, 'Zapisano zakres')}
                  >
                    <SelectTrigger aria-label="Zakres przy każdym pobraniu" className="h-8 w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[3, 7, 14, 30, 90].map(d => (
                        <SelectItem key={d} value={String(d)}>
                          {d} dni wstecz
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <p className="text-xs text-muted-foreground">
                  Ostatnie pobranie:{' '}
                  {state.integration.last_auto_sync_at
                    ? new Date(state.integration.last_auto_sync_at).toLocaleString(APP_LOCALE)
                    : 'jeszcze nie było'}
                  {state.integration.last_auto_sync_status && state.integration.last_auto_sync_status !== 'ok'
                    ? ` · ${state.integration.last_auto_sync_message ?? state.integration.last_auto_sync_status}`
                    : ''}
                </p>
                <Button variant="outline" size="sm" className="w-full" asChild>
                  <Link href="/ksef">
                    <RefreshCw className="mr-2 h-4 w-4" /> Faktury z KSeF
                  </Link>
                </Button>
              </div>
            ) : (
              <p className="border-t pt-4 text-xs text-muted-foreground">
                Klient nie ma jeszcze integracji KSeF.{' '}
                <Link href="/integrations/ksef" className="text-primary hover:underline">
                  Skonfiguruj
                </Link>
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
