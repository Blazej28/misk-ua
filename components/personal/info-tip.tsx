'use client'

import type { ReactNode } from 'react'
import { CircleHelp, Info } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

/** Mała ikona „i”: objaśnienie pokazuje się po kliknięciu (działa też na telefonie), zamiast zajmować miejsce na ekranie. */
export function InfoTip({
  children,
  label = 'Wyjaśnienie',
  icon = 'info',
}: {
  children: ReactNode
  label?: string
  icon?: 'info' | 'help'
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full align-middle font-normal text-muted-foreground hover:bg-muted hover:text-foreground print:hidden"
        >
          {icon === 'help' ? <CircleHelp className="h-3.5 w-3.5" /> : <Info className="h-3.5 w-3.5" />}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-3 text-xs leading-relaxed text-muted-foreground">{children}</PopoverContent>
    </Popover>
  )
}
