// /app/(dashboard)/finance/page.tsx
// NIMDA 2.0 - Finance & Profitability Dashboard

import { Metadata } from 'next'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { FinanceHeader } from './components/finance-header'
import { KPICards } from './components/kpi-cards'
import { ChartsSection } from './components/charts-section'
import { CustomerProfitabilityTable } from './components/customer-profitability-table'
import { IntegrationsPanel } from './components/integrations-panel'

export const metadata: Metadata = {
  title: 'Finanse i Rentowność | NIMDA 2.0',
  description: 'Zarządzaj finansami, przychódami, kosztami i rentowością klientów',
}

export default async function FinanceDashboardPage({
  searchParams,
}: {
  searchParams: { companyId?: string }
}) {
  const companyId = searchParams.companyId

  if (!companyId) {
    return <div className="p-8 text-center">Brakuje identyfikatora firmy</div>
  }

  // Get company details
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('id, name, nip')
    .eq('id', companyId)
    .single()

  if (!company) {
    return <div className="p-8 text-center">Nie znaleziono firmy</div>
  }

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      {/* Header */}
      <FinanceHeader company={company} />

      {/* Main Grid */}
      <div className="space-y-8 mt-8">
        {/* KPI Cards */}
        <section>
          <h2 className="text-lg font-semibold text-foreground mb-4">Kluczowe Wskaźniki (KPI)</h2>
          <KPICards companyId={companyId} />
        </section>

        {/* Charts */}
        <section>
          <h2 className="text-lg font-semibold text-foreground mb-4">Analizy Finansowe</h2>
          <ChartsSection companyId={companyId} />
        </section>

        {/* Customer Profitability */}
        <section>
          <h2 className="text-lg font-semibold text-foreground mb-4">Rentowność Klientów</h2>
          <CustomerProfitabilityTable companyId={companyId} />
        </section>

        {/* Integrations Status */}
        <section>
          <h2 className="text-lg font-semibold text-foreground mb-4">Status Integracji</h2>
          <IntegrationsPanel companyId={companyId} />
        </section>
      </div>
    </div>
  )
}
