'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CheckCircle2, Circle, PlugZap, Sparkles, X } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import type { SetupStatus } from '@/lib/client/setup-steps'

const HIDE_KEY = (companyId: string) => `setup-progress-hidden:${companyId}`

/**
 * Pulpit klienta: pasek „Dokończ połączenie z KSeF” (zostaje, dopóki KSeF nie działa)
 * i karta „Konfiguracja konta” z postępem w procentach. Znika, gdy wszystko jest gotowe.
 */
export function SetupProgress({ companyId }: { companyId: string }) {
  const [status, setStatus] = useState<SetupStatus | null>(null)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    let alive = true
    try {
      setHidden(localStorage.getItem(HIDE_KEY(companyId)) === '1')
    } catch {
      setHidden(false)
    }
    fetch(`/api/client/setup-status?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => alive && setStatus(j))
      .catch(() => alive && setStatus(null))
    return () => {
      alive = false
    }
  }, [companyId])

  if (!status || status.done === status.total) return null
  const ksef = status.steps.find(s => s.id === 'ksef')
  const hide = () => {
    setHidden(true)
    try {
      localStorage.setItem(HIDE_KEY(companyId), '1')
    } catch {}
  }

  return (
    <div className="space-y-3" data-tour="setup-progress">
      {ksef && !ksef.done && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <PlugZap className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
            <div>
              <p className="font-semibold text-foreground">Dokończ połączenie z KSeF</p>
              <p className="text-sm text-muted-foreground">{ksef.hint}</p>
            </div>
          </div>
          <Button asChild size="sm" className="shrink-0">
            <Link href={ksef.href}>
              {ksef.action} <ArrowRight className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
        </div>
      )}

      {!hidden && (
        <Card>
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <h2 className="font-semibold">Konfiguracja konta</h2>
                <span className="text-sm text-muted-foreground">
                  {status.done} z {status.total}
                </span>
              </div>
              <button
                type="button"
                onClick={hide}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Ukryj konfigurację konta"
                title="Ukryj"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-700"
                  style={{ width: `${status.percent}%` }}
                />
              </div>
              <span className="text-sm font-semibold tabular-nums">{status.percent}%</span>
            </div>
            <ul className="mt-4 divide-y">
              {/* KSeF ma własny pasek wyżej: bez powtarzania tego samego wiersza na liście */}
              {status.steps
                .filter(s => !(s.id === 'ksef' && !s.done))
                .map(s => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-start gap-2.5">
                      {s.done ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                      ) : (
                        <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0">
                        <p className={`text-sm font-medium ${s.done ? 'text-muted-foreground line-through' : ''}`}>
                          {s.label}
                        </p>
                        {!s.done && <p className="text-xs text-muted-foreground">{s.hint}</p>}
                      </div>
                    </div>
                    {!s.done && (
                      <div className="flex shrink-0 flex-wrap justify-end gap-2">
                        {s.alt && (
                          <Button asChild size="sm">
                            <Link href={s.alt.href}>{s.alt.action}</Link>
                          </Button>
                        )}
                        <Button asChild variant="outline" size="sm">
                          <Link href={s.href}>{s.action}</Link>
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
