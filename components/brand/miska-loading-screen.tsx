'use client'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import Image from 'next/image'
import { FileDown, FolderCheck, MessageCircle, ShieldCheck } from 'lucide-react'
import { miskaImageSrc, useChristmasSeason } from '@/lib/swieta'

/**
 * Ekran ładowania MiSK: MiSKa w całej postaci (ostry obraz WebP), obok logo, hasło, 3 zalety
 * i odznaki – ta sama wizualizacja co panel marki na ekranie logowania.
 *
 * Pokazuje się RAZ i płynnie znika. Podczas wczytywania kilka miejsc po kolei pokazuje ekran
 * ładowania (logowanie → layout panelu → dane firmy), więc wcześniej użytkownik widział go 2–3 razy
 * (za każdym razem od nowa z animacją wejścia). Teraz:
 * - każde `<MiskaLoadingScreen />` ma identyczny wygląd, bez animacji wejścia i z paskiem postępu
 *   zsynchronizowanym z zegarem strony – zamiana jednego na drugi jest niewidoczna,
 * - `<MiskaSplashHost />` (w głównym layoucie) przejmuje ekran, gdy ostatni z nich zniknie:
 *   chwilę czeka, czy nie pojawi się następny, a potem wygasza ekran ładowania nad gotową stroną.
 */

const TEXTS = {
  alt: 'MiSKA – Моя Інтерактивна Супер Бухгалтерка',
  logoAlt: 'MiSK – Моя Інтерактивна Супер Бухгалтерка',
  headline: ['Бухгалтерія вашої компанії,', 'зібрана в одній панелі.'],
  lead: 'Для бухгалтерських бюро та їхніх клієнтів. Кожен бачить те, що стосується саме його.',
  features: [
    {
      icon: FileDown,
      title: 'Електронні рахунки самі надходять до бюро',
      text: 'Щодня завантажуємо продажі та покупки без надсилання файлів.',
    },
    {
      icon: FolderCheck,
      title: 'Документи й розрахунки в одному місці',
      text: 'Ви бачите, чого бракує в місяці і що вже проведено.',
    },
    {
      icon: MessageCircle,
      title: 'Зв’язок із бухгалтером без листів',
      text: 'Фото чеків, поліси, кадрові документи й протоколи, надіслані в WhatsApp, одразу потрапляють у систему.',
    },
  ],
  badges: ['Електронні рахунки', 'Асистентка MiSKA', 'Зашифроване з’єднання'],
  loading: 'Завантаження…',
}

// ── Licznik aktywnych ekranów ładowania (wspólny dla całej strony) ──────────────────────────────
let holds = 0
let finishedOnce = false
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const getHolds = () => holds
const getServerHolds = () => 0
function changeHolds(delta: number) {
  holds = Math.max(0, holds + delta)
  listeners.forEach(fn => fn())
}

/** Czy ekran ładowania jest jeszcze widoczny (albo właśnie się wygasza). Np. dymek MiSKi czeka, aż zniknie. */
let hostVisible = false
export function isSplashOnScreen(): boolean {
  return holds > 0 || hostVisible
}

const BAR_MS = 1600

/** Pasek postępu: faza animacji liczona od startu strony, więc kolejne ekrany nie zaczynają jej od nowa. */
function ProgressBar({ label }: { label: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (ref.current) ref.current.style.animationDelay = `-${Math.round(performance.now() % BAR_MS)}ms`
  }, [])
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative h-1 w-[min(16rem,60vw)] overflow-hidden rounded-full bg-white/10">
        <span
          ref={ref}
          className="miska-pasek absolute inset-y-0 left-0 w-2/5 rounded-full bg-gradient-to-r from-transparent via-teal-300 to-transparent"
          style={{ animation: `miska-pasek ${BAR_MS}ms ease-in-out infinite` }}
        />
      </div>
      <span className="text-xs font-medium tracking-wide text-white/55">{label}</span>
    </div>
  )
}

/** Sama wizualizacja (bez logiki pokazywania). */
function SplashVisual({ fadeIn = false }: { fadeIn?: boolean }) {
  const xmas = useChristmasSeason()
  return (
    <div
      role="status"
      aria-live="polite"
      className={`relative isolate flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-hidden bg-[#0b1430] px-3 pb-20 pt-6 text-white sm:px-8 ${fadeIn ? 'animate-in fade-in duration-300' : ''}`}
    >
      <style>{`
        @keyframes miska-pasek { 0% { transform: translateX(-110%) } 100% { transform: translateX(260%) } }
        @media (prefers-reduced-motion: reduce) { .miska-pasek { animation: none !important; transform: translateX(75%) } }
      `}</style>

      {/* Tło: granat z turkusową poświatą za postacią i w prawym górnym rogu */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_55%_60%_at_22%_55%,rgba(20,140,130,0.32),transparent_70%),radial-gradient(ellipse_45%_35%_at_100%_0%,rgba(30,120,130,0.35),transparent_70%)]"
      />

      <div className="flex w-full max-w-5xl items-center justify-center gap-[clamp(0.25rem,4vw,4rem)]">
        {/* MiSKA w całej postaci */}
        <div className="relative aspect-[626/1529] h-[min(64dvh,112vw,50rem)] shrink-0 sm:h-[min(74dvh,88vw,50rem)]">
          <div aria-hidden className="absolute -bottom-2 left-[8%] right-[8%] h-6 rounded-[50%] bg-black/45 blur-md" />
          <Image
            src={miskaImageSrc('miska-postac.webp', xmas)}
            alt={TEXTS.alt}
            fill
            priority
            sizes="(max-width: 640px) 38vw, 360px"
            className="relative object-contain drop-shadow-[0_18px_40px_rgba(0,0,0,0.4)]"
          />
        </div>

        <div className="flex min-w-0 max-w-xl flex-col gap-[clamp(0.6rem,2.2dvh,1.75rem)]">
          <div className="relative aspect-[697/282] w-[clamp(9.5rem,30vw,20rem)]">
            <Image
              src="/images/misk-napis-kontur.webp"
              alt={TEXTS.logoAlt}
              fill
              priority
              sizes="(max-width: 640px) 34vw, 320px"
              className="object-contain drop-shadow-[0_8px_20px_rgba(0,0,0,0.25)]"
            />
          </div>

          <div className="space-y-[clamp(0.35rem,1.2dvh,0.9rem)]">
            <h1 className="text-[clamp(1.15rem,min(4.4vw,4.6dvh),2.85rem)] font-bold leading-[1.08] tracking-tight">
              {TEXTS.headline[0]} <br className="hidden lg:block" />
              {TEXTS.headline[1]}
            </h1>
            <p className="hidden text-[clamp(0.78rem,min(2.2vw,2.2dvh),1.2rem)] leading-snug text-white/70 sm:block">
              {TEXTS.lead}
            </p>
          </div>

          <ul className="space-y-[clamp(0.45rem,1.8dvh,1.4rem)]">
            {TEXTS.features.map(f => (
              <li key={f.title} className="flex gap-[clamp(0.5rem,1.6vw,1rem)]">
                <span className="mt-0.5 flex size-[clamp(1.9rem,min(5vw,4.6dvh),2.85rem)] shrink-0 items-center justify-center rounded-xl bg-teal-400/15 text-teal-300 ring-1 ring-teal-300/20">
                  <f.icon className="size-[55%]" />
                </span>
                <div className="min-w-0">
                  <p className="text-[clamp(0.78rem,min(2.2vw,2.1dvh),1.15rem)] font-semibold leading-snug">
                    {f.title}
                  </p>
                  <p className="hidden text-[clamp(0.72rem,min(1.8vw,1.8dvh),1rem)] leading-snug text-white/65 sm:block">
                    {f.text}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-2">
            {TEXTS.badges.map(b => (
              <span
                key={b}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[clamp(0.66rem,min(1.6vw,1.5dvh),0.875rem)] font-medium text-white/85"
              >
                <ShieldCheck className="size-3.5 text-teal-300" />
                {b}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] flex justify-center">
        <ProgressBar label={TEXTS.loading} />
      </div>
    </div>
  )
}

/**
 * Ekran ładowania na czas wczytywania sesji i danych. Można go zwracać w kilku miejscach po kolei –
 * użytkownik i tak zobaczy jeden ekran, który na końcu płynnie zniknie.
 */
export function MiskaLoadingScreen() {
  // Jeśli ekran ładowania już raz zniknął (np. zmiana firmy po wczytaniu panelu), wchodzi miękko.
  const [fadeIn] = useState(() => finishedOnce)
  useLayoutEffect(() => {
    changeHolds(1)
    return () => changeHolds(-1)
  }, [])
  return <SplashVisual fadeIn={fadeIn} />
}

const COVER_MS = 250 // ile czekamy, czy po zniknięciu jednego ekranu ładowania nie pojawi się następny
const FADE_MS = 450

/** Wygaszanie ekranu ładowania nad gotową stroną. Raz, w głównym layoucie. */
export function MiskaSplashHost() {
  const active = useSyncExternalStore(subscribe, getHolds, getServerHolds)
  const [phase, setPhase] = useState<'off' | 'cover' | 'fade'>('off')
  const wasActive = useRef(false)

  useLayoutEffect(() => {
    if (active > 0) {
      wasActive.current = true
      setPhase('off')
      return
    }
    if (!wasActive.current) return
    wasActive.current = false
    setPhase('cover')
    const t1 = setTimeout(() => setPhase('fade'), COVER_MS)
    const t2 = setTimeout(() => {
      setPhase('off')
      finishedOnce = true
    }, COVER_MS + FADE_MS)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [active])

  useEffect(() => {
    hostVisible = phase !== 'off'
  }, [phase])

  useEffect(() => {
    if (phase === 'off') return
    // Gdy nakładka jest na ekranie, nie przewijamy strony pod spodem.
    const el = document.documentElement
    const prev = el.style.overflow
    el.style.overflow = 'hidden'
    return () => {
      el.style.overflow = prev
    }
  }, [phase])

  if (phase === 'off') return null
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[200]"
      style={{ opacity: phase === 'fade' ? 0 : 1, transition: `opacity ${FADE_MS}ms ease-out` }}
    >
      <SplashVisual />
    </div>
  )
}
