'use client'

import { Check, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Biała ikona na kolorowym kafelku – nagłówek kroku. */
export function StepIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm', className)}
    >
      <Icon className="size-5" />
    </span>
  )
}

/** Pasek kroków: zrobione na zielono z ptaszkiem, bieżący wypełniony z napisem „Jesteś tutaj”, następne szare. */
export function OnboardingSteps({
  steps,
  step,
  disabled,
  onSelect,
}: {
  steps: readonly string[]
  step: number
  disabled: boolean
  onSelect: (i: number) => void
}) {
  return (
    <ol className="flex" aria-label="Kroki onboardingu">
      {steps.map((s, i) => {
        const done = i < step
        const current = i === step
        return (
          <li key={s} className="relative flex-1" aria-current={current ? 'step' : undefined}>
            {i > 0 && (
              <span
                aria-hidden
                className={cn(
                  'absolute top-5 right-1/2 h-1 w-full -translate-y-1/2',
                  i <= step ? 'bg-emerald-500' : 'bg-border',
                )}
              />
            )}
            <button
              type="button"
              disabled={i > step || disabled}
              onClick={() => onSelect(i)}
              className="relative z-10 flex w-full flex-col items-center gap-1.5 rounded-lg px-1 text-center"
            >
              <span
                className={cn(
                  'flex size-10 items-center justify-center rounded-full text-base font-semibold tabular-nums ring-4 ring-background',
                  done && 'bg-emerald-600 text-white',
                  current && 'bg-primary text-primary-foreground',
                  !done && !current && 'border-2 bg-card text-muted-foreground',
                )}
              >
                {done ? <Check className="size-5" strokeWidth={3} /> : i + 1}
              </span>
              <span className={cn('text-sm', current ? 'font-semibold' : 'text-muted-foreground')}>{s}</span>
              <span
                className={cn(
                  'text-xs font-medium',
                  done && 'text-emerald-700 dark:text-emerald-400',
                  current && 'text-primary',
                  !done && !current && 'text-muted-foreground',
                )}
              >
                {done ? 'Gotowe' : current ? 'Jesteś tutaj' : 'Następny krok'}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
