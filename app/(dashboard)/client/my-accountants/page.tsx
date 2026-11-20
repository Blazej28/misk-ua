'use client'

import { Building2, Users } from 'lucide-react'
import { useApp } from '@/lib/context'
import { TeamManager } from '@/components/team/team-manager'

/**
 * Dostępy firmy w panelu klienta: kto ma dostęp i z jaką rolą, a dla osób
 * z uprawnieniem do zespołu także zapraszanie nowych osób i prośby o dostęp.
 * Uprawnienia sprawdza serwer (/api/team), więc pozostali widzą samą listę.
 */
export default function CompanyAccessPage() {
  const { activeCompany } = useApp()

  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3 text-center">
        <Building2 className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Wybierz firmę</h1>
        <p className="text-muted-foreground">Aby zobaczyć dostępy, wybierz firmę w górnym menu.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Dostępy firmy</h1>
        </div>
        <p className="text-muted-foreground">
          Osoby z dostępem do firmy {activeCompany.name}. Tutaj zaprosisz nowego użytkownika, zaakceptujesz prośbę o
          dostęp i zmienisz uprawnienia.
        </p>
      </div>
      <TeamManager companyId={activeCompany.id} />
    </div>
  )
}
