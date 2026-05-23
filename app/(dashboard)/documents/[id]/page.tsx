'use client'

import { use, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { 
  ArrowLeft,
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Image as ImageIcon,
  User,
  XCircle,
  AlertTriangle,
  Sparkles,
  Edit,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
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
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { documentStatusLabels, documentTypeLabels } from '@/lib/mock-data'
import type { DocumentStatus, DocumentType } from '@/lib/types'
import { toast } from 'sonner'

const statusColors: Record<DocumentStatus, string> = {
  received: 'bg-gray-100 text-gray-700',
  ai_recognized: 'bg-blue-100 text-blue-700',
  needs_description: 'bg-yellow-100 text-yellow-700',
  unreadable: 'bg-red-100 text-red-700',
  needs_approval: 'bg-orange-100 text-orange-700',
  approved: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-700',
  booked: 'bg-emerald-100 text-emerald-700',
}

export default function DocumentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params)
  const router = useRouter()
  const { currentUser } = useApp()
  const { 
    getDocumentById, 
    getCompanyById,
    getUserById,
    updateDocument,
    deleteDocument,
    addActivityLog,
  } = useDataStore()
  
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
  const [editForm, setEditForm] = useState({
    document_type: '' as DocumentType,
    ai_category: '',
    ai_net_amount: '',
    ai_vat_amount: '',
    ai_gross_amount: '',
  })
  
  const document = getDocumentById(resolvedParams.id)
  
  if (!document) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <FileText className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Dokument nie znaleziony</h1>
        <p className="text-muted-foreground">Nie znaleziono dokumentu o podanym identyfikatorze</p>
        <Button asChild>
          <Link href="/documents">Wróć do listy dokumentów</Link>
        </Button>
      </div>
    )
  }
  
  const company = getCompanyById(document.company_id)
  const uploadedByUser = getUserById(document.uploaded_by)
  const approvedByUser = document.approved_by ? getUserById(document.approved_by) : null
  
  const isPending = document.status === 'needs_approval' || document.status === 'ai_recognized'
  const hasAIData = document.ai_confidence && document.ai_confidence > 0
  
  const formatCurrency = (amount?: number) => {
    if (!amount) return '-'
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  const formatDate = (date?: string) => {
    if (!date) return '-'
    return new Date(date).toLocaleDateString('pl-PL')
  }
  
  const handleApprove = () => {
    updateDocument(document.id, {
      status: 'approved',
      approved_by: currentUser.id,
      approved_at: new Date().toISOString(),
    })
    
    addActivityLog({
      company_id: document.company_id,
      user_id: currentUser.id,
      action: 'document_approved',
      description: `Zatwierdzono dokument: ${document.file_name}`,
      related_entity_type: 'document',
      related_entity_id: document.id,
    })
    
    toast.success('Zatwierdzono dokument')
  }
  
  const handleReject = () => {
    updateDocument(document.id, { status: 'rejected' })
    
    addActivityLog({
      company_id: document.company_id,
      user_id: currentUser.id,
      action: 'document_rejected',
      description: `Odrzucono dokument: ${document.file_name}`,
      related_entity_type: 'document',
      related_entity_id: document.id,
    })
    
    toast.success('Odrzucono dokument')
    router.push('/documents')
  }
  
  const handleDelete = () => {
    deleteDocument(document.id)
    toast.success('Usunięto dokument')
    router.push('/documents')
  }
  
  const openEditDialog = () => {
    setEditForm({
      document_type: document.document_type,
      ai_category: document.ai_category || '',
      ai_net_amount: document.ai_net_amount?.toString() || '',
      ai_vat_amount: document.ai_vat_amount?.toString() || '',
      ai_gross_amount: document.ai_gross_amount?.toString() || '',
    })
    setIsEditDialogOpen(true)
  }
  
  const handleSaveEdit = () => {
    updateDocument(document.id, {
      document_type: editForm.document_type,
      ai_category: editForm.ai_category || undefined,
      ai_net_amount: editForm.ai_net_amount ? parseFloat(editForm.ai_net_amount) : undefined,
      ai_vat_amount: editForm.ai_vat_amount ? parseFloat(editForm.ai_vat_amount) : undefined,
      ai_gross_amount: editForm.ai_gross_amount ? parseFloat(editForm.ai_gross_amount) : undefined,
    })
    
    toast.success('Zapisano zmiany')
    setIsEditDialogOpen(false)
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4">
        <Button variant="ghost" className="w-fit -ml-2" asChild>
          <Link href="/documents">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do listy dokumentów
          </Link>
        </Button>
        
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-primary/10 rounded-lg">
              {document.file_name.endsWith('.pdf') ? (
                <FileText className="h-8 w-8 text-primary" />
              ) : (
                <ImageIcon className="h-8 w-8 text-primary" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-3 mb-1">
                <h1 className="text-2xl font-bold tracking-tight text-foreground">
                  {document.file_name}
                </h1>
                <Badge className={statusColors[document.status]}>
                  {documentStatusLabels[document.status]}
                </Badge>
              </div>
              <p className="text-muted-foreground">
                {company?.name} - {documentTypeLabels[document.document_type]}
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            {isPending && (
              <>
                <Button variant="outline" onClick={openEditDialog}>
                  <Edit className="h-4 w-4 mr-2" />
                  Edytuj
                </Button>
                <Button variant="destructive" onClick={handleReject}>
                  <XCircle className="h-4 w-4 mr-2" />
                  Odrzuć
                </Button>
                <Button onClick={handleApprove}>
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Zatwierdź
                </Button>
              </>
            )}
            {!isPending && (
              <Button variant="outline">
                <Download className="h-4 w-4 mr-2" />
                Pobierz
              </Button>
            )}
          </div>
        </div>
      </div>
      
      {/* AI Alert */}
      {hasAIData && isPending && (
        <Alert className="border-primary/30 bg-primary/5">
          <Bot className="h-5 w-5 text-primary" />
          <AlertTitle className="text-primary">Dane rozpoznane przez AI</AlertTitle>
          <AlertDescription className="text-muted-foreground">
            AI automatycznie rozpoznało dane z dokumentu. Sprawdź poprawność przed zatwierdzeniem.
          </AlertDescription>
        </Alert>
      )}
      
      {/* Unreadable Alert */}
      {document.status === 'unreadable' && (
        <Alert variant="destructive">
          <AlertTriangle className="h-5 w-5" />
          <AlertTitle>Nieczytelny dokument</AlertTitle>
          <AlertDescription>
            System nie był w stanie odczytać danych z tego dokumentu. 
            Poproś o przesłanie dokumentu w lepszej jakości.
          </AlertDescription>
        </Alert>
      )}
      
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Document Preview */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Podgląd dokumentu</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="aspect-[3/4] bg-muted rounded-lg flex items-center justify-center">
                {document.file_name.endsWith('.pdf') ? (
                  <div className="text-center">
                    <FileText className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
                    <p className="text-muted-foreground">Podgląd PDF</p>
                    <Button variant="outline" className="mt-4">
                      <Download className="h-4 w-4 mr-2" />
                      Pobierz PDF
                    </Button>
                  </div>
                ) : (
                  <div className="text-center">
                    <ImageIcon className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
                    <p className="text-muted-foreground">Podgląd obrazu</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
          
          {/* AI Recognized Data */}
          {hasAIData && (
            <Card className="border-primary/30">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-primary" />
                  <CardTitle className="text-lg">Dane rozpoznane przez AI</CardTitle>
                  <Badge variant="outline" className="ml-auto">
                    Pewność: {Math.round((document.ai_confidence || 0) * 100)}%
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  {document.ai_invoice_number && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Numer faktury</p>
                      <p className="font-medium">{document.ai_invoice_number}</p>
                    </div>
                  )}
                  {document.ai_contractor_name && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Kontrahent</p>
                      <p className="font-medium">{document.ai_contractor_name}</p>
                    </div>
                  )}
                  {document.ai_contractor_nip && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">NIP kontrahenta</p>
                      <p className="font-medium">{document.ai_contractor_nip}</p>
                    </div>
                  )}
                  {document.ai_issue_date && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Data wystawienia</p>
                      <p className="font-medium">{formatDate(document.ai_issue_date)}</p>
                    </div>
                  )}
                  {document.ai_category && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Kategoria</p>
                      <p className="font-medium">{document.ai_category}</p>
                    </div>
                  )}
                </div>
                
                <Separator />
                
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">Netto</p>
                    <p className="font-medium">{formatCurrency(document.ai_net_amount)}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">VAT</p>
                    <p className="font-medium">{formatCurrency(document.ai_vat_amount)}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">Brutto</p>
                    <p className="font-bold text-lg">{formatCurrency(document.ai_gross_amount)}</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
        
        {/* Sidebar */}
        <div className="space-y-6">
          {/* Document Info */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Informacje o dokumencie</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Status</span>
                  <Badge className={statusColors[document.status]}>
                    {documentStatusLabels[document.status]}
                  </Badge>
                </div>
                <Separator />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Typ</span>
                  <span className="text-sm font-medium">{documentTypeLabels[document.document_type]}</span>
                </div>
                <Separator />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Miesiąc</span>
                  <span className="text-sm font-medium">{document.month}</span>
                </div>
                <Separator />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Waluta</span>
                  <span className="text-sm font-medium">{document.ai_currency || 'PLN'}</span>
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Upload Info */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Informacje o przesłaniu</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {uploadedByUser && (
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-full bg-muted">
                    <User className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-sm font-medium">{uploadedByUser.name}</p>
                    <p className="text-xs text-muted-foreground">Przesłał dokument</p>
                  </div>
                </div>
              )}
              
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-full bg-muted">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-sm font-medium">{formatDate(document.created_at)}</p>
                  <p className="text-xs text-muted-foreground">Data przesłania</p>
                </div>
              </div>
              
              {approvedByUser && (
                <>
                  <Separator />
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-full bg-green-100">
                      <CheckCircle2 className="h-4 w-4 text-green-600" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">{approvedByUser.name}</p>
                      <p className="text-xs text-muted-foreground">
                        Zatwierdził - {formatDate(document.approved_at)}
                      </p>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
          
          {/* AI Confidence */}
          {hasAIData && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Bot className="h-4 w-4 text-primary" />
                  Rozpoznawanie AI
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Pewność rozpoznania</span>
                    <span className="font-medium">{Math.round((document.ai_confidence || 0) * 100)}%</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full transition-all ${
                        (document.ai_confidence || 0) > 0.8 ? 'bg-green-500' :
                        (document.ai_confidence || 0) > 0.6 ? 'bg-yellow-500' : 'bg-red-500'
                      }`}
                      style={{ width: `${(document.ai_confidence || 0) * 100}%` }}
                    />
                  </div>
                </div>
                
                <p className="text-xs text-muted-foreground">
                  {(document.ai_confidence || 0) > 0.8 
                    ? 'Wysokie zaufanie - dane prawdopodobnie poprawne'
                    : (document.ai_confidence || 0) > 0.6
                    ? 'Średnie zaufanie - zalecana weryfikacja'
                    : 'Niskie zaufanie - wymagana manualna weryfikacja'
                  }
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      
      {/* Edit Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edytuj dane dokumentu</DialogTitle>
            <DialogDescription>
              Popraw dane rozpoznane przez AI
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Typ dokumentu</Label>
              <Select 
                value={editForm.document_type} 
                onValueChange={(value) => setEditForm(prev => ({ ...prev, document_type: value as DocumentType }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(documentTypeLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Kategoria</Label>
              <Input 
                value={editForm.ai_category}
                onChange={(e) => setEditForm(prev => ({ ...prev, ai_category: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Netto</Label>
                <Input 
                  type="number"
                  value={editForm.ai_net_amount}
                  onChange={(e) => setEditForm(prev => ({ ...prev, ai_net_amount: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>VAT</Label>
                <Input 
                  type="number"
                  value={editForm.ai_vat_amount}
                  onChange={(e) => setEditForm(prev => ({ ...prev, ai_vat_amount: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Brutto</Label>
                <Input 
                  type="number"
                  value={editForm.ai_gross_amount}
                  onChange={(e) => setEditForm(prev => ({ ...prev, ai_gross_amount: e.target.value }))}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleSaveEdit}>
              Zapisz zmiany
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
