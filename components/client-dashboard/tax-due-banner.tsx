'use client'

import { AlertTriangle, ArrowDown, BanknoteIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DUE_LABEL, left, plDate, pln, type DueRow } from '@/components/client-dashboard/client-dashboard-model'
import { monthLabelLower } from '@/lib/months'
import { cn } from '@/lib/utils'

const localToday = () => new Date().toLocaleDateString('sv-SE')

/** Góra Panelu klienta: kwoty podatków i składek od księgowej, dopóki nie są zapłacone albo oznaczone „Zapłacone”. */
export function TaxDueBanner({ rows }: { rows: DueRow[] }) {
  const open = rows.filter(r => left(r) > 0.005 && !r.client_paid_at)
  if (!open.length) return null
  const today = localToday()
  const total = open.reduce((s, r) => s + left(r), 0)
  const urgent = open.some(r => !!r.due_date && r.due_date <= today)
  return (
    <section
      aria-labelledby="podatki-do-zaplaty"
      data-tax-due-banner
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border-2 px-4 py-3',
        urgent
          ? 'border-red-400 bg-red-50 dark:border-red-500/50 dark:bg-red-950/30'
          : 'border-orange-300 bg-orange-50 dark:border-orange-500/40 dark:bg-orange-500/10',
      )}
    >
      {urgent ? (
        <AlertTriangle className="h-6 w-6 shrink-0 text-red-700 dark:text-red-300" aria-hidden />
      ) : (
        <BanknoteIcon className="h-6 w-6 shrink-0 text-orange-700 dark:text-orange-300" aria-hidden />
      )}
      <div className="min-w-0 flex-1 basis-56">
        <h2 id="podatki-do-zaplaty" className="font-semibold text-foreground">
          Podatki do zapłaty: <span className="tabular-nums">{pln(total)}</span>
        </h2>
        <ul className="text-sm text-foreground/80">
          {open.map(r => (
            <li key={r.id}>
              {DUE_LABEL[r.tax_type] ?? r.tax_type} za {monthLabelLower(r.month)}:{' '}
              <span className="tabular-nums">{pln(left(r))}</span>
              {r.due_date && (
                <span className={r.due_date <= today ? 'font-semibold text-red-700 dark:text-red-300' : ''}>
                  , termin {plDate(r.due_date)}
                  {r.due_date === today ? ' (dzisiaj)' : r.due_date < today ? ' (po terminie)' : ''}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
      <Button asChild className="min-h-10">
        <a href="#do-zaplaty">
          Zobacz i zapłać <ArrowDown className="ml-1 h-4 w-4" />
        </a>
      </Button>
    </section>
  )
}
