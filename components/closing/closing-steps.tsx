'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowRight, Check, Circle, CircleDot, CircleHelp, Lock, Minus } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { nextStep, stepsProgress, type ClosingStep, type StepState } from '@/lib/closing/steps-core'
import { monthLabelPl } from '@/lib/ksef/booking-month'

const ICON: Record<StepState, typeof Check> = {
  done: Check,
  partial: CircleDot,
  todo: Circle,
  na: Minus,
  blocked: Lock,
  unknown: CircleHelp,
}
const DOT: Record<StepState, string> = {
  done: 'bg-emerald-700 text-white border-emerald-600',
  partial: 'bg-amber-100 text-amber-700 border-amber-400',
  todo: 'bg-background text-muted-foreground border-muted-foreground/40',
  na: 'bg-muted text-muted-foreground border-muted',
  blocked: 'bg-red-50 text-red-700 border-red-300 dark:bg-red-500/10 dark:text-red-300',
  unknown: 'bg-amber-50 text-amber-800 border-dashed border-amber-500 dark:bg-amber-500/10 dark:text-amber-200',
}

/** Dopisek przy nazwie kroku (ikona i kolor to za mało) */
const SUFFIX: Partial<Record<StepState, string>> = {
  na: ' (nie dotyczy)',
  blocked: ' (zablokowane)',
  unknown: ' (nie wiadomo)',
}

/**
 * Pasek „Zamknięcie miesiąca krok po kroku” (Rozliczenie miesiąca, tryb księgowej):
 * Komplet dokumentów → Zaksięgowane → Bank → JPK → Kwoty dla klienta → Zamknięcie. „Dalej” otwiera pierwszy niezrobiony krok.
 */
export function ClosingSteps({
  companyId,
  month,
  refreshKey,
  onClose,
}: {
  companyId: string
  month: string
  refreshKey?: unknown
  onClose?: () => void
}) {
  const [steps, setSteps] = useState<ClosingStep[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setSteps(null)
    setFailed(false)
    fetch(`/api/closing/steps?company_id=${encodeURIComponent(companyId)}&month=${month}`, { cache: 'no-store' })
      .then(r => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then((d: { steps: ClosingStep[] }) => !cancelled && setSteps(d.steps))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [companyId, month, refreshKey, attempt])

  if (failed)
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-4 text-sm">
          <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden />
          Nie udało się sprawdzić kroków zamknięcia miesiąca.
          <Button size="sm" variant="outline" onClick={() => setAttempt(a => a + 1)}>
            Spróbuj ponownie
          </Button>
        </CardContent>
      </Card>
    )
  if (!steps?.length) return null
  const { done, total } = stepsProgress(steps)
  const next = nextStep(steps)

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-medium">
            Zamknięcie miesiąca krok po kroku · {monthLabelPl(month)}:{' '}
            <span className={done === total ? 'text-emerald-700' : 'text-muted-foreground'}>
              {done} z {total} kroków
            </span>
          </div>
          {next &&
            (next.href ? (
              <Button asChild size="sm">
                <Link href={next.href}>
                  Dalej: {next.label} <ArrowRight className="ml-1 h-4 w-4" />
                </Link>
              </Button>
            ) : next.key === 'close' && onClose ? (
              <Button size="sm" onClick={onClose}>
                Dalej: Zamknij miesiąc <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            ) : null)}
        </div>
        <ol className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {steps.map((s, i) => {
            const Icon = ICON[s.state]
            const body = (
              <>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs ${DOT[s.state]}`}
                >
                  {s.state === 'todo' ? i + 1 : <Icon className="h-4 w-4" />}
                </span>
                <span className="min-w-0">
                  <span className={`block text-sm font-medium ${s.state === 'na' ? 'text-muted-foreground' : ''}`}>
                    {s.label}
                    {SUFFIX[s.state]}
                  </span>
                  <span className="block text-xs text-muted-foreground">{s.detail}</span>
                </span>
              </>
            )
            return (
              <li key={s.key} className={next?.key === s.key ? 'rounded-md ring-2 ring-primary/40' : 'rounded-md'}>
                {s.href ? (
                  <Link href={s.href} className="flex items-start gap-2 rounded-md p-2 hover:bg-muted/60">
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-start gap-2 p-2">{body}</div>
                )}
              </li>
            )
          })}
        </ol>
      </CardContent>
    </Card>
  )
}
