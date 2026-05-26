'use client'

import { useState, useEffect } from 'react'
import { 
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileCheck,
  Building2,
  Loader2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select'
import Link from 'next/link'
import type { JDGMonthStatus } from '@/lib/types'
import { JDG_MONTH_STATUS_LABELS } from '@/lib/types'

interface ChecklistWithCompany {
  id: string
  company_id: string
  month: string
  month_status: JDGMonthStatus
  client_confirmed_complete: boolean
  client_confirmed_at?: string
  accountant_notes?: string
  companies?: {
    id: string
    name: string
    nip: string
  }
}

const STATUS_COLORS: Record<JDGMonthStatus, string> = {
  dokumenty_niekompletne: 'bg-amber-500/20 text-amber-600 border-amber-500/30',
  oczekuje_na_klienta: 'bg-blue-500/20 text-blue-600 border-blue-500/30',
  dokumenty_przyjete: 'bg-cyan-500/20 text-cyan-600 border-cyan-500/30',
  gotowe_do_ksiegowania: 'bg-emerald-500/20 text-emerald-600 border-emerald-500/30',
  w_trakcie_ksiegowania: 'bg-purple-500/20 text-purple-600 border-purple-500/30',
  rozliczenie_gotowe: 'bg-green-500/20 text-green-600 border-green-500/30',
  podatki_do_zaplaty: 'bg-red-500/20 text-red-600 border-red-500/30',
  miesiac_zamkniety: 'bg-zinc-500/20 text-zinc-600 border-zinc-500/30',
}

export default function AccountantChecklistsPage() {
  const [isLoading, setIsLoading] = useState(true)
  const [checklists, setChecklists] = useState<ChecklistWithCompany[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  
  // Bieżący miesiąc
  const today = new Date()
  const [currentMonth, setCurrentMonth] = useState(() => {
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  })
  
  // Nawigacja między miesiącami
  const goToPreviousMonth = () => {
    const [year, month] = currentMonth.split('-').map(Number)
    const newDate = new Date(year, month - 2, 1)
    setCurrentMonth(`${newDate.getFullYear()}-${String(newDate.getMonth() + 1).padStart(2, '0')}`)
  }
  
  const goToNextMonth = () => {
    const [year, month] = currentMonth.split('-').map(Number)
    const newDate = new Date(year, month, 1)
    setCurrentMonth(`${newDate.getFullYear()}-${String(newDate.getMonth() + 1).padStart(2, '0')}`)
  }
  
  // Pobierz checklisty
  useEffect(() => {
    const fetchChecklists = async () => {
      setIsLoading(true)
      try {
        const res = await fetch(`/api/jdg?action=get-accountant-checklists&month=${currentMonth}`)
        const data = await res.json()
        
        if (data.success) {
          setChecklists(data.checklists || [])
        }
      } catch (error) {
        console.error('Error fetching checklists:', error)
      } finally {
        setIsLoading(false)
      }
    }
    
    fetchChecklists()
  }, [currentMonth])
  
  // Filtruj checklisty
  const filteredChecklists = checklists.filter(c => {
    const matchesSearch = !searchQuery || 
      c.companies?.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.companies?.nip.includes(searchQuery)
    
    const matchesStatus = statusFilter === 'all' || c.month_status === statusFilter
    
    return matchesSearch && matchesStatus
  })
  
  // Statystyki
  const stats = {
    total: checklists.length,
    confirmed: checklists.filter(c => c.client_confirmed_complete).length,
    inProgress: checklists.filter(c => ['dokumenty_przyjete', 'gotowe_do_ksiegowania', 'w_trakcie_ksiegowania'].includes(c.month_status)).length,
    waiting: checklists.filter(c => ['dokumenty_niekompletne', 'oczekuje_na_klienta'].includes(c.month_status)).length,
    done: checklists.filter(c => ['rozliczenie_gotowe', 'podatki_do_zaplaty', 'miesiac_zamkniety'].includes(c.month_status)).length,
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Checklisty firm (JDG)</h1>
          <p className="text-muted-foreground">
            Przegląd statusów dokumentacji wszystkich firm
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
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      
      {/* Statystyki */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50">
                <Building2 className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Razem firm</p>
                <p className="text-xl font-bold">{stats.total}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-50">
                <Clock className="h-5 w-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Oczekujące</p>
                <p className="text-xl font-bold">{stats.waiting}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-purple-50">
                <FileCheck className="h-5 w-5 text-purple-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">W trakcie</p>
                <p className="text-xl font-bold">{stats.inProgress}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-50">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Zakończone</p>
                <p className="text-xl font-bold">{stats.done}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Filtry */}
      <div className="flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Szukaj po nazwie firmy lub NIP..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10"
          />
        </div>
        
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[220px]">
            <SelectValue placeholder="Filtruj po statusie" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Wszystkie statusy</SelectItem>
            {Object.entries(JDG_MONTH_STATUS_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      
      {/* Lista checklisty */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : filteredChecklists.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <FileCheck className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-lg font-medium text-muted-foreground">Brak checklisty</p>
            <p className="text-sm text-muted-foreground">
              {checklists.length === 0 
                ? `Nie ma jeszcze żadnych checklisty na ${formatMonth(currentMonth)}`
                : 'Brak wyników dla wybranych filtrów'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredChecklists.map((checklist) => (
            <Card key={checklist.id} className="hover:border-primary/50 transition-colors">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-primary/10">
                      <Building2 className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                      <CardTitle className="text-base">
                        {checklist.companies?.name || 'Nieznana firma'}
                      </CardTitle>
                      <CardDescription className="text-xs">
                        NIP: {checklist.companies?.nip || '-'}
                      </CardDescription>
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Status</span>
                  <Badge className={STATUS_COLORS[checklist.month_status]}>
                    {JDG_MONTH_STATUS_LABELS[checklist.month_status]}
                  </Badge>
                </div>
                
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Potwierdzenie klienta</span>
                  {checklist.client_confirmed_complete ? (
                    <Badge className="bg-emerald-500/20 text-emerald-600 border-emerald-500/30">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      Tak
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground">
                      <Clock className="h-3 w-3 mr-1" />
                      Nie
                    </Badge>
                  )}
                </div>
                
                {checklist.accountant_notes && (
                  <div className="pt-2 border-t">
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {checklist.accountant_notes}
                    </p>
                  </div>
                )}
                
                <Button 
                  variant="outline" 
                  className="w-full mt-2" 
                  asChild
                >
                  <Link href={`/monthly-settlement?company=${checklist.company_id}&month=${checklist.month}`}>
                    Otwórz checklistę
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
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
