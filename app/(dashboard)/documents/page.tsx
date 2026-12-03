'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { handOverToImport, IMPORT_PATH, isZipFile } from '@/lib/import/pending-files'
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
  Loader2,
  ExternalLink,
  File,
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
import { toast } from 'sonner'
import { useFileDrop } from '@/lib/files/use-file-drop'
import { withEffectiveMime } from '@/lib/files/mime'
import { currentMonth, recentMonths } from '@/lib/months'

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

// Max file size: 15MB
const MAX_FILE_SIZE = 15 * 1024 * 1024

// Allowed file extensions and MIME types
const ALLOWED_EXTENSIONS = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.csv,.zip'
const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/msword',
  'application/vnd.ms-excel',
]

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
  const [monthFilter, setMonthFilter] = useState<string>(() => currentMonth())
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [isDetailDialogOpen, setIsDetailDialogOpen] = useState(false)
  const [selectedDocument, setSelectedDocument] = useState<Document | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  
  // File input ref
  const fileInputRef = useRef<HTMLInputElement>(null)
  
  // Form state
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [newDocument, setNewDocument] = useState({
    document_type: 'cost_invoice' as DocumentType,
    file_name: '',
    description: '',
  })
  
  // Database documents state
  const [dbDocuments, setDbDocuments] = useState<Document[]>([])
  const [isLoadingDb, setIsLoadingDb] = useState(false)
  
  // Fetch documents from database
  const fetchDbDocuments = useCallback(async () => {
    if (!activeCompany?.id) return
    
    setIsLoadingDb(true)
    try {
      const response = await fetch(`/api/documents/list?companyId=${activeCompany.id}`)
      if (response.ok) {
        const data = await response.json()
        if (data.success && data.documents) {
          setDbDocuments(data.documents)
        }
      }
    } catch (error) {
      console.error('[documents] Error fetching from database:', error)
    } finally {
      setIsLoadingDb(false)
    }
  }, [activeCompany?.id])
  
  // Fetch documents on mount and when company changes
  useEffect(() => {
    fetchDbDocuments()
  }, [fetchDbDocuments])
  
  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć dokumenty</p>
      </div>
    )
  }
  
  // Combine mock documents with database documents
  const mockDocuments = getCompanyDocuments(activeCompany.id, monthFilter === 'all' ? undefined : monthFilter)
  const documents = [...dbDocuments, ...mockDocuments]
  
  const filteredDocuments = documents.filter(doc => {
    const matchesSearch = doc.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.ai_contractor_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.ai_invoice_number?.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === 'all' || doc.status === statusFilter
    const matchesType = typeFilter === 'all' || doc.document_type === typeFilter
    return matchesSearch && matchesStatus && matchesType
  })
  
  // Handle file selection
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => pickFile(e.target.files?.[0])

  const pickFile = (raw: File | undefined) => {
    // Typ z rozszerzenia, gdy przeglądarka (Safari przy przeciąganiu) poda pusty
    const file = raw ? withEffectiveMime(raw, ALLOWED_MIME_TYPES) : undefined
    setFileError(null)
    // ZIP z fakturami (np. „Pobierz ZIP” z fakturowo.pl) to historia faktur: otwieramy import z innego programu
    if (file && isZipFile(file)) {
      handOverToImport([file])
      router.push(IMPORT_PATH)
      return
    }
    
    if (!file) {
      setSelectedFile(null)
      return
    }
    
    // Validate file size
    if (file.size > MAX_FILE_SIZE) {
      setFileError('Plik jest za duży. Maksymalny rozmiar to 15 MB.')
      setSelectedFile(null)
      return
    }
    
    // Validate MIME type
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setFileError('Ten typ pliku nie jest obsługiwany.')
      setSelectedFile(null)
      return
    }
    
    setSelectedFile(file)
    
    // Auto-fill document name if empty
    if (!newDocument.file_name) {
      setNewDocument(prev => ({ ...prev, file_name: file.name }))
    }
  }
  
  const fileDrop = useFileDrop(files => pickFile(files[0]))

  // Format file size
  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  
  // Handle document upload
  const handleAddDocument = async () => {
    console.log('[v0] handleAddDocument called')
    
    if (!selectedFile) {
      console.log('[v0] No file selected')
      setFileError('Wybierz plik przed dodaniem dokumentu.')
      return
    }
    
    if (!activeCompany?.id) {
      console.log('[v0] No active company')
      toast.error('Wybierz firmę przed dodaniem dokumentu.')
      return
    }
    
    console.log('[v0] Starting upload for file:', selectedFile.name)
    setIsUploading(true)
    
    try {
      const formData = new FormData()
      formData.append('file', selectedFile)
      formData.append('companyId', activeCompany.id)
      formData.append('documentName', newDocument.file_name || selectedFile.name)
      formData.append('documentType', newDocument.document_type)
      formData.append('description', newDocument.description)
      formData.append('uploadedBy', currentUser?.id || '')
      formData.append('month', monthFilter === 'all' ? currentMonth() : monthFilter)
      
      const response = await fetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      })
      
      const result = await response.json()
      
      if (!response.ok || !result.success) {
        throw new Error(result.error || 'Nie udało się dodać dokumentu.')
      }
      
      // Success - refresh documents list
      await fetchDbDocuments()
      
      // Also add to mock store for immediate UI update
      if (result.document) {
        addActivityLog({
          company_id: activeCompany.id,
          user_id: currentUser?.id || '',
          action: 'document_uploaded',
          description: `Dodano dokument: ${newDocument.file_name || selectedFile.name}`,
          related_entity_type: 'document',
          related_entity_id: result.document.id,
        })
      }
      
      // Reset form and close dialog
      setSelectedFile(null)
      setFileError(null)
      setNewDocument({ document_type: 'cost_invoice', file_name: '', description: '' })
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      setIsAddDialogOpen(false)
      
      toast.success('Dokument został dodany.')
      
    } catch (error) {
      console.error('[v0] Upload error:', error)
      toast.error(error instanceof Error ? error.message : 'Nie udało się dodać dokumentu.')
    } finally {
      setIsUploading(false)
    }
  }
  
  const handleApprove = (doc: Document) => {
    updateDocument(doc.id, { 
      status: 'approved', 
      approved_by: currentUser?.id || '', 
      approved_at: new Date().toISOString() 
    })
    
    addActivityLog({
      company_id: activeCompany.id,
      user_id: currentUser?.id || '',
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
      user_id: currentUser?.id || '',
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
  
  // Open document in new tab
  const handleOpenDocument = (doc: Document) => {
    const url = doc.file_url || doc.file_path
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer')
    } else {
      toast.error('Dokument nie ma przypisanego pliku.')
    }
  }
  
  // Download document
  const handleDownloadDocument = async (doc: Document) => {
    const url = doc.file_url || doc.file_path
    if (!url) {
      toast.error('Dokument nie ma przypisanego pliku.')
      return
    }
    
    try {
      const response = await fetch(url)
      const blob = await response.blob()
      const downloadUrl = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = downloadUrl
      a.download = doc.file_name || 'dokument'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(downloadUrl)
    } catch (error) {
      console.error('[documents] Download error:', error)
      toast.error('Nie udało się pobrać dokumentu.')
    }
  }
  
  const formatCurrency = (amount?: number) => {
    if (!amount) return '-'
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  const formatDate = (date?: string) => {
    if (!date) return '-'
    return new Date(date).toLocaleDateString('pl-PL')
  }
  
  // Reset form when dialog closes
  const handleDialogOpenChange = (open: boolean) => {
    setIsAddDialogOpen(open)
    if (!open) {
      setSelectedFile(null)
      setFileError(null)
      setNewDocument({ document_type: 'cost_invoice', file_name: '', description: '' })
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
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
                {recentMonths(12).map(m => (
                  <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                ))}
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
                    {isLoadingDb ? (
                      <div className="flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Ładowanie dokumentów...
                      </div>
                    ) : (
                      'Brak dokumentów do wyświetlenia'
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                filteredDocuments.map((doc) => {
                  const StatusIcon = statusIcons[doc.status]
                  const uploader = getUserById(doc.uploaded_by)
                  const hasFile = !!(doc.file_url || doc.file_path)
                  
                  return (
                    <TableRow 
                      key={doc.id} 
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => openDetail(doc)}
                    >
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          {doc.file_name.endsWith('.pdf') || doc.mime_type === 'application/pdf' ? (
                            <FileText className="h-4 w-4 text-red-500" />
                          ) : doc.mime_type?.startsWith('image/') ? (
                            <ImageIcon className="h-4 w-4 text-blue-500" />
                          ) : (
                            <File className="h-4 w-4 text-gray-500" />
                          )}
                          <span className="truncate max-w-[200px]">{doc.file_name}</span>
                          {hasFile && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 opacity-0 group-hover:opacity-100"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleOpenDocument(doc)
                              }}
                            >
                              <ExternalLink className="h-3 w-3" />
                            </Button>
                          )}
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
                          {doc.ai_contractor_name || doc.ai_category || doc.description || '-'}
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
                            {hasFile && (
                              <>
                                <DropdownMenuItem onClick={() => handleOpenDocument(doc)}>
                                  <ExternalLink className="h-4 w-4 mr-2" />
                                  Otwórz
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleDownloadDocument(doc)}>
                                  <Download className="h-4 w-4 mr-2" />
                                  Pobierz
                                </DropdownMenuItem>
                              </>
                            )}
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
      <Dialog open={isAddDialogOpen} onOpenChange={handleDialogOpenChange}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>Dodaj dokument</DialogTitle>
            <DialogDescription>
              Dodaj nowy dokument do firmy {activeCompany.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* File Input */}
            <div className="space-y-2">
              <Label htmlFor="file">Plik</Label>
              <div 
                className={`
                  border-2 border-dashed rounded-lg p-6 text-center cursor-pointer
                  transition-colors hover:border-primary/50 hover:bg-muted/50
                  ${selectedFile || fileDrop.dragging ? 'border-primary bg-primary/5' : 'border-muted-foreground/25'}
                  ${fileError ? 'border-red-500 bg-red-50' : ''}
                `}
                onClick={() => fileInputRef.current?.click()}
                {...fileDrop.bind}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  id="file"
                  className="hidden"
                  accept={ALLOWED_EXTENSIONS}
                  onChange={handleFileSelect}
                />
                {selectedFile ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-center gap-2 text-primary">
                      <FileCheck className="h-8 w-8" />
                    </div>
                    <p className="font-medium text-sm">{selectedFile.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatFileSize(selectedFile.size)} • {selectedFile.type || 'Nieznany typ'}
                    </p>
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedFile(null)
                        setFileError(null)
                        if (fileInputRef.current) {
                          fileInputRef.current.value = ''
                        }
                      }}
                    >
                      Zmień plik
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Upload className="h-8 w-8 mx-auto text-muted-foreground" />
                    <p className="text-sm font-medium">{fileDrop.dragging ? 'Upuść plik tutaj' : 'Kliknij albo przeciągnij tutaj plik'}</p>
                    <p className="text-xs text-muted-foreground">
                      Obsługiwane formaty: PDF, JPG, PNG, DOCX, XLSX, CSV
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Maksymalny rozmiar: 15 MB
                    </p>
                  </div>
                )}
              </div>
              {fileError && (
                <p className="text-sm text-red-600 flex items-center gap-1">
                  <AlertTriangle className="h-4 w-4" />
                  {fileError}
                </p>
              )}
            </div>
            
            {/* Document Name */}
            <div className="space-y-2">
              <Label htmlFor="file_name">Nazwa dokumentu</Label>
              <Input
                id="file_name"
                placeholder="np. Faktura kosztowa - styczeń 2026"
                value={newDocument.file_name}
                onChange={(e) => setNewDocument(prev => ({ ...prev, file_name: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">
                Nazwa wyświetlana na liście. Pozostaw pustą, aby użyć nazwy pliku.
              </p>
            </div>
            
            {/* Document Type */}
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
            
            {/* Description */}
            <div className="space-y-2">
              <Label htmlFor="description">Opis (opcjonalnie)</Label>
              <Textarea
                id="description"
                placeholder="Dodatkowy opis dokumentu..."
                value={newDocument.description}
                onChange={(e) => setNewDocument(prev => ({ ...prev, description: e.target.value }))}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleDialogOpenChange(false)} disabled={isUploading}>
              Anuluj
            </Button>
            <Button onClick={handleAddDocument} disabled={!selectedFile || isUploading}>
              {isUploading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Dodawanie...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 mr-2" />
                  Dodaj dokument
                </>
              )}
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
                {selectedDocument.description && (
                  <div className="col-span-2">
                    <Label className="text-muted-foreground text-xs">Opis</Label>
                    <p className="font-medium">{selectedDocument.description}</p>
                  </div>
                )}
                {(selectedDocument.file_url || selectedDocument.file_path) && (
                  <div className="col-span-2">
                    <Label className="text-muted-foreground text-xs">Plik</Label>
                    <div className="flex gap-2 mt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenDocument(selectedDocument)}
                      >
                        <ExternalLink className="h-4 w-4 mr-2" />
                        Otwórz
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDownloadDocument(selectedDocument)}
                      >
                        <Download className="h-4 w-4 mr-2" />
                        Pobierz
                      </Button>
                    </div>
                  </div>
                )}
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
