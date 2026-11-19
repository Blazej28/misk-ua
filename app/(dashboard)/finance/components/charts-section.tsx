// Charts Section Component
// /app/(dashboard)/finance/components/charts-section.tsx

'use client'

import { Card } from '@/components/ui/card'

interface ChartsSectionProps {
  companyId: string
}

export function ChartsSection({ companyId }: ChartsSectionProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Revenue vs Expenses */}
      <Card className="p-6">
        <h3 className="font-semibold mb-4">Przychody vs Koszty (12 miesięcy)</h3>
        <div className="h-64 bg-muted flex items-center justify-center text-muted-foreground rounded">
          Wykres - Przychody vs Koszty
        </div>
      </Card>

      {/* Cashflow Projection */}
      <Card className="p-6">
        <h3 className="font-semibold mb-4">Prognoza Cashflow (6 miesięcy)</h3>
        <div className="h-64 bg-muted flex items-center justify-center text-muted-foreground rounded">
          Wykres - Prognoza Cashflow
        </div>
      </Card>

      {/* Customer Profitability Chart */}
      <Card className="p-6">
        <h3 className="font-semibold mb-4">Rentowność Klientów (Top 10)</h3>
        <div className="h-64 bg-muted flex items-center justify-center text-muted-foreground rounded">
          Wykres - Rentowność Klientów
        </div>
      </Card>

      {/* Revenue Sources */}
      <Card className="p-6">
        <h3 className="font-semibold mb-4">Źródła Przychodów</h3>
        <div className="h-64 bg-muted flex items-center justify-center text-muted-foreground rounded">
          Wykres - Źródła Przychodów
        </div>
      </Card>
    </div>
  )
}
