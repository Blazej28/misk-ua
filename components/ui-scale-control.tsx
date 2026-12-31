'use client'

import { APP_LOCALE } from '@/lib/country'
import { useEffect, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { UI_SCALES, UI_SCALE_DEFAULT, applyUiScale, readUiScale } from '@/lib/ui-scale'

/** Wiersz „Rozmiar widoku: A- 100% A+” w menu konta. */
export function UiScaleControl() {
  const [scale, setScale] = useState(UI_SCALE_DEFAULT)
  useEffect(() => setScale(readUiScale()), [])
  const idx = (UI_SCALES as readonly number[]).indexOf(scale)
  const set = (i: number) => {
    const next = UI_SCALES[Math.max(0, Math.min(UI_SCALES.length - 1, i))]
    applyUiScale(next)
    setScale(next)
  }
  const btn =
    'flex h-7 w-7 items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:bg-muted disabled:opacity-40'
  return (
    <div className="flex items-center gap-2 px-2 py-1.5 text-sm" onKeyDown={e => e.stopPropagation()}>
      <span className="flex-1">Rozmiar widoku</span>
      <button
        type="button"
        className={btn}
        title="Pomniejsz (A-)"
        aria-label="Pomniejsz widok"
        disabled={idx <= 0}
        onClick={() => set(idx - 1)}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className="w-12 rounded-md py-1 text-center text-xs font-semibold tabular-nums hover:bg-muted"
        title="Przywróć 100%"
        onClick={() => set((UI_SCALES as readonly number[]).indexOf(UI_SCALE_DEFAULT))}
      >
        {scale.toLocaleString(APP_LOCALE)}%
      </button>
      <button
        type="button"
        className={btn}
        title="Powiększ (A+)"
        aria-label="Powiększ widok"
        disabled={idx >= UI_SCALES.length - 1}
        onClick={() => set(idx + 1)}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
