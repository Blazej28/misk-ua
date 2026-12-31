'use client'

import { MiskLogo } from '@/components/brand/misk-logo'
import { useEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Building2, LogOut, PlayCircle } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { ownAppPath } from '@/lib/own-app-path'
import { ModeSwitcher } from '@/components/mode-switcher'

/**
 * Panel protokolanta: osobny od programu firmy. Widać tu tylko formularz protokołu, własne protokoły
 * i faktury do nich. Własna firma / PIT / demo protokolanta są pod osobnymi linkami (jego konto).
 */
export default function ProtocolistLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, currentUser, logout } = useAuth()
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const isInvite =
    pathname.startsWith('/protokolant/zaproszenie/') || pathname.startsWith('/protokolant/zaproszenie-firmy/')

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isInvite) router.replace(`/login?next=${encodeURIComponent(pathname)}`)
  }, [isAuthenticated, isLoading, isInvite, pathname, router])

  if (isInvite) return <>{children}</>
  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    )
  }
  const ownApp = ownAppPath(currentUser)
  // Konto z firmą / księgowa / superadmin: przełącznik trybów zamiast samego linku „Moja księgowość”
  const multiMode = !!(
    currentUser?.has_companies ||
    currentUser?.role === 'super_admin' ||
    currentUser?.company_accountant
  )
  return (
    <div className="min-h-screen bg-muted/30 print:bg-white">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/protokolant" className="flex items-center gap-2 font-semibold">
            <MiskLogo tone="auto" subtitle={false} className="w-24" />
            <span>Protokoły</span>
          </Link>
          <span className="hidden text-sm text-muted-foreground sm:inline">· {currentUser?.name}</span>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {/* Ta sama osoba może być protokolantem, fakturzystą w innej firmie i księgową: przełącza tryb tutaj */}
            {multiMode && (
              <div className="w-56">
                <ModeSwitcher
                  role={currentUser?.role}
                  companyAccountant={currentUser?.company_accountant}
                  protocolWriter
                  hasCompanies={!!currentUser?.has_companies}
                  current="protocol"
                />
              </div>
            )}
            {!multiMode && (
              <Button
                variant="ghost"
                size="sm"
                asChild
                title="Twoja własna firma, księgowość albo PIT – osobno od protokołów"
              >
                <Link href={ownApp}>
                  <Building2 className="mr-1.5 h-4 w-4" /> Moja księgowość
                </Link>
              </Button>
            )}
            {!currentUser?.has_companies && (
              <Button variant="ghost" size="sm" asChild>
                <Link href="/demo">
                  <PlayCircle className="mr-1.5 h-4 w-4" /> Demo
                </Link>
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                logout()
                router.replace('/login')
              }}
            >
              <LogOut className="mr-1.5 h-4 w-4" /> Wyloguj
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 print:max-w-none print:p-0">{children}</main>
    </div>
  )
}
