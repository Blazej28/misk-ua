// KPI Cards Component - Display Revenue, Expenses, Profit, Margin
// /app/(dashboard)/finance/components/kpi-cards.tsx

'use client'

import { useState, useEffect } from 'react'
import useSWR from 'swr'
import { Card } from '@/components/ui/card'
import { ArrowUp, ArrowDown, Minus } from 'lucide-react'

interface FinancialMetrics {
  totalRevenue: number
  totalExpenses: number
  netProfit: number
  profitMargin: number
}

interface KPICardsProps {
  companyId: string
}

function TrendIndicatorInline({ trend }: { trend: number }) {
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

export function KPICards({ companyId }: KPICardsProps) {
  const [currentMonth, setCurrentMonth] = useState<FinancialMetrics | null>(null)
  const [previousMonth, setPreviousMonth] = useState<FinancialMetrics | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const { data: metricsData } = useSWR(
    `/api/financial/metrics?companyId=${companyId}&months=2`,
    async (url) => {
      const res = await fetch(url)
      if (!res.ok) throw new Error('Failed to fetch metrics')
      return res.json()
    }
  )

  useEffect(() => {
    if (metricsData?.data && metricsData.data.length > 0) {
      const data = metricsData.data
      setCurrentMonth(data[data.length - 1])
      setPreviousMonth(data.length > 1 ? data[data.length - 2] : null)
      setIsLoading(false)
    }
  }, [metricsData])

  if (isLoading) {
    return <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {[...Array(4)].map((_, i) => (
        <Card key={i} className="h-32 bg-muted animate-pulse" />
      ))}
    </div>
  }

  const calculateTrend = (current: number, previous: number | undefined) => {
    if (!previous || previous === 0) return 0
    return ((current - previous) / previous) * 100
  }

  const cards = [
    {
      title: 'Przychody',
      value: currentMonth?.totalRevenue || 0,
      trend: calculateTrend(currentMonth?.totalRevenue || 0, previousMonth?.totalRevenue),
      icon: '📈',
      color: 'bg-blue-50 dark:bg-blue-950',
      textColor: 'text-blue-700 dark:text-blue-300',
    },
    {
      title: 'Koszty',
      value: currentMonth?.totalExpenses || 0,
      trend: calculateTrend(currentMonth?.totalExpenses || 0, previousMonth?.totalExpenses),
      icon: '💸',
      color: 'bg-red-50 dark:bg-red-950',
      textColor: 'text-red-700 dark:text-red-300',
    },
    {
      title: 'Zysk Netto',
      value: currentMonth?.netProfit || 0,
      trend: calculateTrend(currentMonth?.netProfit || 0, previousMonth?.netProfit),
      icon: '💰',
      color: 'bg-green-50 dark:bg-green-950',
      textColor: 'text-green-700 dark:text-green-300',
    },
    {
      title: 'Marża',
      value: `${(currentMonth?.profitMargin || 0).toFixed(1)}%`,
      trend: calculateTrend(currentMonth?.profitMargin || 0, previousMonth?.profitMargin),
      icon: '📊',
      color: 'bg-purple-50 dark:bg-purple-950',
      textColor: 'text-purple-700 dark:text-purple-300',
    },
  ]

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card, index) => (
        <Card key={index} className={`p-6 ${card.color} border-l-4`}>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground mb-2">{card.title}</p>
              <p className={`text-2xl font-bold ${card.textColor}`}>
                {typeof card.value === 'string'
                  ? card.value
                  : new Intl.NumberFormat('pl-PL', {
                      style: 'currency',
                      currency: 'PLN',
                      minimumFractionDigits: 0,
                    }).format(card.value)}
              </p>
            </div>
            <span className="text-2xl">{card.icon}</span>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <TrendIndicatorInline trend={card.trend} />
            <span className="text-xs text-muted-foreground">vs poprzedni miesiąc</span>
          </div>
        </Card>
      ))}
    </div>
  )
}
