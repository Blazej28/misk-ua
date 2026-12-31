'use client'

import { APP_LOCALE } from '@/lib/country'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ListChecks, Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { PkdCode } from '@/lib/registry/pkd'
import type { PkdCheckResult } from '@/lib/pkd-check'

interface PkdState {
  ready: boolean
  pkdMain: string | null
  codes: PkdCode[]
  source: string | null
  updatedAt: string | null
  lastCheck: PkdCheckResult | null
  canCheck?: boolean
}

const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleDateString(APP_LOCALE, { day: 'numeric', month: 'long', year: 'numeric' }) : ''
const zl = (n: number) => `${Math.round(n).toLocaleString(APP_LOCALE)} грн`

/**
 * Kody PKD firmy (wszystkie z CEIDG / KRS, główny zaznaczony) i sprawdzenie AI, czy usługi z faktur sprzedaży
 * mieszczą się w zgłoszonych kodach. Sprawdzenie działa też automatycznie raz w miesiącu.
 */
export function PkdPanel({
  companyId,
  onMainChange,
}: {
  companyId: string
  onMainChange?: (pkd: string | null) => void
}) {
  const [state, setState] = useState<PkdState | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [checking, setChecking] = useState(false)
  const [showAll, setShowAll] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/company/${companyId}/pkd`, { cache: 'no-store' })
    if (res.ok) setState(await res.json())
  }, [companyId])

  useEffect(() => {
    setState(null)
    void load()
  }, [load])

  const refresh = async () => {
    setRefreshing(true)
    try {
      const res = await fetch(`/api/company/${companyId}/pkd`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'refresh' }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Nie udało się pobrać PKD')
      toast.success(`Pobrano ${d.codes.length} kodów PKD z ${d.source}`)
      onMainChange?.(d.pkdMain ?? null)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się pobrać PKD')
    } finally {
      setRefreshing(false)
    }
  }

  const check = async () => {
    setChecking(true)
    try {
      const res = await fetch(`/api/company/${companyId}/pkd`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check' }),
      })
      const d = (await res.json()) as PkdCheckResult & { error?: string }
      if (!res.ok) throw new Error(d.error || 'Nie udało się sprawdzić')
      if (d.error) toast.error(d.error)
      else toast.success(d.issues ? `Usługi poza PKD: ${d.issues}` : 'Usługi mieszczą się w PKD')
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się sprawdzić')
    } finally {
      setChecking(false)
    }
  }

  if (!state) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytuję PKD…
        </CardContent>
      </Card>
    )
  }
  if (!state.ready) return null

  const codes = [...state.codes].sort((a, b) => Number(b.main) - Number(a.main) || a.code.localeCompare(b.code))
  const visible = showAll ? codes : codes.slice(0, 8)
  const check_ = state.lastCheck
  const outside = check_?.items.filter(i => !i.fits) ?? []

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="text-lg flex items-center gap-2">
            <ListChecks className="h-5 w-5" />
            Kody PKD
          </CardTitle>
          <CardDescription>
            {state.source
              ? `Z rejestru ${state.source}, pobrane ${fmtDate(state.updatedAt)}.`
              : state.pkdMain
                ? `Główne PKD wpisane ręcznie: ${state.pkdMain}. Pobierz pełną listę z rejestru.`
                : 'Brak kodów PKD. Pobierz je z CEIDG lub KRS.'}
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={refresh} disabled={refreshing}>
            {refreshing ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-3.5 w-3.5" />
            )}
            Pobierz z CEIDG / KRS
          </Button>
          {state.canCheck !== false && (
            <Button size="sm" onClick={check} disabled={checking}>
              {checking ? (
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="mr-2 h-3.5 w-3.5" />
              )}
              Sprawdź usługi z AI
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {codes.length > 0 && (
          <div className="space-y-1.5">
            {visible.map(c => (
              <div key={c.code} className="flex items-start gap-2 text-sm">
                <span className="font-mono tabular-nums shrink-0">{c.code}</span>
                {c.main && <Badge className="shrink-0 text-[10px]">główne</Badge>}
                <span className="min-w-0 text-muted-foreground">{c.name ?? ''}</span>
              </div>
            ))}
            {codes.length > 8 && (
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => setShowAll(v => !v)}
              >
                {showAll ? 'Zwiń' : `Pokaż wszystkie (${codes.length})`}
              </button>
            )}
          </div>
        )}

        <div className="rounded-lg border p-3 space-y-2">
          <p className="text-sm font-medium">Czy usługi z faktur mieszczą się w PKD</p>
          {checking ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> AI porównuje pozycje faktur z ostatnich 12 miesięcy z kodami
              PKD…
            </p>
          ) : !check_ ? (
            <p className="text-sm text-muted-foreground">
              Jeszcze nie sprawdzano. Sprawdzenie uruchamia się też samo raz w miesiącu.
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {check_.trigger === 'cron' ? 'Automatyczne sprawdzenie' : 'Sprawdzenie'} z {fmtDate(check_.checkedAt)},
                faktury od {fmtDate(check_.periodFrom)}. Pozycji: {check_.items.length}.
              </p>
              {check_.error && <p className="text-sm text-destructive">{check_.error}</p>}
              {check_.items.length > 0 &&
                (outside.length === 0 ? (
                  <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" /> Wszystkie usługi mieszczą się w zgłoszonych PKD.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <p className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-4 w-4" /> Poza zgłoszonymi PKD: {outside.length}
                    </p>
                    {outside.map((i, n) => (
                      <div key={n} className="rounded-md bg-amber-50 p-2 text-sm dark:bg-amber-950/30">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium min-w-0 break-words">{i.service}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {zl(i.net)} · {i.count} poz.
                          </span>
                        </div>
                        {(i.suggestedPkd || i.comment) && (
                          <p className="text-xs text-muted-foreground">
                            {i.suggestedPkd && (
                              <>
                                Do dopisania: <span className="font-mono">{i.suggestedPkd}</span>.{' '}
                              </>
                            )}
                            {i.comment}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              {check_.summary && <p className="text-sm leading-relaxed">{check_.summary}</p>}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
