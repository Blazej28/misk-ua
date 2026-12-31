'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { KeyRound, LogOut } from 'lucide-react'
import { MiskaLoadingScreen } from '@/components/brand/miska-loading-screen'
import { PreviewAsBar } from '@/components/nimda/preview-as'
import { selectCls } from '@/components/zlecenia/ui'
import { PrivacyConsentGate } from '@/components/privacy/privacy-consent-gate'
import { ActivityTracker } from '@/components/activity/activity-tracker'
import { ErrorReporter } from '@/components/activity/error-reporter'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { useApp } from '@/lib/context'
import { useCompanyAccess } from '@/lib/use-company-access'

const HOME = '/agencja-pracy'
const PASSWORD = '/settings/password'
const HINT = 'misk-tylko-agencja'

/**
 * Osoba z rolą „Tylko agencja pracy” (jak protokolant): zamiast całego programu widzi samą agencję, bez menu firmy.
 * To tylko wygląd – dostępu pilnuje serwer (isAgencyOnly w lib/team.ts, lib/auth/company-access.ts).
 */
export function AgencyOnlyGate({ page, children }: { page: ReactNode; children: ReactNode }) {
  const { activeCompany } = useApp()
  const access = useCompanyAccess(activeCompany?.id)
  const only = access?.agencyOnly
  // Zapamiętane z poprzedniego wejścia, żeby przez chwilę nie mignęło menu całej firmy
  const [hint] = useState(() => {
    try {
      return typeof window === 'undefined' ? null : localStorage.getItem(HINT)
    } catch {
      return null
    }
  })
  useEffect(() => {
    if (!access || !activeCompany) return
    try {
      if (only) localStorage.setItem(HINT, activeCompany.id)
      else if (localStorage.getItem(HINT) === activeCompany.id) localStorage.removeItem(HINT)
    } catch {
      // bez pamięci przeglądarki działa tak samo
    }
  }, [access, only, activeCompany])
  if (only) return <AgencyShell>{page}</AgencyShell>
  if (!access && activeCompany && hint === activeCompany.id) return <MiskaLoadingScreen />
  return <>{children}</>
}

function AgencyShell({ children }: { children: ReactNode }) {
  const { activeCompany, userCompanies, setActiveCompany } = useApp()
  const { currentUser, logout } = useAuth()
  const router = useRouter()
  const path = usePathname()
  const allowed = path === HOME || path === PASSWORD
  useEffect(() => {
    if (!allowed) router.replace(HOME)
  }, [allowed, router])
  return (
    <div className="min-h-screen bg-background" data-testid="tylko-agencja">
      <ActivityTracker />
      <ErrorReporter />
      <PrivacyConsentGate />
      <header className="border-b print:hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 lg:px-8">
          <span className="mr-auto text-sm text-muted-foreground">{currentUser?.name || currentUser?.email}</span>
          {userCompanies.length > 1 && (
            <select
              aria-label="Firma"
              className={`${selectCls} !w-auto`}
              value={activeCompany?.id ?? ''}
              onChange={e => {
                const c = userCompanies.find(x => x.id === e.target.value)
                if (c) setActiveCompany(c)
              }}
            >
              {userCompanies.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <Button variant="ghost" size="sm" asChild>
            <Link href={path === PASSWORD ? HOME : PASSWORD}>
              <KeyRound className="mr-1.5 h-4 w-4" /> {path === PASSWORD ? 'Wróć do agencji' : 'Hasło'}
            </Link>
          </Button>
          <Button variant="ghost" size="sm" onClick={logout}>
            <LogOut className="mr-1.5 h-4 w-4" /> Wyloguj
          </Button>
        </div>
      </header>
      <main className="px-4 py-3 max-md:px-3 lg:px-8">
        <PreviewAsBar />
        {allowed && children}
      </main>
    </div>
  )
}
