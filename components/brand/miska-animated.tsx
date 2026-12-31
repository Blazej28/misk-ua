'use client'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { miskaImageSrc, useChristmasSeason } from '@/lib/swieta'
import { createPuppet, PUPPET_H, PUPPET_W } from '@/lib/tour/miska-puppet'

/**
 * Animowana MiSKa (lib/tour/miska-puppet.ts): mruga, oddycha, a gdy mówi – rusza ustami i gestykuluje.
 * `mouth` zwraca otwarcie ust w danej chwili (−1…1) albo null, gdy milczy.
 * `portrait`: sama twarz, do kółka z `overflow-hidden` (wypełnia rodzica o ustalonym rozmiarze).
 * Bez WebGL2 albo przy „ogranicz ruch” w systemie zostaje zwykły, nieruchomy rysunek.
 */
export function MiskaAnimated({
  mouth,
  portrait = false,
  className,
}: {
  mouth: () => number | null
  portrait?: boolean
  className?: string
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const mouthRef = useRef(mouth)
  mouthRef.current = mouth
  const xmas = useChristmasSeason()
  const src = miskaImageSrc('miska-popiersie.webp', xmas)
  const [live, setLive] = useState(false)

  useEffect(() => {
    setLive(false)
    const box = boxRef.current
    if (!box || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // Nowy canvas przy każdym uruchomieniu: po zwolnieniu WebGL tego samego elementu nie da się użyć drugi raz
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 608
    canvas.className = 'absolute inset-0 h-full w-full'
    let raf = 0
    let cancelled = false
    let dispose = () => {}
    const img = new Image()
    img.onload = () => {
      if (cancelled) return
      const puppet = createPuppet(canvas, img, xmas)
      if (!puppet) return
      dispose = puppet.dispose
      const t0 = performance.now()
      let energy = 0
      let open = 0
      let last = t0
      let nextBlink = 1.5
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame)
        const dt = Math.min(0.1, (now - last) / 1000)
        last = now
        const time = (now - t0) / 1000
        const m = mouthRef.current()
        energy += ((m === null ? 0 : 1) - energy) * Math.min(1, dt * 3)
        open += ((m ?? 0) - open) * Math.min(1, dt * 28)
        if (time > nextBlink + 0.24) nextBlink = time + 2.2 + Math.random() * 3
        const blink = time > nextBlink ? Math.sin((Math.min(0.24, time - nextBlink) / 0.24) * Math.PI) : 0
        puppet.draw({ time, mouth: open, blink, energy })
      }
      raf = requestAnimationFrame(frame)
      box.append(canvas)
      setLive(true)
    }
    img.src = src
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      dispose()
      canvas.remove()
    }
  }, [src, xmas])

  return (
    <div
      ref={boxRef}
      aria-hidden
      className={cn(portrait ? 'absolute left-[-34%] w-[230%]' : 'relative', className)}
      style={{
        aspectRatio: `${PUPPET_W} / ${PUPPET_H}`,
        // w czapce Mikołaja twarz jest na rysunku niżej
        ...(portrait && { top: xmas ? '-36%' : '-6%' }),
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className={cn('absolute inset-0 h-full w-full', live && 'opacity-0')} />
    </div>
  )
}
