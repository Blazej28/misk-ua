'use client'

import { use, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { 
  ArrowLeft,
  Bot,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit,
  FileText,
  MessageSquare,
  Mic,
  Send,
  Sparkles,
  User,
  XCircle,
  AlertTriangle,
  Trash2,
  Copy,
  Mail,
  DollarSign,
  FileJson,
  MoreVertical,
  AlertCircle,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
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
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { InvoicePaymentsSection } from '@/components/invoice-payments-section'
import { 
  INVOICE_STATUS_LABELS, 
  INVOICE_TYPE_LABELS, 
  PAYMENT_STATUS_LABELS,
  ACCOUNTING_STATUS_LABELS,
  KSEF_STATUS_LABELS 
} from '@/lib/types'
import { 
  canGeneratePDF,
  canGenerateXML,
  canDownloadPDF,
  canDownloadXML,
  canPrepareForKsef,
  canSendToKsef,
  isLockedForEditing,
  generateInvoiceXML,
  generateInvoicePDFContent,
} from '@/lib/invoice-export-utils'
import { toast } from 'sonner'

export default function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params)
  const router = useRouter()
  const { currentUser } = useApp()
  const {
    getInvoiceById,
    getContractorById,
    getCompanyById,
    getUserById,
    updateInvoice,
    deleteInvoice,
    addActivityLog,
    getInvoicePayments,
    addInvoicePayment,
    setInvoicePdfUrl,
    setInvoiceXmlUrl,
    prepareInvoiceForKsef,
    createSalesInvoiceDocument,
    getInvoiceDocument,
    whatsappMessages,
  } = useDataStore()
  
  const [showApproveDialog, setShowApproveDialog] = useState(false)
  const [showRejectDialog, setShowRejectDialog] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false)
  const [paymentAmount, setPaymentAmount] = useState('')
  
  const invoice = getInvoiceById(resolvedParams.id)
  
  if (!invoice) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <FileText className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Faktura nie znaleziona</h1>
        <p className="text-muted-foreground">Nie znaleziono faktury o podanym identyfikatorze</p>
        <Button asChild>
          <Link href="/invoices">Wróć do listy faktur</Link>
        </Button>
      </div>
    )
  }
  
  const contractor = getContractorById(invoice.contractor_id)
  const company = getCompanyById(invoice.company_id)
  const createdByUser = getUserById(invoice.created_by)
  
  // Find related WhatsApp message (for AI-created invoices)
  const relatedMessage = whatsappMessages.find(
    m => m.ai_intent === 'invoice_creation' && m.company_id === invoice.company_id
  )
  const messageUser = relatedMessage?.user_id ? getUserById(relatedMessage.user_id) : null
  
  const isDraft = invoice.status === 'draft'
  const isAICreated = isDraft && relatedMessage
  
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
      case 'cancelled':
        return <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">Anulowana</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const getPaymentStatusBadge = (status: string) => {
    switch (status) {
      case 'paid':
        return <Badge className="bg-emerald-100 text-emerald-800">Opłacona</Badge>
      case 'partially_paid':
        return <Badge className="bg-blue-100 text-blue-800">Częściowo opłacona</Badge>
      case 'overdue':
        return <Badge className="bg-red-100 text-red-800">Po terminie</Badge>
      case 'unpaid':
        return <Badge className="bg-amber-100 text-amber-800">Nieopłacona</Badge>
      default:
        return <Badge>{status}</Badge>
    }
  }

  const getAccountingStatusBadge = (status?: string) => {
    if (!status) return null
    switch (status) {
      case 'booked':
        return <Badge className="bg-green-100 text-green-800">Zaksięgowana</Badge>
      case 'approved_by_accountant':
        return <Badge className="bg-blue-100 text-blue-800">Zatwierdzona</Badge>
      case 'needs_review':
        return <Badge className="bg-yellow-100 text-yellow-800">Do przeglądu</Badge>
      case 'not_booked':
        return <Badge className="bg-gray-100 text-gray-800">Niezaksięgowana</Badge>
      case 'rejected':
        return <Badge className="bg-red-100 text-red-800">Odrzucona</Badge>
      default:
        return <Badge>{status}</Badge>
    }
  }

  const getKsefStatusBadge = (status?: string) => {
    if (!status) return null
    switch (status) {
      case 'accepted':
        return <Badge className="bg-green-100 text-green-800">Zaakceptowana</Badge>
      case 'sent':
        return <Badge className="bg-blue-100 text-blue-800">Wysłana</Badge>
      case 'ready_to_send':
        return <Badge className="bg-amber-100 text-amber-800">Do wysłania</Badge>
      case 'not_sent':
        return <Badge className="bg-gray-100 text-gray-800">Niewysłana</Badge>
      case 'rejected':
        return <Badge className="bg-red-100 text-red-800">Odrzucona</Badge>
      case 'error':
        return <Badge className="bg-red-100 text-red-800">Błąd</Badge>
      default:
        return <Badge>{status}</Badge>
    }
  }
  
  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  const handleApprove = () => {
    updateInvoice(invoice.id, { status: 'issued' })
    
    addActivityLog({
      company_id: invoice.company_id,
      user_id: currentUser.id,
      action: 'invoice_issued',
      description: `Wystawiono fakturę ${invoice.invoice_number}`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    
    toast.success(`Wystawiono fakturę ${invoice.invoice_number}`)
    setShowApproveDialog(false)
    router.push('/invoices')
  }
  
  const handleReject = () => {
    deleteInvoice(invoice.id)
    
    addActivityLog({
      company_id: invoice.company_id,
      user_id: currentUser.id,
      action: 'invoice_updated',
      description: `Odrzucono fakturę ${invoice.invoice_number}. Powód: ${rejectReason || 'Nie podano'}`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    
    toast.success('Odrzucono fakturę')
    setShowRejectDialog(false)
    setRejectReason('')
    router.push('/invoices')
  }
  
  const handleDownloadPdf = () => {
    if (invoice.pdf_url) {
      window.open(invoice.pdf_url, '_blank')
    } else {
      toast.info('PDF nie jest jeszcze wygenerowany dla tej faktury')
    }
  }

  const handleDownloadXml = () => {
    if (invoice.xml_url) {
      window.open(invoice.xml_url, '_blank')
    } else {
      toast.info('XML nie jest jeszcze dostępny dla tej faktury')
    }
  }

  const handleSendEmail = () => {
    toast.info('Wysyłka e-mail będzie dostępna wkrótce')
  }

  const handleAddPayment = () => {
    setPaymentAmount('')
    setIsPaymentDialogOpen(true)
  }

  const handleSubmitPayment = () => {
    const amount = parseFloat(paymentAmount)
    if (isNaN(amount) || amount <= 0) {
      toast.error('Podaj prawidłową kwotę')
      return
    }
    const currentPaid = invoice.paid_amount || 0
    const newPaid = currentPaid + amount
    const remaining = invoice.gross_amount - newPaid
    const isPaid = remaining <= 0
    updateInvoice(invoice.id, {
      paid_amount: Math.min(newPaid, invoice.gross_amount),
      remaining_amount: Math.max(0, remaining),
      payment_status: isPaid ? 'paid' : 'partially_paid',
      status: isPaid ? 'paid' : invoice.status,
      paid_at: isPaid ? new Date().toISOString() : undefined,
    })
    toast.success(`Dodano wpłatę ${amount.toFixed(2)} PLN`)
    setIsPaymentDialogOpen(false)
  }

  const handleCreateCorrection = () => {
    router.push(`/invoices?correctionFor=${invoice.id}`)
  }

  const handleCancelInvoice = () => {
    updateInvoice(invoice.id, {
      status: 'cancelled',
      payment_status: 'cancelled',
      cancelled_at: new Date().toISOString(),
    })
    addActivityLog({
      company_id: invoice.company_id,
      user_id: currentUser?.id || '',
      action: 'invoice_cancelled',
      description: `Anulowano fakturę ${invoice.invoice_number}`,
      related_entity_type: 'invoice',
      related_entity_id: invoice.id,
    })
    toast.success(`Anulowano fakturę ${invoice.invoice_number}`)
    router.push('/invoices')
  }

  const handleMarkPaid = () => {
    updateInvoice(invoice.id, { status: 'paid' })
    toast.success('Oznaczono jako opłaconą')
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-4">
        <Button variant="ghost" className="w-fit -ml-2" asChild>
          <Link href="/invoices">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do listy faktur
          </Link>
        </Button>
        
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-3 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-6 w-6 text-primary" />
              <h1 className="text-3xl font-bold tracking-tight text-foreground">
                {invoice.invoice_number}
              </h1>
            </div>
            
            {/* Status Badges Row 1 */}
            <div className="flex flex-wrap gap-2">
              {getStatusBadge(invoice.status)}
              {getPaymentStatusBadge(invoice.payment_status || 'unpaid')}
              {getAccountingStatusBadge(invoice.accounting_status)}
              {getKsefStatusBadge(invoice.ksef_status)}
            </div>

            {/* Source Badge */}
            {invoice.source && (
              <div className="flex items-center gap-2 flex-wrap">
                {invoice.source === 'whatsapp' && (
                  <>
                    <Badge className="bg-green-100 text-green-800 border-green-200">
                      <MessageSquare className="h-3 w-3 mr-1" />
                      Przygotowana z WhatsApp
                    </Badge>
                    {invoice.related_whatsapp_message_id && (
                      <Button 
                        variant="outline" 
                        size="sm"
                        asChild
                      >
                        <Link href={`/whatsapp?messageId=${invoice.related_whatsapp_message_id}`}>
                          <MessageSquare className="h-4 w-4 mr-2" />
                          Otwórz rozmowę
                        </Link>
                      </Button>
                    )}
                  </>
                )}
                {invoice.source === 'ai' && (
                  <Badge className="bg-primary/10 text-primary border-primary/20">
                    <Sparkles className="h-3 w-3 mr-1" />
                    Przygotowana przez AI
                  </Badge>
                )}
                {invoice.source === 'ksef' && (
                  <Badge className="bg-blue-100 text-blue-800 border-blue-200">
                    <FileJson className="h-3 w-3 mr-1" />
                    Zaimportowana z KSeF
                  </Badge>
                )}
                {invoice.source === 'import' && (
                  <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200">
                    <Download className="h-3 w-3 mr-1" />
                    Zaimportowana
                  </Badge>
                )}
              </div>
            )}
          </div>
          
          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2 justify-end">
            {isDraft ? (
              <>
                <Button variant="outline" asChild>
                  <Link href={`/invoices/${invoice.id}/edit`}>
                    <Edit className="h-4 w-4 mr-2" />
                    Edytuj
                  </Link>
                </Button>
                <Button variant="destructive" onClick={() => setShowRejectDialog(true)}>
                  <XCircle className="h-4 w-4 mr-2" />
                  Odrzuć
                </Button>
                <Button onClick={() => setShowApproveDialog(true)}>
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Zatwierdź i wystaw
                </Button>
              </>
            ) : (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem>
                      <Copy className="h-4 w-4 mr-2" />
                      Duplikuj
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={handleDownloadPdf}>
                      <Download className="h-4 w-4 mr-2" />
                      Pobierz PDF
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleDownloadXml}>
                      <FileJson className="h-4 w-4 mr-2" />
                      Pobierz XML
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={handleSendEmail}>
                      <Mail className="h-4 w-4 mr-2" />
                      Wyślij e-mail
                    </DropdownMenuItem>
                    {invoice.status !== 'cancelled' && invoice.status !== 'paid' && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={handleAddPayment}>
                          <DollarSign className="h-4 w-4 mr-2" />
                          Dodaj płatność
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={handleMarkPaid}>
                          <CheckCircle2 className="h-4 w-4 mr-2" />
                          Oznacz jako opłaconą
                        </DropdownMenuItem>
                      </>
                    )}
                    {invoice.invoice_type === 'vat' && invoice.status !== 'cancelled' && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={handleCreateCorrection}>
                          <FileText className="h-4 w-4 mr-2" />
                          Wystaw korektę
                        </DropdownMenuItem>
                      </>
                    )}
                    {invoice.status !== 'cancelled' && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="text-destructive" onClick={handleCancelInvoice}>
                          <Trash2 className="h-4 w-4 mr-2" />
                          Anuluj
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button variant="outline" onClick={handleDownloadPdf}>
                  <Download className="h-4 w-4 mr-2" />
                  Pobierz PDF
                </Button>
                <Button variant="outline" onClick={handleSendEmail}>
                  <Send className="h-4 w-4 mr-2" />
                  Wyślij e-mail
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
      
      {/* AI Source Alert */}
      {isAICreated && relatedMessage && (
        <Alert className="border-primary/30 bg-primary/5">
          <Bot className="h-5 w-5 text-primary" />
          <AlertTitle className="text-primary">Faktura przygotowana przez AI</AlertTitle>
          <AlertDescription className="text-muted-foreground">
            Ta faktura została automatycznie przygotowana na podstawie wiadomości WhatsApp. 
            Sprawdź dane przed zatwierdzeniem.
          </AlertDescription>
        </Alert>
      )}
      
      
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Invoice Content */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="text-lg">Szczegóły faktury</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Seller and Buyer */}
              <div className="grid md:grid-cols-2 gap-6">
                <div className="p-4 rounded-lg bg-muted/50">
                  <p className="text-sm font-medium text-muted-foreground mb-2">Sprzedawca</p>
                  <p className="font-semibold">{company?.name}</p>
                  <p className="text-sm text-muted-foreground">NIP: {company?.nip}</p>
                  <p className="text-sm text-muted-foreground">{company?.address}</p>
                  <p className="text-sm text-muted-foreground">{company?.postal_code} {company?.city}</p>
                </div>
                <div className="p-4 rounded-lg bg-muted/50">
                  <p className="text-sm font-medium text-muted-foreground mb-2">Nabywca</p>
                  {contractor ? (
                    <>
                      <p className="font-semibold">{contractor.name}</p>
                      <p className="text-sm text-muted-foreground">NIP: {contractor.nip}</p>
                      {contractor.regon && <p className="text-sm text-muted-foreground">REGON: {contractor.regon}</p>}
                      <p className="text-sm text-muted-foreground">{contractor.address}</p>
                      <p className="text-sm text-muted-foreground">{contractor.postal_code} {contractor.city}</p>
                      {contractor.email && <p className="text-sm text-muted-foreground">Email: {contractor.email}</p>}
                      {contractor.phone && <p className="text-sm text-muted-foreground">Tel: {contractor.phone}</p>}
                    </>
                  ) : (
                    <div className="flex items-center gap-2 text-amber-600">
                      <AlertTriangle className="h-4 w-4" />
                      <span className="text-sm">Brak danych kontrahenta</span>
                    </div>
                  )}
                </div>
              </div>
              
              <Separator />
              
              {/* Dates */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Data wystawienia</p>
                  <div className="flex items-center gap-2 mt-1">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    <p className="font-medium">{new Date(invoice.issue_date).toLocaleDateString('pl-PL')}</p>
                  </div>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Data sprzedaży</p>
                  <div className="flex items-center gap-2 mt-1">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    <p className="font-medium">{new Date(invoice.sale_date).toLocaleDateString('pl-PL')}</p>
                  </div>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Termin płatności</p>
                  <div className="flex items-center gap-2 mt-1">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <p className="font-medium">{new Date(invoice.due_date).toLocaleDateString('pl-PL')}</p>
                  </div>
                </div>
                {invoice.sent_at && (
                  <div>
                    <p className="text-sm text-muted-foreground">Data wysłania</p>
                    <div className="flex items-center gap-2 mt-1">
                      <Calendar className="h-4 w-4 text-muted-foreground" />
                      <p className="font-medium">{new Date(invoice.sent_at).toLocaleDateString('pl-PL')}</p>
                    </div>
                  </div>
                )}
              </div>
              
              {invoice.paid_at && (
                <>
                  <Separator />
                  <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    <div>
                      <p className="font-medium text-emerald-900">Opłacona</p>
                      <p className="text-sm text-emerald-700">
                        {new Date(invoice.paid_at).toLocaleDateString('pl-PL')}
                      </p>
                    </div>
                  </div>
                </>
              )}
              
              <Separator />
              
              {/* Items */}
              <div>
                <p className="text-sm font-medium text-muted-foreground mb-3">Pozycje faktury</p>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Nazwa</TableHead>
                        <TableHead className="text-center">Ilość</TableHead>
                        <TableHead className="text-right">Cena netto</TableHead>
                        <TableHead className="text-center">VAT %</TableHead>
                        <TableHead className="text-right">Netto</TableHead>
                        <TableHead className="text-right">VAT</TableHead>
                        <TableHead className="text-right">Brutto</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invoice.items.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="font-medium">{item.name}</TableCell>
                          <TableCell className="text-center">{item.quantity} {item.unit}</TableCell>
                          <TableCell className="text-right">{formatCurrency(item.net_price)}</TableCell>
                          <TableCell className="text-center">{item.vat_rate}%</TableCell>
                          <TableCell className="text-right">{formatCurrency(item.net_amount)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(item.vat_amount)}</TableCell>
                          <TableCell className="text-right font-medium">{formatCurrency(item.gross_amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
              
              <Separator />
              
              {/* Totals */}
              <div className="flex justify-end">
                <div className="w-80 space-y-3">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Razem netto:</span>
                    <span className="font-medium">{formatCurrency(invoice.net_amount)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">VAT razem:</span>
                    <span className="font-medium">{formatCurrency(invoice.vat_amount)}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between text-lg font-bold">
                    <span>Razem brutto:</span>
                    <span className="text-primary">{formatCurrency(invoice.gross_amount)}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Zapłacono:</span>
                    <span className="font-medium">{formatCurrency(invoice.paid_amount || 0)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Pozostało:</span>
                    <span className="font-medium">{formatCurrency(invoice.remaining_amount || invoice.gross_amount)}</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Payments Section */}
          <InvoicePaymentsSection
            invoice={invoice}
            payments={getInvoicePayments(invoice.id)}
            onAddPayment={(payment) => {
              addInvoicePayment({...payment, created_by: currentUser.id})
              toast.success('Dodano płatność')
            }}
            onDeletePayment={(paymentId) => {
              // TODO: Implement deleteInvoicePayment
              toast.success('Usunięto płatność')
            }}
            onMarkAsPaid={() => handleMarkPaid()}
          />

          {/* Document Linking Section */}
          {invoice.invoice_type === 'vat' || invoice.invoice_type === 'non_vat' ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Dokument księgowy</CardTitle>
                <CardDescription>Powiązanie z procesem księgowym</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {invoice.related_document_id ? (
                  <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-emerald-900">Powiązany dokument</p>
                        <p className="text-xs text-emerald-700 mt-1">
                          Faktura jest widoczna w procesie księgowym
                        </p>
                      </div>
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/documents/${invoice.related_document_id}`}>
                          Otwórz dokument
                        </Link>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <Alert>
                      <AlertTriangle className="h-4 w-4" />
                      <AlertTitle>Dokument nie został utworzony</AlertTitle>
                      <AlertDescription>
                        Ta faktura nie ma jeszcze powiązanego dokumentu w systemie księgowym.
                      </AlertDescription>
                    </Alert>
                    
                    {invoice.status === 'issued' && (
                      <Button 
                        onClick={() => {
                          const doc = createSalesInvoiceDocument(invoice)
                          toast.success('Dokument utworzony')
                        }}
                        className="w-full"
                      >
                        <FileText className="h-4 w-4 mr-2" />
                        Utwórz dokument
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* KSeF/XML Section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">KSeF/XML</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-4">
                {/* PDF/XML Section */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 rounded-lg border">
                    <div className="flex items-center gap-2 mb-2">
                      <FileText className="h-4 w-4 text-blue-600" />
                      <p className="text-sm font-medium">PDF</p>
                    </div>
                    <div className="flex gap-2">
                      {canDownloadPDF(invoice) ? (
                        <Button 
                          variant="outline" 
                          size="sm"
                          onClick={() => window.open(invoice.pdf_url, '_blank')}
                        >
                          <Download className="h-4 w-4 mr-2" />
                          Pobierz
                        </Button>
                      ) : canGeneratePDF(invoice) ? (
                        <Button 
                          variant="outline" 
                          size="sm"
                          onClick={() => {
                            // MVP: Generowanie placeholder PDF
                            const content = generateInvoicePDFContent(invoice, company)
                            const blob = new Blob([content], { type: 'text/html' })
                            const url = URL.createObjectURL(blob)
                            setInvoicePdfUrl(invoice.id, url)
                            toast.success('PDF wygenerowany')
                          }}
                        >
                          <FileJson className="h-4 w-4 mr-2" />
                          Generuj
                        </Button>
                      ) : (
                        <Button variant="outline" size="sm" disabled>
                          <FileText className="h-4 w-4 mr-2" />
                          Niedostępny
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border">
                    <div className="flex items-center gap-2 mb-2">
                      <FileJson className="h-4 w-4 text-amber-600" />
                      <p className="text-sm font-medium">XML</p>
                    </div>
                    <div className="flex gap-2">
                      {canDownloadXML(invoice) ? (
                        <Button 
                          variant="outline" 
                          size="sm"
                          onClick={() => window.open(invoice.xml_url, '_blank')}
                        >
                          <Download className="h-4 w-4 mr-2" />
                          Pobierz
                        </Button>
                      ) : canGenerateXML(invoice) ? (
                        <Button 
                          variant="outline" 
                          size="sm"
                          onClick={() => {
                            // MVP: Generowanie placeholder XML
                            const xml = generateInvoiceXML(invoice, company)
                            const blob = new Blob([xml], { type: 'application/xml' })
                            const url = URL.createObjectURL(blob)
                            setInvoiceXmlUrl(invoice.id, url)
                            toast.success('XML wygenerowany')
                          }}
                        >
                          <FileJson className="h-4 w-4 mr-2" />
                          Generuj
                        </Button>
                      ) : (
                        <Button variant="outline" size="sm" disabled>
                          <FileJson className="h-4 w-4 mr-2" />
                          Niedostępny
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <Separator />

                {/* KSeF Status */}
                <div className="flex items-center justify-between p-3 rounded-lg border">
                  <div>
                    <p className="text-sm font-medium">Status KSeF</p>
                    <p className="text-xs text-muted-foreground">Stan przesyłki elektronicznej</p>
                  </div>
                  {getKsefStatusBadge(invoice.ksef_status)}
                </div>

                {invoice.ksef_reference_number && (
                  <div className="p-3 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground">Numer referencyjny KSeF</p>
                    <p className="text-sm font-mono font-medium">{invoice.ksef_reference_number}</p>
                  </div>
                )}

                {invoice.ksef_upo && (
                  <div className="p-3 rounded-lg bg-muted/50">
                    <p className="text-xs text-muted-foreground">UPO</p>
                    <p className="text-sm font-mono font-medium">{invoice.ksef_upo}</p>
                  </div>
                )}

                {/* KSeF Actions */}
                <div className="flex gap-2 flex-wrap">
                  {canPrepareForKsef(invoice) && (
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => {
                        prepareInvoiceForKsef(invoice.id)
                        toast.success('Faktura przygotowana do wysłania do KSeF')
                      }}
                    >
                      <FileJson className="h-4 w-4 mr-2" />
                      Przygotuj do KSeF
                    </Button>
                  )}
                  
                  {canSendToKsef(invoice) && (
                    <Button 
                      size="sm"
                      disabled
                      title="Wysyłanie do KSeF nie jest jeszcze zaimplementowane (MVP)"
                    >
                      <Send className="h-4 w-4 mr-2" />
                      Wyślij do KSeF
                    </Button>
                  )}

                  {invoice.status !== 'draft' && invoice.ksef_status === 'not_sent' && (
                    <p className="text-xs text-muted-foreground self-center">
                      Faktura musi być wysłana (issued status) aby przygotować do KSeF
                    </p>
                  )}
                </div>

                {invoice.ksef_status === 'error' && invoice.ksef_error && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Błąd KSeF</AlertTitle>
                    <AlertDescription>{invoice.ksef_error}</AlertDescription>
                  </Alert>
                )}

                {isLockedForEditing(invoice) && (
                  <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Faktura zablokowana</AlertTitle>
                    <AlertDescription>
                      Ta faktura została wysłana do KSeF i nie można edytować jej głównych danych (numer, daty, pozycje, kwoty).
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Activity Log Section */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Historia</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-4">
                <div className="flex items-start gap-3 pb-3 border-b">
                  <div className="p-2 rounded-lg bg-muted">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium">Utworzono fakturę</p>
                    <p className="text-xs text-muted-foreground">
                      {createdByUser?.name} · {new Date(invoice.created_at).toLocaleString('pl-PL')}
                    </p>
                  </div>
                </div>

                {invoice.updated_at && invoice.updated_at !== invoice.created_at && (
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-lg bg-muted">
                      <Edit className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-medium">Ostatnio aktualizowano</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(invoice.updated_at).toLocaleString('pl-PL')}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
        
        {/* Sidebar */}
        <div className="space-y-6">
          {/* AI Processing Info */}
          {isAICreated && relatedMessage && (
            <Card className="border-primary/30">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-primary/10">
                    <Bot className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <CardTitle className="text-base">Źródło: WhatsApp AI</CardTitle>
                    <CardDescription>Faktura utworzona automatycznie</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-3 rounded-lg bg-muted/50 space-y-2">
                  <div className="flex items-center gap-2 text-sm">
                    {relatedMessage.message_type === 'voice' ? (
                      <Mic className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <MessageSquare className="h-4 w-4 text-emerald-600" />
                    )}
                    <span className="font-medium">
                      {relatedMessage.message_type === 'voice' ? 'Głosówka' : 'Wiadomość tekstowa'}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground italic">
                    {`"${relatedMessage.voice_transcription || relatedMessage.content}"`}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {new Date(relatedMessage.created_at).toLocaleString('pl-PL')}
                  </div>
                </div>
                
                {messageUser && (
                  <div className="flex items-center gap-3 p-3 rounded-lg border">
                    <div className="p-2 rounded-full bg-muted">
                      <User className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">{messageUser.name}</p>
                      <p className="text-xs text-muted-foreground">{messageUser.phone}</p>
                    </div>
                  </div>
                )}
                
                {relatedMessage.ai_confidence && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Pewność AI</span>
                      <span className="font-medium">{Math.round(relatedMessage.ai_confidence * 100)}%</span>
                    </div>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div 
                        className="h-full bg-primary rounded-full transition-all"
                        style={{ width: `${relatedMessage.ai_confidence * 100}%` }}
                      />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          
          {/* Invoice Info */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Informacje</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Status</span>
                  {getStatusBadge(invoice.status)}
                </div>
                <Separator />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Typ faktury</span>
                  <span className="text-sm font-medium">
                    {invoice.invoice_type === 'vat' ? 'Faktura VAT' : 
                     invoice.invoice_type === 'proforma' ? 'Pro forma' : 
                     invoice.invoice_type === 'correction' ? 'Korekta' : 'Faktura'}
                  </span>
                </div>
                <Separator />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Waluta</span>
                  <span className="text-sm font-medium">{invoice.currency}</span>
                </div>
                <Separator />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Utworzono</span>
                  <span className="text-sm font-medium">
                    {new Date(invoice.created_at).toLocaleDateString('pl-PL')}
                  </span>
                </div>
                {createdByUser && (
                  <>
                    <Separator />
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground">Utworzył</span>
                      <span className="text-sm font-medium">{createdByUser.name}</span>
                    </div>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
      
      {/* Approve Dialog */}
      <Dialog open={showApproveDialog} onOpenChange={setShowApproveDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Zatwierdź i wystaw fakturę</DialogTitle>
            <DialogDescription>
              Czy na pewno chcesz wystawić fakturę {invoice.invoice_number}?
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <div className="p-4 rounded-lg bg-muted/50 space-y-2">
              <div className="flex justify-between text-sm">
                <span>Kontrahent:</span>
                <span className="font-medium">{contractor?.name}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span>Kwota brutto:</span>
                <span className="font-medium">{formatCurrency(invoice.gross_amount)}</span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowApproveDialog(false)}>
              Anuluj
            </Button>
            <Button onClick={handleApprove}>
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Zatwierdź i wystaw
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Reject Dialog */}
      <Dialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Odrzuć fakturę</DialogTitle>
            <DialogDescription>
              Podaj powód odrzucenia faktury {invoice.invoice_number}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="space-y-2">
              <Label>Powód odrzucenia</Label>
              <Textarea
                placeholder="Opisz powód odrzucenia faktury..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRejectDialog(false)}>
              Anuluj
            </Button>
            <Button variant="destructive" onClick={handleReject}>
              <XCircle className="h-4 w-4 mr-2" />
              Odrzuć fakturę
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isPaymentDialogOpen} onOpenChange={setIsPaymentDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj wpłatę</DialogTitle>
            <DialogDescription>
              Faktura {invoice.invoice_number} — pozostało do zapłaty:{' '}
              {(invoice.remaining_amount ?? invoice.gross_amount).toLocaleString('pl-PL', {
                style: 'currency', currency: 'PLN'
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Kwota wpłaty (PLN)</Label>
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
              Dodaj wpłatę
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
