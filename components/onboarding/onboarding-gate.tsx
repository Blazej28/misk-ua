'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LogOut, Sparkles, X } from 'lucide-react'
import { useFeature } from '@/lib/feature-flags/client'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { OnboardingWizard } from './onboarding-wizard'

interface Status {
  ready: boolean
  blocked: boolean
  suggest?: boolean
  canComplete?: boolean
}

const cache = new Map<string, Status>()
const CHANGED = 'onboarding-status-changed'

/** Po zakończeniu onboardingu: wszystkie miejsca wczytują stan ponownie. */
export function refreshOnboardingStatus(companyId: string) {
  cache.delete(companyId)
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: companyId }))
}

/** Stan onboardingu firmy dla zalogowanej osoby. null = jeszcze nie wiadomo (wtedy nic nie blokujemy). */
export function useOnboardingStatus(companyId: string | null | undefined): Status | null {
  const [status, setStatus] = useState<Status | null>(() => (companyId ? (cache.get(companyId) ?? null) : null))
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === companyId) setVersion(v => v + 1)
    }
    window.addEventListener(CHANGED, on)
    return () => window.removeEventListener(CHANGED, on)
  }, [companyId])
  useEffect(() => {
    if (!companyId) return setStatus(null)
    const hit = cache.get(companyId)
    setStatus(hit ?? null)
    if (hit && !hit.blocked && !hit.suggest) return
    let cancelled = false
    fetch(`/api/onboarding?companyId=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: Status | null) => {
        if (!d || cancelled) return
        cache.set(companyId, d)
        setStatus(d)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [companyId, version])
  return status
}

/**
 * Obowiązkowy onboarding nowej firmy (MISK-005): dopóki Właściciel go nie zakończy, zamiast panelu
 * jest ekran „Poznajmy Twoją firmę”. Księgowej i superadminowi nic nie blokujemy; firmy sprzed
 * onboardingu nie mają blokady (najwyżej podpowiedź na pulpicie).
 */
export function OnboardingGate({ children, disabled = false }: { children: React.ReactNode; disabled?: boolean }) {
  const { activeCompany } = useApp()
  const { logout } = useAuth()
  const status = useOnboardingStatus(disabled ? null : activeCompany?.id)
  if (disabled || !activeCompany || !status?.blocked) return <>{children}</>

  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-md">
            <Image src="/images/logo.webp" alt="" fill sizes="32px" className="object-cover" />
          </span>
          <span className="truncate text-sm font-medium">{activeCompany.name}</span>
        </div>
        <Button variant="ghost" size="sm" onClick={logout}>
          <LogOut className="mr-1.5 h-4 w-4" /> Вийти
        </Button>
      </header>
      <main className="px-4">
        {status.canComplete ? (
          <OnboardingWizard
            companyId={activeCompany.id}
            onDone={() => {
              refreshOnboardingStatus(activeCompany.id)
              window.location.assign('/client')
            }}
          />
        ) : (
          <Card className="mx-auto mt-10 max-w-lg">
            <CardContent className="space-y-2 p-6">
              <p className="font-semibold">Фірма завершує налаштування</p>
              <p className="text-sm text-muted-foreground">
                Власник фірми {activeCompany.name} зараз заповнює опис діяльності. Панель стане доступною, коли він
                завершить.
              </p>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  )
}

/** Podpowiedź na pulpicie dla firm sprzed onboardingu: dobrowolne „Poznajmy Twoją firmę”. */
export function OnboardingSuggestion({ place = 'layout' }: { place?: 'layout' | 'today' }) {
  const pathname = usePathname()
  // Nowy układ: podpowiedź pod sprawami do decyzji (wstawia ją ekran „Dziś”), żeby ich nie spychała w dół
  const below = useFeature('workspace_v2').on
  const { activeCompany } = useApp()
  const onDashboard = pathname === '/client' || pathname === '/'
  const status = useOnboardingStatus(onDashboard ? activeCompany?.id : null)
  const [hidden, setHidden] = useState(false)
  if (below !== (place === 'today')) return null
  if (!onDashboard || !activeCompany || !status?.suggest || hidden) return null
  const dismiss = () => {
    setHidden(true)
    fetch('/api/onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId: activeCompany.id, action: 'dismiss' }),
    })
      .then(() => refreshOnboardingStatus(activeCompany.id))
      .catch(() => undefined)
  }
  return (
    <Card className="mb-4 border-primary/30 bg-primary/5">
      <CardContent className="flex items-start gap-3 p-4">
        <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-medium">Налаштуйте панель під свою фірму</p>
          <p className="text-sm text-muted-foreground">
            Розкажіть MiSKA, чим займається фірма. Вона запропонує модулі та ярлики під вашу діяльність.
          </p>
          <Button asChild size="sm">
            <Link href="/onboarding">Познайомимося з вашою фірмою</Link>
          </Button>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Більше не показувати"
          className="rounded p-1 text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      </CardContent>
    </Card>
  )
}
