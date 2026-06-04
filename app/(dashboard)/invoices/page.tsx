'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { 
  FileText,
  Plus,
  Search,
  Filter,
  Download,
  Send,
  Eye,
  Pencil,
  MoreHorizontal,
  Building2,
  Calendar,
  CreditCard,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Bot,
  Trash2,
  UserPlus,
  RefreshCw,
  CloudDownload,
  Loader2,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Separator } from '@/components/ui/separator'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { invoiceStatusLabels } from '@/lib/mock-data'
import type { Invoice, InvoiceItem, InvoiceType, Contractor } from '@/lib/types'
import { toast } from 'sonner'

export default function InvoicesPage() {
  const router = useRouter()
  const { activeCompany, currentUser } = useApp()
  const { 
    getCompanyInvoices, 
    getCompanyContractors,
    getContractorById,
    addInvoice,
    addContractor,
    updateInvoice,
    deleteInvoice,
    addActivityLog,
  } = useDataStore()
  
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [isAddInvoiceOpen, setIsAddInvoiceOpen] = useState(false)
  const [isAddContractorOpen, setIsAddContractorOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  
  // Invoice form state
  const [invoiceForm, setInvoiceForm] = useState({
    contractor_id: '',
    invoice_type: 'vat' as InvoiceType,
    issue_date: new Date().toISOString().split('T')[0],
    sale_date: new Date().toISOString().split('T')[0],
    payment_days: '7',
    description: '',
  })
  
  // Invoice items
  const [invoiceItems, setInvoiceItems] = useState<{
    name: string
    quantity: string
    unit: string
    net_price: string
    vat_rate: string
  }[]>([{
    name: '',
    quantity: '1',
    unit: 'usł.',
    net_price: '',
    vat_rate: '23',
  }])
  
  // Contractor form
  const [contractorForm, setContractorForm] = useState({
    name: '',
    nip: '',
    address: '',
    city: '',
    postal_code: '',
    email: '',
  })
  
  // KSeF sync state
  const [ksefStatus, setKsefStatus] = useState<{
    configured: boolean
    active: boolean
    canReceive: boolean
    lastSyncAt: string | null
    syncNeeded: boolean
  } | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncResult, setSyncResult] = useState<{
    message: string
    importedCount: number
    type: 'success' | 'info' | 'error'
  } | null>(null)
  
  // Check KSeF status on mount
  const checkKsefStatus = useCallback(async () => {
    if (!activeCompany) return
    
    try {
      const response = await fetch(`/api/ksef/sync?companyId=${activeCompany.id}`)
      const data = await response.json()
      setKsefStatus(data)
      
      // Auto-sync if needed (only once per page load)
      if (data.configured && data.active && data.canReceive && data.syncNeeded) {
        handleKsefSync(false) // Non-forced sync
      }
    } catch (error) {
      console.error('Failed to check KSeF status:', error)
    }
  }, [activeCompany])
  
  useEffect(() => {
    checkKsefStatus()
  }, [checkKsefStatus])
  
  // Handle KSeF sync
  const handleKsefSync = async (force: boolean = true) => {
    if (!activeCompany || isSyncing) return
    
    setIsSyncing(true)
    setSyncResult(null)
    
    try {
      const response = await fetch('/api/ksef/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': currentUser?.id || '',
        },
        body: JSON.stringify({
          companyId: activeCompany.id,
          force
        })
      })
      
      const data = await response.json()
      
      if (!response.ok) {
        setSyncResult({
          message: data.error || 'Błąd synchronizacji',
          importedCount: 0,
          type: 'error'
        })
        toast.error(data.error || 'Błąd synchronizacji z KSeF')
      } else if (data.skipped) {
        setSyncResult({
          message: data.message,
          importedCount: 0,
          type: 'info'
        })
      } else {
        setSyncResult({
          message: data.message,
          importedCount: data.importedCount,
          type: 'success'
        })
        
        if (data.importedCount > 0) {
          toast.success(`Zaimportowano ${data.importedCount} faktur z KSeF`)
        } else {
          toast.info('Brak nowych faktur w KSeF')
        }
        
        // Refresh KSeF status
        checkKsefStatus()
      }
    } catch (error) {
      console.error('KSeF sync error:', error)
      setSyncResult({
        message: 'Wystąpił błąd podczas synchronizacji',
        importedCount: 0,
        type: 'error'
      })
      toast.error('Wystąpił błąd podczas synchronizacji z KSeF')
    } finally {
      setIsSyncing(false)
    }
  }
  
  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
      </div>
    )
  }
  
  const invoices = getCompanyInvoices(activeCompany.id)
  const contractors = getCompanyContractors(activeCompany.id)
  const draftInvoices = invoices.filter(i => i.status === 'draft')
  const issuedInvoices = invoices.filter(i => i.status !== 'draft')
  
  // Filter invoices
  const filteredInvoices = invoices.filter(inv => {
    const contractor = getContractorById(inv.contractor_id)
    return inv.invoice_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
      contractor?.name.toLowerCase().includes(searchQuery.toLowerCase())
  })
  
  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'draft':
        return <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">Robocza</Badge>
      case 'issued':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Wystawiona</Badge>
      case 'sent':
        return <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200">Wysłana</Badge>
      case 'paid':
        return <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">Opłacona</Badge>
      case 'overdue':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Po terminie</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }
  
  const openPreview = (invoice: Invoice) => {
    setSelectedInvoice(invoice)
    setIsPreviewOpen(true)
  }
  
  // Generate invoice number
  const generateInvoiceNumber = () => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    const count = invoices.filter(i => 
      i.invoice_number.includes(`/${year}/${month}/`)
    ).length + 1
    return `FV/${year}/${month}/${String(count).padStart(3, '0')}`
  }
  
  // Calculate totals
  const calculateTotals = () => {
    let netTotal = 0
    let vatTotal = 0
    
    invoiceItems.forEach(item => {
      const netPrice = parseFloat(item.net_price) || 0
      const quantity = parseFloat(item.quantity) || 0
      const vatRate = parseFloat(item.vat_rate) || 0
      
      const netAmount = netPrice * quantity
      const vatAmount = netAmount * (vatRate / 100)
      
      netTotal += netAmount
      vatTotal += vatAmount
    })
    
    return {
      netTotal,
      vatTotal,
      grossTotal: netTotal + vatTotal,
    }
  }
  
  const handleAddItem = () => {
    setInvoiceItems([...invoiceItems, {
      name: '',
      quantity: '1',
      unit: 'usł.',
      net_price: '',
      vat_rate: '23',
    }])
  }
  
  const handleRemoveItem = (index: number) => {
    if (invoiceItems.length > 1) {
      setInvoiceItems(invoiceItems.filter((_, i) => i !== index))
    }
  }
  
  const handleItemChange = (index: number, field: string, value: string) => {
    setInvoiceItems(invoiceItems.map((item, i) => 
      i === index ? { ...item, [field]: value } : item
    ))
  }
  
  const handleCreateInvoice = () => {
    if (!invoiceForm.contractor_id) {
      toast.error('Wybierz kontrahenta')
      return
    }
    
    if (invoiceItems.some(item => !item.name || !item.net_price)) {
      toast.error('Wypełnij wszystkie pozycje faktury')
      return
    }
    
    const totals = calculateTotals()
    const dueDate = new Date(invoiceForm.issue_date)
    dueDate.setDate(dueDate.getDate() + parseInt(invoiceForm.payment_days))
    
    const items: InvoiceItem[] = invoiceItems.map((item, i) => {
      const netPrice = parseFloat(item.net_price)
      const quantity = parseFloat(item.quantity)
      const vatRate = parseFloat(item.vat_rate)
      const netAmount = netPrice * quantity
      const vatAmount = netAmount * (vatRate / 100)
      
      return {
        id: `item-${Date.now()}-${i}`,
        name: item.name,
        quantity,
        unit: item.unit,
        net_price: netPrice,
        vat_rate: vatRate,
        net_amount: netAmount,
        vat_amount: vatAmount,
        gross_amount: netAmount + vatAmount,
      }
    })
    
    const invoice = addInvoice({
      company_id: activeCompany.id,
      invoice_number: generateInvoiceNumber(),
      invoice_type: invoiceForm.invoice_type,
      status: 'draft',
      contractor_id: invoiceForm.contractor_id,
      issue_date: invoiceForm.issue_date,
      sale_date: invoiceForm.sale_date,
      due_date: dueDate.toISOString().split('T')[0],
      net_amount: totals.netTotal,
      vat_amount: totals.vatTotal,
      gross_amount: totals.grossTotal,
      currency: 'PLN',
      description: invoiceForm.description || undefined,
      items,
      created_by: currentUser.id,
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'invoice_created',
      description: `Utworzono fakturę ${invoice.invoice_number}`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    
    toast.success(`Utworzono fakturę ${invoice.invoice_number}`)
    
    // Reset form
    setInvoiceForm({
      contractor_id: '',
      invoice_type: 'vat',
      issue_date: new Date().toISOString().split('T')[0],
      sale_date: new Date().toISOString().split('T')[0],
      payment_days: '7',
      description: '',
    })
    setInvoiceItems([{
      name: '',
      quantity: '1',
      unit: 'usł.',
      net_price: '',
      vat_rate: '23',
    }])
    setIsAddInvoiceOpen(false)
  }
  
  const handleAddContractor = () => {
    if (!contractorForm.name || !contractorForm.nip) {
      toast.error('Podaj nazwę i NIP kontrahenta')
      return
    }
    
    const contractor = addContractor({
      company_id: activeCompany.id,
      name: contractorForm.name,
      nip: contractorForm.nip,
      address: contractorForm.address || undefined,
      city: contractorForm.city || undefined,
      postal_code: contractorForm.postal_code || undefined,
      email: contractorForm.email || undefined,
    })
    
    toast.success(`Dodano kontrahenta ${contractor.name}`)
    setContractorForm({ name: '', nip: '', address: '', city: '', postal_code: '', email: '' })
    setIsAddContractorOpen(false)
    setInvoiceForm(prev => ({ ...prev, contractor_id: contractor.id }))
  }
  
  const handleIssueInvoice = (invoice: Invoice) => {
    updateInvoice(invoice.id, { status: 'issued' })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'invoice_issued',
      description: `Wystawiono fakturę ${invoice.invoice_number}`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    
    toast.success(`Wystawiono fakturę ${invoice.invoice_number}`)
  }
  
  const handleDeleteInvoice = (invoice: Invoice) => {
    deleteInvoice(invoice.id)
    toast.success('Usunięto fakturę')
  }
  
  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  const renderInvoiceRow = (invoice: Invoice) => {
    const contractor = getContractorById(invoice.contractor_id)
    
    return (
      <TableRow 
        key={invoice.id} 
        className="cursor-pointer hover:bg-muted/50"
        onClick={() => router.push(`/invoices/${invoice.id}`)}
      >
        <TableCell className="font-medium">{invoice.invoice_number}</TableCell>
        <TableCell>
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" />
            {contractor?.name || '-'}
          </div>
        </TableCell>
        <TableCell>{new Date(invoice.issue_date).toLocaleDateString('pl-PL')}</TableCell>
        <TableCell>{new Date(invoice.due_date).toLocaleDateString('pl-PL')}</TableCell>
        <TableCell className="text-right">{formatCurrency(invoice.net_amount)}</TableCell>
        <TableCell className="text-right font-medium">{formatCurrency(invoice.gross_amount)}</TableCell>
        <TableCell>{getStatusBadge(invoice.status)}</TableCell>
        <TableCell onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Akcje</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => router.push(`/invoices/${invoice.id}`)}>
                <Eye className="h-4 w-4 mr-2" />
                Podgląd
              </DropdownMenuItem>
              {invoice.status === 'draft' && (
                <>
                  <DropdownMenuItem onClick={() => router.push(`/invoices/${invoice.id}`)}>
                    <Pencil className="h-4 w-4 mr-2" />
                    Edytuj
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleIssueInvoice(invoice)}>
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                    Wystaw fakturę
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem>
                <Download className="h-4 w-4 mr-2" />
                Pobierz PDF
              </DropdownMenuItem>
              {invoice.status !== 'draft' && (
                <DropdownMenuItem>
                  <Send className="h-4 w-4 mr-2" />
                  Wyślij e-mail
                </DropdownMenuItem>
              )}
              {invoice.status === 'draft' && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem 
                    className="text-red-600"
                    onClick={() => handleDeleteInvoice(invoice)}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Usuń
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </TableCell>
      </TableRow>
    )
  }
  
  const totals = calculateTotals()
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Faktury
          </h1>
          <p className="text-muted-foreground">
            Zarządzanie fakturami sprzedaży
          </p>
        </div>
        
        <div className="flex items-center gap-2">
          {/* KSeF Sync Button - only show if configured */}
          {ksefStatus?.configured && ksefStatus.active && ksefStatus.canReceive && (
            <Button 
              variant="outline"
              className="bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 hover:text-emerald-800"
              onClick={() => handleKsefSync(true)}
              disabled={isSyncing}
            >
              {isSyncing ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <CloudDownload className="h-4 w-4 mr-2" />
              )}
              Pobierz faktury z KSeF
            </Button>
          )}
          
          <Button onClick={() => setIsAddInvoiceOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Nowa faktura
          </Button>
        </div>
      </div>
      
      {/* KSeF Sync Result Banner */}
      {syncResult && (
        <div className={`rounded-lg p-3 flex items-center justify-between ${
          syncResult.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
          syncResult.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' :
          'bg-blue-50 text-blue-700 border border-blue-200'
        }`}>
          <div className="flex items-center gap-2">
            {syncResult.type === 'success' && <CheckCircle2 className="h-4 w-4" />}
            {syncResult.type === 'error' && <AlertTriangle className="h-4 w-4" />}
            {syncResult.type === 'info' && <Clock className="h-4 w-4" />}
            <span className="text-sm">{syncResult.message}</span>
          </div>
          <Button 
            variant="ghost" 
            size="sm" 
            className="h-6 px-2"
            onClick={() => setSyncResult(null)}
          >
            ×
          </Button>
        </div>
      )}
      
      {/* Search and Filter */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Szukaj faktur..."
            className="pl-9"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>
      
      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50">
                <FileText className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Wszystkie</p>
                <p className="text-xl font-bold">{invoices.length}</p>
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
                <p className="text-sm text-muted-foreground">Robocze</p>
                <p className="text-xl font-bold">{draftInvoices.length}</p>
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
                <p className="text-sm text-muted-foreground">Opłacone</p>
                <p className="text-xl font-bold">{invoices.filter(i => i.status === 'paid').length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-red-50">
                <AlertTriangle className="h-5 w-5 text-red-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Po terminie</p>
                <p className="text-xl font-bold">{invoices.filter(i => i.status === 'overdue').length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Invoices Table */}
      <Tabs defaultValue="all" className="space-y-4">
        <TabsList>
          <TabsTrigger value="all">
            Wszystkie
            <Badge variant="secondary" className="ml-2">{filteredInvoices.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="draft">
            Robocze
            {draftInvoices.length > 0 && (
              <Badge variant="secondary" className="ml-2 bg-amber-100 text-amber-700">{draftInvoices.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="issued">
            Wystawione
            <Badge variant="secondary" className="ml-2">{issuedInvoices.length}</Badge>
          </TabsTrigger>
        </TabsList>
        
        <TabsContent value="all">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Numer</TableHead>
                    <TableHead>Kontrahent</TableHead>
                    <TableHead>Data wystawienia</TableHead>
                    <TableHead>Termin płatności</TableHead>
                    <TableHead className="text-right">Netto</TableHead>
                    <TableHead className="text-right">Brutto</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredInvoices.length > 0 ? (
                    filteredInvoices.map(renderInvoiceRow)
                  ) : (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        Brak faktur
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="draft">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5 text-primary" />
                <CardTitle className="text-lg">Faktury robocze</CardTitle>
              </div>
              <CardDescription>
                Faktury przygotowane przez AI lub utworzone ręcznie, oczekujące na zatwierdzenie
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Numer</TableHead>
                    <TableHead>Kontrahent</TableHead>
                    <TableHead>Data wystawienia</TableHead>
                    <TableHead>Termin płatności</TableHead>
                    <TableHead className="text-right">Netto</TableHead>
                    <TableHead className="text-right">Brutto</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {draftInvoices.length > 0 ? (
                    draftInvoices.map(renderInvoiceRow)
                  ) : (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        Brak faktur roboczych
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="issued">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Numer</TableHead>
                    <TableHead>Kontrahent</TableHead>
                    <TableHead>Data wystawienia</TableHead>
                    <TableHead>Termin płatności</TableHead>
                    <TableHead className="text-right">Netto</TableHead>
                    <TableHead className="text-right">Brutto</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {issuedInvoices.length > 0 ? (
                    issuedInvoices.map(renderInvoiceRow)
                  ) : (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        Brak wystawionych faktur
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      
      {/* Add Invoice Dialog */}
      <Dialog open={isAddInvoiceOpen} onOpenChange={setIsAddInvoiceOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nowa faktura</DialogTitle>
            <DialogDescription>
              Utwórz nową fakturę sprzedaży dla firmy {activeCompany.name}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-6 py-4">
            {/* Contractor Selection */}
            <div className="space-y-2">
              <Label>Kontrahent *</Label>
              <div className="flex gap-2">
                <Select 
                  value={invoiceForm.contractor_id} 
                  onValueChange={(value) => setInvoiceForm(prev => ({ ...prev, contractor_id: value }))}
                >
                  <SelectTrigger className="flex-1">
                    <SelectValue placeholder="Wybierz kontrahenta" />
                  </SelectTrigger>
                  <SelectContent>
                    {contractors.map(c => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} (NIP: {c.nip})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="outline" onClick={() => setIsAddContractorOpen(true)}>
                  <UserPlus className="h-4 w-4" />
                </Button>
              </div>
            </div>
            
            {/* Invoice Details */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Typ faktury</Label>
                <Select 
                  value={invoiceForm.invoice_type} 
                  onValueChange={(value) => setInvoiceForm(prev => ({ ...prev, invoice_type: value as InvoiceType }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="vat">Faktura VAT</SelectItem>
                    <SelectItem value="non_vat">Faktura bez VAT</SelectItem>
                    <SelectItem value="proforma">Faktura pro forma</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Termin płatności (dni)</Label>
                <Select 
                  value={invoiceForm.payment_days} 
                  onValueChange={(value) => setInvoiceForm(prev => ({ ...prev, payment_days: value }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="7">7 dni</SelectItem>
                    <SelectItem value="14">14 dni</SelectItem>
                    <SelectItem value="21">21 dni</SelectItem>
                    <SelectItem value="30">30 dni</SelectItem>
                    <SelectItem value="60">60 dni</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Data wystawienia</Label>
                <Input 
                  type="date" 
                  value={invoiceForm.issue_date}
                  onChange={(e) => setInvoiceForm(prev => ({ ...prev, issue_date: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Data sprzedaży</Label>
                <Input 
                  type="date" 
                  value={invoiceForm.sale_date}
                  onChange={(e) => setInvoiceForm(prev => ({ ...prev, sale_date: e.target.value }))}
                />
              </div>
            </div>
            
            <Separator />
            
            {/* Invoice Items */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Label>Pozycje faktury</Label>
                <Button variant="outline" size="sm" onClick={handleAddItem}>
                  <Plus className="h-4 w-4 mr-1" />
                  Dodaj pozycję
                </Button>
              </div>
              
              {invoiceItems.map((item, index) => (
                <div key={index} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-4 space-y-1">
                    {index === 0 && <Label className="text-xs">Nazwa</Label>}
                    <Input 
                      placeholder="Nazwa usługi/produktu"
                      value={item.name}
                      onChange={(e) => handleItemChange(index, 'name', e.target.value)}
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    {index === 0 && <Label className="text-xs">Ilość</Label>}
                    <Input 
                      type="number"
                      placeholder="1"
                      value={item.quantity}
                      onChange={(e) => handleItemChange(index, 'quantity', e.target.value)}
                    />
                  </div>
                  <div className="col-span-1 space-y-1">
                    {index === 0 && <Label className="text-xs">J.m.</Label>}
                    <Input 
                      placeholder="szt."
                      value={item.unit}
                      onChange={(e) => handleItemChange(index, 'unit', e.target.value)}
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    {index === 0 && <Label className="text-xs">Cena netto</Label>}
                    <Input 
                      type="number"
                      placeholder="0.00"
                      value={item.net_price}
                      onChange={(e) => handleItemChange(index, 'net_price', e.target.value)}
                    />
                  </div>
                  <div className="col-span-2 space-y-1">
                    {index === 0 && <Label className="text-xs">VAT %</Label>}
                    <Select 
                      value={item.vat_rate}
                      onValueChange={(value) => handleItemChange(index, 'vat_rate', value)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="23">23%</SelectItem>
                        <SelectItem value="8">8%</SelectItem>
                        <SelectItem value="5">5%</SelectItem>
                        <SelectItem value="0">0%</SelectItem>
                        <SelectItem value="zw">zw.</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-1">
                    {invoiceItems.length > 1 && (
                      <Button 
                        variant="ghost" 
                        size="icon"
                        onClick={() => handleRemoveItem(index)}
                      >
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            
            <Separator />
            
            {/* Totals */}
            <div className="flex justify-end">
              <div className="w-64 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Razem netto:</span>
                  <span className="font-medium">{formatCurrency(totals.netTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">VAT:</span>
                  <span className="font-medium">{formatCurrency(totals.vatTotal)}</span>
                </div>
                <Separator />
                <div className="flex justify-between text-lg font-bold">
                  <span>Razem brutto:</span>
                  <span>{formatCurrency(totals.grossTotal)}</span>
                </div>
              </div>
            </div>
            
            {/* Description */}
            <div className="space-y-2">
              <Label>Uwagi (opcjonalnie)</Label>
              <Textarea 
                placeholder="Dodatkowe informacje na fakturze..."
                value={invoiceForm.description}
                onChange={(e) => setInvoiceForm(prev => ({ ...prev, description: e.target.value }))}
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddInvoiceOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleCreateInvoice}>
              Utwórz fakturę roboczą
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add Contractor Dialog */}
      <Dialog open={isAddContractorOpen} onOpenChange={setIsAddContractorOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj kontrahenta</DialogTitle>
            <DialogDescription>
              Dodaj nowego kontrahenta do bazy
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Nazwa firmy *</Label>
              <Input 
                placeholder="Nazwa kontrahenta"
                value={contractorForm.name}
                onChange={(e) => setContractorForm(prev => ({ ...prev, name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>NIP *</Label>
              <Input 
                placeholder="1234567890"
                value={contractorForm.nip}
                onChange={(e) => setContractorForm(prev => ({ ...prev, nip: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Adres</Label>
              <Input 
                placeholder="ul. Przykładowa 1"
                value={contractorForm.address}
                onChange={(e) => setContractorForm(prev => ({ ...prev, address: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Kod pocztowy</Label>
                <Input 
                  placeholder="00-000"
                  value={contractorForm.postal_code}
                  onChange={(e) => setContractorForm(prev => ({ ...prev, postal_code: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Miasto</Label>
                <Input 
                  placeholder="Warszawa"
                  value={contractorForm.city}
                  onChange={(e) => setContractorForm(prev => ({ ...prev, city: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>E-mail</Label>
              <Input 
                type="email"
                placeholder="kontakt@firma.pl"
                value={contractorForm.email}
                onChange={(e) => setContractorForm(prev => ({ ...prev, email: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddContractorOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddContractor}>
              Dodaj kontrahenta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
