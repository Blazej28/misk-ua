import { ArrowLeftRight, CheckCircle2, CircleDashed, Clock } from 'lucide-react'
import { PAID_TEXTS } from '@/lib/invoicing/paid-status-texts'

/**
 * Znaczek płatności faktury na listach: zapłacona (zielony z ptaszkiem), częściowo, do zapłaty,
 * kompensata (rozliczona w całości kompensatą / potrąceniem – fioletowy, inny niż przelew i gotówka).
 * Zapłacone mają być widoczne „na pierwszy rzut oka” – pełny zielony kolor i ikona.
 */
export function paidPillClass(status: string | null | undefined, byOffset = false) {
  return status === 'paid' && byOffset
    ? 'bg-violet-600 text-white shadow-sm shadow-violet-600/25 dark:bg-violet-500 dark:text-violet-950'
    : status === 'paid'
      ? 'bg-emerald-700 text-white shadow-sm shadow-emerald-600/25 dark:bg-emerald-500 dark:text-emerald-950'
      : status === 'partial'
        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-400'
        : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
}

/** Delikatne zielone tło wiersza zapłaconej faktury. */
export const PAID_ROW = 'bg-emerald-50/70 dark:bg-emerald-500/[0.07]'

export function PaidPillContent({
  status,
  paidLabel = PAID_TEXTS.paid,
  byOffset = false,
}: {
  status: string | null | undefined
  paidLabel?: string
  byOffset?: boolean
}) {
  const Icon =
    status === 'paid' ? (byOffset ? ArrowLeftRight : CheckCircle2) : status === 'partial' ? CircleDashed : Clock
  return (
    <>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {status === 'paid'
        ? byOffset
          ? PAID_TEXTS.offsetPill
          : paidLabel
        : status === 'partial'
          ? PAID_TEXTS.partial
          : PAID_TEXTS.unpaid}
    </>
  )
}

export const PAID_PILL_BASE =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'
