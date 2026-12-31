'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  GraduationCap,
  Hand,
  Loader2,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { moduleTours, type TourContext, type TourDef, type TourStep } from '@/lib/tour/tours'
import { placeGuide, type GuidePlace } from '@/lib/tour/guide-place'
import { narrate, unlockNarrator, useNarratorState } from './narrator'
import { setTourPref, useTourPref } from './tour-voice-settings'

/**
 * Nakładka samouczka: przyciemnia ekran poza jednym miejscem (dziura z jasną ramką), obok karta z opisem
 * i przyciskami „Wstecz”, „Dalej”, „Zamknij”. Podświetlone miejsce działa normalnie (można je kliknąć),
 * reszta ekranu jest zablokowana. Krok „Spróbuj sam” nie przyciemnia niczego – karta stoi w rogu,
 * a w programie można pracować na prawdziwych danych.
 */

const PAD = 6
const GAP = 14
const MARGIN = 12
export const TOUR_Z = 10000
/** Okno, menu albo lista programu otwarte nad ekranem – wtedy samouczek czeka (nie zasłania go). */
const FOREIGN_LAYER =
  '[role="dialog"][data-state="open"]:not([data-tour-ui]), [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]'

interface Box {
  top: number
  left: number
  width: number
  height: number
}

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect()
  if (r.width < 2 || r.height < 2) return false
  const s = getComputedStyle(el)
  return s.visibility !== 'hidden' && s.display !== 'none'
}

function findVisible(selector: string): HTMLElement | null {
  let list: NodeListOf<Element>
  try {
    list = document.querySelectorAll(selector)
  } catch {
    return null
  }
  for (const el of Array.from(list)) if (el instanceof HTMLElement && visible(el)) return el
  return null
}

/** Pozycja menu: nazwa działu w nowym układzie ma ten sam adres co jego pierwsza pozycja, liczy się pozycja na liście. */
function findNav(selector: string): HTMLElement | null {
  const items = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(visible)
  return items.find(el => el.matches('[data-sidebar="menu-sub-button"]')) ?? items[0] ?? null
}

/** Nowy układ: rozwija po jednej zwiniętej sekcji (od zewnątrz), w której jest pozycja o tym adresie; true = rozwinięto. */
function expandSection(href: string): boolean {
  for (const el of Array.from(document.querySelectorAll('[data-nav-hrefs]'))) {
    if (!el.getAttribute('data-nav-hrefs')?.split(' ').includes(href)) continue
    const toggle = el.querySelector<HTMLElement>('[data-nav-toggle]')
    if (toggle?.getAttribute('aria-expanded') === 'false') {
      toggle.click()
      return true
    }
  }
  return false
}

/** Rozwija zwijaną grupę menu bocznego (jeśli jest zwinięta). */
function expandGroup(id: string) {
  const group = document.querySelector(`[data-nav-group="${CSS.escape(id)}"]`)
  const trigger = group?.querySelector<HTMLElement>(':scope > [data-state]')
  if (trigger?.getAttribute('data-state') === 'closed') trigger.click()
}

function selectorFor(step: TourStep): string | null {
  if (step.practice || step.special) return null
  if (step.nav) return `[data-sidebar="sidebar"] a[href="${step.nav}"]`
  return step.target ?? null
}

const sameBox = (a: Box | null, b: Box | null) =>
  !!a &&
  !!b &&
  Math.round(a.top) === Math.round(b.top) &&
  Math.round(a.left) === Math.round(b.left) &&
  Math.round(a.width) === Math.round(b.width) &&
  Math.round(a.height) === Math.round(b.height)

export function TourOverlay({
  tour,
  step,
  index,
  total,
  ctx,
  waitingForRoute,
  narration,
  onPlace,
  onNext,
  onBack,
  onClose,
  onStartTour,
}: {
  tour: TourDef
  step: TourStep
  index: number
  total: number
  ctx: TourContext
  waitingForRoute: boolean
  /** Tekst, który MiSKa czyta w tym kroku. */
  narration: string
  /** Miejsce MiSKi na ekranie (null = schowana, np. gdy otwarte jest okno programu). */
  onPlace: (place: GuidePlace | null) => void
  onNext: () => void
  onBack: () => void
  onClose: () => void
  onStartTour: (id: string) => void
}) {
  const [mounted, setMounted] = useState(false)
  const [el, setEl] = useState<HTMLElement | null>(null)
  const [searching, setSearching] = useState(true)
  const [box, setBox] = useState<Box | null>(null)
  const [foreign, setForeign] = useState(false)
  const [vp, setVp] = useState({ w: 1280, h: 800 })
  const [cardH, setCardH] = useState(220)
  const [nudge, setNudge] = useState(0)
  const [retry, setRetry] = useState(0)
  const cardRef = useRef<HTMLDivElement>(null)
  const placed = useRef('')
  const last = index + 1 >= total
  const voiceOn = useTourPref('voice')
  const narrator = useNarratorState()

  useEffect(() => setMounted(true), [])

  // Szukanie miejsca do podświetlenia (ekran może się jeszcze wczytywać): po 4 s karta na środku
  useEffect(() => {
    const selector = selectorFor(step)
    setEl(null)
    setBox(null)
    if (!selector || waitingForRoute) {
      setSearching(!!selector)
      return
    }
    setSearching(true)
    let cancelled = false
    let expanded = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const t0 = Date.now()
    const tick = () => {
      if (cancelled) return
      // Najpierw rozwinięcie działów (nowy układ), potem szukanie pozycji
      if (step.nav && Date.now() - t0 < 3000 && expandSection(step.nav)) {
        timer = setTimeout(tick, 250)
        return
      }
      const found = step.nav ? findNav(selector) : findVisible(selector)
      if (found) {
        const r = found.getBoundingClientRect()
        // Wysokie miejsce (np. duża karta) – od góry, żeby było widać jego początek; małe – na środek ekranu
        const tall = r.height > window.innerHeight * 0.6
        if (r.top < 70 || r.bottom > window.innerHeight - 20)
          found.scrollIntoView({ block: tall ? 'start' : 'center', inline: 'nearest', behavior: 'smooth' })
        setEl(found)
        setSearching(false)
        return
      }
      if (step.navGroup && !expanded) {
        expandGroup(step.navGroup)
        expanded = true
      }
      // Po 4 s karta staje na środku, ale szukamy dalej: przy wolnym łączu ekran dochodzi później
      const waited = Date.now() - t0
      if (waited > 20000) return
      if (waited > 4000) setSearching(false)
      timer = setTimeout(tick, waited > 4000 ? 500 : 120)
    }
    tick()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [step, waitingForRoute, retry])

  // „Spróbuj sam”: ekran od góry (formularz od początku)
  useEffect(() => {
    if (step.practice && !waitingForRoute) window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [step.practice, waitingForRoute])

  // Pozycja podświetlenia na bieżąco (przewijanie, zmiana rozmiaru, wczytywanie), okna programu nad ekranem
  useEffect(() => {
    let raf = 0
    let prev: Box | null = null
    const loop = () => {
      setVp(v =>
        v.w === window.innerWidth && v.h === window.innerHeight ? v : { w: window.innerWidth, h: window.innerHeight },
      )
      setForeign(!!document.querySelector(FOREIGN_LAYER))
      if (el) {
        if (!el.isConnected) {
          setRetry(n => n + 1)
          return
        }
        const r = el.getBoundingClientRect()
        const b = { top: r.top, left: r.left, width: r.width, height: r.height }
        if (!sameBox(prev, b)) {
          prev = b
          setBox(b)
        }
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [el])

  // Kliknięcie podświetlonego przycisku albo linku = „Dalej” (np. „Nowa faktura” otwiera formularz)
  useEffect(() => {
    if (!el || !el.matches('a, button, [role="button"]')) return
    const onClick = () => window.setTimeout(onNext, 60)
    el.addEventListener('click', onClick)
    return () => el.removeEventListener('click', onClick)
  }, [el, onNext])

  // Klawiatura: Esc zamyka, strzałki przewijają kroki (nie podczas pisania w polu)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      if (e.key === 'Escape' && !document.querySelector(FOREIGN_LAYER)) {
        e.preventDefault()
        onClose()
      } else if (!typing && !step.practice && e.key === 'ArrowRight' && !waitingForRoute) {
        e.preventDefault()
        onNext()
      } else if (!typing && !step.practice && e.key === 'ArrowLeft' && index > 0) {
        e.preventDefault()
        onBack()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onNext, onBack, index, step.practice, waitingForRoute])

  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight)
  })

  const nudgeCard = useCallback(() => setNudge(n => n + 1), [])

  const practice = !!step.practice
  const mobile = vp.w < 768
  // Podświetlenie przycięte do okna (miejsce wyższe niż ekran nie zasłania karty i przyciemnienia)
  const hole = (() => {
    if (!box || practice) return null
    const top = Math.max(box.top - PAD, 4)
    const left = Math.max(box.left - PAD, 4)
    const bottom = Math.min(box.top + box.height + PAD, vp.h - 4)
    const right = Math.min(box.left + box.width + PAD, vp.w - 4)
    if (bottom - top < 8 || right - left < 8) return null
    return { top, left, width: right - left, height: bottom - top }
  })()
  const cardW = Math.min(mobile ? vp.w - MARGIN * 2 : 380, vp.w - MARGIN * 2)

  // Miejsce karty: pod podświetleniem, nad nim, z boku albo na środku ekranu
  let pos: React.CSSProperties
  if (practice) {
    pos = mobile
      ? { left: MARGIN, right: MARGIN, bottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }
      : { right: 24, bottom: 104, width: cardW }
  } else if (!hole) {
    pos = { left: (vp.w - cardW) / 2, top: Math.max(MARGIN, (vp.h - cardH) / 2), width: cardW }
  } else if (mobile) {
    const holeLow = hole.top + hole.height / 2 > vp.h / 2
    pos = holeLow
      ? { left: MARGIN, right: MARGIN, top: 'calc(env(safe-area-inset-top) + 12px)' }
      : { left: MARGIN, right: MARGIN, bottom: 'calc(env(safe-area-inset-bottom) + 12px)' }
  } else {
    const centerLeft = Math.min(Math.max(hole.left + hole.width / 2 - cardW / 2, MARGIN), vp.w - cardW - MARGIN)
    const clampTop = (t: number) => Math.min(Math.max(t, MARGIN), vp.h - cardH - MARGIN)
    const fitsBelow = hole.top + hole.height + GAP + cardH <= vp.h - MARGIN
    const fitsAbove = hole.top - GAP - cardH >= MARGIN
    const fitsRight = hole.left + hole.width + GAP + cardW <= vp.w - MARGIN
    const fitsLeft = hole.left - GAP - cardW >= MARGIN
    // Wąskie miejsce przy lewej krawędzi (menu boczne): karta z prawej, żeby nie zasłaniała kolejnych pozycji menu
    const sideFirst = hole.width < 320 && hole.left < vp.w / 3
    if (sideFirst && fitsRight) pos = { left: hole.left + hole.width + GAP, top: clampTop(hole.top - 8) }
    else if (fitsBelow) pos = { left: centerLeft, top: hole.top + hole.height + GAP }
    else if (fitsAbove) pos = { left: centerLeft, top: hole.top - GAP - cardH }
    else if (fitsRight) pos = { left: hole.left + hole.width + GAP, top: clampTop(hole.top) }
    else if (fitsLeft) pos = { left: hole.left - GAP - cardW, top: clampTop(hole.top) }
    else pos = { left: centerLeft, top: vp.h - cardH - MARGIN }
    pos.width = cardW
  }

  // MiSKa staje obok karty; miejsce karty bierzemy z ekranu, bo na telefonie wylicza je CSS
  const hidden = foreign && !practice
  const settling = searching || waitingForRoute
  useLayoutEffect(() => {
    if (hidden) {
      if (placed.current !== 'ukryta') onPlace(null)
      placed.current = 'ukryta'
      return
    }
    const c = cardRef.current
    if (!c || (settling && !mobile)) return // w trakcie szukania miejsca MiSKa czeka tam, gdzie stała
    // Karta dojeżdża na miejsce animacją: liczy się cel, nie bieżące położenie (inaczej MiSKa zasłaniała tekst)
    const next = placeGuide({
      card: {
        top: typeof pos.top === 'number' ? pos.top : c.offsetTop,
        left: typeof pos.left === 'number' ? pos.left : c.offsetLeft,
        width: c.offsetWidth,
        height: c.offsetHeight,
      },
      hole,
      vp,
      small: mobile || practice,
    })
    const key = JSON.stringify(next)
    if (placed.current === key) return
    placed.current = key
    onPlace(next)
  })

  if (!mounted) return null

  // Okno programu otwarte nad ekranem (np. „Dodaj dokument”): samouczek się chowa i czeka
  if (hidden) {
    return createPortal(
      <div
        data-tour-ui
        className="pointer-events-auto fixed bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-background/95 py-1.5 pr-1.5 pl-3 text-xs shadow-lg"
        style={{ zIndex: TOUR_Z + 1 }}
      >
        <GraduationCap className="h-4 w-4 text-primary" />
        Samouczek czeka – dokończ albo zamknij okno
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-muted-foreground hover:bg-muted"
          aria-label="Zamknij samouczek"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>,
      document.body,
    )
  }

  const mods = step.special === 'modules' ? moduleTours(ctx) : []
  const blocker = 'pointer-events-auto fixed'
  const dim: React.CSSProperties = { zIndex: TOUR_Z, backgroundColor: 'rgba(8, 15, 30, 0.62)' }

  return createPortal(
    <>
      {/* Przyciemnienie: z dziurą wokół podświetlonego miejsca albo całe (krok bez miejsca na ekranie) */}
      {!practice &&
        (hole ? (
          <>
            {/* Ramka wokół podświetlonego miejsca */}
            <div
              aria-hidden
              data-tour-hole
              className="pointer-events-none fixed rounded-lg border-2 border-[oklch(0.78_0.15_166)] shadow-[0_0_0_4px_oklch(0.78_0.15_166/0.3),0_0_24px_4px_oklch(0.78_0.15_166/0.35)]"
              style={{ zIndex: TOUR_Z, top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
            />
            {/* Przyciemnienie wokół (cztery pasy) – blokuje też kliknięcia poza podświetleniem; samo miejsce działa */}
            <div
              className={blocker}
              style={{ ...dim, top: 0, left: 0, right: 0, height: Math.max(0, hole.top) }}
              onClick={nudgeCard}
            />
            <div
              className={blocker}
              style={{ ...dim, top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }}
              onClick={nudgeCard}
            />
            <div
              className={blocker}
              style={{ ...dim, top: hole.top, left: 0, width: Math.max(0, hole.left), height: hole.height }}
              onClick={nudgeCard}
            />
            <div
              className={blocker}
              style={{ ...dim, top: hole.top, left: hole.left + hole.width, right: 0, height: hole.height }}
              onClick={nudgeCard}
            />
          </>
        ) : (
          <div aria-hidden className="pointer-events-auto fixed inset-0" style={dim} onClick={nudgeCard} />
        ))}

      <div
        ref={cardRef}
        data-tour-ui
        role="dialog"
        aria-modal={!practice}
        aria-labelledby="tour-step-title"
        className={cn(
          'pointer-events-auto fixed rounded-2xl border bg-background p-4 text-foreground shadow-2xl transition-[top,left] duration-200 ease-out',
          practice && 'border-primary/50 ring-4 ring-primary/15',
        )}
        style={{ zIndex: TOUR_Z + 1, ...pos }}
      >
        <div key={nudge} className={cn(nudge > 0 && 'tour-nudge')}>
          <div className="mb-2 flex items-start justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              <GraduationCap className="h-3.5 w-3.5 text-primary" />
              {tour.title} · krok {index + 1} z {total}
            </p>
            <div className="-mt-1 -mr-1 flex shrink-0 items-center">
              {voiceOn && narrator === 'cisza' && (
                <button
                  type="button"
                  onClick={() => {
                    unlockNarrator()
                    void narrate(narration)
                  }}
                  className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Posłuchaj jeszcze raz"
                  title="Posłuchaj jeszcze raz"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  unlockNarrator()
                  setTourPref('voice', !voiceOn)
                }}
                aria-pressed={voiceOn}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={voiceOn ? 'Wyłącz głos MiSKi' : 'Włącz głos MiSKi'}
                title={voiceOn ? 'Wyłącz głos MiSKi' : 'Włącz głos MiSKi'}
              >
                {voiceOn ? (
                  <Volume2 className={cn('h-4 w-4', narrator === 'mowi' && 'text-primary')} />
                ) : (
                  <VolumeX className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Zamknij samouczek"
                title="Zamknij samouczek (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <h2 id="tour-step-title" className="flex items-center gap-2 text-base font-semibold">
            {practice && <Hand className="h-4 w-4 text-primary" />}
            {step.title}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
          {voiceOn && narrator === 'zablokowane' && (
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                unlockNarrator()
                void narrate(narration)
              }}
            >
              <Volume2 className="mr-1 h-4 w-4 text-primary" /> Włącz głos MiSKi
            </Button>
          )}

          {step.special === 'modules' && (
            <div className="mt-3 max-h-48 space-y-1.5 overflow-y-auto">
              {mods.length === 0 ? (
                <p className="rounded-lg bg-muted/60 p-2 text-sm">
                  Twoja firma korzysta teraz z podstawowych funkcji: faktury, KSeF, dokumenty, podatki i ZUS.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {mods.map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onStartTour(m.id)}
                      className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs font-medium hover:border-primary hover:bg-primary/10"
                      title={m.summary}
                    >
                      {m.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {(waitingForRoute || searching) && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />{' '}
              {waitingForRoute ? 'Otwieram właściwy ekran…' : 'Szukam tego miejsca na ekranie…'}
            </p>
          )}
          {!waitingForRoute && !searching && !practice && !step.special && selectorFor(step) && !hole && (
            <p className="mt-2 rounded-md bg-muted/60 px-2 py-1 text-xs text-muted-foreground">
              Tego miejsca nie widać teraz na ekranie (np. zwinięte menu albo telefon) – opis mówi, gdzie go szukać.
            </p>
          )}

          {/* Kropki postępu */}
          <div className="mt-3 flex gap-1" aria-hidden>
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={cn('h-1.5 flex-1 rounded-full', i <= index ? 'bg-primary' : 'bg-muted')} />
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} className="text-muted-foreground">
              Zamknij
            </Button>
            <div className="flex gap-2">
              {index > 0 && (
                <Button variant="outline" size="sm" onClick={onBack}>
                  <ArrowLeft className="mr-1 h-4 w-4" /> Wstecz
                </Button>
              )}
              <Button size="sm" onClick={onNext} disabled={waitingForRoute} autoFocus={!practice}>
                {last ? (
                  <>
                    <Check className="mr-1 h-4 w-4" /> Zakończ
                  </>
                ) : (
                  <>
                    Dalej <ArrowRight className="ml-1 h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </>,
    document.body,
  )
}
