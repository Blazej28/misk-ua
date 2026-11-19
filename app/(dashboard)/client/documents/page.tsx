'use client'

import { useState, useEffect } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { 
  FileText, 
  Upload, 
  Search, 
  MoreHorizontal, 
  Eye, 
  Download,
  Filter,
  Calendar,
  Building2,
  MessageSquare,
  Loader2,
  Phone,
  Clock,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  RotateCw,
} from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { toast } from 'sonner'

interface Document {
  id: string
  company_id: string
  file_name: string
  file_url: string
  file_type: string
  media_content_type?: string
  category: string
  status: string
  extracted_data?: Record<string, unknown>
  sender_phone?: string
  company_name?: string
  message_body?: string
  created_at: string
  updated_at: string
  source: string
  has_media?: boolean
}

export default function ClientDocumentsPage() {
  const { activeCompany } = useApp()
  const [documents, setDocuments] = useState<Document[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [previewDoc, setPreviewDoc] = useState<Document | null>(null)
  const [imageZoom, setImageZoom] = useState(100)
  const [imageRotation, setImageRotation] = useState(0)
  const [imageError, setImageError] = useState(false)
  const [migrating, setMigrating] = useState(false)
  const [filterStatus, setFilterStatus] = useState<string>('')
  const [filterCategory, setFilterCategory] = useState<string>('')
  const [filterSource, setFilterSource] = useState<string>('')
  const [filterDateFrom, setFilterDateFrom] = useState<string>('')
  const [filterDateTo, setFilterDateTo] = useState<string>('')
  const [showUploadModal, setShowUploadModal] = useState(false)
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([])
  const [uploading, setUploading] = useState(false)

  // Handle ?upload=1 parameter
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('upload') === '1') {
      setShowUploadModal(true)
      // Clean URL
      window.history.replaceState({}, '', '/client/documents')
    }
  }, [])

  // Pobierz dokumenty z bazy danych
  useEffect(() => {
    async function fetchDocuments() {
      if (!activeCompany) {
        setLoading(false)
        return
      }

      setLoading(true)
      try {
        // Spróbuj po company_id i po nazwie firmy
        const params = new URLSearchParams()
        if (activeCompany.id) params.set('companyId', activeCompany.id)
        if (activeCompany.name) params.set('companyName', activeCompany.name)

        const response = await fetch(`/api/documents?${params.toString()}`)
        const data = await response.json()

        if (data.success) {
          setDocuments(data.documents)
        } else {
          console.error('[v0] Failed to fetch documents:', data.error)
        }
      } catch (error) {
        console.error('[v0] Error fetching documents:', error)
      } finally {
        setLoading(false)
      }
    }

    fetchDocuments()
  }, [activeCompany])

  // Funkcja do migracji mediów z Twilio do Vercel Blob
  const migrateMedia = async () => {
    setMigrating(true)
    try {
      const response = await fetch('/api/migrate-media', { method: 'POST' })
      const data = await response.json()
      
      if (data.migrated > 0) {
        // Odśwież dokumenty po migracji
        const params = new URLSearchParams()
        if (activeCompany?.id) params.set('companyId', activeCompany.id)
        if (activeCompany?.name) params.set('companyName', activeCompany.name)
        
        const refreshResponse = await fetch(`/api/documents?${params.toString()}`)
        const refreshData = await refreshResponse.json()
        
        if (refreshData.success) {
          setDocuments(refreshData.documents)
          // Zamknij i otwórz ponownie podgląd jeśli był otwarty
          if (previewDoc) {
            const updatedDoc = refreshData.documents.find((d: Document) => d.id === previewDoc.id)
            if (updatedDoc) {
              setPreviewDoc(updatedDoc)
              setImageError(false)
            }
          }
        }
      }
    } catch (error) {
      console.error('[v0] Migration error:', error)
    } finally {
      setMigrating(false)
    }
  }

  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <Building2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <h2 className="text-xl font-semibold mb-2">Brak aktywnej firmy</h2>
          <p className="text-muted-foreground">Wybierz firmę z górnego paska</p>
        </div>
      </div>
    )
  }

  // Filter by search query and filters
  const filteredDocuments = documents.filter(doc => {
    const matchesSearch = 
      doc.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (doc.message_body && doc.message_body.toLowerCase().includes(searchQuery.toLowerCase()))
    
    const matchesStatus = !filterStatus || doc.status === filterStatus
    const matchesCategory = !filterCategory || doc.category === filterCategory
    const matchesSource = !filterSource || doc.source === filterSource
    
    let matchesDate = true
    if (filterDateFrom || filterDateTo) {
      const docDate = new Date(doc.created_at)
      if (filterDateFrom) {
        const fromDate = new Date(filterDateFrom)
        matchesDate = matchesDate && docDate >= fromDate
      }
      if (filterDateTo) {
        const toDate = new Date(filterDateTo)
        toDate.setHours(23, 59, 59, 999)
        matchesDate = matchesDate && docDate <= toDate
      }
    }
    
    return matchesSearch && matchesStatus && matchesCategory && matchesSource && matchesDate
  })

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'processed':
        return <Badge className="bg-green-100 text-green-700">Przetworzony</Badge>
      case 'pending':
        return <Badge className="bg-yellow-100 text-yellow-700">Oczekuje</Badge>
      case 'rejected':
        return <Badge className="bg-red-100 text-red-700">Odrzucony</Badge>
      case 'identified':
        return <Badge className="bg-blue-100 text-blue-700">Rozpoznany</Badge>
      case 'received_from_whatsapp':
        return <Badge className="bg-green-100 text-green-700">Odebrany z WhatsApp</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const getCategoryLabel = (category: string) => {
    const categories: Record<string, string> = {
      'invoice': 'Faktura',
      'receipt': 'Paragon',
      'contract': 'Umowa',
      'other': 'Inne',
      'unknown': 'Nieznany',
    }
    return categories[category] || category
  }

  const getSourceIcon = (source: string) => {
    if (source === 'whatsapp') {
      return <MessageSquare className="h-4 w-4 text-green-600" />
    }
    return <FileText className="h-4 w-4 text-muted-foreground" />
  }

  const openPreview = (doc: Document) => {
    setPreviewDoc(doc)
    setImageZoom(100)
    setImageRotation(0)
    setImageError(false)
  }

  const closePreview = () => {
    setPreviewDoc(null)
    setImageZoom(100)
    setImageRotation(0)
    setImageError(false)
  }

  const handleFileSelect = (files: FileList | null) => {
    if (!files) return
    setUploadedFiles(Array.from(files))
  }

  const handleUpload = async () => {
    if (uploadedFiles.length === 0) return
    if (!activeCompany) return

    setUploading(true)
    try {
      for (const file of uploadedFiles) {
        const formData = new FormData()
        formData.append('file', file)
        formData.append('companyId', activeCompany.id)
        formData.append('companyName', activeCompany.name)
        
        const response = await fetch('/api/documents/upload', {
          method: 'POST',
          body: formData,
        })
        
        const data = await response.json()
        
        if (!response.ok || !data.success) {
          throw new Error(data.error || 'Nie udało się przesłać dokumentu')
        }
        
        console.log('[v0] Document uploaded successfully:', data.document?.id)
      }
      
      // Success - show toast and reload
      toast.success(`Przesłano ${uploadedFiles.length} dokument(y)`)
      
      // Reset state
      setShowUploadModal(false)
      setUploadedFiles([])
      
      // Reload documents after short delay
      setTimeout(() => {
        window.location.reload()
      }, 500)
    } catch (error) {
      console.error('[v0] Upload error:', error)
      toast.error(error instanceof Error ? error.message : 'Nie udało się przesłać dokumentu')
    } finally {
      setUploading(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center">
          <Loader2 className="h-12 w-12 mx-auto text-muted-foreground mb-4 animate-spin" />
          <h2 className="text-xl font-semibold mb-2">Ładowanie dokumentów...</h2>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Moje dokumenty
          </h1>
          <p className="text-muted-foreground">
            Dokumenty firmy {activeCompany.name}
          </p>
        </div>
        
        <Button onClick={() => setShowUploadModal(true)}>
          <Upload className="h-4 w-4 mr-2" />
          Dodaj dokument
        </Button>
      </div>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Wszystkie dokumenty</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{documents.length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Przetworzone</CardTitle>
            <FileText className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {documents.filter(d => d.status === 'processed').length}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Oczekujące</CardTitle>
            <FileText className="h-4 w-4 text-yellow-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {documents.filter(d => d.status === 'pending' || d.status === 'identified').length}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters & Search */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Szukaj dokumentów..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
            
            {/* Active Filters */}
            <div className="flex flex-col md:flex-row gap-3 flex-wrap">
              <select 
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
              >
                <option value="">Wszystkie statusy</option>
                <option value="processed">Przetworzony</option>
                <option value="pending">Oczekuje</option>
                <option value="identified">Rozpoznany</option>
                <option value="rejected">Odrzucony</option>
              </select>

              <select 
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
              >
                <option value="">Wszystkie kategorie</option>
                <option value="invoice">Faktura</option>
                <option value="receipt">Paragon</option>
                <option value="contract">Umowa</option>
                <option value="other">Inne</option>
              </select>

              <select 
                value={filterSource}
                onChange={(e) => setFilterSource(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
              >
                <option value="">Wszystkie źródła</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="upload">Upload</option>
              </select>

              <input 
                type="date"
                value={filterDateFrom}
                onChange={(e) => setFilterDateFrom(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
                placeholder="Od"
              />

              <input 
                type="date"
                value={filterDateTo}
                onChange={(e) => setFilterDateTo(e.target.value)}
                className="px-3 py-2 rounded-md border bg-background text-sm"
                placeholder="Do"
              />

              {(filterStatus || filterCategory || filterSource || filterDateFrom || filterDateTo) && (
                <Button 
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFilterStatus('')
                    setFilterCategory('')
                    setFilterSource('')
                    setFilterDateFrom('')
                    setFilterDateTo('')
                  }}
                >
                  Wyczyść filtry
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Documents Table */}
      <Card>
        <CardContent className="pt-6">
          {filteredDocuments.length === 0 ? (
            <div className="text-center py-12">
              <FileText className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">Brak dokumentów</h3>
              <p className="text-muted-foreground mb-4">
                Nie znaleziono dokumentów dla tej firmy
              </p>
              <Button asChild>
                <a href="/client/documents?upload=1">
                  <Upload className="h-4 w-4 mr-2" />
                  Dodaj pierwszy dokument
                </a>
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Źródło</TableHead>
                  <TableHead>Nazwa / Opis</TableHead>
                  <TableHead>Kategoria</TableHead>
                  <TableHead>Data dodania</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDocuments.map((doc) => (
                  <TableRow 
                    key={doc.id} 
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => openPreview(doc)}
                  >
                    <TableCell>
                      {getSourceIcon(doc.source)}
                    </TableCell>
                    <TableCell className="font-medium">
                      <div className="flex flex-col">
                        <span>{doc.file_name}</span>
                        {doc.message_body && (
                          <span className="text-xs text-muted-foreground truncate max-w-[200px]">
                            {doc.message_body}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{getCategoryLabel(doc.category)}</TableCell>
                    <TableCell>{formatDate(doc.created_at)}</TableCell>
                    <TableCell>{getStatusBadge(doc.status)}</TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openPreview(doc)}>
                            <Eye className="h-4 w-4 mr-2" />
                            Podgląd
                          </DropdownMenuItem>
                          {doc.file_url && (
                            <DropdownMenuItem onClick={() => window.open(doc.file_url, '_blank')}>
                              <ExternalLink className="h-4 w-4 mr-2" />
                              Otwórz w nowej karcie
                            </DropdownMenuItem>
                          )}
                          {doc.file_url && (
                            <DropdownMenuItem 
                              onClick={() => {
                                const a = document.createElement('a')
                                a.href = doc.file_url
                                a.download = doc.file_name
                                document.body.appendChild(a)
                                a.click()
                                document.body.removeChild(a)
                              }}
                            >
                              <Download className="h-4 w-4 mr-2" />
                              Pobierz
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Modal podglądu dokumentu */}
      <Dialog open={!!previewDoc} onOpenChange={(open) => !open && closePreview()}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader className="flex-shrink-0">
            <DialogTitle className="flex items-center gap-2">
              {previewDoc?.source === 'whatsapp' && (
                <MessageSquare className="h-5 w-5 text-green-600" />
              )}
              {previewDoc?.file_name || 'Podgląd dokumentu'}
            </DialogTitle>
          </DialogHeader>
          
          {previewDoc && (
            <div className="flex-1 overflow-hidden flex flex-col gap-4">
              {/* Informacje o dokumencie */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-muted/50 rounded-lg flex-shrink-0">
                <div>
                  <p className="text-xs text-muted-foreground">Kategoria</p>
                  <p className="font-medium">{getCategoryLabel(previewDoc.category)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Status</p>
                  <div className="mt-1">{getStatusBadge(previewDoc.status)}</div>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Data dodania</p>
                  <p className="font-medium flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatDate(previewDoc.created_at)}
                  </p>
                </div>
                {previewDoc.sender_phone && (
                  <div>
                    <p className="text-xs text-muted-foreground">Nadawca</p>
                    <p className="font-medium flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      {previewDoc.sender_phone}
                    </p>
                  </div>
                )}
              </div>

              {/* Treść wiadomości (jeśli istnieje) */}
              {previewDoc.message_body && (
                <div className="p-4 bg-green-50 border border-green-200 rounded-lg flex-shrink-0">
                  <p className="text-xs text-green-700 mb-1 font-medium">Treść wiadomości WhatsApp:</p>
                  <p className="text-sm text-green-900">{previewDoc.message_body}</p>
                </div>
              )}

              {/* Kontrolki obrazu */}
              {previewDoc.file_url && (
                <div className="flex items-center justify-center gap-2 flex-shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageZoom(Math.max(25, imageZoom - 25))}
                    disabled={imageZoom <= 25}
                  >
                    <ZoomOut className="h-4 w-4" />
                  </Button>
                  <span className="text-sm text-muted-foreground min-w-[60px] text-center">
                    {imageZoom}%
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageZoom(Math.min(200, imageZoom + 25))}
                    disabled={imageZoom >= 200}
                  >
                    <ZoomIn className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageRotation((imageRotation + 90) % 360)}
                  >
                    <RotateCw className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => window.open(previewDoc.file_url, '_blank')}
                  >
                    <ExternalLink className="h-4 w-4 mr-1" />
                    Otwórz
                  </Button>
                </div>
              )}

              {/* Podgląd pliku (obraz lub PDF) */}
              {previewDoc.file_url ? (
                <div className="flex-1 overflow-auto bg-muted/30 rounded-lg flex items-center justify-center p-4 min-h-[300px]">
                  {previewDoc.file_type === 'pdf' || previewDoc.media_content_type === 'application/pdf' ? (
                    // PDF Preview
                    <div className="text-center">
                      <FileText className="h-20 w-20 mx-auto text-red-500 mb-4" />
                      <p className="text-lg font-medium mb-2">Dokument PDF</p>
                      <p className="text-sm text-muted-foreground mb-4">{previewDoc.file_name}</p>
                      <Button
                        variant="default"
                        onClick={() => window.open(previewDoc.file_url, '_blank')}
                      >
                        <ExternalLink className="h-4 w-4 mr-2" />
                        Otwórz PDF
                      </Button>
                    </div>
                  ) : !imageError ? (
                    // Image Preview
                    <img
                      src={previewDoc.file_url}
                      alt={previewDoc.file_name}
                      className="max-w-full h-auto object-contain transition-transform duration-200"
                      style={{
                        transform: `scale(${imageZoom / 100}) rotate(${imageRotation}deg)`,
                      }}
                      onError={() => setImageError(true)}
                    />
                  ) : (
                    // Error fallback with retry button
                    <div className="text-center">
                      <FileText className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                      <p className="text-muted-foreground mb-2">Nie można załadować podglądu</p>
                      <p className="text-sm text-muted-foreground mb-4 max-w-md">
                        Obraz jest przechowywany w Twilio i wymaga autoryzacji.
                        Sprawdź czy TWILIO_AUTH_TOKEN jest aktualny w ustawieniach projektu (Settings &gt; Vars).
                      </p>
                      <Button
                        variant="default"
                        onClick={migrateMedia}
                        disabled={migrating}
                      >
                        {migrating ? (
                          <>
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                            Migrowanie...
                          </>
                        ) : (
                          <>
                            <Download className="h-4 w-4 mr-2" />
                            Spróbuj ponownie
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center bg-muted/30 rounded-lg min-h-[300px]">
                  <div className="text-center">
                    <FileText className="h-16 w-16 mx-auto text-muted-foreground mb-4" />
                    <p className="text-muted-foreground">Brak załącznika</p>
                  </div>
                </div>
              )}

              {/* Dane wyekstrahowane (jeśli istnieją) */}
              {previewDoc.extracted_data && Object.keys(previewDoc.extracted_data).length > 0 && (
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg flex-shrink-0">
                  <p className="text-xs text-blue-700 mb-2 font-medium">Wyekstrahowane dane:</p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    {Object.entries(previewDoc.extracted_data).map(([key, value]) => (
                      <div key={key}>
                        <span className="text-blue-600">{key}:</span>{' '}
                        <span className="text-blue-900">{String(value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Upload Modal */}
      <Dialog open={showUploadModal} onOpenChange={setShowUploadModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj dokument</DialogTitle>
          </DialogHeader>
          
          <div className="space-y-4">
            {/* File Input */}
            <div className="border-2 border-dashed border-muted-foreground/25 rounded-lg p-8 text-center cursor-pointer hover:border-muted-foreground/50 transition"
              onClick={() => document.getElementById('fileInput')?.click()}
            >
              <Upload className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
              <p className="font-medium">Kliknij aby wybrać pliki</p>
              <p className="text-sm text-muted-foreground">Lub przeciągnij pliki tutaj</p>
              <input
                id="fileInput"
                type="file"
                multiple
                hidden
                onChange={(e) => handleFileSelect(e.target.files)}
                accept="image/*,.pdf,.doc,.docx"
              />
            </div>

            {/* Selected Files */}
            {uploadedFiles.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Wybrane pliki:</p>
                <div className="space-y-1">
                  {uploadedFiles.map((file) => (
                    <div key={file.name} className="text-sm text-muted-foreground flex items-center gap-2">
                      <FileText className="h-4 w-4" />
                      {file.name}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-2">
              <Button 
                className="flex-1"
                onClick={handleUpload}
                disabled={uploadedFiles.length === 0 || uploading}
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Wysyłanie...
                  </>
                ) : (
                  'Wyślij dokumenty'
                )}
              </Button>
              <Button 
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setShowUploadModal(false)
                  setUploadedFiles([])
                }}
                disabled={uploading}
              >
                Anuluj
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
