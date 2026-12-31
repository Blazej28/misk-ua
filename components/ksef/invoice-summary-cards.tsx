'use client'

import { APP_LOCALE } from '@/lib/country'
import { DollarSign, TrendingUp } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'

interface InvoiceSummaryCardsProps {
  totalCount: number
  totalSales: number
  totalPurchases: number
  totalVat: number
}

export function InvoiceSummaryCards({ totalCount, totalSales, totalPurchases, totalVat }: InvoiceSummaryCardsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Wszystkie faktury</p>
              <p className="text-2xl font-bold">{totalCount}</p>
            </div>
            <DollarSign className="h-8 w-8 text-muted-foreground" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Sprzedaż</p>
              <p className="text-2xl font-bold">
                {Number(totalSales ?? 0).toLocaleString(APP_LOCALE, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                zł
              </p>
            </div>
            <TrendingUp className="h-8 w-8 text-green-700 dark:text-green-400" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Zakupy</p>
              <p className="text-2xl font-bold">
                {Number(totalPurchases ?? 0).toLocaleString(APP_LOCALE, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                zł
              </p>
            </div>
            <TrendingUp className="h-8 w-8 text-blue-500" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">VAT razem</p>
              <p className="text-2xl font-bold">
                {Number(totalVat ?? 0).toLocaleString(APP_LOCALE, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                zł
              </p>
            </div>
            <DollarSign className="h-8 w-8 text-amber-700 dark:text-amber-400" />
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
