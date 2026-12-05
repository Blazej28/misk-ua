'use client'

import { MiskLogo } from '@/components/brand/misk-logo'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth'
import { ThemeToggle } from '@/components/theme-toggle'
import { Loader2, Shield, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ModeSwitcher } from '@/components/mode-switcher'

export default function NimdaLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { currentUser, isAuthenticated, isLoading } = useAuth()
  const router = useRouter()
  const [accessChecked, setAccessChecked] = useState(false)

  useEffect(() => {
    if (isLoading) return

    // Not logged in - redirect to login
    if (!isAuthenticated || !currentUser) {
      router.push('/login')
      return
    }

    // Check if user is super_admin
    if (currentUser.role !== 'super_admin') {
      setAccessChecked(true)
      return
    }

    setAccessChecked(true)
  }, [isLoading, isAuthenticated, currentUser, router])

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

  // Access denied - not super_admin
  if (currentUser?.role !== 'super_admin') {
    return (
      <div className="dark min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center">
        <div className="text-center max-w-md mx-auto p-8">
          <ShieldAlert className="h-16 w-16 text-red-500 mx-auto mb-6" />
          <h1 className="text-2xl font-bold text-white mb-2">Brak dostępu</h1>
          <p className="text-zinc-400 mb-6">
            Ta sekcja jest dostępna tylko dla administratorów systemu.
          </p>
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
              <Shield className="h-5 w-5 text-amber-500" />
              <span className="text-lg font-semibold text-white hidden sm:inline">Panel Super Admina</span>
              <span className="text-xs bg-amber-500/20 text-amber-400 px-2 py-1 rounded-full hidden sm:inline">
                System
              </span>
            </div>
            <div className="flex items-center gap-2 sm:gap-4">
              <span className="text-sm text-zinc-400 hidden md:inline">
                {currentUser?.name}
              </span>
              <ThemeToggle />
              <div className="w-52 max-w-[48vw]">
                <ModeSwitcher role={currentUser?.role} protocolWriter={currentUser?.protocol_writer} current="superadmin" variant="dark" />
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>
    </div>
  )
}
