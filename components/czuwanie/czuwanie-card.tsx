'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { aboutPln, alertFacts, missingTotal, newInvoiceHref, type CzuwanieAlert } from '@/lib/czuwanie/core'
import { monthLabelPl } from '@/lib/ksef/booking-month'
import { AskClientButton, MiskaFace, MonthStrip, postCzuwanie } from './czuwanie-parts'

/** Tyle propozycji widać od razu, reszta pod „Pokaż pozostałe”. */
const FIRST = 3

/**
 * „MiSKa proponuje” (do 30.12.2026 „MiSKa czuwa”): stały odbiorca bez faktury sprzedaży albo z wyraźnie mniejszą
 * liczbą faktur niż zwykle. Zamiast opisu: nazwa, kwota, pasek miesięcy i jeden przycisk – klient wystawia kopię
 * ostatniej faktury (mode client, Panel klienta), księgowa pyta klienta (mode accountant, Rozliczenie miesiąca).
 * Karta pokazuje się tylko, gdy jest co zaproponować. Schowanie tylko u siebie: menu „⋯” albo Ustawienia programu.
 */
export function CzuwanieCard({
  companyId,
  mode,
  month: fixedMonth,
}: {
  companyId: string | null | undefined
  mode: 'client' | 'accountant'
  month?: string
}) {
  const [data, setData] = useState<{ month: string; alerts: CzuwanieAlert[]; accountant: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)

  const load = useCallback(async () => {
    if (!companyId) return null
    const qs = new URLSearchParams({ company_id: companyId })
    if (fixedMonth) qs.set('month', fixedMonth)
    else if (mode === 'client') qs.set('for', 'client')
    const r = await fetch(`/api/czuwanie?${qs}`).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    return d
      ? { month: d.month as string, alerts: (d.alerts ?? []) as CzuwanieAlert[], accountant: !!d.accountant }
      : null
  }, [companyId, fixedMonth, mode])

  useEffect(() => {
    let off = false
    setData(null)
    setAll(false)
    void load().then(d => !off && setData(d))
    return () => {
      off = true
    }
  }, [load])

  if (!companyId || !data?.alerts.length) return null
  const { month, alerts } = data

  const change = async (payload: Record<string, unknown>, undo: Record<string, unknown>, done: string) => {
    setBusy(true)
    const base = { company_id: companyId, month }
    const ok = await postCzuwanie({ ...base, ...payload })
    if (ok) {
      setData(await load())
      toast.success(done, {
        action: {
          label: 'Cofnij',
          onClick: async () => {
            if (await postCzuwanie({ ...base, ...undo })) setData(await load())
          },
        },
      })
    }
    setBusy(false)
  }
  const dismiss = (a: CzuwanieAlert, always: boolean) => {
    const what = { kind: a.kind, key: a.key, name: a.name, always }
    return change(
      { action: 'dismiss', ...what },
      { action: 'restore', ...what },
      always ? 'Nie zapytam więcej o tego odbiorcę' : 'W tym miesiącu bez tej faktury',
    )
  }
  const turnOff = () =>
    change(
      { action: 'settings', off: true },
      { action: 'settings', off: false },
      'Schowane tylko u Ciebie. Włączysz w Ustawieniach programu.',
    )

  const client = mode === 'client'
  const total = missingTotal(alerts)
  const shown = all ? alerts : alerts.slice(0, FIRST)

  return (
    <Card className="gap-0 overflow-hidden py-0" data-tour="miska-proponuje">
      <div className="flex items-center gap-3 bg-primary/[0.06] px-4 py-3 sm:px-5">
        <MiskaFace />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted-foreground">
            <span>MiSKa proponuje</span> · <span>{monthLabelPl(`${month}-01`)}</span>
          </p>
          <h2 className="text-base font-semibold leading-snug sm:text-lg">
            {client
              ? alerts.length === 1
                ? 'Wystawić jeszcze tę fakturę?'
                : 'Wystawić jeszcze te faktury?'
              : 'Zapytać klienta o te faktury?'}
          </h2>
        </div>
        {total >= 1 && (
          <p className="shrink-0 text-right leading-tight">
            <span className="block text-xs text-muted-foreground">razem ok.</span>
            <span className="font-bold tabular-nums sm:text-lg">{aboutPln(total)}</span>
          </p>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Opcje propozycji MiSKi" disabled={busy}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={turnOff}>Nie pokazuj mi propozycji w tej firmie</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div>
        <ul className="divide-y">
          {shown.map((a, i) => (
            <li key={`${a.kind}|${a.key}`} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate font-semibold" title={a.name} data-no-i18n>
                  {a.name}
                </p>
                <p className="text-sm text-muted-foreground">{alertFacts(a)}</p>
              </div>
              <MonthStrip alert={a} />
              <div className="flex items-center gap-1 max-sm:w-full">
                {client && (
                  <Button asChild size="sm" variant={i === 0 ? 'default' : 'outline'} className="max-sm:flex-1">
                    <Link href={newInvoiceHref(a)}>{a.last ? 'Wystaw jak ostatnio' : 'Wystaw fakturę'}</Link>
                  </Button>
                )}
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => dismiss(a, false)}>
                  Nie tym razem
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant="ghost" aria-label={`Więcej: ${a.name}`} disabled={busy}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => dismiss(a, true)}>
                      Nie pytaj więcej o tego odbiorcę
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          ))}
        </ul>
        {(alerts.length > FIRST || (!client && data.accountant)) && (
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3 sm:px-5">
            {!client && data.accountant && <AskClientButton companyId={companyId} month={month} alerts={alerts} />}
            {alerts.length > FIRST && (
              <Button size="sm" variant="ghost" onClick={() => setAll(v => !v)}>
                {all ? 'Pokaż mniej' : `Pokaż pozostałe (${alerts.length - FIRST})`}
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}
