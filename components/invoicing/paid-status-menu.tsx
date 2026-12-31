'use client'

import { ArrowLeftRight, Check, CheckCircle2, ChevronDown, Clock, Coins, UserRound } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { PAID_PILL_BASE, PaidPillContent, paidPillClass } from '@/components/invoicing/paid-pill'
import { PAID_TEXTS as T } from '@/lib/invoicing/paid-status-texts'
import { PRIVATE_TEXTS as PT } from '@/lib/invoicing/private-purchase-texts'
import { settledByOffset } from '@/lib/invoicing/offset'

/**
 * Znaczek płatności z menu wyboru: jedno kliknięcie otwiera menu, zmiana wymaga wybrania statusu
 * (zabezpieczenie przed przypadkowym oznaczeniem). Po zmianie lista pokazuje powiadomienie z „Cofnij”.
 */
export function PaidStatusMenu({
  status,
  paidLabel = T.paid,
  onSetPaid,
  onPartial,
  onOffset,
  offsetAmount,
  paidAmount,
  onPrivate,
}: {
  status: string | null | undefined
  paidLabel?: string
  onSetPaid: (paid: boolean) => void
  onPartial?: () => void
  /** „Rozliczona kompensatą / potrąceniem…” (okno z kwotą, datą i dokumentem) */
  onOffset?: () => void
  /** Kwota rozliczona kompensatą (znaczek „kompensata”, gdy pokrywa całą zapłatę) */
  offsetAmount?: number | null
  paidAmount?: number | null
  /** Zakupy: „Prywatny zakup – do zwrotu firmie” (bez tego pozycji nie ma) */
  onPrivate?: () => void
}) {
  const isPaid = status === 'paid'
  const isUnpaid = !isPaid && status !== 'partial'
  const byOffset = settledByOffset(status, offsetAmount, paidAmount)
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={T.changeHint}
          onClick={e => e.stopPropagation()}
          className={`${PAID_PILL_BASE} transition hover:ring-2 hover:ring-current/25 ${paidPillClass(status, byOffset)}`}
        >
          <PaidPillContent status={status} paidLabel={paidLabel} byOffset={byOffset} />
          <ChevronDown className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[13rem]" onClick={e => e.stopPropagation()}>
        <DropdownMenuLabel className="text-xs text-muted-foreground">{T.menuTitle}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={isPaid} onSelect={() => onSetPaid(true)}>
          <CheckCircle2 className="mr-2 h-4 w-4 text-emerald-700 dark:text-emerald-400" />
          {T.markPaid}
          {isPaid && <Check className="ml-auto h-4 w-4" aria-label={T.current} />}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={isUnpaid} onSelect={() => onSetPaid(false)}>
          <Clock className="mr-2 h-4 w-4 text-amber-700 dark:text-amber-400" />
          <span className="flex flex-col">
            {T.markUnpaid}
            {status === 'partial' && <span className="text-[11px] text-muted-foreground">{T.removesPartial}</span>}
          </span>
          {isUnpaid && <Check className="ml-auto h-4 w-4" aria-label={T.current} />}
        </DropdownMenuItem>
        {onPartial && !isPaid && (
          <DropdownMenuItem onSelect={onPartial}>
            <Coins className="mr-2 h-4 w-4" />
            {T.partialMenu}
          </DropdownMenuItem>
        )}
        {onOffset && !isPaid && (
          <DropdownMenuItem onSelect={onOffset}>
            <ArrowLeftRight className="mr-2 h-4 w-4 text-violet-600" />
            {T.offsetMenu}
          </DropdownMenuItem>
        )}
        {onPrivate && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onPrivate}>
              <UserRound className="mr-2 h-4 w-4 text-fuchsia-600" />
              <span className="flex flex-col">
                {PT.menuMark}
                <span className="text-[11px] text-muted-foreground">{PT.menuMarkHint}</span>
              </span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
