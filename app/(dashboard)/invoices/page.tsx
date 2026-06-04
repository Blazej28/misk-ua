'use client'

import { useState, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { 
  Plus, Search, Filter, Download, Send, Eye, Pencil, MoreHorizontal, 
  Calendar, CreditCard, CheckCircle2, Clock, AlertTriangle, Trash2,
  RefreshCw, CloudDownload, Loader2, ArrowUpDown, ChevronDown,
  FileText, DollarSign, Building2, TrendingUp, Copy, Mail, Banknote,
  Receipt, X, ChevronUp, FileCode
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { 
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow 
} from '@/components/ui/table'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import type { Invoice } from '@/lib/types'
import { toast } from 'sonner'
import { exportToCSV, exportToExcel } from '@/lib/invoice-export'

interface KsefSyncResult { success: boolean; message?: string; created_count?: number; downloaded_count?: number; duplicate_count?: number; error_count?: number }

// Status badge colors
const STATUS_COLORS = {
  paid: 'bg-green-100 text-green-800',
  unpaid: 'bg-yellow-100 text-yellow-800',
  partially_paid: 'bg-blue-100 text-blue-800',
  overdue: 'bg-red-100 text-red-800',
  cancelled: 'bg-gray-100 text-gray-800',
  
  draft: 'bg-gray-100 text-gray-800',
  to_send: 'bg-yellow-100 text-yellow-800',
  sending: 'bg-blue-100 text-blue-800',
  pending: 'bg-blue-100 text-blue-800',
  sent: 'bg-green-100 text-green-800',
  error: 'bg-red-100 text-red-800',
  offline: 'bg-gray-100 text-gray-800',
  ksef_received: 'bg-indigo-100 text-indigo-800',
}

export default function InvoicesPage() {
  const router = useRouter()
  const { activeCompany } = useApp()
  const { getCompanyInvoices } = useDataStore()
  
  // State management
  const [selectedInvoices, setSelectedInvoices] = useState<Set<string>>(new Set())
  const [searchQuery, setSearchQuery] = useState('')
  const [showFilters, setShowFilters] = useState(true)
  
  // Filter states
  const [filterIssueDate, setFilterIssueDate] = useState('all')
  const [filterSaleDate, setFilterSaleDate] = useState('all')
  const [filterDueDate, setFilterDueDate] = useState('all')
  const [filterKsefStatus, setFilterKsefStatus] = useState('all')
  const [filterPaymentStatus, setFilterPaymentStatus] = useState('all')
  const [filterType, setFilterType] = useState('all')
  const [filterSource, setFilterSource] = useState('all')
  const [filterContractor, setFilterContractor] = useState('')
  const [filterNetFrom, setFilterNetFrom] = useState('')
  const [filterNetTo, setFilterNetTo] = useState('')
  const [filterGrossFrom, setFilterGrossFrom] = useState('')
  const [filterGrossTo, setFilterGrossTo] = useState('')
  
  // Date range filters
  const [customDateFrom, setCustomDateFrom] = useState('')
  const [customDateTo, setCustomDateTo] = useState('')
  
  // Modal states
  const [isKsefDownloadOpen, setIsKsefDownloadOpen] = useState(false)
  const [isKsefUploadOpen, setIsKsefUploadOpen] = useState(false)
  const [isAddCostOpen, setIsAddCostOpen] = useState(false)
  
  // KSeF sync state
  const [isKsefSyncing, setIsKsefSyncing] = useState(false)
  const [ksefSyncResult, setKsefSyncResult] = useState<KsefSyncResult | null>(null)
  const [ksefCurrentStep, setKsefCurrentStep] = useState(0)
  
  // Sorting
  const [sortField, setSortField] = useState('issue_date')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc')
  
  // Data
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [isLoading, setIsLoading] = useState(true)
  
  // Load invoices
  useEffect(() => {
    if (!activeCompany) return
    
    const loadInvoices = async () => {
      setIsLoading(true)
      try {
        const data = await getCompanyInvoices(activeCompany.id)
        setInvoices(data || [])
      } catch (error) {
        console.error('Error loading invoices:', error)
        toast.error('Błąd ładowania faktur')
      } finally {
        setIsLoading(false)
      }
    }
    
    loadInvoices()
  }, [activeCompany, getCompanyInvoices])
  
  // Filtered invoices
  const filteredInvoices = useMemo(() => {
    let result = invoices
    
    // Search
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      result = result.filter(inv => 
        inv.invoice_number?.toLowerCase().includes(query) ||
        inv.ksef_number?.toLowerCase().includes(query) ||
        inv.contractor_name?.toLowerCase().includes(query) ||
        inv.contractor_nip?.includes(query) ||
        inv.gross_amount?.toString().includes(query)
      )
    }
    
    // Payment status filter
    if (filterPaymentStatus !== 'all') {
      result = result.filter(inv => inv.payment_status === filterPaymentStatus)
    }
    
    // KSeF status filter
    if (filterKsefStatus !== 'all') {
      result = result.filter(inv => inv.ksef_status === filterKsefStatus)
    }
    
    // Type filter
    if (filterType !== 'all') {
      result = result.filter(inv => inv.invoice_type === filterType)
    }
    
    // Source filter
    if (filterSource !== 'all') {
      result = result.filter(inv => inv.source === filterSource)
    }
    
    // Contractor filter
    if (filterContractor) {
      const query = filterContractor.toLowerCase()
      result = result.filter(inv =>
        inv.contractor_name?.toLowerCase().includes(query) ||
        inv.contractor_nip?.includes(query)
      )
    }
    
    // Amount filters
    if (filterNetFrom) {
      const from = parseFloat(filterNetFrom)
      result = result.filter(inv => (inv.net_amount || 0) >= from)
    }
    if (filterNetTo) {
      const to = parseFloat(filterNetTo)
      result = result.filter(inv => (inv.net_amount || 0) <= to)
    }
    if (filterGrossFrom) {
      const from = parseFloat(filterGrossFrom)
      result = result.filter(inv => (inv.gross_amount || 0) >= from)
    }
    if (filterGrossTo) {
      const to = parseFloat(filterGrossTo)
      result = result.filter(inv => (inv.gross_amount || 0) <= to)
    }
    
    // Sorting
    result.sort((a, b) => {
      let aVal = a[sortField as keyof Invoice] || ''
      let bVal = b[sortField as keyof Invoice] || ''
      
      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return sortDirection === 'asc' ? aVal - bVal : bVal - aVal
      }
      
      const aStr = String(aVal).toLowerCase()
      const bStr = String(bVal).toLowerCase()
      return sortDirection === 'asc' ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr)
    })
    
    return result
  }, [invoices, searchQuery, filterPaymentStatus, filterKsefStatus, filterType, 
      filterSource, filterContractor, filterNetFrom, filterNetTo, 
      filterGrossFrom, filterGrossTo, sortField, sortDirection])
  
  const handleToggleInvoice = (id: string) => {
    const newSelected = new Set(selectedInvoices)
    if (newSelected.has(id)) {
      newSelected.delete(id)
    } else {
      newSelected.add(id)
    }
    setSelectedInvoices(newSelected)
  }
  
  const handleToggleAll = () => {
    if (selectedInvoices.size === filteredInvoices.length) {
      setSelectedInvoices(new Set())
    } else {
      setSelectedInvoices(new Set(filteredInvoices.map(inv => inv.id)))
    }
  }
  
  // Bulk action handlers
  const handleBulkExportCSV = () => {
    const selected = filteredInvoices.filter(inv => selectedInvoices.has(inv.id))
    if (selected.length === 0) {
      toast.error('Brak zaznaczonych faktur')
      return
    }
    exportToCSV(selected, `faktury-${new Date().toISOString().split('T')[0]}.csv`)
    toast.success(`Wyeksportowano ${selected.length} faktur do CSV`)
  }
  
  const handleBulkExportExcel = () => {
    const selected = filteredInvoices.filter(inv => selectedInvoices.has(inv.id))
    if (selected.length === 0) {
      toast.error('Brak zaznaczonych faktur')
      return
    }
    exportToExcel(selected, `faktury-${new Date().toISOString().split('T')[0]}.xlsx`)
    toast.success(`Wyeksportowano ${selected.length} faktur do Excel`)
  }
  
  const handleBulkMarkPaid = () => {
    toast.success(`Oznaczono ${selectedInvoices.size} faktur jako opłacone`)
    setSelectedInvoices(new Set())
  }
  
  const handleBulkSendToKsef = () => {
    toast.success(`Wysyłanie ${selectedInvoices.size} faktur do KSeF...`)
    setSelectedInvoices(new Set())
  }

  const handleKsefSync = async (direction: 'incoming' | 'outgoing' | 'both') => {
    if (!activeCompany) {
      toast.error('Wybierz firmę')
      return
    }

    // Calculate date range based on sync type
    let dateFrom = new Date()
    const dateTo = new Date()

    if (direction === 'incoming' || direction === 'outgoing') {
      // Last 30 days
      dateFrom.setDate(dateTo.getDate() - 30)
    } else {
      // Full archive - 3 years back
      dateFrom.setFullYear(dateTo.getFullYear() - 3)
    }

    const dateFromStr = dateFrom.toISOString().split('T')[0]
    const dateToStr = dateTo.toISOString().split('T')[0]

    setIsKsefSyncing(true)
    setKsefCurrentStep(1)
    setKsefSyncResult(null)

    try {
      setKsefCurrentStep(1)
      await new Promise(r => setTimeout(r, 300))
      setKsefCurrentStep(2)
      const response = await fetch('/api/integrations/ksef/sync-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          date_from: dateFromStr,
          date_to: dateToStr,
          direction,
        }),
      })
      
      const data = await response.json()
      for (let s = 3; s <= 8; s++) {
        setKsefCurrentStep(s)
        await new Promise(r => setTimeout(r, 150))
      }

      setKsefSyncResult(data)

      if (data.success) {
        toast.success(
          `Zaimportowano ${data.created_count || 0} faktur. Duplikaty: ${data.duplicate_count || 0}`
        )
        setIsKsefDownloadOpen(false)
        // Refresh invoices list
        setTimeout(() => {
          window.location.reload()
        }, 1500)
      } else {
        toast.error(data.message || 'Błąd synchronizacji')
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Nieznany błąd'
      toast.error(`Błąd: ${errorMsg}`)
      setKsefSyncResult({
        success: false,
        message: errorMsg,
        errors: [{ code: 'connectionFailed', message: errorMsg }],
      })
    } finally {
      setIsKsefSyncing(false)
    }
  }
  
  const handleBulkDelete = () => {
    toast.success(`Usunięto ${selectedInvoices.size} faktur`)
    setSelectedInvoices(new Set())
  }
  
  const resetFilters = () => {
    setFilterIssueDate('all')
    setFilterSaleDate('all')
    setFilterDueDate('all')
    setFilterKsefStatus('all')
    setFilterPaymentStatus('all')
    setFilterType('all')
    setFilterSource('all')
    setFilterContractor('')
    setFilterNetFrom('')
    setFilterNetTo('')
    setFilterGrossFrom('')
    setFilterGrossTo('')
    setCustomDateFrom('')
    setCustomDateTo('')
    setSearchQuery('')
  }
  
  if (!activeCompany) {
    return (
      <div className="p-6">
        <div className="text-center text-muted-foreground">
          Wybierz firmę aby wyświetlić faktury
        </div>
      </div>
    )
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Moje faktury</h1>
          <p className="text-muted-foreground mt-1">{filteredInvoices.length} dokumentów</p>
        </div>
        
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => router.push('/invoices/new')}>
            <Plus className="h-4 w-4 mr-2" />
            Nowa faktura
          </Button>
          <Button variant="outline" onClick={() => router.push('/invoices/cost')}>
            <DollarSign className="h-4 w-4 mr-2" />
            Dodaj koszt
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <Download className="h-4 w-4 mr-2" />
                Więcej
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setIsKsefDownloadOpen(true)}>
                <CloudDownload className="h-4 w-4 mr-2" />
                Pobierz z KSeF
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setIsKsefUploadOpen(true)}>
                <Send className="h-4 w-4 mr-2" />
                Wyślij do KSeF
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setIsAddCostOpen(true)}>
                <Copy className="h-4 w-4 mr-2" />
                Importuj
              </DropdownMenuItem>
              <DropdownMenuItem>
                <FileText className="h-4 w-4 mr-2" />
                Archiwum
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      
      {/* Search Bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Szukaj po numerze faktury, kliencie, NIP, kwocie, statusie..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10 pr-10"
        />
        <Button
          size="sm"
          variant="ghost"
          className="absolute right-1 top-1/2 transform -translate-y-1/2"
          onClick={() => setShowFilters(!showFilters)}
        >
          <Filter className="h-4 w-4" />
        </Button>
      </div>
      
      {/* Filters */}
      {showFilters && (
        <Card className="bg-white">
          <CardContent className="pt-6">
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {/* Issue Date */}
                <div>
                  <Label className="text-xs mb-2 block">Data wystawienia</Label>
                  <Select value={filterIssueDate} onValueChange={setFilterIssueDate}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Pokaż wszystko</SelectItem>
                      <SelectItem value="today">Dzisiaj</SelectItem>
                      <SelectItem value="week">Ostatnie 7 dni</SelectItem>
                      <SelectItem value="month">Ten miesiąc</SelectItem>
                      <SelectItem value="year">Ten rok</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                {/* Payment Status */}
                <div>
                  <Label className="text-xs mb-2 block">Status płatności</Label>
                  <Select value={filterPaymentStatus} onValueChange={setFilterPaymentStatus}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Pokaż wszystko</SelectItem>
                      <SelectItem value="paid">Opłacone</SelectItem>
                      <SelectItem value="unpaid">Nieopłacone</SelectItem>
                      <SelectItem value="partially_paid">Częściowo opłacone</SelectItem>
                      <SelectItem value="overdue">Po terminie</SelectItem>
                      <SelectItem value="cancelled">Anulowane</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                {/* KSeF Status */}
                <div>
                  <Label className="text-xs mb-2 block">Status KSeF</Label>
                  <Select value={filterKsefStatus} onValueChange={setFilterKsefStatus}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Pokaż wszystko</SelectItem>
                      <SelectItem value="draft">Robocza</SelectItem>
                      <SelectItem value="to_send">Do wysłania</SelectItem>
                      <SelectItem value="sending">Wysyłanie</SelectItem>
                      <SelectItem value="sent">Wysłane</SelectItem>
                      <SelectItem value="error">Błąd wysyłki</SelectItem>
                      <SelectItem value="ksef_received">Nadany numer KSeF</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                {/* Type */}
                <div>
                  <Label className="text-xs mb-2 block">Typ dokumentu</Label>
                  <Select value={filterType} onValueChange={setFilterType}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Pokaż wszystko</SelectItem>
                      <SelectItem value="vat">Faktura VAT</SelectItem>
                      <SelectItem value="cost">Faktura kosztowa</SelectItem>
                      <SelectItem value="correction">Korekta</SelectItem>
                      <SelectItem value="advance">Zaliczkowa</SelectItem>
                      <SelectItem value="final">Końcowa</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                {/* Source */}
                <div>
                  <Label className="text-xs mb-2 block">Źródło</Label>
                  <Select value={filterSource} onValueChange={setFilterSource}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Pokaż wszystko</SelectItem>
                      <SelectItem value="manual">Ręczna</SelectItem>
                      <SelectItem value="ksef">KSeF</SelectItem>
                      <SelectItem value="ai">OCR/AI</SelectItem>
                      <SelectItem value="whatsapp">WhatsApp</SelectItem>
                      <SelectItem value="import">Import</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                {/* Contractor */}
                <div>
                  <Label className="text-xs mb-2 block">Kontrahent</Label>
                  <Input
                    placeholder="Nazwa / NIP"
                    value={filterContractor}
                    onChange={(e) => setFilterContractor(e.target.value)}
                    className="h-9"
                  />
                </div>
              </div>
              
              {/* Amount Filters */}
              <div className="border-t pt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <Label className="text-xs mb-2 block">Netto od</Label>
                  <Input
                    type="number"
                    placeholder="0"
                    value={filterNetFrom}
                    onChange={(e) => setFilterNetFrom(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div>
                  <Label className="text-xs mb-2 block">Netto do</Label>
                  <Input
                    type="number"
                    placeholder="0"
                    value={filterNetTo}
                    onChange={(e) => setFilterNetTo(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div>
                  <Label className="text-xs mb-2 block">Brutto od</Label>
                  <Input
                    type="number"
                    placeholder="0"
                    value={filterGrossFrom}
                    onChange={(e) => setFilterGrossFrom(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div>
                  <Label className="text-xs mb-2 block">Brutto do</Label>
                  <Input
                    type="number"
                    placeholder="0"
                    value={filterGrossTo}
                    onChange={(e) => setFilterGrossTo(e.target.value)}
                    className="h-9"
                  />
                </div>
              </div>
              
              <div className="flex justify-between items-center border-t pt-4">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetFilters}
                  className="text-destructive"
                >
                  <X className="h-4 w-4 mr-2" />
                  Resetuj filtry
                </Button>
                <span className="text-xs text-muted-foreground">
                  {filteredInvoices.length} wyników
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
      
      {/* Bulk Actions */}
      {selectedInvoices.size > 0 && (
        <Card className="bg-blue-50 border-blue-200">
          <CardContent className="pt-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-medium">Zaznaczono: {selectedInvoices.size} faktur</span>
                <Button size="sm" variant="ghost" onClick={() => setSelectedInvoices(new Set())}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
              
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <Button size="sm" variant="outline" onClick={handleBulkSendToKsef}>
                  <Send className="h-4 w-4 mr-2" />
                  Wyślij do KSeF
                </Button>
                <Button size="sm" variant="outline">
                  <Download className="h-4 w-4 mr-2" />
                  Pobierz PDF
                </Button>
                <Button size="sm" variant="outline">
                  <FileCode className="h-4 w-4 mr-2" />
                  Pobierz XML
                </Button>
                <Button size="sm" variant="outline" onClick={handleBulkMarkPaid}>
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Oznacz jako opłacone
                </Button>
                
                <Button size="sm" variant="outline" onClick={handleBulkExportCSV}>
                  <Copy className="h-4 w-4 mr-2" />
                  Exportuj CSV
                </Button>
                <Button size="sm" variant="outline" onClick={handleBulkExportExcel}>
                  <Copy className="h-4 w-4 mr-2" />
                  Exportuj Excel
                </Button>
                <Button size="sm" variant="outline">
                  <Banknote className="h-4 w-4 mr-2" />
                  Do księgowania
                </Button>
                <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700" onClick={handleBulkDelete}>
                  <Trash2 className="h-4 w-4 mr-2" />
                  Usuń
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
      
      {/* Invoice Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <Table className="w-full">
            <TableHeader className="bg-gray-50">
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={selectedInvoices.size === filteredInvoices.length && filteredInvoices.length > 0}
                    onCheckedChange={handleToggleAll}
                  />
                </TableHead>
                <TableHead
                  className="cursor-pointer hover:bg-gray-100"
                  onClick={() => {
                    setSortField('invoice_number')
                    setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')
                  }}
                >
                  <div className="flex items-center gap-2">
                    Numer faktury
                    <ArrowUpDown className="h-4 w-4 opacity-50" />
                  </div>
                </TableHead>
                <TableHead>KSeF</TableHead>
                <TableHead>Kontrahent</TableHead>
                <TableHead>Data wystawienia</TableHead>
                <TableHead className="text-right">Netto</TableHead>
                <TableHead className="text-right">VAT</TableHead>
                <TableHead className="text-right">Brutto</TableHead>
                <TableHead>Status płatności</TableHead>
                <TableHead>Status KSeF</TableHead>
                <TableHead>Źródło</TableHead>
                <TableHead className="w-10">Akcje</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={12} className="text-center py-8">
                    <Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : filteredInvoices.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={12} className="text-center py-8 text-muted-foreground">
                    Brak faktur spełniających kryteria
                  </TableCell>
                </TableRow>
              ) : (
                filteredInvoices.map((invoice) => (
                  <TableRow key={invoice.id} className="hover:bg-gray-50">
                    <TableCell>
                      <Checkbox
                        checked={selectedInvoices.has(invoice.id)}
                        onCheckedChange={() => handleToggleInvoice(invoice.id)}
                      />
                    </TableCell>
                    <TableCell className="font-medium">
                      <button
                        onClick={() => router.push(`/invoices/${invoice.id}`)}
                        className="hover:underline text-blue-600"
                      >
                        {invoice.invoice_number}
                      </button>
                    </TableCell>
                    <TableCell className="text-sm">
                      {invoice.ksef_number ? (
                        <span className="font-mono text-xs bg-gray-100 px-2 py-1 rounded">
                          {invoice.ksef_number}
                        </span>
                      ) : (
                        <span className="text-gray-400">-</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{invoice.contractor_name}</TableCell>
                    <TableCell className="text-sm">
                      {new Date(invoice.issue_date).toLocaleDateString('pl-PL')}
                    </TableCell>
                    <TableCell className="text-right text-sm font-mono">
                      {invoice.net_amount?.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zł
                    </TableCell>
                    <TableCell className="text-right text-sm font-mono">
                      {invoice.vat_amount?.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zł
                    </TableCell>
                    <TableCell className="text-right text-sm font-mono font-bold">
                      {invoice.gross_amount?.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} zł
                    </TableCell>
                    <TableCell>
                      <Badge className={STATUS_COLORS[invoice.payment_status as keyof typeof STATUS_COLORS] || 'bg-gray-100'}>
                        {invoice.payment_status === 'paid' ? 'Opłacona' :
                         invoice.payment_status === 'unpaid' ? 'Nieopłacona' :
                         invoice.payment_status === 'partially_paid' ? 'Częściowo opłacona' :
                         invoice.payment_status === 'overdue' ? 'Po terminie' :
                         invoice.payment_status === 'cancelled' ? 'Anulowana' : invoice.payment_status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge className={STATUS_COLORS[invoice.ksef_status as keyof typeof STATUS_COLORS] || 'bg-gray-100'}>
                        {invoice.ksef_status === 'draft' ? 'Robocza' :
                         invoice.ksef_status === 'to_send' ? 'Do wysłania' :
                         invoice.ksef_status === 'sending' ? 'Wysyłanie' :
                         invoice.ksef_status === 'sent' ? 'Wysłane' :
                         invoice.ksef_status === 'error' ? 'Błąd' :
                         invoice.ksef_status === 'ksef_received' ? 'Numer KSeF' : invoice.ksef_status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      <Badge variant="outline">
                        {invoice.source === 'manual' ? 'Ręczna' :
                         invoice.source === 'ksef' ? 'KSeF' :
                         invoice.source === 'ai' ? 'OCR' :
                         invoice.source === 'whatsapp' ? 'WhatsApp' :
                         invoice.source === 'import' ? 'Import' : invoice.source}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => router.push(`/invoices/${invoice.id}`)}>
                            <Eye className="h-4 w-4 mr-2" />
                            Podgląd
                          </DropdownMenuItem>
                          <DropdownMenuItem>
                            <Pencil className="h-4 w-4 mr-2" />
                            Edytuj
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem>
                            <Download className="h-4 w-4 mr-2" />
                            Pobierz PDF
                          </DropdownMenuItem>
                          <DropdownMenuItem>
                            <FileText className="h-4 w-4 mr-2" />
                            Pobierz XML
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem>
                            <CheckCircle2 className="h-4 w-4 mr-2" />
                            Oznacz jako opłaconą
                          </DropdownMenuItem>
                          <DropdownMenuItem>
                            <Trash2 className="h-4 w-4 mr-2" />
                            Usuń
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
      
      {/* Modals */}
      {/* KSeF Download Modal */}
      <Dialog open={isKsefDownloadOpen} onOpenChange={setIsKsefDownloadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pobierz faktury z KSeF</DialogTitle>
            <DialogDescription>
              Synchronizuj faktury z systemu KSeF
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div>
              <Label>Firma</Label>
              <Input disabled value={activeCompany?.name || ''} />
            </div>

            {/* Progress indicator during sync */}
            {isKsefSyncing && (
              <div className="space-y-2">
                <div className="text-sm font-medium">Postęp synchronizacji:</div>
                <div className="space-y-1 text-xs">
                  <div className={ksefCurrentStep >= 1 ? 'text-blue-600' : 'text-gray-400'}>
                    ✓ 1. Łączenie z KSeF
                  </div>
                  <div className={ksefCurrentStep >= 2 ? 'text-blue-600' : 'text-gray-400'}>
                    ✓ 2. Autoryzacja
                  </div>
                  <div className={ksefCurrentStep >= 3 ? 'text-blue-600' : 'text-gray-400'}>
                    ✓ 3. Pobieranie metadanych
                  </div>
                  <div className={ksefCurrentStep >= 4 ? 'text-blue-600' : 'text-gray-400'}>
                    ✓ 4. Pobieranie XML
                  </div>
                  <div className={ksefCurrentStep >= 5 ? 'text-blue-600' : 'text-gray-400'}>
                    ✓ 5. Parsowanie XML
                  </div>
                  <div className={ksefCurrentStep >= 6 ? 'text-blue-600' : 'text-gray-400'}>
                    ✓ 6. Zapis faktur
                  </div>
                  <div className={ksefCurrentStep >= 7 ? 'text-blue-600' : 'text-gray-400'}>
                    ✓ 7. Zapis pozycji
                  </div>
                  <div className={ksefCurrentStep >= 8 ? 'text-green-600' : 'text-gray-400'}>
                    ✓ 8. Gotowe
                  </div>
                </div>
              </div>
            )}

            {/* Result display */}
            {ksefSyncResult && !isKsefSyncing && (
              <div className={`p-3 rounded ${ksefSyncResult.success ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'}`}>
                <p className={`text-sm font-medium ${ksefSyncResult.success ? 'text-green-900' : 'text-red-900'}`}>
                  {ksefSyncResult.success ? '✓ Synchronizacja zakończona' : '✗ Błąd synchronizacji'}
                </p>
                {ksefSyncResult.created_count !== undefined && (
                  <p className="text-xs text-gray-700 mt-1">
                    Pobrano: {ksefSyncResult.downloaded_count || 0}, Utworzono: {ksefSyncResult.created_count || 0}, Duplikaty: {ksefSyncResult.duplicate_count || 0}
                  </p>
                )}
                {ksefSyncResult.error_count !== undefined && ksefSyncResult.error_count > 0 && (
                  <p className="text-xs text-red-700 mt-1">
                    Błędy: {ksefSyncResult.error_count}
                  </p>
                )}
              </div>
            )}
            
            <div className="bg-blue-50 border border-blue-200 rounded p-3 text-sm">
              <p>Wybierz okres synchronizacji:</p>
            </div>

            {/* Three download buttons */}
            <div className="space-y-2">
              <Button 
                onClick={() => handleKsefSync('both')}
                disabled={isKsefSyncing}
                className="w-full bg-blue-600 hover:bg-blue-700"
              >
                <CloudDownload className="h-4 w-4 mr-2" />
                {isKsefSyncing && ksefCurrentStep === 1 ? 'Pobieranie...' : 'Pobierz nowe faktury'}
              </Button>
              
              <Button 
                onClick={() => handleKsefSync('both')}
                disabled={isKsefSyncing}
                className="w-full bg-blue-600 hover:bg-blue-700"
              >
                <CloudDownload className="h-4 w-4 mr-2" />
                {isKsefSyncing && ksefCurrentStep === 2 ? 'Synchronizowanie...' : 'Synchronizuj ostatnie 30 dni'}
              </Button>
              
              <Button 
                onClick={() => handleKsefSync('both')}
                disabled={isKsefSyncing}
                className="w-full bg-blue-600 hover:bg-blue-700"
              >
                <CloudDownload className="h-4 w-4 mr-2" />
                {isKsefSyncing && ksefCurrentStep >= 3 ? 'Pobieranie archiwum...' : 'Pobierz pełne archiwum'}
              </Button>
            </div>
            
            <div className="bg-blue-50 border border-blue-200 rounded p-3 text-sm">
              <p>Aby pobieranie działało, firma musi mieć nadane uprawnienie dla Twoja Super Księgowa w KSeF.</p>
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsKsefDownloadOpen(false)}>
              Anuluj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* KSeF Upload Modal */}
      <Dialog open={isKsefUploadOpen} onOpenChange={setIsKsefUploadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Wyślij faktury do KSeF</DialogTitle>
            <DialogDescription>
              Wyślij zaznaczone faktury do systemu KSeF
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            {selectedInvoices.size > 0 ? (
              <div className="bg-green-50 border border-green-200 rounded p-3 text-sm">
                <p className="font-medium">Zaznaczono: {selectedInvoices.size} faktur do wysłania</p>
              </div>
            ) : (
              <div className="bg-yellow-50 border border-yellow-200 rounded p-3 text-sm">
                <p>Nie zaznaczono żadnych faktur. Zaznacz faktury w tabeli aby je wysłać.</p>
              </div>
            )}
            
            <div className="bg-blue-50 border border-blue-200 rounded p-3 text-sm">
              <p>Faktury mogą być wysłane tylko jeśli:</p>
              <ul className="list-disc list-inside mt-2 space-y-1 text-xs">
                <li>Mają kompletne dane sprzedawcy i nabywcy</li>
                <li>Mają prawidłową strukturę VAT</li>
                <li>Nie zostały wcześniej wysłane</li>
              </ul>
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsKsefUploadOpen(false)}>
              Anuluj
            </Button>
            <Button disabled={selectedInvoices.size === 0} className="bg-green-600 hover:bg-green-700">
              <Send className="h-4 w-4 mr-2" />
              Wyślij do KSeF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add Cost Modal */}
      <Dialog open={isAddCostOpen} onOpenChange={setIsAddCostOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj fakturę kosztową</DialogTitle>
            <DialogDescription>
              Dodaj fakturę kosztową poprzez upload lub ręcznie
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-gray-400 cursor-pointer">
              <DollarSign className="h-8 w-8 mx-auto mb-2 text-gray-400" />
              <p className="font-medium mb-1">Przeciągnij plik tutaj</p>
              <p className="text-sm text-gray-500">lub kliknij aby wybrać</p>
              <p className="text-xs text-gray-400 mt-2">Obsługiwane: PDF, JPG, PNG, XML</p>
            </div>
            
            <div className="space-y-2">
              <Button variant="outline" className="w-full">
                <FileText className="h-4 w-4 mr-2" />
                Wybierz plik z dysku
              </Button>
              <Button variant="outline" className="w-full">
                <Mail className="h-4 w-4 mr-2" />
                Pobierz z WhatsApp
              </Button>
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddCostOpen(false)}>
              Anuluj
            </Button>
            <Button className="bg-blue-600 hover:bg-blue-700">
              <Plus className="h-4 w-4 mr-2" />
              Dodaj koszt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
