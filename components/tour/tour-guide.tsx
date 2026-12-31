'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MiskaAnimated } from '@/components/brand/miska-animated'
import { cn } from '@/lib/utils'
import type { GuidePlace } from '@/lib/tour/guide-place'
import { narratorMouth } from './narrator'

/**
 * MiSKa prowadząca samouczek: stoi obok karty kroku i przechodzi razem z nią do następnego miejsca na ekranie.
 * Nie przechwytuje kliknięć. Miejsce wylicza nakładka (lib/tour/guide-place.ts).
 */
export function TourGuide({ place, zIndex }: { place: GuidePlace | null; zIndex: number }) {
  // Pierwsze pojawienie od razu na miejscu, bez przelotu z rogu ekranu
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (place) setShown(true)
  }, [place])
  const last = useRef<GuidePlace | null>(null)
  if (!shown) return null
  if (place) last.current = place
  const at = place ?? last.current // schowana gaśnie tam, gdzie stała
  const circle = at?.kind === 'kolko'
  return createPortal(
    <div
      aria-hidden
      data-tour-guide={place?.kind ?? 'ukryta'}
      className={cn(
        'pointer-events-none fixed transition-[top,left,width,height,opacity] duration-500 ease-in-out motion-reduce:transition-none',
        circle && 'overflow-hidden rounded-full border-2 border-background bg-teal-100 shadow-xl',
        !place && 'opacity-0',
      )}
      style={{
        zIndex,
        top: at?.top,
        left: at?.left,
        width: at?.width,
        height: at?.height,
      }}
    >
      <div className={cn('h-full w-full transition-transform duration-300', at?.flip && '-scale-x-100')}>
        <MiskaAnimated
          mouth={narratorMouth}
          portrait={circle}
          className={circle ? undefined : 'w-full drop-shadow-[0_12px_24px_rgba(0,0,0,0.35)]'}
        />
      </div>
    </div>,
    document.body,
  )
}
