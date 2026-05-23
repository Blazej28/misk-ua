'use client'

import { useState } from 'react'
import {
  Receipt,
  Plus,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Calendar,
  CreditCard,
  Building2,
  TrendingUp,
  FileText,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'

type TaxType = 'zus' | 'vat' | 'pit' | 'cit'

interface TaxObligation {
  id: string
  type: TaxType
  name: string
  amount: number
  dueDate: string
  paid: boolean
  approved: boolean
  month: string
}

const taxTypeLabels: Record<TaxType, string> = {
  zus: 'ZUS',
  vat: 'VAT',
  pit: 'PIT',
  cit: 'CIT',
}

const taxTypeColors: Record<TaxType, string> = {
  zus: 'bg-blue-100 text-blue-700',
  vat: 'bg-green-100 text-green-700',
  pit: 'bg-orange-100 text-orange-700',
  cit: 'bg-purple-100 text-purple-700',
}

export default function TaxesPage() {
  const { activeCompany, activeRole } = useApp()
  const { monthlyPeriods, updateMonthlyPeriod, addActivityLog, currentUser } = useDataStore()
  
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [selectedMonth, setSelectedMonth] = useState('2026-05')
  const [newObligation, setNewObligation] = useState({
    type: 'zus' as TaxType,
    amount: '',
    dueDate: '',
  })
  
  // Check if user can see taxes (not invoicer)
  const canSeeTaxes = activeRole !== 'invoicer'
  
  if (!canSeeTaxes) {
    return (
      <div className="flex flex-col items-center justify-center h-[50vh] gap-4">
        <AlertTriangle className="h-12 w-12 text-muted-foreground" />
        <p className="text-muted-foreground text-center">
          Nie masz uprawnień do przeglądania podatków i płatności.
        </p>
      </div>
    )
  }
  
  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć podatki</p>
      </div>
    )
  }
  
  const companyPeriods = monthlyPeriods.filter(p => p.company_id === activeCompany.id)
  const currentPeriod = companyPeriods.find(p => p.month === selectedMonth)
  
  // Build tax obligations from period data
  const obligations: TaxObligation[] = currentPeriod ? [
    ...(currentPeriod.zus_amount ? [{
      id: `${currentPeriod.id}-zus`,
      type: 'zus' as TaxType,
      name: 'Składki ZUS',
      amount: currentPeriod.zus_amount,
      dueDate: currentPeriod.zus_due_date || '',
      paid: currentPeriod.zus_paid,
      approved: currentPeriod.zus_approved,
      month: currentPeriod.month,
    }] : []),
    ...(currentPeriod.vat_amount ? [{
      id: `${currentPeriod.id}-vat`,
      type: 'vat' as TaxType,
      name: 'Podatek VAT',
      amount: currentPeriod.vat_amount,
      dueDate: currentPeriod.vat_due_date || '',
      paid: currentPeriod.vat_paid,
      approved: currentPeriod.vat_approved,
      month: currentPeriod.month,
    }] : []),
    ...(currentPeriod.pit_amount ? [{
      id: `${currentPeriod.id}-pit`,
      type: 'pit' as TaxType,
      name: 'Podatek PIT',
      amount: currentPeriod.pit_amount,
      dueDate: currentPeriod.pit_due_date || '',
      paid: currentPeriod.pit_paid,
      approved: currentPeriod.pit_approved,
      month: currentPeriod.month,
    }] : []),
  ] : []
  
  const handleMarkPaid = (obligation: TaxObligation) => {
    if (!currentPeriod) return
    
    const updates: Record<string, unknown> = {}
    if (obligation.type === 'zus') updates.zus_paid = true
    if (obligation.type === 'vat') updates.vat_paid = true
    if (obligation.type === 'pit') updates.pit_paid = true
    
    updateMonthlyPeriod(currentPeriod.id, updates)
  }
  
  const handleApprove = (obligation: TaxObligation) => {
    if (!currentPeriod) return
    
    const updates: Record<string, unknown> = {}
    if (obligation.type === 'zus') updates.zus_approved = true
    if (obligation.type === 'vat') updates.vat_approved = true
    if (obligation.type === 'pit') updates.pit_approved = true
    
    updateMonthlyPeriod(currentPeriod.id, updates)
  }
  
  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  const formatDate = (date: string) => {
    if (!date) return '-'
    return new Date(date).toLocaleDateString('pl-PL')
  }
  
  const isOverdue = (dueDate: string, paid: boolean) => {
    if (paid || !dueDate) return false
    return new Date(dueDate) < new Date()
  }
  
  // Stats
  const totalAmount = obligations.reduce((sum, o) => sum + o.amount, 0)
  const paidAmount = obligations.filter(o => o.paid).reduce((sum, o) => sum + o.amount, 0)
  const pendingAmount = totalAmount - paidAmount
  const overdueCount = obligations.filter(o => isOverdue(o.dueDate, o.paid)).length
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Podatki i płatności</h1>
          <p className="text-muted-foreground">
            Zobowiązania podatkowe firmy {activeCompany.name}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Select value={selectedMonth} onValueChange={setSelectedMonth}>
            <SelectTrigger className="w-[150px]">
              <SelectValue placeholder="Miesiąc" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="2026-05">Maj 2026</SelectItem>
              <SelectItem value="2026-04">Kwiecień 2026</SelectItem>
              <SelectItem value="2026-03">Marzec 2026</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={() => setIsAddDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Dodaj zobowiązanie
          </Button>
        </div>
      </div>
      
      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Suma zobowiązań</CardTitle>
            <Receipt className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(totalAmount)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Opłacone</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{formatCurrency(paidAmount)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Do zapłaty</CardTitle>
            <Clock className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-600">{formatCurrency(pendingAmount)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Po terminie</CardTitle>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">{overdueCount}</div>
          </CardContent>
        </Card>
      </div>
      
      {/* Obligations Table */}
      <Card>
        <CardHeader>
          <CardTitle>Zobowiązania za {selectedMonth === '2026-05' ? 'Maj 2026' : selectedMonth === '2026-04' ? 'Kwiecień 2026' : 'Marzec 2026'}</CardTitle>
          <CardDescription>
            Lista zobowiązań podatkowych do zapłaty
          </CardDescription>
        </CardHeader>
        <CardContent>
          {obligations.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              Brak zobowiązań dla wybranego miesiąca
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Typ</TableHead>
                  <TableHead>Nazwa</TableHead>
                  <TableHead className="text-right">Kwota</TableHead>
                  <TableHead>Termin płatności</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Zatwierdzenie</TableHead>
                  <TableHead className="w-[150px]">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {obligations.map((obligation) => (
                  <TableRow key={obligation.id}>
                    <TableCell>
                      <Badge className={taxTypeColors[obligation.type]}>
                        {taxTypeLabels[obligation.type]}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-medium">{obligation.name}</TableCell>
                    <TableCell className="text-right font-bold">
                      {formatCurrency(obligation.amount)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Calendar className="h-4 w-4 text-muted-foreground" />
                        {formatDate(obligation.dueDate)}
                        {isOverdue(obligation.dueDate, obligation.paid) && (
                          <Badge variant="destructive" className="text-xs">Po terminie</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {obligation.paid ? (
                        <Badge className="bg-green-100 text-green-700">
                          <CheckCircle2 className="h-3 w-3 mr-1" />
                          Opłacone
                        </Badge>
                      ) : (
                        <Badge className="bg-yellow-100 text-yellow-700">
                          <Clock className="h-3 w-3 mr-1" />
                          Do zapłaty
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      {obligation.approved ? (
                        <Badge className="bg-blue-100 text-blue-700">
                          <CheckCircle2 className="h-3 w-3 mr-1" />
                          Zatwierdzone
                        </Badge>
                      ) : (
                        <Badge variant="outline">
                          Oczekuje
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        {!obligation.approved && (
                          <Button 
                            size="sm" 
                            variant="outline"
                            onClick={() => handleApprove(obligation)}
                          >
                            Zatwierdź
                          </Button>
                        )}
                        {!obligation.paid && obligation.approved && (
                          <Button 
                            size="sm"
                            onClick={() => handleMarkPaid(obligation)}
                          >
                            Oznacz jako opłacone
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      
      {/* Payment Instructions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dane do przelewu</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="p-4 bg-muted rounded-lg">
              <h4 className="font-medium mb-2 flex items-center gap-2">
                <Badge className={taxTypeColors.zus}>ZUS</Badge>
              </h4>
              <p className="text-sm text-muted-foreground mb-1">Numer rachunku:</p>
              <p className="font-mono text-sm">83 1010 1023 0000 2613 9510 0000</p>
              <p className="text-sm text-muted-foreground mt-2">Termin: 20 dzień miesiąca</p>
            </div>
            <div className="p-4 bg-muted rounded-lg">
              <h4 className="font-medium mb-2 flex items-center gap-2">
                <Badge className={taxTypeColors.vat}>VAT</Badge>
              </h4>
              <p className="text-sm text-muted-foreground mb-1">Mikrorachunek podatkowy:</p>
              <p className="font-mono text-sm">Wygeneruj na stronie MF</p>
              <p className="text-sm text-muted-foreground mt-2">Termin: 25 dzień miesiąca</p>
            </div>
            <div className="p-4 bg-muted rounded-lg">
              <h4 className="font-medium mb-2 flex items-center gap-2">
                <Badge className={taxTypeColors.pit}>PIT</Badge>
              </h4>
              <p className="text-sm text-muted-foreground mb-1">Mikrorachunek podatkowy:</p>
              <p className="font-mono text-sm">Wygeneruj na stronie MF</p>
              <p className="text-sm text-muted-foreground mt-2">Termin: 20 dzień miesiąca</p>
            </div>
          </div>
        </CardContent>
      </Card>
      
      {/* Add Obligation Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj zobowiązanie</DialogTitle>
            <DialogDescription>
              Dodaj nowe zobowiązanie podatkowe
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="type">Typ zobowiązania</Label>
              <Select 
                value={newObligation.type} 
                onValueChange={(value) => setNewObligation(prev => ({ ...prev, type: value as TaxType }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(taxTypeLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="amount">Kwota</Label>
              <Input
                id="amount"
                type="number"
                placeholder="0.00"
                value={newObligation.amount}
                onChange={(e) => setNewObligation(prev => ({ ...prev, amount: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dueDate">Termin płatności</Label>
              <Input
                id="dueDate"
                type="date"
                value={newObligation.dueDate}
                onChange={(e) => setNewObligation(prev => ({ ...prev, dueDate: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={() => {
              // In a real app, this would update the monthly period
              setIsAddDialogOpen(false)
            }}>
              Dodaj zobowiązanie
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
