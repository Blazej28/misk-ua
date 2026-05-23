'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  FolderOpen,
  Plus,
  Search,
  Filter,
  FileText,
  Image as ImageIcon,
  FileCheck,
  FileWarning,
  FileX,
  Bot,
  Eye,
  Download,
  Trash2,
  MoreHorizontal,
  Upload,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { documentStatusLabels, documentTypeLabels } from '@/lib/mock-data'
import type { Document, DocumentType, DocumentStatus } from '@/lib/types'

const statusIcons: Record<DocumentStatus, typeof FileText> = {
  received: Clock,
  ai_recognized: Bot,
  needs_description: FileWarning,
  unreadable: FileX,
  needs_approval: AlertTriangle,
  approved: CheckCircle2,
  rejected: XCircle,
  booked: FileCheck,
}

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

export default function DocumentsPage() {
  const router = useRouter()
  const { activeCompany, currentUser } = useApp()
  const { 
    getCompanyDocuments, 
    addDocument, 
    updateDocument, 
    deleteDocument,
    getUserById,
    addActivityLog,
  } = useDataStore()
  
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [monthFilter, setMonthFilter] = useState<string>('2026-05')
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [isDetailDialogOpen, setIsDetailDialogOpen] = useState(false)
  const [selectedDocument, setSelectedDocument] = useState<Document | null>(null)
  
  // Form state
  const [newDocument, setNewDocument] = useState({
    document_type: 'cost_invoice' as DocumentType,
    file_name: '',
    description: '',
  })
  
  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć dokumenty</p>
      </div>
    )
  }
  
  const documents = getCompanyDocuments(activeCompany.id, monthFilter === 'all' ? undefined : monthFilter)
  
  const filteredDocuments = documents.filter(doc => {
    const matchesSearch = doc.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.ai_contractor_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.ai_invoice_number?.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === 'all' || doc.status === statusFilter
    const matchesType = typeFilter === 'all' || doc.document_type === typeFilter
    return matchesSearch && matchesStatus && matchesType
  })
  
  const handleAddDocument = () => {
    if (!newDocument.file_name) return
    
    const doc = addDocument({
      company_id: activeCompany.id,
      document_type: newDocument.document_type,
      status: 'received',
      file_url: `/documents/${newDocument.file_name}`,
      file_name: newDocument.file_name,
      month: monthFilter === 'all' ? '2026-05' : monthFilter,
      uploaded_by: currentUser.id,
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'document_uploaded',
      description: `Dodano dokument: ${newDocument.file_name}`,
      related_entity_type: 'document',
      related_entity_id: doc.id,
    })
    
    setNewDocument({ document_type: 'cost_invoice', file_name: '', description: '' })
    setIsAddDialogOpen(false)
  }
  
  const handleApprove = (doc: Document) => {
    updateDocument(doc.id, { 
      status: 'approved', 
      approved_by: currentUser.id, 
      approved_at: new Date().toISOString() 
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'document_approved',
      description: `Zatwierdzono dokument: ${doc.file_name}`,
      related_entity_type: 'document',
      related_entity_id: doc.id,
    })
  }
  
  const handleReject = (doc: Document) => {
    updateDocument(doc.id, { status: 'rejected' })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser.id,
      action: 'document_rejected',
      description: `Odrzucono dokument: ${doc.file_name}`,
      related_entity_type: 'document',
      related_entity_id: doc.id,
    })
  }
  
  const handleDelete = (doc: Document) => {
    deleteDocument(doc.id)
  }
  
  const openDetail = (doc: Document) => {
    setSelectedDocument(doc)
    setIsDetailDialogOpen(true)
  }
  
  const formatCurrency = (amount?: number) => {
    if (!amount) return '-'
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  const formatDate = (date?: string) => {
    if (!date) return '-'
    return new Date(date).toLocaleDateString('pl-PL')
  }
  
  // Stats
  const stats = {
    total: documents.length,
    pending: documents.filter(d => d.status === 'needs_approval' || d.status === 'ai_recognized').length,
    approved: documents.filter(d => d.status === 'approved' || d.status === 'booked').length,
    issues: documents.filter(d => d.status === 'unreadable' || d.status === 'needs_description').length,
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dokumenty</h1>
          <p className="text-muted-foreground">
            Zarządzaj dokumentami firmy {activeCompany.name}
          </p>
        </div>
        <Button onClick={() => setIsAddDialogOpen(true)}>
          <Upload className="h-4 w-4 mr-2" />
          Dodaj dokument
        </Button>
      </div>
      
      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Wszystkie</CardTitle>
            <FolderOpen className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Do sprawdzenia</CardTitle>
            <Clock className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.pending}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Zatwierdzone</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.approved}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Problemy</CardTitle>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.issues}</div>
          </CardContent>
        </Card>
      </div>
      
      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filtry</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Szukaj dokumentów..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={monthFilter} onValueChange={setMonthFilter}>
              <SelectTrigger className="w-[150px]">
                <SelectValue placeholder="Miesiąc" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie</SelectItem>
                <SelectItem value="2026-05">Maj 2026</SelectItem>
                <SelectItem value="2026-04">Kwiecień 2026</SelectItem>
                <SelectItem value="2026-03">Marzec 2026</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie statusy</SelectItem>
                {Object.entries(documentStatusLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Typ" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie typy</SelectItem>
                {Object.entries(documentTypeLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>
      
      {/* Documents Table */}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nazwa pliku</TableHead>
                <TableHead>Typ</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Kontrahent / Opis</TableHead>
                <TableHead className="text-right">Kwota</TableHead>
                <TableHead>AI</TableHead>
                <TableHead>Data</TableHead>
                <TableHead className="w-[80px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredDocuments.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                    Brak dokumentów do wyświetlenia
                  </TableCell>
                </TableRow>
              ) : (
                filteredDocuments.map((doc) => {
                  const StatusIcon = statusIcons[doc.status]
                  const uploader = getUserById(doc.uploaded_by)
                  
                  return (
                    <TableRow 
                      key={doc.id} 
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => openDetail(doc)}
                    >
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          {doc.file_name.endsWith('.pdf') ? (
                            <FileText className="h-4 w-4 text-red-500" />
                          ) : (
                            <ImageIcon className="h-4 w-4 text-blue-500" />
                          )}
                          <span className="truncate max-w-[200px]">{doc.file_name}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm">{documentTypeLabels[doc.document_type]}</span>
                      </TableCell>
                      <TableCell>
                        <Badge className={statusColors[doc.status]}>
                          <StatusIcon className="h-3 w-3 mr-1" />
                          {documentStatusLabels[doc.status]}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm truncate max-w-[200px] block">
                          {doc.ai_contractor_name || doc.ai_category || '-'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(doc.ai_gross_amount)}
                      </TableCell>
                      <TableCell>
                        {doc.ai_confidence && (
                          <Badge variant="outline" className="text-xs">
                            {Math.round(doc.ai_confidence * 100)}%
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatDate(doc.created_at)}
                      </TableCell>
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
                            <DropdownMenuItem onClick={() => openDetail(doc)}>
                              <Eye className="h-4 w-4 mr-2" />
                              Podgląd
                            </DropdownMenuItem>
                            {(doc.status === 'needs_approval' || doc.status === 'ai_recognized') && (
                              <>
                                <DropdownMenuItem onClick={() => handleApprove(doc)}>
                                  <CheckCircle2 className="h-4 w-4 mr-2" />
                                  Zatwierdź
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleReject(doc)}>
                                  <XCircle className="h-4 w-4 mr-2" />
                                  Odrzuć
                                </DropdownMenuItem>
                              </>
                            )}
                            <DropdownMenuItem>
                              <Download className="h-4 w-4 mr-2" />
                              Pobierz
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem 
                              className="text-red-600"
                              onClick={() => handleDelete(doc)}
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Usuń
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      
      {/* Add Document Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj dokument</DialogTitle>
            <DialogDescription>
              Dodaj nowy dokument do firmy {activeCompany.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="file_name">Nazwa pliku</Label>
              <Input
                id="file_name"
                placeholder="np. faktura-kosztowa-001.pdf"
                value={newDocument.file_name}
                onChange={(e) => setNewDocument(prev => ({ ...prev, file_name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="document_type">Typ dokumentu</Label>
              <Select 
                value={newDocument.document_type} 
                onValueChange={(value) => setNewDocument(prev => ({ ...prev, document_type: value as DocumentType }))}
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
              <Label htmlFor="description">Opis (opcjonalnie)</Label>
              <Textarea
                id="description"
                placeholder="Dodatkowy opis dokumentu..."
                value={newDocument.description}
                onChange={(e) => setNewDocument(prev => ({ ...prev, description: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddDocument}>
              <Upload className="h-4 w-4 mr-2" />
              Dodaj dokument
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Document Detail Dialog */}
      <Dialog open={isDetailDialogOpen} onOpenChange={setIsDetailDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Szczegóły dokumentu</DialogTitle>
          </DialogHeader>
          {selectedDocument && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-muted-foreground text-xs">Nazwa pliku</Label>
                  <p className="font-medium">{selectedDocument.file_name}</p>
                </div>
                <div>
                  <Label className="text-muted-foreground text-xs">Typ dokumentu</Label>
                  <p className="font-medium">{documentTypeLabels[selectedDocument.document_type]}</p>
                </div>
                <div>
                  <Label className="text-muted-foreground text-xs">Status</Label>
                  <Badge className={statusColors[selectedDocument.status]}>
                    {documentStatusLabels[selectedDocument.status]}
                  </Badge>
                </div>
                <div>
                  <Label className="text-muted-foreground text-xs">Miesiąc</Label>
                  <p className="font-medium">{selectedDocument.month}</p>
                </div>
              </div>
              
              {selectedDocument.ai_confidence && (
                <>
                  <div className="border-t pt-4">
                    <h4 className="font-medium mb-3 flex items-center gap-2">
                      <Bot className="h-4 w-4 text-primary" />
                      Dane rozpoznane przez AI
                      <Badge variant="outline" className="ml-auto">
                        Pewność: {Math.round(selectedDocument.ai_confidence * 100)}%
                      </Badge>
                    </h4>
                    <div className="grid grid-cols-2 gap-4">
                      {selectedDocument.ai_invoice_number && (
                        <div>
                          <Label className="text-muted-foreground text-xs">Numer faktury</Label>
                          <p className="font-medium">{selectedDocument.ai_invoice_number}</p>
                        </div>
                      )}
                      {selectedDocument.ai_contractor_name && (
                        <div>
                          <Label className="text-muted-foreground text-xs">Kontrahent</Label>
                          <p className="font-medium">{selectedDocument.ai_contractor_name}</p>
                        </div>
                      )}
                      {selectedDocument.ai_contractor_nip && (
                        <div>
                          <Label className="text-muted-foreground text-xs">NIP</Label>
                          <p className="font-medium">{selectedDocument.ai_contractor_nip}</p>
                        </div>
                      )}
                      {selectedDocument.ai_issue_date && (
                        <div>
                          <Label className="text-muted-foreground text-xs">Data wystawienia</Label>
                          <p className="font-medium">{formatDate(selectedDocument.ai_issue_date)}</p>
                        </div>
                      )}
                      {selectedDocument.ai_net_amount && (
                        <div>
                          <Label className="text-muted-foreground text-xs">Kwota netto</Label>
                          <p className="font-medium">{formatCurrency(selectedDocument.ai_net_amount)}</p>
                        </div>
                      )}
                      {selectedDocument.ai_vat_amount && (
                        <div>
                          <Label className="text-muted-foreground text-xs">VAT</Label>
                          <p className="font-medium">{formatCurrency(selectedDocument.ai_vat_amount)}</p>
                        </div>
                      )}
                      {selectedDocument.ai_gross_amount && (
                        <div>
                          <Label className="text-muted-foreground text-xs">Kwota brutto</Label>
                          <p className="font-medium">{formatCurrency(selectedDocument.ai_gross_amount)}</p>
                        </div>
                      )}
                      {selectedDocument.ai_category && (
                        <div>
                          <Label className="text-muted-foreground text-xs">Kategoria</Label>
                          <p className="font-medium">{selectedDocument.ai_category}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
              
              <div className="border-t pt-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-muted-foreground text-xs">Dodano przez</Label>
                    <p className="font-medium">{getUserById(selectedDocument.uploaded_by)?.name || '-'}</p>
                  </div>
                  <div>
                    <Label className="text-muted-foreground text-xs">Data dodania</Label>
                    <p className="font-medium">{formatDate(selectedDocument.created_at)}</p>
                  </div>
                  {selectedDocument.approved_by && (
                    <>
                      <div>
                        <Label className="text-muted-foreground text-xs">Zatwierdzono przez</Label>
                        <p className="font-medium">{getUserById(selectedDocument.approved_by)?.name || '-'}</p>
                      </div>
                      <div>
                        <Label className="text-muted-foreground text-xs">Data zatwierdzenia</Label>
                        <p className="font-medium">{formatDate(selectedDocument.approved_at)}</p>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            {selectedDocument && (selectedDocument.status === 'needs_approval' || selectedDocument.status === 'ai_recognized') && (
              <>
                <Button variant="outline" onClick={() => {
                  handleReject(selectedDocument)
                  setIsDetailDialogOpen(false)
                }}>
                  <XCircle className="h-4 w-4 mr-2" />
                  Odrzuć
                </Button>
                <Button onClick={() => {
                  handleApprove(selectedDocument)
                  setIsDetailDialogOpen(false)
                }}>
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Zatwierdź
                </Button>
              </>
            )}
            {selectedDocument && selectedDocument.status !== 'needs_approval' && selectedDocument.status !== 'ai_recognized' && (
              <Button variant="outline" onClick={() => setIsDetailDialogOpen(false)}>
                Zamknij
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
