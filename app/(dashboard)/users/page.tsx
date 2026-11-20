'use client'

import { Building2, Users } from 'lucide-react'
import { useApp } from '@/lib/context'
import { TeamManager } from '@/components/team/team-manager'

/** Użytkownicy i uprawnienia aktywnej firmy (dane z bazy). */
export default function UsersPage() {
  const { activeCompany } = useApp()

  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3 text-center">
        <Building2 className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Użytkownicy i uprawnienia</h1>
        </div>
        <p className="text-muted-foreground">
          Zapraszaj osoby do firmy {activeCompany.name}, akceptuj prośby o dostęp i decyduj, co kto może robić.
        </p>
      </div>
      <TeamManager companyId={activeCompany.id} />
    </div>
  )
}
