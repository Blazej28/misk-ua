// Customer Profitability Table Component
// /app/(dashboard)/finance/components/customer-profitability-table.tsx

'use client'

import { Card } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'

interface CustomerProfitabilityTableProps {
  companyId: string
}

const STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  active: { bg: 'bg-green-50 dark:bg-green-950', text: 'text-green-700 dark:text-green-300' },
  high_value: { bg: 'bg-blue-50 dark:bg-blue-950', text: 'text-blue-700 dark:text-blue-300' },
  at_risk: { bg: 'bg-yellow-50 dark:bg-yellow-950', text: 'text-yellow-700 dark:text-yellow-300' },
  unprofitable: { bg: 'bg-red-50 dark:bg-red-950', text: 'text-red-700 dark:text-red-300' },
}

const STATUS_LABELS: Record<string, string> = {
  active: 'Aktywny',
  high_value: 'Wysoka wartość',
  at_risk: 'Zagrożony',
  unprofitable: 'Nieopłacalny',
}

export function CustomerProfitabilityTable({ companyId }: CustomerProfitabilityTableProps) {
  // Placeholder data - will be replaced with real data
  const mockData = [
    { id: 1, name: 'Klient A', revenue: 50000, profit: 15000, margin: 30, status: 'high_value' },
    { id: 2, name: 'Klient B', revenue: 35000, profit: 7000, margin: 20, status: 'active' },
    { id: 3, name: 'Klient C', revenue: 28000, profit: 5000, margin: 18, status: 'active' },
    { id: 4, name: 'Klient D', revenue: 22000, profit: -2000, margin: -9, status: 'unprofitable' },
    { id: 5, name: 'Klient E', revenue: 18000, profit: 1000, margin: 6, status: 'at_risk' },
  ]

  return (
    <Card className="p-6">
      <div className="flex justify-between items-center mb-4">
        <h3 className="font-semibold">Rentowność Klientów (Bieżący Miesiąc)</h3>
        <span className="text-xs text-muted-foreground">{mockData.length} klientów</span>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Klient</TableHead>
            <TableHead className="text-right">Przychody</TableHead>
            <TableHead className="text-right">Zysk</TableHead>
            <TableHead className="text-right">Marża %</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {mockData.map((customer) => (
            <TableRow key={customer.id}>
              <TableCell className="font-medium">{customer.name}</TableCell>
              <TableCell className="text-right">
                {new Intl.NumberFormat('pl-PL', {
                  style: 'currency',
                  currency: 'PLN',
                  minimumFractionDigits: 0,
                }).format(customer.revenue)}
              </TableCell>
              <TableCell className={`text-right font-semibold ${customer.profit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                {new Intl.NumberFormat('pl-PL', {
                  style: 'currency',
                  currency: 'PLN',
                  minimumFractionDigits: 0,
                }).format(customer.profit)}
              </TableCell>
              <TableCell className="text-right">{customer.margin.toFixed(1)}%</TableCell>
              <TableCell>
                <Badge className={`${STATUS_COLORS[customer.status as keyof typeof STATUS_COLORS].bg} ${STATUS_COLORS[customer.status as keyof typeof STATUS_COLORS].text}`}>
                  {STATUS_LABELS[customer.status as keyof typeof STATUS_LABELS]}
                </Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  )
}
