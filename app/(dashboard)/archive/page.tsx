'use client'

import { useState } from 'react'
import {
  Archive,
  Search,
  Calendar,
  FileText,
  FolderOpen,
  Download,
  Eye,
  CheckCircle2,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { monthStatusLabels, monthStatusColors } from '@/lib/mock-data'

export default function ArchivePage() {
  const { activeCompany } = useApp()
  const { monthlyPeriods, getCompanyDocuments, getCompanyInvoices } = useDataStore()
  
  const [searchQuery, setSearchQuery] = useState('')
  const [yearFilter, setYearFilter] = useState('2026')
  
  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć archiwum</p>
      </div>
    )
  }
  
  const companyPeriods = monthlyPeriods
    .filter(p => p.company_id === activeCompany.id)
    .filter(p => p.status === 'closed')
    .sort((a, b) => b.month.localeCompare(a.month))
  
  const formatMonth = (month: string) => {
    const [year, m] = month.split('-')
    const months = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 
                    'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień']
    return `${months[parseInt(m) - 1]} ${year}`
  }
  
  const formatCurrency = (amount?: number) => {
    if (!amount) return '-'
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Archiwum</h1>
          <p className="text-muted-foreground">
            Historia zamkniętych okresów rozliczeniowych firmy {activeCompany.name}
          </p>
        </div>
        <Select value={yearFilter} onValueChange={setYearFilter}>
          <SelectTrigger className="w-[120px]">
            <SelectValue placeholder="Rok" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="2026">2026</SelectItem>
            <SelectItem value="2025">2025</SelectItem>
            <SelectItem value="2024">2024</SelectItem>
          </SelectContent>
        </Select>
      </div>
      
      {/* Search */}
      <Card>
        <CardContent className="pt-6">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Szukaj w archiwum..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
        </CardContent>
      </Card>
      
      {/* Archive List */}
      {companyPeriods.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Archive className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">Archiwum jest puste</h3>
            <p className="text-muted-foreground">Zamknięte okresy rozliczeniowe pojawią się tutaj</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {companyPeriods.map((period) => {
            const docs = getCompanyDocuments(activeCompany.id, period.month)
            const invoices = getCompanyInvoices(activeCompany.id).filter(i => 
              i.issue_date.startsWith(period.month)
            )
            
            return (
              <Card key={period.id}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-primary/10 rounded-lg">
                        <Calendar className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <CardTitle className="text-lg">{formatMonth(period.month)}</CardTitle>
                        <CardDescription>Okres rozliczeniowy zamknięty</CardDescription>
                      </div>
                    </div>
                    <Badge className={monthStatusColors[period.status]}>
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      {monthStatusLabels[period.status]}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                    <div className="p-4 bg-muted rounded-lg">
                      <div className="flex items-center gap-2 mb-2">
                        <FolderOpen className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm text-muted-foreground">Dokumenty</span>
                      </div>
                      <p className="text-2xl font-bold">{docs.length}</p>
                    </div>
                    <div className="p-4 bg-muted rounded-lg">
                      <div className="flex items-center gap-2 mb-2">
                        <FileText className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm text-muted-foreground">Faktury</span>
                      </div>
                      <p className="text-2xl font-bold">{invoices.length}</p>
                    </div>
                    <div className="p-4 bg-muted rounded-lg">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-sm text-muted-foreground">ZUS + PIT</span>
                      </div>
                      <p className="text-lg font-bold">
                        {formatCurrency((period.zus_amount || 0) + (period.pit_amount || 0))}
                      </p>
                    </div>
                    <div className="p-4 bg-muted rounded-lg">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-sm text-muted-foreground">VAT</span>
                      </div>
                      <p className="text-lg font-bold">{formatCurrency(period.vat_amount)}</p>
                    </div>
                  </div>
                  
                  <div className="flex gap-2 mt-4">
                    <Button variant="outline" size="sm">
                      <Eye className="h-4 w-4 mr-2" />
                      Szczegóły
                    </Button>
                    <Button variant="outline" size="sm">
                      <Download className="h-4 w-4 mr-2" />
                      Eksportuj
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
