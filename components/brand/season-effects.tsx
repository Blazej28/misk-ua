'use client'

import { useEffect, useRef } from 'react'
import { type SeasonTheme } from '@/lib/season-theme'
import { useSeasonTheme } from '@/lib/season-theme-client'

type Flake = {
  x: number
  y: number
  r: number
  vy: number
  drift: number
  phase: number
  alpha: number
  rot: number
  vr: number
  color: string
  /** śnieg: true = śnieżynka z sześcioma ramionami, false = okrągły płatek */
  star: boolean
}

/** Śnieżynka: sześć ramion z małymi gałązkami. */
function drawStar(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath()
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i
    const cx = Math.cos(a)
    const cy = Math.sin(a)
    ctx.moveTo(0, 0)
    ctx.lineTo(cx * r, cy * r)
    // gałązki w 60% długości ramienia
    const bx = cx * r * 0.6
    const by = cy * r * 0.6
    const b = r * 0.35
    for (const s of [-1, 1]) {
      const ba = a + (s * Math.PI) / 4
      ctx.moveTo(bx, by)
      ctx.lineTo(bx + Math.cos(ba) * b, by + Math.sin(ba) * b)
    }
  }
}

/** Elementy z treścią, nad którymi nic nie pada (tekst, karty, pola, przyciski, tabele). */
const CONTENT_SELECTOR =
  'h1,h2,h3,h4,p,li,label,table,form,input,textarea,select,button,a,img,[data-slot="card"],[class*="rounded"][class*="border"]'

/**
 * Pas, w którym jest treść strony (lewa i prawa krawędź): sięga od skrajnie lewego do skrajnie prawego
 * elementu z treścią w najgłębszym <main> (gdy go nie ma – na całej stronie). Płatki padają tylko obok niego – na pustych bokach,
 * w menu bocznym i przy kalendarzu – a nie tam, gdzie się czyta i klika.
 */
function contentColumn(viewH: number): { left: number; right: number } | null {
  const inner = Array.from(document.querySelectorAll('main')).filter(m => !m.querySelector('main'))
  // Strony bez <main> (faktura i płatność z linku, podpis, regulamin): treścią jest cała strona, żeby nic nie zasłoniło kodu QR
  const mains = inner.length ? inner : [document.body]
  let left = Infinity
  let right = -Infinity
  for (const m of mains) {
    const els = m.querySelectorAll(CONTENT_SELECTOR)
    const n = Math.min(els.length, 800)
    for (let i = 0; i < n; i++) {
      const r = els[i].getBoundingClientRect()
      if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > viewH) continue
      if (r.left < left) left = r.left
      if (r.right > right) right = r.right
    }
  }
  return right > left ? { left, right } : null
}

/** Co pada w danym motywie (lato bez płatków – tylko słoneczko przy logo). */
const FALL: Partial<Record<SeasonTheme, { colors: string[]; shape: 'snow' | 'petal'; density: number }>> = {
  swieta: { colors: ['255,255,255'], shape: 'snow', density: 1 },
  wiosna: { colors: ['255,182,203', '255,214,226', '255,255,255', '250,160,190'], shape: 'petal', density: 0.55 },
  wielkanoc: { colors: ['255,228,122', '186,230,180', '200,190,255', '255,196,214'], shape: 'petal', density: 0.4 },
}

/**
 * Delikatne płatki na całej stronie w motywie sezonowym (lib/season-theme.ts):
 * śnieg w Święta, płatki kwiatów wiosną i na Wielkanoc. Padają tylko obok treści strony (contentColumn),
 * a nie nad tekstem i polami, w których się pracuje. Nie łapie kliknięć, chowa się przy druku,
 * wyłącza się przy „ogranicz ruch” w systemie i zatrzymuje się, gdy karta jest w tle.
 */
export function SeasonEffects() {
  const season = useSeasonTheme()
  const cfg = season ? FALL[season] : undefined
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!cfg) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    let w = 0
    let h = 0
    let flakes: Flake[] = []
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const petal = cfg.shape === 'petal'

    // pas z treścią (z marginesem), nad którym płatki się nie pokazują; liczony co sekundę
    const PAD = 24
    let col: { left: number; right: number } | null = null
    const inColumn = (x: number, r: number) => !!col && x + r > col.left - PAD && x - r < col.right + PAD
    // nad menu bocznym panelu płatki są bardzo delikatne, żeby nie zasłaniały pozycji menu (uwaga z 21.12.2026)
    let side: { left: number; right: number } | null = null
    const overSide = (x: number) => !!side && x > side.left && x < side.right
    const SIDE_ALPHA = 0.3
    const refreshColumn = () => {
      col = contentColumn(h)
      const sb = document.querySelector('[data-sidebar="sidebar"]')?.getBoundingClientRect()
      side = sb && sb.width > 2 && sb.height > 2 ? { left: sb.left, right: sb.right } : null
    }
    /** Losowe x poza pasem z treścią (po lewej albo po prawej, proporcjonalnie do szerokości boku). */
    const freeX = () => {
      if (!col) return Math.random() * w
      const a = Math.max(0, col.left - PAD)
      const b = Math.max(0, w - (col.right + PAD))
      if (a + b < 1) return -100 // brak wolnego miejsca – płatek czeka poza ekranem
      const t = Math.random() * (a + b)
      return t < a ? t : col.right + PAD + (t - a)
    }

    const make = (anywhere: boolean): Flake => {
      const star = !petal && Math.random() < 0.45
      return {
        x: freeX(),
        y: anywhere ? Math.random() * h : -14,
        r: petal ? 3 + Math.random() * 3 : star ? 5 + Math.random() * 4.5 : 2 + Math.random() * 2.5,
        vy: 0.25 + Math.random() * 0.7,
        drift: 0.3 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
        alpha: petal ? 0.45 + Math.random() * 0.45 : 0.6 + Math.random() * 0.3,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * (petal ? 0.04 : 0.02),
        color: cfg.colors[Math.floor(Math.random() * cfg.colors.length)],
        star,
      }
    }

    const resize = () => {
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      // mało płatków, żeby nie przeszkadzały w pracy
      // tyle płatków, ile zmieści się na wolnych bokach (gęstość jak na całym ekranie)
      const free = col ? Math.max(0, col.left - PAD) + Math.max(0, w - col.right - PAD) : w
      const share = w > 0 ? Math.min(1, Math.max(0.25, free / w)) : 1
      const count = Math.round(Math.min(70, Math.max(22, (w * h) / 26000)) * cfg.density * share)
      flakes = Array.from({ length: count }, () => make(true))
    }
    const colTimer = window.setInterval(() => {
      const before = col
      refreshColumn()
      // gdy treść się przesunęła (inna strona, zwinięte menu), płatki z pasa przenoszą się na boki
      if (before?.left !== col?.left || before?.right !== col?.right)
        for (const f of flakes) if (inColumn(f.x, f.r)) f.x = freeX()
    }, 1000)
    const onResize = () => {
      refreshColumn()
      resize()
    }
    h = window.innerHeight
    refreshColumn()
    resize()
    window.addEventListener('resize', onResize)

    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(3, (now - last) / 16.7)
      last = now
      ctx.clearRect(0, 0, w, h)
      for (const f of flakes) {
        f.phase += 0.012 * dt
        f.y += f.vy * dt
        f.x += Math.sin(f.phase) * f.drift * 0.5 * dt
        f.rot += f.vr * dt
        if (f.y > h + 14 || f.x < -110 || f.x > w + 20) Object.assign(f, make(false))
        // nad treścią strony płatek jest niewidoczny (np. gdy wiatr zniesie go nad kartę)
        if (inColumn(f.x, f.r)) continue
        const alpha = overSide(f.x) ? f.alpha * SIDE_ALPHA : f.alpha
        ctx.fillStyle = `rgba(${f.color},${alpha})`
        if (petal) {
          ctx.save()
          ctx.translate(f.x, f.y)
          ctx.rotate(f.rot)
          ctx.beginPath()
          ctx.ellipse(0, 0, f.r, f.r * 0.55, 0, 0, Math.PI * 2)
          ctx.shadowColor = 'rgba(160,110,140,0.35)'
          ctx.shadowBlur = 2
          ctx.fill()
          ctx.restore()
        } else if (f.star) {
          // niebieskawy obrys sprawia, że śnieg widać też na białym tle
          ctx.save()
          ctx.globalAlpha = alpha
          ctx.translate(f.x, f.y)
          ctx.rotate(f.rot)
          drawStar(ctx, f.r)
          ctx.lineCap = 'round'
          ctx.strokeStyle = 'rgba(96,140,196,0.75)'
          ctx.lineWidth = 3
          ctx.stroke()
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = 1.5
          ctx.stroke()
          ctx.restore()
        } else {
          ctx.save()
          ctx.globalAlpha = alpha
          ctx.beginPath()
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
          ctx.fillStyle = '#e6effa'
          ctx.strokeStyle = 'rgba(96,140,196,0.7)'
          ctx.lineWidth = 1
          ctx.fill()
          ctx.stroke()
          ctx.restore()
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      window.clearInterval(colTimer)
      window.removeEventListener('resize', onResize)
    }
  }, [cfg])

  if (!cfg) return null
  return (
    <canvas
      ref={ref}
      aria-hidden
      data-sezon-efekt={season}
      className="pointer-events-none fixed inset-0 z-[45] h-full w-full print:hidden"
    />
  )
}
