'use client'

import type { ReactNode } from 'react'
import { BarChart3 } from 'lucide-react'

/**
 * Pasek statystyk nad listą faktur: tylko jednolinijkowe podsumowanie, bez rozwijania
 * (rozwinięty panel zajmował za dużo miejsca). `children` zostaje w sygnaturze dla zgodności, nie jest wyświetlane.
 */
export function CollapsibleStats({ summary }: { storageKey?: string; summary: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex w-full items-center gap-2 text-sm text-muted-foreground">
      <BarChart3 className="h-4 w-4 shrink-0" />
      <span className="font-medium text-foreground">Statystyki</span>
      <span className="min-w-0 truncate">· {summary}</span>
    </div>
  )
}
