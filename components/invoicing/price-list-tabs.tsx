'use client'

import Link from 'next/link'
import { cn } from '@/lib/utils'

/** Zakładki „Cennik” / „Zużycie materiałów” / „Kalkulator” (tylko firmy z kalkulacją cen z kosztów). */
export function PriceListTabs({ active }: { active: 'list' | 'materials' | 'calc' }) {
  const tab = (key: 'list' | 'materials' | 'calc', href: string, label: string) => (
    <Link
      href={href}
      className={cn(
        'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
        active === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </Link>
  )
  return (
    <div className="inline-flex rounded-lg bg-muted p-1">
      {tab('list', '/invoices/price-list', 'Cennik usług')}
      {tab('materials', '/invoices/price-list/materialy', 'Zużycie materiałów')}
      {tab('calc', '/invoices/price-list/kalkulator', 'Kalkulator')}
    </div>
  )
}

/** Czerwony znacznik wartości do sprawdzenia (propozycja AI albo norma producenta do weryfikacji). */
export function ProposalBadge({ label = 'propozycja AI, sprawdź', className }: { label?: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border border-red-300 bg-red-50 px-1.5 py-0 text-[10px] font-medium text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300',
        className,
      )}
    >
      {label}
    </span>
  )
}
