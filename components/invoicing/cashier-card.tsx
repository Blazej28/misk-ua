'use client'

import { useState } from 'react'
import { CashSalesPanel } from './cash-sales-panel'
import { MonthPicker, currentMonth, type MonthValue } from './month-picker'

/**
 * „Moje dokumenty” dla Kasjera (uprawnienie „Kasjer: dodawanie raportów z kasy fiskalnej” bez dostępu do Faktur):
 * wybór miesiąca i karta „Sprzedaż z kasy fiskalnej” z raportami, które ta osoba sama dodała.
 */
export function CashierCard({ companyId }: { companyId: string }) {
  const [month, setMonth] = useState<MonthValue>(currentMonth())
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Raporty z kasy fiskalnej, które dodałeś(-aś)</p>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      <CashSalesPanel companyId={companyId} month={month} />
    </div>
  )
}
