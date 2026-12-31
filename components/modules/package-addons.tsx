'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check, Loader2, PackagePlus } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { APP_LOCALE } from '@/lib/country'
import { addonsPrice } from '@/lib/modules/addons'
import type { AddonItem, AddonsView } from '@/lib/modules/addons-server'
import { refreshCompanyAccess } from '@/lib/use-company-access'
import { cn } from '@/lib/utils'

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(APP_LOCALE, { timeZone: 'UTC' })

/** Cena zestawów w jednym zdaniu (kreator firmy, Pakiet MiSK). */
export const ADDON_PRICES_LINE = `1 moduł ${addonsPrice(1)} грн, 3 moduły ${addonsPrice(3)} грн, 5 modułów ${addonsPrice(5)} грн netto miesięcznie`

function status(i: AddonItem): { label: string; className: string } {
  const green = 'border-emerald-600 text-emerald-800 dark:text-emerald-300'
  if (i.state === 'ended') return { label: 'Wyłączony', className: 'text-muted-foreground' }
  if (i.included) return { label: 'W cenie pakietu', className: green }
  if (i.state === 'paid') return { label: 'Płatny', className: green }
  if (i.state === 'accepted') return { label: `Płatny od ${day(i.paid_from!)}`, className: green }
  return {
    label: `Za darmo do ${day(i.trial_until)}`,
    className: 'border-amber-500 text-amber-800 dark:text-amber-300',
  }
}

/** Ustawienia → Pakiet MiSK → „Dodatkowe moduły”: darmowy okres, zgoda na opłatę i wyłączanie. */
export function PackageAddons({
  companyId,
  addons,
  canEdit,
  onChange,
}: {
  companyId: string
  addons: AddonsView
  canEdit: boolean
  onChange: (a: AddonsView) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  if (!addons.offered.length && !addons.items.length) return null

  const act = async (i: AddonItem, action: 'accept' | 'stop') => {
    setBusy(`${action}:${i.key}`)
    try {
      const r = await fetch('/api/pakiet/moduly', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, module: i.key, action }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Nie udało się zapisać')
      refreshCompanyAccess(companyId)
      onChange(j.addons)
      toast.success(action === 'accept' ? `Zostajesz z modułem: ${i.label}` : `Wyłączono: ${i.label}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const active = addons.items.filter(i => !i.included && (i.state === 'accepted' || i.state === 'paid')).length

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PackagePlus className="size-5 text-primary" aria-hidden /> Dodatkowe moduły
        </CardTitle>
        <CardDescription>
          Moduły spoza Twojego pakietu sprawdzasz 2 miesiące za darmo. Potem {ADDON_PRICES_LINE}. Płacisz tylko za te,
          przy których klikniesz „Zostaję z modułem”. Pozostałe same się wyłączą, a dane zostaną.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {addons.items.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {addons.items.map(i => {
              const s = status(i)
              const next = i.included ? 0 : addonsPrice(active + 1) - addonsPrice(active)
              return (
                <li key={i.key} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{i.label}</span>
                    <Badge variant="outline" className={cn(s.className)}>
                      {s.label}
                    </Badge>
                  </div>
                  {canEdit && !i.included && (
                    <div className="flex flex-wrap items-center gap-2">
                      {(i.state === 'trial' || i.state === 'ended') && (
                        <Button size="sm" disabled={!!busy} onClick={() => act(i, 'accept')}>
                          {busy === `accept:${i.key}` ? <Loader2 className="animate-spin" /> : <Check />}
                          {i.state === 'trial' ? 'Zostaję z modułem' : 'Włącz znowu'}
                          {next > 0 ? ` (+${next} грн)` : next < 0 ? ` (${next} грн, taniej w zestawie)` : ''}
                        </Button>
                      )}
                      {i.state !== 'ended' && (
                        <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => act(i, 'stop')}>
                          {busy === `stop:${i.key}` && <Loader2 className="animate-spin" />}
                          Wyłącz
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {active > 0 && (
          <p className="font-medium">{`Razem za dodatkowe moduły: ${addons.monthly} грн netto miesięcznie`}</p>
        )}
        <p className="text-sm text-muted-foreground">
          Opłata zaczyna się od pierwszego pełnego miesiąca po darmowym okresie. Za miesiąc, w którym wyłączysz płatny
          moduł, płacisz w całości.
        </p>
        {addons.offered.length > 0 && (
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/program">Wybierz moduły</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
