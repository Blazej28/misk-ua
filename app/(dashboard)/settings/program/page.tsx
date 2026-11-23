'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { ArrowLeft, Loader2, ShieldAlert, SlidersHorizontal } from 'lucide-react'
import { useApp } from '@/lib/context'
import { useCompanyAccess } from '@/lib/use-company-access'
import { isTeamAdminRole } from '@/lib/team'
import { Card, CardContent } from '@/components/ui/card'
import { CategoriesSettingsTab } from '@/components/invoicing/categories-settings-tab'

/**
 * Ustawienia programu: ustawienia firmy zmieniane lokalnie przez jej administratora
 * (Właściciel, Administrator, superadmin). Kategorie kosztów i zakresy; kolejne sekcje dochodzą tutaj.
 */
export default function ProgramSettingsPage() {
  const { activeCompany } = useApp()
  const access = useCompanyAccess(activeCompany?.id)
  const isAdmin = !!access && (access.isSuperAdmin || isTeamAdminRole(access.role))

  // Link z kotwicą (#kategorie) z listy zakupów i faktury
  useEffect(() => {
    if (!isAdmin || !window.location.hash) return
    const el = document.getElementById(window.location.hash.slice(1))
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [isAdmin])

  return (
    <div className="flex-1 space-y-6 p-4 sm:p-6">
      <div>
        <Link href="/settings" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Ustawienia
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
          <SlidersHorizontal className="h-6 w-6 text-primary" /> Ustawienia programu
        </h1>
        <p className="mt-2 text-muted-foreground">
          Ustawienia tylko dla firmy {activeCompany?.name ?? ''}. Zmienia je administrator firmy, inne firmy mają własne.
        </p>
      </div>

      {!activeCompany ? (
        <p className="text-sm text-muted-foreground">Wybierz firmę.</p>
      ) : !access ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Wczytywanie…
        </p>
      ) : !isAdmin ? (
        <Card>
          <CardContent className="flex items-start gap-3 p-6">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-medium">Tylko dla administratora firmy</p>
              <p className="text-sm text-muted-foreground">
                Ustawienia programu zmienia Właściciel albo Administrator firmy. Poproś go o zmianę lub o nadanie roli w Dostępach firmy.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <section id="kategorie" className="scroll-mt-20 space-y-3">
          <h2 className="text-lg font-semibold">Kategorie kosztów</h2>
          <CategoriesSettingsTab companyId={activeCompany.id} />
        </section>
      )}
      {activeCompany && isAdmin && (
        <section id="zakresy" className="scroll-mt-20 space-y-3">
          <h2 className="text-lg font-semibold">Zakresy</h2>
          <CategoriesSettingsTab companyId={activeCompany.id} kind="scopes" />
        </section>
      )}
    </div>
  )
}
