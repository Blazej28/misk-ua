'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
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
  Copy,
  DollarSign,
  Mail,
  FileCode,
  XCircle,
  TrendingUp,
  Banknote,
  Receipt,
  ChevronDown,
  ChevronUp,
  X,
  ArrowUpDown,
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import type { 
  Invoice, 
  InvoiceItem, 
  InvoiceType, 
  InvoiceStatus,
  PaymentStatus,
  AccountingStatus,
  KsefStatus,
  Contractor 
} from '@/lib/types'
import {
  INVOICE_STATUS_LABELS,
  INVOICE_TYPE_LABELS,
  PAYMENT_STATUS_LABELS,
  ACCOUNTING_STATUS_LABELS,
  KSEF_STATUS_LABELS,
} from '@/lib/types'
import { toast } from 'sonner'

// Source labels
const SOURCE_LABELS: Record<string, string> = {
  manual: 'Reczna',
  ai: 'AI',
  whatsapp: 'WhatsApp',
  ksef: 'KSeF',
  import: 'Import',
}

export default function InvoicesPage() {
  const router = useRouter()
  const { activeCompany, currentUser, viewMode, userCompanies } = useApp()
  const { 
    getCompanyInvoices, 
    getCompanyContractors,
    getContractorById,
    addInvoice,
    addContractor,
    updateInvoice,
    deleteInvoice,
    addActivityLog,
    getInvoicePayments,
    addInvoicePayment,
  } = useDataStore()
  
  // Dialog states
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  const [isAddInvoiceOpen, setIsAddInvoiceOpen] = useState(false)
  const [isAddContractorOpen, setIsAddContractorOpen] = useState(false)
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false)
  const [paymentAmount, setPaymentAmount] = useState('')
  
  // Filter states
  const [searchQuery, setSearchQuery] = useState('')
  const [filterType, setFilterType] = useState<string>('all')
  const [filterPaymentStatus, setFilterPaymentStatus] = useState<string>('all')
  const [filterAccountingStatus, setFilterAccountingStatus] = useState<string>('all')
  const [filterKsefStatus, setFilterKsefStatus] = useState<string>('all')
  const [filterMonth, setFilterMonth] = useState<string>('all')
  const [filterSource, setFilterSource] = useState<string>('all')
  const [filterDateFrom, setFilterDateFrom] = useState('')
  const [filterDateTo, setFilterDateTo] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  
  // Handle ?new=1 parameter and ?source=ksef
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search)
    if (searchParams.get('new') === '1') {
      setIsAddInvoiceOpen(true)
      router.replace('/invoices')
    }
    
    // Handle source filter from URL (e.g., from KSeF sync modal)
    const source = searchParams.get('source')
    if (source) {
      setFilterSource(source)
      router.replace('/invoices')
    }
  }, [router])
  
  // Sorting
  const [sortField, setSortField] = useState<string>('issue_date')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc')
  
  // Invoice form state - extended
  const [invoiceForm, setInvoiceForm] = useState({
    company_id: '',
    contractor_id: '',
    invoice_type: 'vat' as InvoiceType,
    issue_date: new Date().toISOString().split('T')[0],
    sale_date: new Date().toISOString().split('T')[0],
    payment_days: '14',
    payment_days_custom: '',
    payment_method: 'transfer' as 'transfer' | 'cash' | 'card' | 'blik' | 'online' | 'other',
    description: '',
    notes: '',
    internal_notes: '',
    paid_amount: '0',
  })
  
  // Invoice items - extended
  const [invoiceItems, setInvoiceItems] = useState<{
    name: string
    description: string
    quantity: string
    unit: string
    net_price: string
    vat_rate: string
  }[]>([{
    name: '',
    description: '',
    quantity: '1',
    unit: 'usl.',
    net_price: '',
    vat_rate: '23',
  }])
  
  // Contractor form - extended
  const [contractorForm, setContractorForm] = useState({
    name: '',
    nip: '',
    regon: '',
    address: '',
    city: '',
    postal_code: '',
    country: 'Polska',
    email: '',
    phone: '',
    contact_person: '',
    default_payment_days: '14',
  })
  const [isFetchingGUS, setIsFetchingGUS] = useState(false)
  const [gusSource, setGusSource] = useState<string | null>(null)
  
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
          message: data.error || 'Blad synchronizacji',
          importedCount: 0,
          type: 'error'
        })
        toast.error(data.error || 'Blad synchronizacji z KSeF')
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
        message: 'Wystapil blad podczas synchronizacji',
        importedCount: 0,
        type: 'error'
      })
      toast.error('Wystapil blad podczas synchronizacji z KSeF')
    } finally {
      setIsSyncing(false)
    }
  }
  
  // Get data - safe version
  const companyId = activeCompany?.id
  const invoices = companyId ? getCompanyInvoices(companyId) : []
  const contractors = companyId ? getCompanyContractors(companyId) : []
  
  // Role-based access control
  const userRole = currentUser?.role || 'viewer'
  const canCreate = ['super_admin', 'accountant_admin', 'accountant', 'invoicer'].includes(userRole)
  const canEdit = ['super_admin', 'accountant_admin', 'accountant', 'invoicer'].includes(userRole)
  const canDelete = ['super_admin', 'accountant_admin', 'accountant'].includes(userRole)
  const canMarkPaid = ['super_admin', 'accountant_admin', 'accountant'].includes(userRole)
  const isViewOnly = userRole === 'viewer' || viewMode === 'client'
  
  // Calculate statistics
  const stats = useMemo(() => {
    const now = new Date()
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    
    const all = invoices.length
    const toPay = invoices.filter(i => 
      ['unpaid', 'partially_paid', 'issued', 'sent'].includes(i.payment_status || i.status)
    ).length
    const overdue = invoices.filter(i => 
      i.status === 'overdue' || 
      (i.payment_status === 'overdue') ||
      (new Date(i.due_date) < now && !['paid', 'cancelled'].includes(i.status))
    ).length
    const paid = invoices.filter(i => i.status === 'paid' || i.payment_status === 'paid').length
    
    const thisMonthInvoices = invoices.filter(i => i.issue_date.startsWith(currentMonth))
    const grossThisMonth = thisMonthInvoices.reduce((sum, i) => sum + i.gross_amount, 0)
    
    const unpaidSum = invoices
      .filter(i => !['paid', 'cancelled', 'draft'].includes(i.status))
      .reduce((sum, i) => sum + (i.remaining_amount ?? i.gross_amount), 0)
    
    return { all, toPay, overdue, paid, grossThisMonth, unpaidSum }
  }, [invoices])
  
  // Filter and sort invoices
  const filteredInvoices = useMemo(() => {
    let result = [...invoices]
    
    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      result = result.filter(inv => {
        const contractor = getContractorById(inv.contractor_id)
        return (
          inv.invoice_number.toLowerCase().includes(query) ||
          contractor?.name.toLowerCase().includes(query) ||
          contractor?.nip?.includes(query)
        )
      })
    }
    
    // Type filter
    if (filterType !== 'all') {
      result = result.filter(inv => inv.invoice_type === filterType)
    }
    
    // Payment status filter
    if (filterPaymentStatus !== 'all') {
      result = result.filter(inv => (inv.payment_status || inv.status) === filterPaymentStatus)
    }
    
    // Accounting status filter
    if (filterAccountingStatus !== 'all') {
      result = result.filter(inv => inv.accounting_status === filterAccountingStatus)
    }
    
    // KSeF status filter
    if (filterKsefStatus !== 'all') {
      result = result.filter(inv => inv.ksef_status === filterKsefStatus)
    }
    
    // Month filter
    if (filterMonth !== 'all') {
      result = result.filter(inv => inv.issue_date.startsWith(filterMonth))
    }
    
    // Date range filter
    if (filterDateFrom) {
      result = result.filter(inv => inv.issue_date >= filterDateFrom)
    }
    if (filterDateTo) {
      result = result.filter(inv => inv.issue_date <= filterDateTo)
    }
    
    // Source filter
    if (filterSource !== 'all') {
      result = result.filter(inv => inv.source === filterSource)
    }
    
    // Sorting
    result.sort((a, b) => {
      let aVal: string | number = ''
      let bVal: string | number = ''
      
      switch (sortField) {
        case 'invoice_number':
          aVal = a.invoice_number
          bVal = b.invoice_number
          break
        case 'issue_date':
          aVal = a.issue_date
          bVal = b.issue_date
          break
        case 'due_date':
          aVal = a.due_date
          bVal = b.due_date
          break
        case 'gross_amount':
          aVal = a.gross_amount
          bVal = b.gross_amount
          break
        default:
          aVal = a.issue_date
          bVal = b.issue_date
      }
      
      if (sortDirection === 'asc') {
        return aVal > bVal ? 1 : -1
      } else {
        return aVal < bVal ? 1 : -1
      }
    })
    
    return result
  }, [invoices, searchQuery, filterType, filterPaymentStatus, filterAccountingStatus, filterKsefStatus, filterMonth, filterDateFrom, filterDateTo, filterSource, sortField, sortDirection, getContractorById])
  
  // Get unique months for filter
  const availableMonths = useMemo(() => {
    const months = new Set<string>()
    invoices.forEach(inv => {
      const month = inv.issue_date.substring(0, 7)
      months.add(month)
    })
    return Array.from(months).sort().reverse()
  }, [invoices])
  
  // Status badges
  const getPaymentStatusBadge = (status: string) => {
    switch (status) {
      case 'unpaid':
        return <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">Nieoplacona</Badge>
      case 'partially_paid':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Czesciowo</Badge>
      case 'paid':
        return <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">Oplacona</Badge>
      case 'overdue':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Po terminie</Badge>
      case 'cancelled':
        return <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">Anulowana</Badge>
      case 'draft':
        return <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200">Robocza</Badge>
      case 'issued':
        return <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200">Wystawiona</Badge>
      case 'sent':
        return <Badge variant="outline" className="bg-violet-50 text-violet-700 border-violet-200">Wyslana</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }
  
  const getAccountingStatusBadge = (status?: AccountingStatus) => {
    if (!status) return <Badge variant="outline" className="bg-gray-50 text-gray-500">-</Badge>
    
    switch (status) {
      case 'not_booked':
        return <Badge variant="outline" className="bg-slate-50 text-slate-600 border-slate-200">Niezaksieg.</Badge>
      case 'needs_review':
        return <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">Do przegladu</Badge>
      case 'approved':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Zatwierdzona</Badge>
      case 'booked':
        return <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">Zaksieg.</Badge>
      case 'rejected':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Odrzucona</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }
  
  const getKsefStatusBadge = (status?: KsefStatus) => {
    if (!status) return <Badge variant="outline" className="bg-gray-50 text-gray-500">-</Badge>
    
    switch (status) {
      case 'not_sent':
        return <Badge variant="outline" className="bg-slate-50 text-slate-600 border-slate-200">Niewys.</Badge>
      case 'ready_to_send':
        return <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">Do wysylki</Badge>
      case 'sent':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Wyslana</Badge>
      case 'accepted':
        return <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">Zaakcept.</Badge>
      case 'rejected':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Odrzucona</Badge>
      case 'imported':
        return <Badge variant="outline" className="bg-violet-50 text-violet-700 border-violet-200">Import</Badge>
      case 'error':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Blad</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }
  
  const getSourceBadge = (source?: string) => {
    if (!source) return null
    
    switch (source) {
      case 'ai':
        return <Badge variant="outline" className="bg-purple-50 text-purple-700 border-purple-200"><Bot className="h-3 w-3 mr-1" />AI</Badge>
      case 'ksef':
        return <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">KSeF</Badge>
      case 'whatsapp':
        return <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">WhatsApp</Badge>
      case 'import':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Import</Badge>
      default:
        return null
    }
  }
  
  const getTypeBadge = (type: InvoiceType) => {
    const label = INVOICE_TYPE_LABELS[type] || type
    switch (type) {
      case 'vat':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">{label}</Badge>
      case 'proforma':
        return <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">{label}</Badge>
      case 'correction':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">{label}</Badge>
      case 'advance':
        return <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200">{label}</Badge>
      default:
        return <Badge variant="outline">{label}</Badge>
    }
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
      description: '',
      quantity: '1',
      unit: 'usl.',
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
  
  // Fetch contractor data from GUS
  const fetchContractorFromGUS = async () => {
    const cleanNip = contractorForm.nip.replace(/[\s-]/g, '')
    if (cleanNip.length !== 10) {
      toast.error('Wprowadz poprawny NIP (10 cyfr)')
      return
    }
    
    setIsFetchingGUS(true)
    setGusSource(null)
    
    try {
      const response = await fetch(`/api/company/lookup-nip?nip=${cleanNip}`)
      const data = await response.json()
      
      if (response.ok && data) {
        setContractorForm(prev => ({
          ...prev,
          name: data.name || prev.name,
          address: data.address || prev.address,
          city: data.city || prev.city,
          postal_code: data.postalCode || prev.postal_code,
          regon: data.regon || prev.regon,
        }))
        
        const sourceLabels: Record<string, string> = {
          'CEIDG': 'CEIDG',
          'GUS': 'GUS REGON',
          'VAT_WHITELIST': 'Biala Lista VAT',
        }
        setGusSource(sourceLabels[data.source] || data.source)
        toast.success('Pobrano dane z rejestru')
      } else {
        toast.error(data.error || 'Nie znaleziono danych dla podanego NIP')
      }
    } catch (error) {
      console.error('Error fetching GUS:', error)
      toast.error('Blad podczas pobierania danych')
    } finally {
      setIsFetchingGUS(false)
    }
  }
  
  // Validate NIP checksum
  const validateNip = (nip: string): boolean => {
    const cleanNip = nip.replace(/[\s-]/g, '')
    if (cleanNip.length !== 10 || !/^\d{10}$/.test(cleanNip)) return false
    
    const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7]
    const checksum = weights.reduce((sum, weight, i) => sum + weight * parseInt(cleanNip[i]), 0) % 11
    return checksum === parseInt(cleanNip[9])
  }
  
  // Calculate due date based on payment days
  const calculateDueDate = (issueDate: string, paymentDays: string, customDays?: string): string => {
    const date = new Date(issueDate)
    const days = paymentDays === 'custom' ? parseInt(customDays || '0') : parseInt(paymentDays)
    date.setDate(date.getDate() + days)
    return date.toISOString().split('T')[0]
  }
  
  const handleCreateInvoice = (saveAsDraft: boolean = true) => {
    // Validation
    if (!invoiceForm.contractor_id) {
      toast.error('Wybierz kontrahenta')
      return
    }
    
    if (invoiceItems.length === 0 || invoiceItems.some(item => !item.name.trim())) {
      toast.error('Dodaj minimum jedna pozycje z nazwa')
      return
    }
    
    if (invoiceItems.some(item => parseFloat(item.quantity) <= 0)) {
      toast.error('Ilosc musi byc wieksza od 0')
      return
    }
    
    if (invoiceItems.some(item => parseFloat(item.net_price) < 0)) {
      toast.error('Cena netto nie moze byc ujemna')
      return
    }
    
    if (!invoiceForm.issue_date) {
      toast.error('Data wystawienia jest wymagana')
      return
    }
    
    const paymentDays = invoiceForm.payment_days === 'custom' 
      ? invoiceForm.payment_days_custom 
      : invoiceForm.payment_days
    const dueDate = calculateDueDate(invoiceForm.issue_date, invoiceForm.payment_days, invoiceForm.payment_days_custom)
    
    if (new Date(dueDate) < new Date(invoiceForm.issue_date)) {
      toast.error('Termin platnosci nie moze byc wczesniejszy niz data wystawienia')
      return
    }
    
    // Validate NIP if provided on selected contractor
    const selectedContractor = contractors.find(c => c.id === invoiceForm.contractor_id)
    if (selectedContractor?.nip && !validateNip(selectedContractor.nip)) {
      toast.warning('Uwaga: NIP kontrahenta moze byc nieprawidlowy')
    }
    
    const totals = calculateTotals()
    const paidAmount = parseFloat(invoiceForm.paid_amount) || 0
    
    const items: InvoiceItem[] = invoiceItems.map((item, i) => {
      const netPrice = parseFloat(item.net_price) || 0
      const quantity = parseFloat(item.quantity) || 0
      const vatRateStr = item.vat_rate
      const vatRate = ['zw', 'np', 'oo'].includes(vatRateStr) ? 0 : parseFloat(vatRateStr)
      const netAmount = netPrice * quantity
      const vatAmount = netAmount * (vatRate / 100)
      
      return {
        id: `item-${Date.now()}-${i}`,
        name: item.name,
        description: item.description || undefined,
        quantity,
        unit: item.unit,
        net_price: netPrice,
        vat_rate: vatRate,
        net_amount: netAmount,
        vat_amount: vatAmount,
        gross_amount: netAmount + vatAmount,
      }
    })
    
    // Generate invoice number only when issuing (not for drafts)
    const invoiceNumber = saveAsDraft 
      ? `SZKIC-${Date.now()}` 
      : generateInvoiceNumber()
    
    const invoice = addInvoice({
      company_id: invoiceForm.company_id || activeCompany.id,
      invoice_number: invoiceNumber,
      invoice_type: invoiceForm.invoice_type,
      status: saveAsDraft ? 'draft' : 'issued',
      payment_status: paidAmount >= totals.grossTotal ? 'paid' : paidAmount > 0 ? 'partially_paid' : 'unpaid',
      accounting_status: 'not_booked',
      ksef_status: 'not_sent',
      contractor_id: invoiceForm.contractor_id,
      issue_date: invoiceForm.issue_date,
      sale_date: invoiceForm.sale_date,
      due_date: dueDate,
      net_amount: totals.netTotal,
      vat_amount: totals.vatTotal,
      gross_amount: totals.grossTotal,
      paid_amount: paidAmount,
      remaining_amount: totals.grossTotal - paidAmount,
      payment_method: invoiceForm.payment_method,
      currency: 'PLN',
      description: invoiceForm.description || undefined,
      notes: invoiceForm.notes || undefined,
      internal_notes: invoiceForm.internal_notes || undefined,
      items,
      source: 'manual',
      created_by: currentUser.id,
      issued_at: saveAsDraft ? undefined : new Date().toISOString(),
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: saveAsDraft ? 'invoice_created' : 'invoice_issued',
      description: saveAsDraft 
        ? `Utworzono szkic faktury ${invoice.invoice_number}`
        : `Wystawiono fakture ${invoice.invoice_number}`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    
    toast.success(saveAsDraft 
      ? `Zapisano szkic faktury` 
      : `Wystawiono fakture ${invoice.invoice_number}`)
    
    // Reset form
    resetInvoiceForm()
    setIsAddInvoiceOpen(false)
  }
  
  const resetInvoiceForm = () => {
    setInvoiceForm({
      company_id: activeCompany?.id || '',
      contractor_id: '',
      invoice_type: 'vat',
      issue_date: new Date().toISOString().split('T')[0],
      sale_date: new Date().toISOString().split('T')[0],
      payment_days: '14',
      payment_days_custom: '',
      payment_method: 'transfer',
      description: '',
      notes: '',
      internal_notes: '',
      paid_amount: '0',
    })
    setInvoiceItems([{
      name: '',
      description: '',
      quantity: '1',
      unit: 'usl.',
      net_price: '',
      vat_rate: '23',
    }])
  }
  
  const handleAddContractor = () => {
    if (!contractorForm.name.trim()) {
      toast.error('Podaj nazwe kontrahenta')
      return
    }
    
    // Validate NIP if provided
    if (contractorForm.nip) {
      const cleanNip = contractorForm.nip.replace(/[\s-]/g, '')
      if (cleanNip.length > 0 && !validateNip(cleanNip)) {
        toast.error('Nieprawidlowy format NIP')
        return
      }
    }
    
    const contractor = addContractor({
      company_id: activeCompany.id,
      name: contractorForm.name,
      nip: contractorForm.nip || undefined,
      regon: contractorForm.regon || undefined,
      address: contractorForm.address || undefined,
      city: contractorForm.city || undefined,
      postal_code: contractorForm.postal_code || undefined,
      country: contractorForm.country || 'Polska',
      email: contractorForm.email || undefined,
      phone: contractorForm.phone || undefined,
      contact_person: contractorForm.contact_person || undefined,
      default_payment_days: parseInt(contractorForm.default_payment_days) || 14,
    })
    
    toast.success(`Dodano kontrahenta ${contractor.name}`)
    resetContractorForm()
    setIsAddContractorOpen(false)
    setInvoiceForm(prev => ({ ...prev, contractor_id: contractor.id }))
  }
  
  const resetContractorForm = () => {
    setContractorForm({
      name: '',
      nip: '',
      regon: '',
      address: '',
      city: '',
      postal_code: '',
      country: 'Polska',
      email: '',
      phone: '',
      contact_person: '',
      default_payment_days: '14',
    })
    setGusSource(null)
  }
  
  const handleIssueInvoice = (invoice: Invoice) => {
    updateInvoice(invoice.id, { 
      status: 'issued',
      issued_at: new Date().toISOString(),
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'invoice_issued',
      description: `Wystawiono fakture ${invoice.invoice_number}`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    
    toast.success(`Wystawiono fakture ${invoice.invoice_number}`)
  }
  
  const handleMarkAsPaid = (invoice: Invoice) => {
    updateInvoice(invoice.id, { 
      status: 'paid',
      payment_status: 'paid',
      paid_amount: invoice.gross_amount,
      remaining_amount: 0,
      paid_at: new Date().toISOString(),
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'invoice_paid',
      description: `Oznaczono fakture ${invoice.invoice_number} jako oplacona`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    
    toast.success(`Faktura ${invoice.invoice_number} oznaczona jako oplacona`)
  }
  
  const handleAddPayment = (invoice: Invoice) => {
    setSelectedInvoice(invoice)
    setPaymentAmount('')
    setIsPaymentDialogOpen(true)
  }
  
  const handleSubmitPayment = () => {
    if (!selectedInvoice || !paymentAmount) return
    
    const amount = parseFloat(paymentAmount)
    if (isNaN(amount) || amount <= 0) {
      toast.error('Podaj prawidlowa kwote')
      return
    }
    
    const currentPaid = selectedInvoice.paid_amount || 0
    const newPaid = currentPaid + amount
    const remaining = selectedInvoice.gross_amount - newPaid
    
    const isPaid = remaining <= 0
    
    updateInvoice(selectedInvoice.id, {
      paid_amount: Math.min(newPaid, selectedInvoice.gross_amount),
      remaining_amount: Math.max(0, remaining),
      payment_status: isPaid ? 'paid' : 'partially_paid',
      status: isPaid ? 'paid' : selectedInvoice.status,
      paid_at: isPaid ? new Date().toISOString() : undefined,
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'payment_added',
      description: `Dodano wplate ${formatCurrency(amount)} do faktury ${selectedInvoice.invoice_number}`,
      related_entity_type: 'invoice',
      related_entity_id: selectedInvoice.id,
    })
    
    toast.success(`Dodano wplate ${formatCurrency(amount)}`)
    setIsPaymentDialogOpen(false)
  }
  
  const handleDuplicate = (invoice: Invoice) => {
    const newInvoice = addInvoice({
      ...invoice,
      id: undefined as unknown as string,
      invoice_number: generateInvoiceNumber(),
      status: 'draft',
      payment_status: 'unpaid',
      paid_amount: 0,
      remaining_amount: invoice.gross_amount,
      issue_date: new Date().toISOString().split('T')[0],
      sale_date: new Date().toISOString().split('T')[0],
      due_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      ksef_status: undefined,
      ksef_reference_number: undefined,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    
    toast.success(`Zduplikowano fakture jako ${newInvoice.invoice_number}`)
  }
  
  const handleCancelInvoice = (invoice: Invoice) => {
    updateInvoice(invoice.id, { 
      status: 'cancelled',
      payment_status: 'cancelled',
      cancelled_at: new Date().toISOString(),
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'invoice_cancelled',
      description: `Anulowano fakture ${invoice.invoice_number}`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    
    toast.success(`Anulowano fakture ${invoice.invoice_number}`)
  }
  
  const handleDeleteInvoice = (invoice: Invoice) => {
    if (invoice.status !== 'draft') {
      toast.error('Mozna usunac tylko faktury robocze')
      return
    }
    
    deleteInvoice(invoice.id)
    toast.success('Usunieto fakture')
  }
  
  const handlePrepareForKsef = (invoice: Invoice) => {
    updateInvoice(invoice.id, { ksef_status: 'ready_to_send' })
    toast.success('Faktura przygotowana do wyslania do KSeF')
  }
  
  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortDirection('desc')
    }
  }
  
  const clearFilters = () => {
    setSearchQuery('')
    setFilterType('all')
    setFilterPaymentStatus('all')
    setFilterAccountingStatus('all')
    setFilterKsefStatus('all')
    setFilterMonth('all')
    setFilterSource('all')
    setFilterDateFrom('')
    setFilterDateTo('')
  }
  
  const hasActiveFilters = filterType !== 'all' || filterPaymentStatus !== 'all' || 
    filterAccountingStatus !== 'all' || filterKsefStatus !== 'all' || 
    filterMonth !== 'all' || filterSource !== 'all' || filterDateFrom || filterDateTo
  
  // Mobile card view for invoices
  const renderInvoiceCard = (invoice: Invoice) => {
    const contractor = getContractorById(invoice.contractor_id)
    
    return (
      <Card key={invoice.id} className="mb-3">
        <CardContent className="p-4">
          <div className="flex items-start justify-between mb-2">
            <div>
              <p className="font-medium">{invoice.invoice_number}</p>
              <p className="text-sm text-muted-foreground">{contractor?.name || '-'}</p>
            </div>
            <div className="text-right">
              <p className="font-bold">{formatCurrency(invoice.gross_amount)}</p>
              {getPaymentStatusBadge(invoice.payment_status || invoice.status)}
            </div>
          </div>
          
          <div className="flex items-center gap-2 text-xs text-muted-foreground mb-3">
            <span>Wystawiono: {new Date(invoice.issue_date).toLocaleDateString('pl-PL')}</span>
            <span>|</span>
            <span>Termin: {new Date(invoice.due_date).toLocaleDateString('pl-PL')}</span>
          </div>
          
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            {getTypeBadge(invoice.invoice_type)}
            {invoice.accounting_status && getAccountingStatusBadge(invoice.accounting_status)}
            {invoice.ksef_status && getKsefStatusBadge(invoice.ksef_status)}
            {getSourceBadge(invoice.source)}
          </div>
          
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => router.push(`/invoices/${invoice.id}`)}>
              <Eye className="h-3 w-3 mr-1" />
              Podglad
            </Button>
            {!isViewOnly && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline">
                    <MoreHorizontal className="h-3 w-3" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {invoice.status === 'draft' && canEdit && (
                    <DropdownMenuItem onClick={() => router.push(`/invoices/${invoice.id}`)}>
                      <Pencil className="h-4 w-4 mr-2" />
                      Edytuj
                    </DropdownMenuItem>
                  )}
                  {invoice.status === 'draft' && canEdit && (
                    <DropdownMenuItem onClick={() => handleIssueInvoice(invoice)}>
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                      Wystaw
                    </DropdownMenuItem>
                  )}
                  {canMarkPaid && !['paid', 'draft', 'cancelled'].includes(invoice.status) && (
                    <>
                      <DropdownMenuItem onClick={() => handleMarkAsPaid(invoice)}>
                        <DollarSign className="h-4 w-4 mr-2" />
                        Oznacz jako oplacona
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleAddPayment(invoice)}>
                        <Banknote className="h-4 w-4 mr-2" />
                        Dodaj wplate
                      </DropdownMenuItem>
                    </>
                  )}
                  {canCreate && (
                    <DropdownMenuItem onClick={() => handleDuplicate(invoice)}>
                      <Copy className="h-4 w-4 mr-2" />
                      Duplikuj
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem>
                    <Download className="h-4 w-4 mr-2" />
                    Pobierz PDF
                  </DropdownMenuItem>
                  {invoice.status !== 'draft' && (
                    <>
                      <DropdownMenuItem>
                        <FileCode className="h-4 w-4 mr-2" />
                        Pobierz XML
                      </DropdownMenuItem>
                      <DropdownMenuItem>
                        <Mail className="h-4 w-4 mr-2" />
                        Wyslij e-mail
                      </DropdownMenuItem>
                      {ksefStatus?.configured && !invoice.ksef_status && (
                        <DropdownMenuItem onClick={() => handlePrepareForKsef(invoice)}>
                          <CloudDownload className="h-4 w-4 mr-2" />
                          Przygotuj do KSeF
                        </DropdownMenuItem>
                      )}
                    </>
                  )}
                  {canEdit && !['paid', 'cancelled'].includes(invoice.status) && invoice.status !== 'draft' && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem 
                        className="text-red-600"
                        onClick={() => handleCancelInvoice(invoice)}
                      >
                        <XCircle className="h-4 w-4 mr-2" />
                        Anuluj
                      </DropdownMenuItem>
                    </>
                  )}
                  {invoice.status === 'draft' && canDelete && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem 
                        className="text-red-600"
                        onClick={() => handleDeleteInvoice(invoice)}
                      >
                        <Trash2 className="h-4 w-4 mr-2" />
                        Usun
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </CardContent>
      </Card>
    )
  }
  
  // Desktop table row
  const renderInvoiceRow = (invoice: Invoice) => {
    const contractor = getContractorById(invoice.contractor_id)
    
    return (
      <TableRow 
        key={invoice.id} 
        className="cursor-pointer hover:bg-muted/50"
        onClick={() => router.push(`/invoices/${invoice.id}`)}
      >
        <TableCell className="font-medium">{invoice.invoice_number}</TableCell>
        <TableCell>{getTypeBadge(invoice.invoice_type)}</TableCell>
        <TableCell>
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground flex-shrink-0" />
            <span className="truncate max-w-[150px]">{contractor?.name || '-'}</span>
          </div>
        </TableCell>
        <TableCell>{new Date(invoice.issue_date).toLocaleDateString('pl-PL')}</TableCell>
        <TableCell>{new Date(invoice.due_date).toLocaleDateString('pl-PL')}</TableCell>
        <TableCell className="text-right">{formatCurrency(invoice.net_amount)}</TableCell>
        <TableCell className="text-right text-muted-foreground">{formatCurrency(invoice.vat_amount)}</TableCell>
        <TableCell className="text-right font-medium">{formatCurrency(invoice.gross_amount)}</TableCell>
        <TableCell>{getPaymentStatusBadge(invoice.payment_status || invoice.status)}</TableCell>
        <TableCell>{getAccountingStatusBadge(invoice.accounting_status)}</TableCell>
        <TableCell>{getKsefStatusBadge(invoice.ksef_status)}</TableCell>
        <TableCell>{getSourceBadge(invoice.source)}</TableCell>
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
                Podglad
              </DropdownMenuItem>
              {invoice.status === 'draft' && canEdit && (
                <>
                  <DropdownMenuItem onClick={() => router.push(`/invoices/${invoice.id}`)}>
                    <Pencil className="h-4 w-4 mr-2" />
                    Edytuj
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleIssueInvoice(invoice)}>
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                    Wystaw fakture
                  </DropdownMenuItem>
                </>
              )}
              {canMarkPaid && !['paid', 'draft', 'cancelled'].includes(invoice.status) && (
                <>
                  <DropdownMenuItem onClick={() => handleMarkAsPaid(invoice)}>
                    <DollarSign className="h-4 w-4 mr-2" />
                    Oznacz jako oplacona
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleAddPayment(invoice)}>
                    <Banknote className="h-4 w-4 mr-2" />
                    Dodaj wplate
                  </DropdownMenuItem>
                </>
              )}
              {canCreate && (
                <DropdownMenuItem onClick={() => handleDuplicate(invoice)}>
                  <Copy className="h-4 w-4 mr-2" />
                  Duplikuj
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem>
                <Download className="h-4 w-4 mr-2" />
                Pobierz PDF
              </DropdownMenuItem>
              {invoice.status !== 'draft' && (
                <>
                  <DropdownMenuItem>
                    <FileCode className="h-4 w-4 mr-2" />
                    Pobierz XML
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <Mail className="h-4 w-4 mr-2" />
                    Wyslij e-mail
                  </DropdownMenuItem>
                  {ksefStatus?.configured && !invoice.ksef_status && (
                    <DropdownMenuItem onClick={() => handlePrepareForKsef(invoice)}>
                      <CloudDownload className="h-4 w-4 mr-2" />
                      Przygotuj do KSeF
                    </DropdownMenuItem>
                  )}
                </>
              )}
              {canEdit && !['paid', 'cancelled'].includes(invoice.status) && invoice.status !== 'draft' && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem 
                    className="text-red-600"
                    onClick={() => handleCancelInvoice(invoice)}
                  >
                    <XCircle className="h-4 w-4 mr-2" />
                    Anuluj
                  </DropdownMenuItem>
                </>
              )}
              {invoice.status === 'draft' && canDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem 
                    className="text-red-600"
                    onClick={() => handleDeleteInvoice(invoice)}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Usun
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
  
  // Check if company is selected - render error UI if not
  if (!activeCompany) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <h1 className="text-2xl font-semibold">Brak aktywnej firmy</h1>
        <p className="text-muted-foreground">Wybierz firme z gornego paska</p>
      </div>
    )
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Faktury
          </h1>
          <p className="text-muted-foreground">
            Wystawianie, platnosci, KSeF i historia faktur
          </p>
        </div>
        
        <div className="flex items-center gap-2 flex-wrap">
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
              <span className="hidden sm:inline">Importuj z KSeF</span>
              <span className="sm:hidden">KSeF</span>
            </Button>
          )}
          
          {canCreate && (
            <Button onClick={() => setIsAddInvoiceOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />
              <span className="hidden sm:inline">Wystaw fakture</span>
              <span className="sm:hidden">Nowa</span>
            </Button>
          )}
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
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
      
      {/* Statistics Cards */}
      <div className="grid gap-4 grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50">
                <FileText className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Wszystkie</p>
                <p className="text-xl font-bold">{stats.all}</p>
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
                <p className="text-xs text-muted-foreground">Do zaplaty</p>
                <p className="text-xl font-bold">{stats.toPay}</p>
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
                <p className="text-xs text-muted-foreground">Po terminie</p>
                <p className="text-xl font-bold">{stats.overdue}</p>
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
                <p className="text-xs text-muted-foreground">Oplacone</p>
                <p className="text-xl font-bold">{stats.paid}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-indigo-50">
                <TrendingUp className="h-5 w-5 text-indigo-600" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Brutto (mies.)</p>
                <p className="text-lg font-bold">{formatCurrency(stats.grossThisMonth)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-orange-50">
                <Banknote className="h-5 w-5 text-orange-600" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Niezaplacone</p>
                <p className="text-lg font-bold">{formatCurrency(stats.unpaidSum)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Search and Filters */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Szukaj po numerze, kontrahencie, NIP..."
              className="pl-9"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <Button 
            variant="outline" 
            onClick={() => setShowFilters(!showFilters)}
            className={hasActiveFilters ? 'border-primary text-primary' : ''}
          >
            <Filter className="h-4 w-4 mr-2" />
            Filtry
            {hasActiveFilters && (
              <Badge variant="secondary" className="ml-2 bg-primary text-primary-foreground">
                {[filterType, filterPaymentStatus, filterAccountingStatus, filterKsefStatus, filterMonth, filterSource, filterDateFrom, filterDateTo].filter(f => f && f !== 'all').length}
              </Badge>
            )}
            {showFilters ? <ChevronUp className="h-4 w-4 ml-2" /> : <ChevronDown className="h-4 w-4 ml-2" />}
          </Button>
        </div>
        
        <Collapsible open={showFilters}>
          <CollapsibleContent>
            <Card>
              <CardContent className="p-4">
                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-4">
                  <div className="space-y-1">
                    <Label className="text-xs">Typ dokumentu</Label>
                    <Select value={filterType} onValueChange={setFilterType}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="Wszystkie" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Wszystkie</SelectItem>
                        <SelectItem value="vat">Faktura VAT</SelectItem>
                        <SelectItem value="non_vat">Bez VAT</SelectItem>
                        <SelectItem value="proforma">Pro forma</SelectItem>
                        <SelectItem value="correction">Korekta</SelectItem>
                        <SelectItem value="advance">Zaliczkowa</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs">Status platnosci</Label>
                    <Select value={filterPaymentStatus} onValueChange={setFilterPaymentStatus}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="Wszystkie" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Wszystkie</SelectItem>
                        <SelectItem value="unpaid">Nieoplacone</SelectItem>
                        <SelectItem value="partially_paid">Czesciowo</SelectItem>
                        <SelectItem value="paid">Oplacone</SelectItem>
                        <SelectItem value="overdue">Po terminie</SelectItem>
                        <SelectItem value="draft">Robocze</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs">Status ksiegowy</Label>
                    <Select value={filterAccountingStatus} onValueChange={setFilterAccountingStatus}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="Wszystkie" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Wszystkie</SelectItem>
                        <SelectItem value="not_booked">Niezaksieg.</SelectItem>
                        <SelectItem value="needs_review">Do przegladu</SelectItem>
                        <SelectItem value="approved">Zatwierdzone</SelectItem>
                        <SelectItem value="booked">Zaksiegowane</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs">Status KSeF</Label>
                    <Select value={filterKsefStatus} onValueChange={setFilterKsefStatus}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="Wszystkie" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Wszystkie</SelectItem>
                        <SelectItem value="not_sent">Niewys.</SelectItem>
                        <SelectItem value="ready_to_send">Do wysylki</SelectItem>
                        <SelectItem value="sent">Wyslane</SelectItem>
                        <SelectItem value="accepted">Zaakcept.</SelectItem>
                        <SelectItem value="imported">Import</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs">Miesiac</Label>
                    <Select value={filterMonth} onValueChange={setFilterMonth}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="Wszystkie" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Wszystkie</SelectItem>
                        {availableMonths.map(month => (
                          <SelectItem key={month} value={month}>{month}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs">Zrodlo</Label>
                    <Select value={filterSource} onValueChange={setFilterSource}>
                      <SelectTrigger className="h-9">
                        <SelectValue placeholder="Wszystkie" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Wszystkie</SelectItem>
                        <SelectItem value="manual">Reczna</SelectItem>
                        <SelectItem value="ai">AI</SelectItem>
                        <SelectItem value="whatsapp">WhatsApp</SelectItem>
                        <SelectItem value="ksef">KSeF</SelectItem>
                        <SelectItem value="import">Import</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs">Data od</Label>
                    <Input 
                      type="date" 
                      className="h-9"
                      value={filterDateFrom}
                      onChange={(e) => setFilterDateFrom(e.target.value)}
                    />
                  </div>
                  
                  <div className="space-y-1">
                    <Label className="text-xs">Data do</Label>
                    <Input 
                      type="date" 
                      className="h-9"
                      value={filterDateTo}
                      onChange={(e) => setFilterDateTo(e.target.value)}
                    />
                  </div>
                </div>
                
                {hasActiveFilters && (
                  <div className="mt-4 flex justify-end">
                    <Button variant="ghost" size="sm" onClick={clearFilters}>
                      <X className="h-4 w-4 mr-1" />
                      Wyczysc filtry
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </CollapsibleContent>
        </Collapsible>
      </div>
      
      {/* Results count */}
      <div className="text-sm text-muted-foreground">
        Znaleziono {filteredInvoices.length} faktur
        {hasActiveFilters && ` (z ${invoices.length} wszystkich)`}
      </div>
      
      {/* Desktop Table */}
      <div className="hidden lg:block">
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead 
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => handleSort('invoice_number')}
                  >
                    <div className="flex items-center gap-1">
                      Numer
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </TableHead>
                  <TableHead>Typ</TableHead>
                  <TableHead>Kontrahent</TableHead>
                  <TableHead 
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => handleSort('issue_date')}
                  >
                    <div className="flex items-center gap-1">
                      Data wyst.
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </TableHead>
                  <TableHead 
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => handleSort('due_date')}
                  >
                    <div className="flex items-center gap-1">
                      Termin
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </TableHead>
                  <TableHead className="text-right">Netto</TableHead>
                  <TableHead className="text-right">VAT</TableHead>
                  <TableHead 
                    className="text-right cursor-pointer hover:bg-muted/50"
                    onClick={() => handleSort('gross_amount')}
                  >
                    <div className="flex items-center justify-end gap-1">
                      Brutto
                      <ArrowUpDown className="h-3 w-3" />
                    </div>
                  </TableHead>
                  <TableHead>Platnosc</TableHead>
                  <TableHead>Ksiegowosc</TableHead>
                  <TableHead>KSeF</TableHead>
                  <TableHead>Zrodlo</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredInvoices.length > 0 ? (
                  filteredInvoices.map(renderInvoiceRow)
                ) : (
                  <TableRow>
                    <TableCell colSpan={13} className="text-center py-8 text-muted-foreground">
                      Brak faktur
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
      
      {/* Mobile Cards */}
      <div className="lg:hidden">
        {filteredInvoices.length > 0 ? (
          filteredInvoices.map(renderInvoiceCard)
        ) : (
          <Card>
            <CardContent className="py-8 text-center text-muted-foreground">
              Brak faktur
            </CardContent>
          </Card>
        )}
      </div>
      
      {/* Add Invoice Dialog - Extended */}
      <Dialog open={isAddInvoiceOpen} onOpenChange={(open) => {
        if (!open) resetInvoiceForm()
        setIsAddInvoiceOpen(open)
      }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Wystaw nowa fakture</DialogTitle>
            <DialogDescription>
              Utworz nowa fakture sprzedazy
            </DialogDescription>
          </DialogHeader>
          
          <Tabs defaultValue="basic" className="w-full">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="basic">Dane podstawowe</TabsTrigger>
              <TabsTrigger value="items">Pozycje faktury</TabsTrigger>
              <TabsTrigger value="notes">Uwagi i notatki</TabsTrigger>
            </TabsList>
            
            {/* Tab 1: Dane podstawowe */}
            <TabsContent value="basic" className="space-y-6 mt-4">
              {/* Company Selection - if user has multiple companies */}
              {userCompanies && userCompanies.length > 1 && (
                <div className="space-y-2">
                  <Label>Firma wystawiajaca *</Label>
                  <Select 
                    value={invoiceForm.company_id || activeCompany.id}
                    onValueChange={(value) => setInvoiceForm(prev => ({ ...prev, company_id: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Wybierz firme" />
                    </SelectTrigger>
                    <SelectContent>
                      {userCompanies.map(company => (
                        <SelectItem key={company.id} value={company.id}>
                          {company.name} (NIP: {company.nip})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              
              {/* Invoice Type */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Typ dokumentu *</Label>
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
                      <SelectItem value="advance">Faktura zaliczkowa</SelectItem>
                      <SelectItem value="final">Faktura koncowa</SelectItem>
                      <SelectItem value="correction">Faktura korekta</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Metoda platnosci</Label>
                  <Select 
                    value={invoiceForm.payment_method} 
                    onValueChange={(value) => setInvoiceForm(prev => ({ ...prev, payment_method: value as typeof invoiceForm.payment_method }))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="transfer">Przelew</SelectItem>
                      <SelectItem value="cash">Gotowka</SelectItem>
                      <SelectItem value="card">Karta</SelectItem>
                      <SelectItem value="blik">BLIK</SelectItem>
                      <SelectItem value="online">Platnosc online</SelectItem>
                      <SelectItem value="other">Inna</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              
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
                          {c.name} {c.nip && `(NIP: ${c.nip})`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="outline" onClick={() => setIsAddContractorOpen(true)}>
                    <UserPlus className="h-4 w-4 mr-2" />
                    Nowy
                  </Button>
                </div>
              </div>
              
              {/* Dates */}
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label>Data wystawienia *</Label>
                  <Input 
                    type="date" 
                    value={invoiceForm.issue_date}
                    onChange={(e) => setInvoiceForm(prev => ({ ...prev, issue_date: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Data sprzedazy</Label>
                  <Input 
                    type="date" 
                    value={invoiceForm.sale_date}
                    onChange={(e) => setInvoiceForm(prev => ({ ...prev, sale_date: e.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Termin platnosci</Label>
                  <Input 
                    type="date" 
                    value={calculateDueDate(invoiceForm.issue_date, invoiceForm.payment_days, invoiceForm.payment_days_custom)}
                    disabled
                    className="bg-muted"
                  />
                </div>
              </div>
              
              {/* Payment Days */}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Dni platnosci</Label>
                  <Select 
                    value={invoiceForm.payment_days} 
                    onValueChange={(value) => setInvoiceForm(prev => ({ ...prev, payment_days: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">Platne natychmiast</SelectItem>
                      <SelectItem value="7">7 dni</SelectItem>
                      <SelectItem value="14">14 dni</SelectItem>
                      <SelectItem value="21">21 dni</SelectItem>
                      <SelectItem value="30">30 dni</SelectItem>
                      <SelectItem value="45">45 dni</SelectItem>
                      <SelectItem value="60">60 dni</SelectItem>
                      <SelectItem value="custom">Wlasna wartosc</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {invoiceForm.payment_days === 'custom' && (
                  <div className="space-y-2">
                    <Label>Liczba dni</Label>
                    <Input 
                      type="number" 
                      min="0"
                      placeholder="Wpisz liczbe dni"
                      value={invoiceForm.payment_days_custom}
                      onChange={(e) => setInvoiceForm(prev => ({ ...prev, payment_days_custom: e.target.value }))}
                    />
                  </div>
                )}
              </div>
            </TabsContent>
            
            {/* Tab 2: Pozycje faktury */}
            <TabsContent value="items" className="space-y-6 mt-4">
              <div className="flex items-center justify-between">
                <Label className="text-base font-semibold">Pozycje faktury</Label>
                <Button variant="outline" size="sm" onClick={handleAddItem}>
                  <Plus className="h-4 w-4 mr-1" />
                  Dodaj pozycje
                </Button>
              </div>
              
              {/* Items Table Header */}
              <div className="grid grid-cols-12 gap-2 text-xs font-medium text-muted-foreground border-b pb-2">
                <div className="col-span-3">Nazwa / Opis</div>
                <div className="col-span-1 text-center">Ilosc</div>
                <div className="col-span-1 text-center">J.m.</div>
                <div className="col-span-2 text-right">Cena netto</div>
                <div className="col-span-1 text-center">VAT</div>
                <div className="col-span-1 text-right">Netto</div>
                <div className="col-span-1 text-right">VAT</div>
                <div className="col-span-1 text-right">Brutto</div>
                <div className="col-span-1"></div>
              </div>
              
              {invoiceItems.map((item, index) => {
                const netPrice = parseFloat(item.net_price) || 0
                const quantity = parseFloat(item.quantity) || 0
                const vatRateStr = item.vat_rate
                const vatRate = ['zw', 'np', 'oo'].includes(vatRateStr) ? 0 : parseFloat(vatRateStr)
                const netAmount = netPrice * quantity
                const vatAmount = netAmount * (vatRate / 100)
                const grossAmount = netAmount + vatAmount
                
                return (
                  <div key={index} className="space-y-2 border-b pb-4">
                    <div className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-3">
                        <Input 
                          placeholder="Nazwa uslugi/produktu"
                          value={item.name}
                          onChange={(e) => handleItemChange(index, 'name', e.target.value)}
                        />
                      </div>
                      <div className="col-span-1">
                        <Input 
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="1"
                          className="text-center"
                          value={item.quantity}
                          onChange={(e) => handleItemChange(index, 'quantity', e.target.value)}
                        />
                      </div>
                      <div className="col-span-1">
                        <Input 
                          placeholder="szt."
                          className="text-center"
                          value={item.unit}
                          onChange={(e) => handleItemChange(index, 'unit', e.target.value)}
                        />
                      </div>
                      <div className="col-span-2">
                        <Input 
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          className="text-right"
                          value={item.net_price}
                          onChange={(e) => handleItemChange(index, 'net_price', e.target.value)}
                        />
                      </div>
                      <div className="col-span-1">
                        <Select 
                          value={item.vat_rate}
                          onValueChange={(value) => handleItemChange(index, 'vat_rate', value)}
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="23">23%</SelectItem>
                            <SelectItem value="8">8%</SelectItem>
                            <SelectItem value="5">5%</SelectItem>
                            <SelectItem value="0">0%</SelectItem>
                            <SelectItem value="zw">zw.</SelectItem>
                            <SelectItem value="np">np.</SelectItem>
                            <SelectItem value="oo">o.o.</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="col-span-1 text-right text-sm">
                        {formatCurrency(netAmount)}
                      </div>
                      <div className="col-span-1 text-right text-sm text-muted-foreground">
                        {formatCurrency(vatAmount)}
                      </div>
                      <div className="col-span-1 text-right text-sm font-medium">
                        {formatCurrency(grossAmount)}
                      </div>
                      <div className="col-span-1 text-right">
                        {invoiceItems.length > 1 && (
                          <Button 
                            variant="ghost" 
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => handleRemoveItem(index)}
                          >
                            <Trash2 className="h-4 w-4 text-red-500" />
                          </Button>
                        )}
                      </div>
                    </div>
                    {/* Item Description */}
                    <div className="col-span-12 pl-0">
                      <Input 
                        placeholder="Opis dodatkowy (opcjonalnie)"
                        className="text-sm"
                        value={item.description}
                        onChange={(e) => handleItemChange(index, 'description', e.target.value)}
                      />
                    </div>
                  </div>
                )
              })}
              
              <Separator />
              
              {/* Totals */}
              <div className="flex justify-end">
                <div className="w-80 space-y-2">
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
                  <Separator />
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Zaplacono:</span>
                    <Input 
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      className="w-32 text-right"
                      value={invoiceForm.paid_amount}
                      onChange={(e) => setInvoiceForm(prev => ({ ...prev, paid_amount: e.target.value }))}
                    />
                  </div>
                  <div className="flex justify-between font-semibold">
                    <span>Pozostalo do zaplaty:</span>
                    <span className={totals.grossTotal - (parseFloat(invoiceForm.paid_amount) || 0) > 0 ? 'text-amber-600' : 'text-green-600'}>
                      {formatCurrency(totals.grossTotal - (parseFloat(invoiceForm.paid_amount) || 0))}
                    </span>
                  </div>
                </div>
              </div>
            </TabsContent>
            
            {/* Tab 3: Uwagi i notatki */}
            <TabsContent value="notes" className="space-y-6 mt-4">
              <div className="space-y-2">
                <Label>Uwagi widoczne na fakturze</Label>
                <Textarea 
                  placeholder="Dodatkowe informacje widoczne na wydruku faktury..."
                  rows={3}
                  value={invoiceForm.description}
                  onChange={(e) => setInvoiceForm(prev => ({ ...prev, description: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">Te uwagi beda widoczne na wydruku faktury dla klienta.</p>
              </div>
              
              <div className="space-y-2">
                <Label>Notatki wewnetrzne</Label>
                <Textarea 
                  placeholder="Notatki wewnetrzne (niewidoczne dla klienta)..."
                  rows={3}
                  value={invoiceForm.internal_notes}
                  onChange={(e) => setInvoiceForm(prev => ({ ...prev, internal_notes: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">Te notatki sa tylko dla Ciebie i nie beda widoczne na fakturze.</p>
              </div>
            </TabsContent>
          </Tabs>
          
          <DialogFooter className="flex-col sm:flex-row gap-2 mt-6">
            <Button variant="outline" onClick={() => setIsAddInvoiceOpen(false)}>
              Anuluj
            </Button>
            <Button variant="secondary" onClick={() => handleCreateInvoice(true)}>
              <FileText className="h-4 w-4 mr-2" />
              Zapisz jako szkic
            </Button>
            <Button onClick={() => handleCreateInvoice(false)}>
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Wystaw fakture
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add Contractor Dialog */}
      <Dialog open={isAddContractorOpen} onOpenChange={(open) => {
        if (!open) resetContractorForm()
        setIsAddContractorOpen(open)
      }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Dodaj kontrahenta</DialogTitle>
            <DialogDescription>
              Dodaj nowego kontrahenta do bazy firmy {activeCompany.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* NIP with GUS lookup */}
            <div className="space-y-2">
              <Label>NIP</Label>
              <div className="flex gap-2">
                <Input 
                  placeholder="1234567890"
                  value={contractorForm.nip}
                  onChange={(e) => {
                    setContractorForm(prev => ({ ...prev, nip: e.target.value }))
                    setGusSource(null)
                  }}
                />
                <Button 
                  variant="outline" 
                  onClick={fetchContractorFromGUS}
                  disabled={isFetchingGUS || !contractorForm.nip}
                >
                  {isFetchingGUS ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Wpisz NIP i kliknij przycisk, aby pobrac dane z rejestru
              </p>
              {gusSource && (
                <div className="flex items-center gap-2 text-xs text-green-600">
                  <CheckCircle2 className="h-3 w-3" />
                  Dane pobrane z rejestru: <Badge variant="secondary" className="text-xs">{gusSource}</Badge>
                </div>
              )}
            </div>
            
            <div className="space-y-2">
              <Label>Nazwa firmy *</Label>
              <Input 
                placeholder="Nazwa kontrahenta"
                value={contractorForm.name}
                onChange={(e) => setContractorForm(prev => ({ ...prev, name: e.target.value }))}
              />
            </div>
            
            <div className="space-y-2">
              <Label>REGON</Label>
              <Input 
                placeholder="123456789"
                value={contractorForm.regon}
                onChange={(e) => setContractorForm(prev => ({ ...prev, regon: e.target.value }))}
              />
            </div>
            
            <Separator />
            
            <div className="space-y-2">
              <Label>Adres</Label>
              <Input 
                placeholder="ul. Przykladowa 1"
                value={contractorForm.address}
                onChange={(e) => setContractorForm(prev => ({ ...prev, address: e.target.value }))}
              />
            </div>
            
            <div className="grid grid-cols-3 gap-4">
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
              <div className="space-y-2">
                <Label>Kraj</Label>
                <Input 
                  placeholder="Polska"
                  value={contractorForm.country}
                  onChange={(e) => setContractorForm(prev => ({ ...prev, country: e.target.value }))}
                />
              </div>
            </div>
            
            <Separator />
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>E-mail</Label>
                <Input 
                  type="email"
                  placeholder="kontakt@firma.pl"
                  value={contractorForm.email}
                  onChange={(e) => setContractorForm(prev => ({ ...prev, email: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Telefon</Label>
                <Input 
                  type="tel"
                  placeholder="+48 123 456 789"
                  value={contractorForm.phone}
                  onChange={(e) => setContractorForm(prev => ({ ...prev, phone: e.target.value }))}
                />
              </div>
            </div>
            
            <div className="space-y-2">
              <Label>Osoba kontaktowa</Label>
              <Input 
                placeholder="Jan Kowalski"
                value={contractorForm.contact_person}
                onChange={(e) => setContractorForm(prev => ({ ...prev, contact_person: e.target.value }))}
              />
            </div>
            
            <div className="space-y-2">
              <Label>Domyslny termin platnosci (dni)</Label>
              <Select 
                value={contractorForm.default_payment_days}
                onValueChange={(value) => setContractorForm(prev => ({ ...prev, default_payment_days: value }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Platne natychmiast</SelectItem>
                  <SelectItem value="7">7 dni</SelectItem>
                  <SelectItem value="14">14 dni</SelectItem>
                  <SelectItem value="21">21 dni</SelectItem>
                  <SelectItem value="30">30 dni</SelectItem>
                  <SelectItem value="45">45 dni</SelectItem>
                  <SelectItem value="60">60 dni</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddContractorOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddContractor}>
              <UserPlus className="h-4 w-4 mr-2" />
              Dodaj kontrahenta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add Payment Dialog */}
      <Dialog open={isPaymentDialogOpen} onOpenChange={setIsPaymentDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj wplate</DialogTitle>
            <DialogDescription>
              Faktura {selectedInvoice?.invoice_number} - pozostalo do zaplaty: {formatCurrency(selectedInvoice?.remaining_amount ?? selectedInvoice?.gross_amount ?? 0)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Kwota wplaty</Label>
              <Input 
                type="number"
                step="0.01"
                placeholder="0.00"
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsPaymentDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleSubmitPayment}>
              Dodaj wplate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
