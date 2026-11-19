// Finance Header Component
// /app/(dashboard)/finance/components/finance-header.tsx

'use client'

import { ArrowUp, ArrowDown, Minus } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface Company {
  id: string
  name: string
  nip?: string
}

interface FinanceHeaderProps {
  company?: Company | null
}

export function FinanceHeader({ company }: FinanceHeaderProps) {
  return (
    <div className="flex items-center justify-between mb-8">
      <div>
        <h1 className="text-3xl font-bold text-foreground">Finanse i Rentowność</h1>
        <p className="text-muted-foreground mt-2">
          Centrum Dowodzenia Wszechświatem (NIMDA 2.0) - Moduł Finansowy
        </p>
        {company && (
          <p className="text-sm text-muted-foreground mt-1">
            Firma: <span className="font-semibold">{company.name}</span>
            {company.nip && ` (NIP: ${company.nip})`}
          </p>
        )}
      </div>

      <div className="flex gap-2">
        <Button variant="outline" size="sm">
          Eksportuj
        </Button>
        <Button variant="outline" size="sm">
          Ustawienia
        </Button>
      </div>
    </div>
  )
}

// ============================================
// Trend Indicator Component
// ============================================

interface TrendIndicatorProps {
  trend: number
}

export function TrendIndicator({ trend }: TrendIndicatorProps) {
  if (trend === 0) {
    return (
      <div className="flex items-center gap-1 text-muted-foreground">
        <Minus className="w-4 h-4" />
        <span className="text-xs">0%</span>
      </div>
    )
  }

  const isPositive = trend > 0
  const color = isPositive ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'
  const Icon = isPositive ? ArrowUp : ArrowDown

  return (
    <div className={`flex items-center gap-1 ${color}`}>
      <Icon className="w-4 h-4" />
      <span className="text-xs font-semibold">{Math.abs(trend).toFixed(1)}%</span>
    </div>
  )
}
