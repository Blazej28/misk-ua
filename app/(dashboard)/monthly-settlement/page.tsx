'use client'

import { useState } from 'react'
import { 
  Calendar,
  FileText,
  FolderOpen,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  MessageSquare,
  Send,
  ChevronDown,
  Building2,
  Receipt,
  FileCheck,
  Ban,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Separator } from '@/components/ui/separator'
import { Progress } from '@/components/ui/progress'
import { useApp } from '@/lib/context'
import { 
  mockMonthlyPeriods, 
  mockMissingDocuments,
  mockInvoices,
  mockDocuments,
  mockContractors,
  monthStatusLabels,
  monthStatusColors,
  documentStatusLabels,
  documentTypeLabels,
  invoiceStatusLabels,
  getCompanyInvoices,
  getCompanyDocuments,
  getCompanyMissingDocuments,
} from '@/lib/mock-data'

const months = [
  { value: '2026-05', label: 'Maj 2026' },
  { value: '2026-04', label: 'Kwiecień 2026' },
  { value: '2026-03', label: 'Marzec 2026' },
  { value: '2026-02', label: 'Luty 2026' },
  { value: '2026-01', label: 'Styczeń 2026' },
]

const statusOptions = [
  { value: 'waiting_documents', label: 'Czekamy na dokumenty' },
  { value: 'incomplete', label: 'Dokumenty niekompletne' },
  { value: 'complete', label: 'Dokumenty kompletne' },
  { value: 'checking', label: 'W trakcie sprawdzania' },
  { value: 'needs_clarification', label: 'Wymaga wyjaśnienia' },
  { value: 'ready_for_approval', label: 'Gotowe do zatwierdzenia' },
  { value: 'settlement_ready', label: 'Rozliczenie gotowe' },
  { value: 'client_notified', label: 'Klient poinformowany' },
  { value: 'closed', label: 'Miesiąc zamknięty' },
]

export default function MonthlySettlementPage() {
  const { activeCompany, viewMode } = useApp()
  const [selectedMonth, setSelectedMonth] = useState('2026-05')
  
  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
      </div>
    )
  }
  
  const period = mockMonthlyPeriods.find(p => p.company_id === activeCompany.id && p.month === selectedMonth)
  const missingDocs = getCompanyMissingDocuments(activeCompany.id, selectedMonth)
  const invoices = getCompanyInvoices(activeCompany.id)
  const documents = getCompanyDocuments(activeCompany.id, selectedMonth)
  
  console.log('[financial-debug] monthly-settlement - activeCompany:', activeCompany.id, activeCompany.name)
  console.log('[financial-debug] monthly-settlement - selectedMonth:', selectedMonth)
  console.log('[financial-debug] monthly-settlement - period from mockMonthlyPeriods:', period)
  console.log('[financial-debug] monthly-settlement - USES MOCK DATA, NOT DATABASE!')
  
  // Calculate progress
  const totalExpectedDocs = (period?.received_documents || 0) + (period?.missing_documents || 0)
  const progress = totalExpectedDocs > 0 
    ? Math.round(((period?.received_documents || 0) / totalExpectedDocs) * 100)
    : 0
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Rozliczenie miesiąca
          </h1>
          <p className="text-muted-foreground">
            Szczegółowy przegląd okresu rozliczeniowego
          </p>
        </div>
        
        <div className="flex items-center gap-3">
          <Select value={selectedMonth} onValueChange={setSelectedMonth}>
            <SelectTrigger className="w-[180px]">
              <Calendar className="h-4 w-4 mr-2" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {months.map((month) => (
                <SelectItem key={month.value} value={month.value}>
                  {month.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          
          {viewMode === 'accountant' && (
            <Select defaultValue={period?.status || 'waiting_documents'}>
              <SelectTrigger className="w-[220px]">
                <SelectValue placeholder="Zmień status" />
              </SelectTrigger>
              <SelectContent>
                {statusOptions.map((status) => (
                  <SelectItem key={status.value} value={status.value}>
                    {status.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>
      
      {/* Status Overview */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50">
                <Calendar className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Status miesiąca</p>
                {period ? (
                  <Badge 
                    variant="outline" 
                    className={`${monthStatusColors[period.status]} border-0 mt-1`}
                  >
                    {monthStatusLabels[period.status]}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="mt-1">Brak danych</Badge>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-50">
                <FileCheck className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Dokumenty</p>
                <p className="text-xl font-bold">{period?.received_documents || 0}</p>
              </div>
            </div>
            <Progress value={progress} className="h-1.5 mt-3" />
            <p className="text-xs text-muted-foreground mt-1">{progress}% kompletne</p>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-orange-50">
                <AlertTriangle className="h-5 w-5 text-orange-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Brakujące</p>
                <p className="text-xl font-bold">{missingDocs.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-lg ${period?.documents_confirmed ? 'bg-emerald-50' : 'bg-amber-50'}`}>
                {period?.documents_confirmed ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                ) : (
                  <Clock className="h-5 w-5 text-amber-600" />
                )}
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Potwierdzenie</p>
                <p className="font-medium text-sm">
                  {period?.documents_confirmed ? 'Potwierdzone' : 'Oczekuje'}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Main Content Tabs */}
      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Przegląd</TabsTrigger>
          <TabsTrigger value="invoices">
            Faktury sprzedaży
            <Badge variant="secondary" className="ml-2">{invoices.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="documents">
            Dokumenty kosztowe
            <Badge variant="secondary" className="ml-2">{documents.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="missing">
            Braki
            {missingDocs.length > 0 && (
              <Badge variant="destructive" className="ml-2">{missingDocs.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="taxes">Podatki</TabsTrigger>
        </TabsList>
        
        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Taxes Summary */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-primary" />
                  Podatki i składki
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* ZUS */}
                <div className="flex items-center justify-between p-3 rounded-lg border">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold">ZUS</span>
                    {period?.zus_approved ? (
                      <Badge className="bg-emerald-500 text-xs">Zatwierdzone</Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs">Do zatwierdzenia</Badge>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-bold">
                      {period?.zus_amount?.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' }) || '-'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Termin: {period?.zus_due_date ? new Date(period.zus_due_date).toLocaleDateString('pl-PL') : '-'}
                    </p>
                  </div>
                </div>
                
                {/* VAT */}
                <div className="flex items-center justify-between p-3 rounded-lg border">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold">VAT</span>
                    {period?.vat_approved ? (
                      <Badge className="bg-emerald-500 text-xs">Zatwierdzone</Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs">Do zatwierdzenia</Badge>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-bold">
                      {period?.vat_amount?.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' }) || '-'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Termin: {period?.vat_due_date ? new Date(period.vat_due_date).toLocaleDateString('pl-PL') : '-'}
                    </p>
                  </div>
                </div>
                
                {/* PIT */}
                <div className="flex items-center justify-between p-3 rounded-lg border">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold">PIT</span>
                    {period?.pit_approved ? (
                      <Badge className="bg-emerald-500 text-xs">Zatwierdzone</Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs">Do zatwierdzenia</Badge>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-bold">
                      {period?.pit_amount?.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' }) || '-'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Termin: {period?.pit_due_date ? new Date(period.pit_due_date).toLocaleDateString('pl-PL') : '-'}
                    </p>
                  </div>
                </div>
                
                {viewMode === 'accountant' && (
                  <div className="flex gap-2 pt-2">
                    <Button size="sm" className="flex-1">
                      Zatwierdź wszystkie kwoty
                    </Button>
                    <Button size="sm" variant="outline">
                      Powiadom klienta
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
            
            {/* Missing Documents */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-orange-500" />
                  Lista braków
                </CardTitle>
                <CardDescription>
                  Dokumenty i dane wymagające uzupełnienia
                </CardDescription>
              </CardHeader>
              <CardContent>
                {missingDocs.length > 0 ? (
                  <div className="space-y-2">
                    {missingDocs.map((doc) => (
                      <div 
                        key={doc.id}
                        className="flex items-center gap-3 p-3 rounded-lg border bg-orange-50/50"
                      >
                        <AlertTriangle className="h-4 w-4 text-orange-500 shrink-0" />
                        <span className="text-sm flex-1">{doc.description}</span>
                        {viewMode === 'accountant' && (
                          <Button size="sm" variant="ghost">
                            Przypomnij
                          </Button>
                        )}
                      </div>
                    ))}
                    
                    {viewMode === 'accountant' && (
                      <Button className="w-full mt-3" variant="outline">
                        <Send className="h-4 w-4 mr-2" />
                        Wyślij listę braków do klienta
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <CheckCircle2 className="h-12 w-12 text-emerald-500 mb-3" />
                    <p className="font-medium text-emerald-700">Wszystkie dokumenty kompletne!</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      Brak braków do uzupełnienia
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
          
          {/* Notes Section */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-primary" />
                Notatki i uwagi
              </CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea 
                placeholder="Dodaj notatkę do tego okresu rozliczeniowego..."
                className="min-h-[100px]"
                defaultValue={period?.notes || ''}
              />
              <div className="flex justify-end mt-3">
                <Button>Zapisz notatkę</Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        
        {/* Invoices Tab */}
        <TabsContent value="invoices">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg">Faktury sprzedaży</CardTitle>
                <Button size="sm">
                  <FileText className="h-4 w-4 mr-2" />
                  Nowa faktura
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Numer</TableHead>
                    <TableHead>Kontrahent</TableHead>
                    <TableHead>Data wystawienia</TableHead>
                    <TableHead>Termin płatności</TableHead>
                    <TableHead className="text-right">Kwota netto</TableHead>
                    <TableHead className="text-right">Kwota brutto</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((invoice) => {
                    const contractor = mockContractors.find(c => c.id === invoice.contractor_id)
                    return (
                      <TableRow key={invoice.id}>
                        <TableCell className="font-medium">{invoice.invoice_number}</TableCell>
                        <TableCell>{contractor?.name || '-'}</TableCell>
                        <TableCell>{new Date(invoice.issue_date).toLocaleDateString('pl-PL')}</TableCell>
                        <TableCell>{new Date(invoice.due_date).toLocaleDateString('pl-PL')}</TableCell>
                        <TableCell className="text-right">
                          {invoice.net_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {invoice.gross_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })}
                        </TableCell>
                        <TableCell>
                          <Badge 
                            variant="outline"
                            className={`text-xs ${
                              invoice.status === 'paid' ? 'bg-emerald-50 text-emerald-700' :
                              invoice.status === 'draft' ? 'bg-amber-50 text-amber-700' :
                              invoice.status === 'overdue' ? 'bg-red-50 text-red-700' :
                              'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {invoiceStatusLabels[invoice.status]}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Button variant="ghost" size="sm">Podgląd</Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        
        {/* Documents Tab */}
        <TabsContent value="documents">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg">Dokumenty kosztowe</CardTitle>
                <Button size="sm">
                  <FolderOpen className="h-4 w-4 mr-2" />
                  Dodaj dokument
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Plik</TableHead>
                    <TableHead>Typ</TableHead>
                    <TableHead>Kontrahent</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead className="text-right">Kwota</TableHead>
                    <TableHead>Kategoria</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {documents.map((doc) => (
                    <TableRow key={doc.id}>
                      <TableCell className="font-medium">{doc.file_name}</TableCell>
                      <TableCell>{documentTypeLabels[doc.document_type]}</TableCell>
                      <TableCell>{doc.ai_contractor_name || '-'}</TableCell>
                      <TableCell>
                        {doc.ai_issue_date ? new Date(doc.ai_issue_date).toLocaleDateString('pl-PL') : '-'}
                      </TableCell>
                      <TableCell className="text-right">
                        {doc.ai_gross_amount 
                          ? doc.ai_gross_amount.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' })
                          : '-'
                        }
                      </TableCell>
                      <TableCell>{doc.ai_category || '-'}</TableCell>
                      <TableCell>
                        <Badge 
                          variant="outline"
                          className={`text-xs ${
                            doc.status === 'approved' ? 'bg-emerald-50 text-emerald-700' :
                            doc.status === 'unreadable' ? 'bg-red-50 text-red-700' :
                            doc.status === 'needs_approval' ? 'bg-amber-50 text-amber-700' :
                            'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {documentStatusLabels[doc.status]}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="sm">Podgląd</Button>
                          {viewMode === 'accountant' && doc.status !== 'approved' && (
                            <Button variant="ghost" size="sm" className="text-emerald-600">
                              Zatwierdź
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        
        {/* Missing Tab */}
        <TabsContent value="missing">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-lg">Brakujące dokumenty i dane</CardTitle>
              <CardDescription>
                Lista elementów wymagających uzupełnienia przez klienta
              </CardDescription>
            </CardHeader>
            <CardContent>
              {missingDocs.length > 0 ? (
                <div className="space-y-3">
                  {missingDocs.map((doc) => (
                    <div 
                      key={doc.id}
                      className="flex items-center justify-between p-4 rounded-lg border bg-orange-50/30"
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-orange-100">
                          <AlertTriangle className="h-4 w-4 text-orange-600" />
                        </div>
                        <div>
                          <p className="font-medium">{doc.description}</p>
                          <p className="text-sm text-muted-foreground">
                            Dodano: {new Date(doc.created_at).toLocaleDateString('pl-PL')}
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {viewMode === 'accountant' && (
                          <>
                            <Button size="sm" variant="outline">
                              Przypomnij przez WhatsApp
                            </Button>
                            <Button size="sm" variant="ghost" className="text-emerald-600">
                              Oznacz jako uzupełnione
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <CheckCircle2 className="h-16 w-16 text-emerald-500 mb-4" />
                  <h3 className="text-lg font-semibold text-emerald-700">Wszystkie dokumenty kompletne!</h3>
                  <p className="text-muted-foreground mt-1">
                    Brak braków do uzupełnienia za ten miesiąc.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        
        {/* Taxes Tab */}
        <TabsContent value="taxes">
          <div className="grid gap-4 lg:grid-cols-3">
            {/* ZUS Card */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">ZUS</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 rounded-lg bg-muted/50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-muted-foreground">Kwota do zapłaty</span>
                    {period?.zus_approved ? (
                      <Badge className="bg-emerald-500">Zatwierdzone</Badge>
                    ) : (
                      <Badge variant="outline">Do zatwierdzenia</Badge>
                    )}
                  </div>
                  <p className="text-3xl font-bold">
                    {period?.zus_amount?.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' }) || '-'}
                  </p>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Termin płatności:</span>
                    <span className="font-medium">
                      {period?.zus_due_date ? new Date(period.zus_due_date).toLocaleDateString('pl-PL') : '-'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Status płatności:</span>
                    {period?.zus_paid ? (
                      <Badge className="bg-emerald-500">Opłacone</Badge>
                    ) : (
                      <Badge variant="outline" className="text-amber-600">Nieopłacone</Badge>
                    )}
                  </div>
                </div>
                
                {viewMode === 'accountant' && !period?.zus_approved && (
                  <Button className="w-full">Zatwierdź kwotę ZUS</Button>
                )}
              </CardContent>
            </Card>
            
            {/* VAT Card */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">VAT</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 rounded-lg bg-muted/50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-muted-foreground">Kwota do zapłaty</span>
                    {period?.vat_approved ? (
                      <Badge className="bg-emerald-500">Zatwierdzone</Badge>
                    ) : (
                      <Badge variant="outline">Do zatwierdzenia</Badge>
                    )}
                  </div>
                  <p className="text-3xl font-bold">
                    {period?.vat_amount?.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' }) || '-'}
                  </p>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Termin płatności:</span>
                    <span className="font-medium">
                      {period?.vat_due_date ? new Date(period.vat_due_date).toLocaleDateString('pl-PL') : '-'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Status płatności:</span>
                    {period?.vat_paid ? (
                      <Badge className="bg-emerald-500">Opłacone</Badge>
                    ) : (
                      <Badge variant="outline" className="text-amber-600">Nieopłacone</Badge>
                    )}
                  </div>
                </div>
                
                {viewMode === 'accountant' && !period?.vat_approved && (
                  <Button className="w-full">Zatwierdź kwotę VAT</Button>
                )}
              </CardContent>
            </Card>
            
            {/* PIT Card */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">PIT</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-4 rounded-lg bg-muted/50">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm text-muted-foreground">Kwota do zapłaty</span>
                    {period?.pit_approved ? (
                      <Badge className="bg-emerald-500">Zatwierdzone</Badge>
                    ) : (
                      <Badge variant="outline">Do zatwierdzenia</Badge>
                    )}
                  </div>
                  <p className="text-3xl font-bold">
                    {period?.pit_amount?.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN' }) || '-'}
                  </p>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Termin płatności:</span>
                    <span className="font-medium">
                      {period?.pit_due_date ? new Date(period.pit_due_date).toLocaleDateString('pl-PL') : '-'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Status płatności:</span>
                    {period?.pit_paid ? (
                      <Badge className="bg-emerald-500">Opłacone</Badge>
                    ) : (
                      <Badge variant="outline" className="text-amber-600">Nieopłacone</Badge>
                    )}
                  </div>
                </div>
                
                {viewMode === 'accountant' && !period?.pit_approved && (
                  <Button className="w-full">Zatwierdź kwotę PIT</Button>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
      
      {/* Confirm Documents Button (for client) */}
      {viewMode === 'client' && period && !period.documents_confirmed && (
        <Card className="border-primary/50 bg-primary/5">
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-full bg-primary/10">
                  <CheckCircle2 className="h-6 w-6 text-primary" />
                </div>
                <div>
                  <h3 className="font-semibold">Potwierdź komplet dokumentów</h3>
                  <p className="text-sm text-muted-foreground">
                    Gdy dodasz wszystkie dokumenty za {months.find(m => m.value === selectedMonth)?.label}, kliknij przycisk
                  </p>
                </div>
              </div>
              <Button size="lg" disabled={missingDocs.length > 0}>
                <CheckCircle2 className="h-5 w-5 mr-2" />
                Potwierdzam komplet dokumentów
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
