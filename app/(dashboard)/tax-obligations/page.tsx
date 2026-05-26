'use client'

import { useState, useEffect } from 'react'
import { 
  Calculator,
  DollarSign,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  RefreshCw,
  Loader2,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Progress } from '@/components/ui/progress'
import { useApp } from '@/lib/context'
import type { TaxAggregation, TaxType, TaxObligation } from '@/lib/types'
import { TAX_TYPE_LABELS, TAX_STATUS_LABELS } from '@/lib/types'
import { toast } from 'sonner'

export default function TaxObligationsPage() {
  const { companies } = useApp()
  
  const [loading, setLoading] = useState(true)
  const [aggregations, setAggregations] = useState<TaxAggregation[]>([])
  const [totalPending, setTotalPending] = useState(0)
  const [totalPaid, setTotalPaid] = useState(0)
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  })
  const [expandedTypes, setExpandedTypes] = useState<TaxType[]>([])
  
  // Generuj listę miesięcy (ostatnie 12)
  const months = Array.from({ length: 12 }, (_, i) => {
    const date = new Date()
    date.setMonth(date.getMonth() - i)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  })
  
  // Pobierz zagregowane zobowiązania
  const fetchAggregations = async () => {
    setLoading(true)
    try {
      const response = await fetch(`/api/tax-obligations?month=${selectedMonth}&aggregate=true`)
      const data = await response.json()
      
      console.log('[financial-debug] tax-obligations page - selectedMonth:', selectedMonth)
      console.log('[financial-debug] tax-obligations page - API response:', data)
      console.log('[financial-debug] tax-obligations page - aggregations count:', data.aggregations?.length || 0)
      
      if (response.ok) {
        setAggregations(data.aggregations || [])
        setTotalPending(data.total_pending || 0)
        setTotalPaid(data.total_paid || 0)
      } else {
        toast.error(data.error || 'Błąd pobierania danych')
      }
    } catch (error) {
      toast.error('Błąd połączenia z serwerem')
    } finally {
      setLoading(false)
    }
  }
  
  useEffect(() => {
    fetchAggregations()
  }, [selectedMonth])
  
  // Toggle rozwinięcia typu podatku
  const toggleExpanded = (taxType: TaxType) => {
    setExpandedTypes(prev => 
      prev.includes(taxType) 
        ? prev.filter(t => t !== taxType)
        : [...prev, taxType]
    )
  }
  
  // Oznacz jako opłacone
  const markAsPaid = async (obligation: TaxObligation) => {
    try {
      const response = await fetch('/api/tax-obligations', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: obligation.id,
          status: 'paid',
          paid_amount: obligation.amount,
          paid_at: new Date().toISOString(),
        }),
      })
      
      if (response.ok) {
        toast.success('Oznaczono jako opłacone')
        fetchAggregations()
      } else {
        toast.error('Błąd aktualizacji')
      }
    } catch (error) {
      toast.error('Błąd połączenia')
    }
  }
  
  // Formatowanie kwoty
  const formatAmount = (amount: number) => {
    return new Intl.NumberFormat('pl-PL', {
      style: 'currency',
      currency: 'PLN',
    }).format(amount)
  }
  
  // Formatowanie daty
  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('pl-PL')
  }
  
  // Nazwa miesiąca
  const getMonthName = (monthStr: string) => {
    const [year, month] = monthStr.split('-')
    const date = new Date(parseInt(year), parseInt(month) - 1)
    return date.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })
  }
  
  // Status badge
  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'paid':
        return <Badge className="bg-green-100 text-green-800">Opłacone</Badge>
      case 'overdue':
        return <Badge variant="destructive">Po terminie</Badge>
      case 'partially_paid':
        return <Badge className="bg-yellow-100 text-yellow-800">Częściowo</Badge>
      default:
        return <Badge variant="secondary">Do zapłaty</Badge>
    }
  }
  
  // Ikona typu podatku
  const getTaxTypeIcon = (taxType: TaxType) => {
    switch (taxType) {
      case 'VAT':
        return <span className="text-blue-600 font-bold">V</span>
      case 'PIT':
        return <span className="text-green-600 font-bold">P</span>
      case 'CIT':
        return <span className="text-purple-600 font-bold">C</span>
      case 'ZUS':
      case 'ZUS_SPOLKA':
        return <span className="text-orange-600 font-bold">Z</span>
      default:
        return <Calculator className="h-4 w-4" />
    }
  }
  
  const totalAll = totalPending + totalPaid
  const paidPercentage = totalAll > 0 ? (totalPaid / totalAll) * 100 : 0

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Calculator className="h-6 w-6" />
            Zobowiązania podatkowe
          </h1>
          <p className="text-muted-foreground">
            Agregacja zobowiązań VAT, PIT, CIT, ZUS dla wszystkich firm
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={selectedMonth} onValueChange={setSelectedMonth}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Wybierz miesiąc" />
            </SelectTrigger>
            <SelectContent>
              {months.map(month => (
                <SelectItem key={month} value={month}>
                  {getMonthName(month)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={fetchAggregations} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Odśwież
          </Button>
        </div>
      </div>
      
      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Łączne zobowiązania</CardDescription>
            <CardTitle className="text-2xl">{formatAmount(totalAll)}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              za {getMonthName(selectedMonth)}
            </p>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Do zapłaty</CardDescription>
            <CardTitle className="text-2xl text-orange-600">{formatAmount(totalPending)}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Clock className="h-3 w-3" />
              Oczekujące
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Opłacone</CardDescription>
            <CardTitle className="text-2xl text-green-600">{formatAmount(totalPaid)}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <CheckCircle2 className="h-3 w-3" />
              Zrealizowane
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Postęp płatności</CardDescription>
            <CardTitle className="text-2xl">{paidPercentage.toFixed(0)}%</CardTitle>
          </CardHeader>
          <CardContent>
            <Progress value={paidPercentage} className="h-2" />
          </CardContent>
        </Card>
      </div>
      
      {/* Tax Type Aggregations */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : aggregations.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Calculator className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h3 className="font-medium mb-2">Brak zobowiązań za {getMonthName(selectedMonth)}</h3>
            <p className="text-sm text-muted-foreground">
              Zobowiązania podatkowe pojawią się tutaj po zamknięciu miesiąca
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {aggregations.map(agg => (
            <Collapsible
              key={agg.tax_type}
              open={expandedTypes.includes(agg.tax_type)}
              onOpenChange={() => toggleExpanded(agg.tax_type)}
            >
              <Card>
                <CollapsibleTrigger asChild>
                  <CardHeader className="cursor-pointer hover:bg-muted/50 transition-colors">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center text-lg">
                          {getTaxTypeIcon(agg.tax_type)}
                        </div>
                        <div>
                          <CardTitle className="text-lg">{TAX_TYPE_LABELS[agg.tax_type]}</CardTitle>
                          <CardDescription>
                            {agg.companies_count} firm, {agg.companies_paid_count} opłaconych
                          </CardDescription>
                        </div>
                      </div>
                      <div className="flex items-center gap-6">
                        <div className="text-right">
                          <p className="text-sm text-muted-foreground">Do zapłaty</p>
                          <p className="text-lg font-semibold text-orange-600">
                            {formatAmount(agg.pending_amount)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm text-muted-foreground">Łącznie</p>
                          <p className="text-lg font-semibold">
                            {formatAmount(agg.total_amount)}
                          </p>
                        </div>
                        {expandedTypes.includes(agg.tax_type) 
                          ? <ChevronDown className="h-5 w-5" />
                          : <ChevronRight className="h-5 w-5" />
                        }
                      </div>
                    </div>
                  </CardHeader>
                </CollapsibleTrigger>
                
                <CollapsibleContent>
                  <CardContent className="pt-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Firma</TableHead>
                          <TableHead>Kwota</TableHead>
                          <TableHead>Termin</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Akcje</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {agg.obligations.map(obligation => {
                          const company = companies.find(c => c.id === obligation.company_id)
                          const isOverdue = new Date(obligation.due_date) < new Date() && obligation.status !== 'paid'
                          
                          return (
                            <TableRow key={obligation.id}>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <Building2 className="h-4 w-4 text-muted-foreground" />
                                  <div>
                                    <p className="font-medium">{company?.name || 'Nieznana firma'}</p>
                                    <p className="text-xs text-muted-foreground">{company?.nip}</p>
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell className="font-medium">
                                {formatAmount(Number(obligation.amount))}
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  {isOverdue && <AlertTriangle className="h-4 w-4 text-destructive" />}
                                  <span className={isOverdue ? 'text-destructive' : ''}>
                                    {formatDate(obligation.due_date)}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell>
                                {getStatusBadge(obligation.status)}
                              </TableCell>
                              <TableCell className="text-right">
                                {obligation.status !== 'paid' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => markAsPaid(obligation)}
                                  >
                                    <CheckCircle2 className="h-4 w-4 mr-1" />
                                    Opłacono
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </CardContent>
                </CollapsibleContent>
              </Card>
            </Collapsible>
          ))}
        </div>
      )}
    </div>
  )
}
