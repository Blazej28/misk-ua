'use client'

import { useApp } from '@/lib/context'
import { NeedsPage } from '@/components/potrzebujemy/needs-page'

/** Panel klienta → „Czego od Ciebie potrzebujemy” (/client/potrzebujemy): prośby księgowej w jednym miejscu. */
export default function PotrzebujemyPage() {
  const { activeCompany } = useApp()
  if (!activeCompany) return <p className="p-8 text-center text-sm text-muted-foreground">Wybierz firmę u góry.</p>
  return (
    <div className="p-4 md:p-6">
      <NeedsPage companyId={activeCompany.id} companyName={activeCompany.name} />
    </div>
  )
}
