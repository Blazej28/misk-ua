'use client'

import { useState } from 'react'
import { 
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/lib/context'
import { MonthlyChecklistView } from '@/components/jdg/monthly-checklist-view'

export default function ClientChecklistPage() {
  const { activeCompany, viewMode, user } = useApp()
  
  // Bieżący miesiąc
  const today = new Date()
  const [currentMonth, setCurrentMonth] = useState(() => {
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  })
  
  // Nawigacja między miesiącami
  const goToPreviousMonth = () => {
    const [year, month] = currentMonth.split('-').map(Number)
    const newDate = new Date(year, month - 2, 1) // month - 2 because JS months are 0-indexed
    setCurrentMonth(`${newDate.getFullYear()}-${String(newDate.getMonth() + 1).padStart(2, '0')}`)
  }
  
  const goToNextMonth = () => {
    const [year, month] = currentMonth.split('-').map(Number)
    const newDate = new Date(year, month, 1) // month because JS months are 0-indexed
    setCurrentMonth(`${newDate.getFullYear()}-${String(newDate.getMonth() + 1).padStart(2, '0')}`)
  }
  
  // Sprawdź czy można przejść do następnego miesiąca (nie dalej niż bieżący)
  const canGoNext = () => {
    const [year, month] = currentMonth.split('-').map(Number)
    const current = new Date(year, month - 1)
    return current < new Date(today.getFullYear(), today.getMonth())
  }
  
  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <FileCheck className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
      </div>
    )
  }
  
  // Określ czy to widok księgowej czy klienta
  const isAccountant = viewMode === 'accountant'
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Checklista dokumentów</h1>
          <p className="text-muted-foreground">
            {isAccountant ? 'Zarządzaj checklistą dla' : 'Twoja checklista dla'} {activeCompany.name}
          </p>
        </div>
        
        {/* Nawigacja miesięcy */}
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={goToPreviousMonth}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          
          <div className="flex items-center gap-2 px-4 py-2 bg-muted rounded-lg min-w-[160px] justify-center">
            <Calendar className="h-4 w-4 text-muted-foreground" />
            <span className="font-medium">{formatMonth(currentMonth)}</span>
          </div>
          
          <Button
            variant="outline"
            size="icon"
            onClick={goToNextMonth}
            disabled={!canGoNext()}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      
      {/* Checklista */}
      <MonthlyChecklistView
        companyId={activeCompany.id}
        companyName={activeCompany.name}
        month={currentMonth}
        isAccountant={isAccountant}
        userId={user?.id}
      />
    </div>
  )
}

// Formatuj miesiąc do wyświetlenia
function formatMonth(month: string) {
  const [year, monthNum] = month.split('-')
  const monthNames = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 
                      'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień']
  return `${monthNames[parseInt(monthNum) - 1]} ${year}`
}
