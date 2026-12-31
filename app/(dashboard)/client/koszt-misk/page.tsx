'use client'

import { OwnCostPage } from '@/components/own-cost/own-cost-page'
import { useApp } from '@/lib/context'

/** Firma → „Koszt MiSK” (tylko w firmie z ustawień, domyślnie THE GOLDFISH): koszt własny całej aplikacji. */
export default function ClientOwnCostPage() {
  const { activeCompany } = useApp()
  if (!activeCompany?.id) return null
  return <OwnCostPage companyId={activeCompany.id} />
}
