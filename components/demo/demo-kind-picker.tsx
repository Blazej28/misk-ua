'use client'

import { Car, Check, Flower2, HardHat } from 'lucide-react'
import { writeActiveCompanyId } from '@/lib/active-company'
import { DEMO_INFO, DEMO_KINDS, type DemoKind } from '@/lib/demo/kinds'
import { cn } from '@/lib/utils'

const ICON: Record<DemoKind, typeof HardHat> = { budowlana: HardHat, auto: Car, kwiaciarnia: Flower2 }

/** Karty wyboru dema (używane też po zalogowaniu na koncie demo). */
export function DemoKindPicker({ value, onChange, disabled }: { value: DemoKind | null; onChange: (k: DemoKind) => void; disabled?: boolean }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {DEMO_KINDS.map(k => {
        const info = DEMO_INFO[k]
        const Icon = ICON[k]
        const on = value === k
        return (
          <button
            key={k}
            type="button"
            disabled={disabled}
            onClick={() => onChange(k)}
            aria-pressed={on}
            className={cn(
              'flex h-full flex-col rounded-xl border bg-card p-4 text-left transition hover:border-primary/60',
              on ? 'border-primary ring-2 ring-primary/30' : 'border-border',
            )}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 font-semibold">
                <Icon className="h-5 w-5 text-primary" /> {info.title}
              </span>
              {on && <Check className="h-4 w-4 text-primary" />}
            </div>
            <p className="mb-3 text-sm text-muted-foreground">{info.short}</p>
            <ul className="mt-auto space-y-1 text-xs text-muted-foreground">
              {info.shows.map(s => (
                <li key={s} className="flex gap-1.5">
                  <span className="text-primary">•</span>
                  {s}
                </li>
              ))}
            </ul>
          </button>
        )
      })}
    </div>
  )
}

/** Po założeniu lub wyborze demo: zapamiętaj firmę i wejdź do panelu (pełne przeładowanie, świeże dane). */
export function enterDemoCompany(userId: string, companyId: string) {
  writeActiveCompanyId(userId, companyId)
  window.location.href = '/client'
}

