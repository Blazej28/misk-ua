'use client'

import { Check, CheckCircle2, ChevronDown, Clock, Coins } from 'lucide-react'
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

/**
 * Znaczek płatności z menu wyboru: jedno kliknięcie otwiera menu, zmiana wymaga wybrania statusu
 * (zabezpieczenie przed przypadkowym oznaczeniem). Po zmianie lista pokazuje powiadomienie z „Cofnij”.
 */
export function PaidStatusMenu({
  status,
  paidLabel = T.paid,
  onSetPaid,
  onPartial,
}: {
  status: string | null | undefined
  paidLabel?: string
  onSetPaid: (paid: boolean) => void
  onPartial?: () => void
}) {
  const isPaid = status === 'paid'
  const isUnpaid = !isPaid && status !== 'partial'
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={T.changeHint}
          onClick={e => e.stopPropagation()}
          className={`${PAID_PILL_BASE} transition hover:ring-2 hover:ring-current/25 ${paidPillClass(status)}`}
        >
          <PaidPillContent status={status} paidLabel={paidLabel} />
          <ChevronDown className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[13rem]" onClick={e => e.stopPropagation()}>
        <DropdownMenuLabel className="text-xs text-muted-foreground">{T.menuTitle}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={isPaid} onSelect={() => onSetPaid(true)}>
          <CheckCircle2 className="mr-2 h-4 w-4 text-emerald-600" />
          {T.markPaid}
          {isPaid && <Check className="ml-auto h-4 w-4" aria-label={T.current} />}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={isUnpaid} onSelect={() => onSetPaid(false)}>
          <Clock className="mr-2 h-4 w-4 text-amber-600" />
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
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
