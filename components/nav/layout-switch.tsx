'use client'

import { useState } from 'react'
import { LayoutPanelLeft } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { FLAG_INFO } from '@/lib/feature-flags/core'
import { useFeature } from '@/lib/feature-flags/client'

const INFO = FLAG_INFO.workspace_v2

/** Przełączenie układu zmienia samo menu i ekran „Dziś”: strona, firma i dane zostają. null = osoba nie ma wyboru. */
function useLayoutSwitch() {
  const { on, canSwitch, set } = useFeature('workspace_v2')
  const [busy, setBusy] = useState(false)
  const toggle = async () => {
    if (busy) return
    setBusy(true)
    try {
      await set(!on)
      toast.success(on ? 'Włączono klasyczny układ' : 'Włączono nowy układ')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Nie udało się zapisać wyboru')
    } finally {
      setBusy(false)
    }
  }
  return canSwitch ? { on, busy, toggle, label: on ? INFO.offLabel : INFO.onLabel } : null
}

/** Pozycja w menu konta (prawy górny róg). */
export function LayoutSwitchMenuItem() {
  const sw = useLayoutSwitch()
  if (!sw) return null
  return (
    <DropdownMenuItem onClick={() => void sw.toggle()} disabled={sw.busy} className="cursor-pointer">
      <LayoutPanelLeft className="mr-2 h-4 w-4" />
      {sw.label}
    </DropdownMenuItem>
  )
}

/** Przycisk na ekranie „Więcej” (telefon). */
export function LayoutSwitchButton() {
  const sw = useLayoutSwitch()
  if (!sw) return null
  return (
    <button
      type="button"
      onClick={() => void sw.toggle()}
      disabled={sw.busy}
      className="flex min-h-11 items-center gap-1.5 font-semibold text-foreground"
    >
      <LayoutPanelLeft className="h-4 w-4" />
      {sw.label}
    </button>
  )
}

/** Kafelek w Ustawieniach. */
export function LayoutSwitchCard() {
  const sw = useLayoutSwitch()
  if (!sw) return null
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center gap-3 space-y-0">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <LayoutPanelLeft className="h-5 w-5" />
        </span>
        <div className="min-w-[14rem] flex-1">
          <CardTitle className="text-base">Układ programu</CardTitle>
          <CardDescription>
            {sw.on
              ? 'Masz włączony nowy układ. Możesz wrócić do klasycznego, dane i ustawienia zostają bez zmian.'
              : 'Masz włączony klasyczny układ. Możesz przejść na nowy, dane i ustawienia zostają bez zmian.'}
          </CardDescription>
        </div>
        <Button variant="outline" onClick={() => void sw.toggle()} disabled={sw.busy}>
          {sw.label}
        </Button>
      </CardHeader>
    </Card>
  )
}
