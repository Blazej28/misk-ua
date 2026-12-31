'use client'

import { CalendarDays } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CT } from '@/lib/cal-panel/texts'
import { toggleCalPanel, useCalPanel } from '@/components/cal-panel/layout-store'

/** Ikona kalendarza w nagłówku: pokazuje/chowa panel z boku (szeroki ekran) albo otwiera go jako wysuwane okno. */
export function CalendarPanelToggle() {
  const { layout, quiet } = useCalPanel()
  const on = layout.side !== 'hidden' && !layout.collapsed && !(quiet && layout.mode === 'overlay' && !layout.pinned)
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-9 w-9"
      data-cal-toggle
      title={on ? CT.collapse : CT.expand}
      aria-label={CT.menuToggle}
      onClick={() => toggleCalPanel(window.matchMedia('(min-width: 1280px)').matches)}
    >
      <CalendarDays className={on ? 'h-5 w-5 text-primary' : 'h-5 w-5'} />
    </Button>
  )
}
