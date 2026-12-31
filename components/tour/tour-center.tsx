'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CheckCircle2, Clock, GraduationCap, PlayCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useApp } from '@/lib/context'
import { useOnboardingStatus } from '@/components/onboarding/onboarding-gate'
import { useCompanyAccess } from '@/lib/use-company-access'
import { canAskForModule } from '@/components/modules/module-requests'
import { availableTours, FIRM_TOUR_ID, TOUR_GROUPS, type TourDef } from '@/lib/tour/tours'
import { cn } from '@/lib/utils'
import { Switch } from '@/components/ui/switch'
import { setTourPref, useTourPref } from './tour-voice-settings'
import { useTour } from './tour-provider'

/** Przycisk z czapką w górnym pasku: otwiera listę samouczków. */
export function TourButton({ className }: { className?: string }) {
  const tour = useTour()
  if (!tour) return null
  return (
    <Button
      variant="ghost"
      size="icon"
      data-tour="tour-button"
      className={cn('relative rounded-xl text-muted-foreground hover:text-foreground', className)}
      aria-label="Samouczki krok po kroku"
      title="Samouczki – przeprowadzę Cię krok po kroku przez program"
      onClick={() => tour.setCenterOpen(true)}
    >
      <GraduationCap className="h-5 w-5" />
    </Button>
  )
}

/** Samouczki w menu konta na telefonie księgowej: w górnym pasku miejsce zajmuje nazwa klienta i licznik czasu. */
export function TourMenuItem() {
  const tour = useTour()
  if (!tour) return null
  return (
    <DropdownMenuItem onClick={() => tour.setCenterOpen(true)} className="cursor-pointer sm:hidden">
      <GraduationCap className="mr-2 h-4 w-4" />
      Samouczki
    </DropdownMenuItem>
  )
}

/** Okno „Samouczki krok po kroku”: lista samouczków pasujących do firmy (moduły z profilu działalności). */
export function TourCenter() {
  const tour = useTour()
  const { activeCompany } = useApp()
  const access = useCompanyAccess(activeCompany?.id)
  const voiceOn = useTourPref('voice')
  const guideOn = useTourPref('guide')
  if (!tour) return null
  const list = availableTours(tour.ctx)
  const groups = (Object.keys(TOUR_GROUPS) as TourDef['group'][])
    .map(g => ({ g, items: list.filter(t => t.group === g) }))
    .filter(x => x.items.length)
  const doneCount = list.filter(t => tour.done.includes(t.id)).length

  return (
    <Dialog open={tour.centerOpen} onOpenChange={tour.setCenterOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-primary" /> Samouczki krok po kroku
          </DialogTitle>
          <DialogDescription>
            Przeprowadzę Cię po prawdziwym programie: podświetlę, co kliknąć, i powiem, co to robi. Na krokach „Spróbuj
            sam” możesz od razu wpisać prawdziwe dane.
            {tour.ctx.personal
              ? ''
              : ` Lista pasuje do modułów włączonych ${activeCompany?.name ? `w firmie ${activeCompany.name.replace(/\.$/, '')}` : 'w Twojej firmie'}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl bg-muted/50 p-3 text-sm">
          <label className="flex items-center gap-2">
            <Switch checked={voiceOn} onCheckedChange={on => setTourPref('voice', on)} />
            Głos MiSKi
          </label>
          <label className="flex items-center gap-2">
            <Switch checked={guideOn} onCheckedChange={on => setTourPref('guide', on)} />
            Pokazuj MiSKę
          </label>
        </div>

        {list.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Ukończone: {doneCount} z {list.length}
          </p>
        )}

        <div className="space-y-5">
          {groups.map(({ g, items }) => (
            <section key={g} className="space-y-2">
              <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{TOUR_GROUPS[g]}</h3>
              <ul className="space-y-2">
                {items.map(t => {
                  const done = tour.done.includes(t.id)
                  return (
                    <li
                      key={t.id}
                      className="flex items-start gap-3 rounded-xl border p-3 transition-colors hover:border-primary/40 hover:bg-primary/5"
                    >
                      {done ? (
                        <CheckCircle2
                          className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
                          aria-label="Ukończony"
                        />
                      ) : (
                        <PlayCircle className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                          {t.title}
                          <span className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground">
                            <Clock className="h-3 w-3" /> {t.minutes} min
                          </span>
                          {done && (
                            <Badge variant="secondary" className="text-[10px]">
                              ukończony
                            </Badge>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">{t.summary}</p>
                      </div>
                      <Button size="sm" variant={done ? 'outline' : 'default'} onClick={() => tour.start(t.id)}>
                        {done ? 'Powtórz' : 'Zacznij'}
                      </Button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          {!tour.ctx.personal && canAskForModule(access) && (
            <p className="text-sm text-muted-foreground">
              Chcesz moduł, którego firma jeszcze nie ma?{' '}
              <Link
                href="/settings/program#popros"
                className="text-primary hover:underline"
                onClick={() => tour.setCenterOpen(false)}
              >
                Zobacz samouczki i poproś szefa
              </Link>
            </p>
          )}
          {list.length === 0 && (
            <p className="text-sm text-muted-foreground">W tym widoku nie ma jeszcze samouczków.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

const WELCOME_KEY = (userId: string) => `misk-tour-welcome:${userId}`
/** Firma założona w ostatnich 21 dniach = nowe konto: proponujemy samouczek raz po pierwszym wejściu na panel. */
const NEW_COMPANY_DAYS = 21

/**
 * Nowe konto: po pierwszym wejściu na Panel klienta okno „Pokażę Ci program krok po kroku?” (raz na osobę
 * w tej przeglądarce). Czeka, aż zamkną się inne okna (zgoda na politykę prywatności, zaproszenia).
 */
export function TourWelcome() {
  const tour = useTour()
  const { currentUser, activeCompany, viewMode } = useApp()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const userId = currentUser?.id

  const createdAt = activeCompany?.created_at ? Date.parse(activeCompany.created_at) : NaN
  const isNew = Number.isFinite(createdAt) && Date.now() - createdAt < NEW_COMPANY_DAYS * 86_400_000
  const eligible =
    !!tour &&
    !!userId &&
    viewMode === 'client' &&
    pathname === '/client' &&
    isNew &&
    !activeCompany?.is_platform &&
    !tour.run

  useEffect(() => {
    if (!eligible || !userId) return
    try {
      if (localStorage.getItem(WELCOME_KEY(userId))) return
    } catch {
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const tryOpen = () => {
      if (cancelled) return
      // Inne okno (np. zgoda na politykę prywatności) albo link, który sam uruchomi samouczek – spróbuj za chwilę
      if (
        new URLSearchParams(window.location.search).has('samouczek') ||
        document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')
      ) {
        timer = setTimeout(tryOpen, 1500)
        return
      }
      setOpen(true)
    }
    timer = setTimeout(tryOpen, 1200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [eligible, userId])

  if (!tour || !userId) return null
  const remember = () => {
    try {
      localStorage.setItem(WELCOME_KEY(userId), new Date().toISOString())
    } catch {}
  }
  const close = (startTour: boolean) => {
    remember()
    setOpen(false)
    if (startTour) window.setTimeout(() => tour.start(FIRM_TOUR_ID), 250)
  }

  return (
    <Dialog open={open} onOpenChange={o => !o && close(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-primary" /> Показати вам програму крок за кроком?
          </DialogTitle>
          <DialogDescription>
            За 3 хвилини пройдемо разом панель: як виставити рахунок, де додати документ і що ми ввімкнули для вашої
            компанії. Усі навчальні тури потім знайдете під іконкою шапочки у верхній панелі.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => close(false)}>
            Пізніше
          </Button>
          <Button onClick={() => close(true)}>Показати програму</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Link do wysłania osobie z kontem w firmie: /client?samouczek=1 od razu uruchamia „Pierwsze kroki w MiSK”
 * (niezalogowany najpierw się loguje i wraca pod ten adres). Panel klienta sam przechodzi z Trybu księgowej do Trybu
 * użytkownika, więc czekamy na tę zmianę. Rola „Pracownik” (widzi tylko „Moje dokumenty”) dostaje listę samouczków. Parametr znika z adresu dopiero po starcie, więc
 * nowa firma zobaczy samouczek po zakończeniu onboardingu.
 */
export function TourFromLink() {
  const tour = useTour()
  const { currentUser, activeCompany, viewMode } = useApp()
  const pathname = usePathname()
  const access = useCompanyAccess(activeCompany?.id)
  const [wanted, setWanted] = useState(false)
  const handled = useRef(false)
  const onboarding = useOnboardingStatus(wanted ? activeCompany?.id : null)

  useEffect(() => {
    if (pathname === '/client' && new URLSearchParams(window.location.search).get('samouczek') === '1') setWanted(true)
  }, [pathname])

  const userId = currentUser?.id
  const ready = wanted && viewMode === 'client' && !!tour && !!userId && !!access && !!onboarding && !onboarding.blocked
  const listOnly = !!access?.ownOnly
  const start = tour?.start
  const openList = tour?.setCenterOpen

  useEffect(() => {
    if (!ready || handled.current || !start || !openList || !userId) return
    handled.current = true
    setWanted(false)
    const url = new URL(window.location.href)
    url.searchParams.delete('samouczek')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    if (listOnly) {
      openList(true)
      return
    }
    // Samouczek już ruszył, więc okno „Pokażę Ci program krok po kroku?” nie zapyta o to samo
    try {
      localStorage.setItem(WELCOME_KEY(userId), new Date().toISOString())
    } catch {}
    start(FIRM_TOUR_ID)
  }, [ready, listOnly, start, openList, userId])

  return null
}
