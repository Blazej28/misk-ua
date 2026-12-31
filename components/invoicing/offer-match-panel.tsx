'use client'

import { Calculator, Check, Sparkles } from 'lucide-react'
import { matchTone, type OfferItemMatch } from '@/lib/invoicing/offer-match'
import { cn } from '@/lib/utils'

const toneCls = {
  good: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300',
  mid: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300',
  bad: 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300',
}

export function PctBadge({ pct }: { pct: number }) {
  return (
    <span
      className={cn(
        'inline-flex rounded-full border px-1.5 text-[11px] font-semibold tabular-nums',
        toneCls[matchTone(pct)],
      )}
    >
      {pct}%
    </span>
  )
}

/**
 * Dopasowanie punktu zapytania do pozycji cennika: trafność, alternatywy i akceptacja jednym kliknięciem.
 * Treść punktu (z zapytania) zostaje bez zmian; zmienia się tylko pozycja cennika, z której są parametry.
 */
export function OfferMatchPanel({
  match,
  onAccept,
  onSwitch,
  onPrice,
}: {
  match: OfferItemMatch
  onAccept: () => void
  onSwitch: (productId: string, pct: number) => void
  /** Wycena pozycji spoza cennika (okno z materiałami, robocizną i zapisem do cennika) */
  onPrice?: () => void
}) {
  if (match.accepted) {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground md:col-span-12">
        <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
        {match.product_name ? (
          <>
            parametry z pozycji cennika: <span className="font-medium text-foreground">{match.product_name}</span>
            {match.remembered ? <span>(zapamiętane sformułowanie)</span> : <PctBadge pct={match.pct} />}
          </>
        ) : (
          <span>sprawdzone, poza cennikiem</span>
        )}
      </div>
    )
  }
  return (
    <div
      className={cn(
        'space-y-1.5 rounded-md border px-2.5 py-2 text-xs md:col-span-12',
        match.product_id
          ? 'border-primary/30 bg-primary/5'
          : 'border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20',
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        {match.product_id ? (
          <>
            <span className="text-muted-foreground">AI dopasowało:</span>
            <span className="font-medium">{match.product_name}</span>
            <PctBadge pct={match.pct} />
          </>
        ) : (
          <span className="font-medium text-red-700 dark:text-red-300">
            Brak odpowiednika w cenniku: wybierz pozycję albo wyceń ręcznie
          </span>
        )}
        {!match.product_id && onPrice && (
          <button
            type="button"
            onClick={onPrice}
            className="ml-auto inline-flex items-center gap-1 rounded-md border border-primary bg-background px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
          >
            <Calculator className="h-3 w-3" /> Wyceń i dodaj do cennika
          </button>
        )}
        <button
          type="button"
          onClick={onAccept}
          className={cn(
            !match.product_id && onPrice ? '' : 'ml-auto',
            ' inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90',
          )}
        >
          <Check className="h-3 w-3" /> {match.product_id ? 'Akceptuj' : 'Sprawdzone'}
        </button>
      </div>
      {match.alternatives.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">Podobne:</span>
          {match.alternatives.map(a => (
            <button
              key={a.product_id}
              type="button"
              title="Weź parametry z tej pozycji (treść punktu zostaje)"
              onClick={() => onSwitch(a.product_id, a.pct)}
              className="inline-flex max-w-full items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-left hover:border-primary hover:text-primary"
            >
              <span className="line-clamp-1">{a.name}</span> <PctBadge pct={a.pct} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
