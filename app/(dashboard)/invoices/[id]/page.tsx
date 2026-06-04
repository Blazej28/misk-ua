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
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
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
    whatsappMessages,
    updateInvoice,
    deleteInvoice,
    addActivityLog,
    getInvoicePayments,
    addInvoicePayment,
  } = useDataStore()
  
  const [showApproveDialog, setShowApproveDialog] = useState(false)
  const [showRejectDialog, setShowRejectDialog] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  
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
      default:
        return <Badge variant="outline">{status}</Badge>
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
  
  const handleMarkPaid = () => {
    updateInvoice(invoice.id, { status: 'paid' })
    toast.success('Oznaczono jako opłaconą')
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4">
        <Button variant="ghost" className="w-fit -ml-2" asChild>
          <Link href="/invoices">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do listy faktur
          </Link>
        </Button>
        
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <FileText className="h-6 w-6 text-primary" />
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {invoice.invoice_number}
              </h1>
              {getStatusBadge(invoice.status)}
              {isAICreated && (
                <Badge className="bg-primary/10 text-primary border-primary/20">
                  <Sparkles className="h-3 w-3 mr-1" />
                  Przygotowana przez AI
                </Badge>
              )}
            </div>
            <p className="text-muted-foreground">
              {company?.name} - {invoice.description}
            </p>
          </div>
          
          {isDraft ? (
            <div className="flex items-center gap-2">
              <Button variant="destructive" onClick={() => setShowRejectDialog(true)}>
                <XCircle className="h-4 w-4 mr-2" />
                Odrzuć
              </Button>
              <Button onClick={() => setShowApproveDialog(true)}>
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Zatwierdź i wystaw
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              {invoice.status === 'issued' && (
                <Button variant="outline" onClick={handleMarkPaid}>
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Oznacz jako opłaconą
                </Button>
              )}
              <Button variant="outline">
                <Download className="h-4 w-4 mr-2" />
                Pobierz PDF
              </Button>
              <Button variant="outline">
                <Send className="h-4 w-4 mr-2" />
                Wyślij e-mail
              </Button>
            </div>
          )}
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
                      <p className="text-sm text-muted-foreground">{contractor.address}</p>
                      <p className="text-sm text-muted-foreground">{contractor.postal_code} {contractor.city}</p>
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
              <div className="grid grid-cols-3 gap-4">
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
              </div>
              
              <Separator />
              
              {/* Items */}
              <div>
                <p className="text-sm font-medium text-muted-foreground mb-3">Pozycje faktury</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nazwa</TableHead>
                      <TableHead className="text-center">Ilość</TableHead>
                      <TableHead className="text-right">Cena netto</TableHead>
                      <TableHead className="text-center">VAT</TableHead>
                      <TableHead className="text-right">Wartość brutto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoice.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium">{item.name}</TableCell>
                        <TableCell className="text-center">{item.quantity} {item.unit}</TableCell>
                        <TableCell className="text-right">{formatCurrency(item.net_price)}</TableCell>
                        <TableCell className="text-center">{item.vat_rate}%</TableCell>
                        <TableCell className="text-right font-medium">{formatCurrency(item.gross_amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              
              <Separator />
              
              {/* Totals */}
              <div className="flex justify-end">
                <div className="w-72 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Razem netto:</span>
                    <span>{formatCurrency(invoice.net_amount)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">VAT:</span>
                    <span>{formatCurrency(invoice.vat_amount)}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between text-lg font-bold">
                    <span>Razem brutto:</span>
                    <span className="text-primary">{formatCurrency(invoice.gross_amount)}</span>
                  </div>
                </div>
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
    </div>
  )
}
