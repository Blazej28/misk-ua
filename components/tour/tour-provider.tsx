'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useApp } from '@/lib/context'
import { useFeature } from '@/lib/feature-flags/client'
import { useCompanyAccess } from '@/lib/use-company-access'
import { isPersonalPath } from '@/components/personal/account-type-switcher'
import { tourById, tourSteps, type TourContext as TourCtxData, type TourDef, type TourStep } from '@/lib/tour/tours'
import { stepNarration } from '@/lib/tour/narration'
import type { GuidePlace } from '@/lib/tour/guide-place'
import { TOUR_Z, TourOverlay } from './tour-overlay'
import { TourGuide } from './tour-guide'
import { narrate, preloadNarration, stopNarration, unlockNarrator } from './narrator'
import { useTourPref } from './tour-voice-settings'

/**
 * Samouczek krok po kroku (nakładka na prawdziwy program): stan bieżącego samouczka, przejścia między ekranami
 * i ukończone samouczki (w tej przeglądarce, osobno dla każdej osoby). Definicje kroków: lib/tour/tours.ts.
 */

interface Run {
  tourId: string
  index: number
}

interface TourApi {
  /** Samouczki pasujące do firmy i trybu (moduły, uprawnienia). */
  ctx: TourCtxData
  run: Run | null
  tour: TourDef | null
  steps: TourStep[]
  start: (tourId: string) => void
  stop: () => void
  next: () => void
  back: () => void
  done: string[]
  centerOpen: boolean
  setCenterOpen: (open: boolean) => void
}

const Ctx = createContext<TourApi | null>(null)
const RUN_KEY = 'misk-tour-run'
const doneKey = (userId: string) => `misk-tours-done:${userId}`

export const OPEN_TOURS_EVENT = 'misk-open-tours'

function readDone(userId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(doneKey(userId)) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function useTour(): TourApi | null {
  return useContext(Ctx)
}

/** Ścieżka adresu bez parametrów (do porównania z `route` kroku). */
export const pathOnly = (href: string) => href.split(/[?#]/)[0]

export function TourProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, viewMode, activeCompany } = useApp()
  const access = useCompanyAccess(activeCompany?.id)
  const router = useRouter()
  const pathname = usePathname() || ''
  const userId = currentUser?.id ?? ''

  const personal = isPersonalPath(pathname)
  const workspaceV2 = useFeature('workspace_v2').on
  const ctx = useMemo<TourCtxData>(
    () => ({
      mode: viewMode === 'accountant' ? 'accountant' : 'client',
      personal,
      modules: access?.modules ?? null,
      view: access?.view ?? null,
      workspaceV2,
    }),
    [viewMode, personal, access?.modules, access?.view, workspaceV2],
  )

  const [run, setRun] = useState<Run | null>(null)
  const [done, setDone] = useState<string[]>([])
  const [centerOpen, setCenterOpen] = useState(false)

  // Po odświeżeniu strony samouczek trwa dalej (ta sama karta przeglądarki)
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(RUN_KEY) ?? 'null') as Run | null
      if (saved && tourById(saved.tourId)) setRun(saved)
    } catch {}
  }, [])
  useEffect(() => {
    try {
      if (run) sessionStorage.setItem(RUN_KEY, JSON.stringify(run))
      else sessionStorage.removeItem(RUN_KEY)
    } catch {}
  }, [run])
  useEffect(() => {
    if (userId) setDone(readDone(userId))
  }, [userId])
  useEffect(() => {
    const open = () => setCenterOpen(true)
    window.addEventListener(OPEN_TOURS_EVENT, open)
    return () => window.removeEventListener(OPEN_TOURS_EVENT, open)
  }, [])

  const tour = run ? (tourById(run.tourId) ?? null) : null
  const steps = useMemo(() => (tour ? tourSteps(tour, ctx) : []), [tour, ctx])

  const markDone = useCallback(
    (id: string) => {
      if (!userId) return
      setDone(prev => {
        const nextDone = prev.includes(id) ? prev : [...prev, id]
        try {
          localStorage.setItem(doneKey(userId), JSON.stringify(nextDone))
        } catch {}
        return nextDone
      })
    },
    [userId],
  )

  const start = useCallback((tourId: string) => {
    if (!tourById(tourId)) return
    unlockNarrator()
    setCenterOpen(false)
    setRun({ tourId, index: 0 })
  }, [])
  const stop = useCallback(() => setRun(null), [])
  const next = useCallback(() => {
    setRun(r => {
      if (!r) return r
      if (r.index + 1 >= steps.length) {
        markDone(r.tourId)
        return null
      }
      return { ...r, index: r.index + 1 }
    })
  }, [steps.length, markDone])
  const back = useCallback(() => setRun(r => (r && r.index > 0 ? { ...r, index: r.index - 1 } : r)), [])

  // Krok z innym ekranem: przejście na jego adres (samouczek czeka, aż ekran się otworzy)
  const step = run ? steps[run.index] : undefined
  useEffect(() => {
    if (!step?.route) return
    // Ten sam ekran, ale inna zakładka (np. /prywatne?tab=paragony) – też przechodzimy
    const otherTab = step.route.includes('?') && step.route !== window.location.pathname + window.location.search
    if (pathOnly(step.route) !== pathname || otherTab) router.push(step.route)
  }, [step, pathname, router])

  // Wylogowanie albo zmiana trybu w trakcie: samouczek innego trybu kończy się
  useEffect(() => {
    if (tour && tour.mode !== 'private' && tour.mode !== ctx.mode) setRun(null)
  }, [tour, ctx.mode])
  // Indeks poza listą (np. po wyłączeniu modułu) – na ostatni krok
  useEffect(() => {
    if (run && steps.length && run.index >= steps.length) setRun({ ...run, index: steps.length - 1 })
  }, [run, steps.length])

  // MiSKa opowiada krok nagranym głosem (po polsku; przy innym języku programu tekst jest przetłumaczony, więc milczy).
  // Następne nagranie wczytuje się w tle.
  const voiceOn = useTourPref('voice')
  const guideOn = useTourPref('guide')
  const [place, setPlace] = useState<GuidePlace | null>(null)
  const nextStep = run ? steps[run.index + 1] : undefined
  const say = step ? stepNarration(step) : null
  const sayNext = nextStep ? stepNarration(nextStep) : null
  useEffect(() => {
    if (!say || !voiceOn || !/^pl/i.test(document.documentElement.lang || 'pl')) return
    void narrate(say)
    if (sayNext) preloadNarration(sayNext)
    return stopNarration
  }, [say, sayNext, voiceOn])

  const api: TourApi = {
    ctx,
    run,
    tour,
    steps,
    start,
    stop,
    next,
    back,
    done,
    centerOpen,
    setCenterOpen,
  }

  return (
    <Ctx.Provider value={api}>
      {children}
      {run && tour && step && (
        <TourOverlay
          key={`${run.tourId}-${run.index}`}
          tour={tour}
          step={step}
          index={run.index}
          total={steps.length}
          ctx={ctx}
          waitingForRoute={!!step.route && pathOnly(step.route) !== pathname}
          onPlace={setPlace}
          narration={say ?? ''}
          onNext={next}
          onBack={back}
          onClose={stop}
          onStartTour={id => {
            markDone(run.tourId)
            start(id)
          }}
        />
      )}
      {run && step && guideOn && <TourGuide place={place} zIndex={TOUR_Z + 2} />}
    </Ctx.Provider>
  )
}
