'use client'

import { MiskLogo } from '@/components/brand/misk-logo'
import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import { ThemeToggle } from '@/components/theme-toggle'
import { Loader2, LogOut, Shield, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TwoFactorCard } from '@/components/auth/two-factor-card'
import { PasskeysCard } from '@/components/auth/passkeys-card'
import { TestPanelButtons } from '@/components/nimda/test-panels'
import { ModeSwitcher } from '@/components/mode-switcher'
import { isServicePath } from '@/lib/platform/misk-company'

const servicePath = (p: string | null) => isServicePath(p)

export default function NimdaLayout({ children }: { children: React.ReactNode }) {
  const { currentUser, isAuthenticated, isLoading, logout } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const [accessChecked, setAccessChecked] = useState(false)
  const isSuperAdmin = currentUser?.role === 'super_admin'
  const isService = !isSuperAdmin && currentUser?.service_operator === true
  const allowed = isSuperAdmin || (isService && servicePath(pathname))

  const signOut = () => {
    logout()
    router.replace('/login')
  }

  useEffect(() => {
    if (isLoading) return

    // Not logged in - redirect to login
    if (!isAuthenticated || !currentUser) {
      router.push('/login')
      return
    }

    // Administrator MiSK (bez roli superadmina) pracuje tylko w firmie „MiSK” z przełącznika firm (/misk/…)
    if (currentUser.role !== 'super_admin' && currentUser.service_operator && !currentUser.superAdminNeeds2fa) {
      router.replace(servicePath(pathname) ? pathname.replace(/^\/nimda/, '/misk') : '/misk/obsluga')
      return
    }

    setAccessChecked(true)
  }, [isLoading, isAuthenticated, currentUser, router, pathname])

  // Loading state
  if (isLoading || !accessChecked) {
    return (
      <div className="dark min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin text-zinc-400 mx-auto mb-4" />
          <p className="text-zinc-400">Sprawdzanie uprawnień...</p>
        </div>
      </div>
    )
  }

  // Superadmin bez drugiego kroku logowania: włącza go tutaj. Ustawienia są niedostępne dla konta bez firm.
  if (currentUser?.superAdminNeeds2fa) {
    return (
      <div className="dark min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center">
        <div className="w-full max-w-md mx-auto space-y-4 p-4 sm:p-8">
          <ShieldAlert className="h-12 w-12 text-amber-400 mx-auto" />
          <h1 className="text-2xl font-bold text-white text-center">Włącz weryfikację dwuetapową</h1>
          <p className="text-zinc-400 text-center">
            Panel superadmina działa tylko na koncie z weryfikacją dwuetapową (2FA). Włącz ją poniżej albo dodaj klucz
            dostępu (odcisk palca, Windows Hello), zapisz kody zapasowe i przejdź do panelu.
          </p>
          <TwoFactorCard />
          <PasskeysCard />
          <Button onClick={() => window.location.assign('/nimda')} className="w-full">
            Przejdź do panelu
          </Button>
          <Button onClick={signOut} variant="ghost" className="w-full text-zinc-300">
            <LogOut className="mr-1.5 h-4 w-4" /> Wyloguj
          </Button>
        </div>
      </div>
    )
  }

  // Brak dostępu: ani superadmin, ani obsługa programu na swoim ekranie
  if (!allowed) {
    return (
      <div className="dark min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center">
        <div className="text-center max-w-md mx-auto p-8">
          <ShieldAlert className="h-16 w-16 text-red-500 mx-auto mb-6" />
          <h1 className="text-2xl font-bold text-white mb-2">Brak dostępu</h1>
          <p className="text-zinc-400 mb-6">Ta sekcja jest dostępna tylko dla administratorów systemu.</p>
          <Button
            onClick={() => router.push('/')}
            variant="outline"
            className="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
          >
            Wróć do panelu
          </Button>
        </div>
      </div>
    )
  }

  // Access granted - render children
  return (
    <div className="dark min-h-screen bg-zinc-950 text-zinc-100">
      {/* Header */}
      <header className="border-b border-zinc-800 bg-zinc-900/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-3">
              <MiskLogo tone="dark" subtitle={false} className="w-24 sm:w-28" />
              <Shield className="h-5 w-5 text-amber-700 dark:text-amber-400" />
              <span className="text-lg font-semibold text-white hidden sm:inline">
                {isService ? 'Administrator MiSK' : 'Panel Super Admina'}
              </span>
              <span className="text-xs bg-amber-500/20 text-amber-400 px-2 py-1 rounded-full hidden sm:inline">
                System
              </span>
            </div>
            <div className="flex items-center gap-2 sm:gap-4">
              <span className="text-sm text-zinc-400 hidden md:inline">{currentUser?.name}</span>
              <ThemeToggle />
              <div className="w-52 max-w-[38vw] sm:max-w-[48vw]">
                <ModeSwitcher
                  role={currentUser?.role}
                  userId={currentUser?.id}
                  protocolWriter={currentUser?.protocol_writer}
                  current="superadmin"
                  variant="dark"
                />
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={signOut}
                aria-label="Wyloguj"
                title="Wyloguj"
                className="shrink-0 px-2 text-zinc-300 hover:bg-zinc-800 hover:text-white"
              >
                <LogOut className="h-4 w-4 lg:mr-1.5" />
                <span className="hidden lg:inline">Wyloguj</span>
              </Button>
            </div>
          </div>
          {/* Testowe panele (fikcyjne dane) bez rejestracji i bez wchodzenia do prawdziwej firmy */}
          {isSuperAdmin && (
            <div className="flex flex-wrap items-center gap-2 pb-3">
              <span className="text-xs text-zinc-400">Testowe panele:</span>
              <TestPanelButtons className="border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white" />
            </div>
          )}
        </div>
      </header>

      {/* Main content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">{children}</main>
    </div>
  )
}
