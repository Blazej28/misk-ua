'use client'

import { useState, useEffect } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import Link from 'next/link'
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { 
  FileText, 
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
  FolderOpen,
  Image as ImageIcon,
  FileQuestion,
} from 'lucide-react'
import { formatDate } from '@/lib/utils'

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

export default function AllDocumentsPage() {
  const { viewMode, activeCompany } = useApp()
  const [documents, setDocuments] = useState<Document[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [previewDoc, setPreviewDoc] = useState<Document | null>(null)
  const [imageZoom, setImageZoom] = useState(100)
  const [imageRotation, setImageRotation] = useState(0)
  const [imageError, setImageError] = useState(false)
  const [selectedCompany, setSelectedCompany] = useState<string>('all')
  const [selectedType, setSelectedType] = useState<string>('all')
  // Zakres: domyślnie tylko wybrana firma; „Wszystkie moje firmy” to firmy, w których jesteś członkiem
  const [scope, setScope] = useState<'company' | 'mine'>('company')
  const activeCompanyId = activeCompany?.id ?? null

  // Przy zmianie firmy wracamy do widoku tej firmy
  useEffect(() => {
    setScope('company')
    setSelectedCompany('all')
  }, [activeCompanyId])

  useEffect(() => {
    let cancelled = false
    async function fetchDocuments() {
      if (scope === 'company' && !activeCompanyId) {
        setDocuments([])
        setLoading(false)
        return
      }
      setLoading(true)
      setDocuments([])
      try {
        const url = scope === 'mine'
          ? '/api/documents?allCompanies=true'
          : `/api/documents?companyId=${encodeURIComponent(activeCompanyId!)}`
        const response = await fetch(url)
        const data = await response.json()

        if (cancelled) return
        if (data.success) {
          setDocuments(data.documents)
        } else {
          console.error('[v0] Failed to fetch documents:', data.error)
        }
      } catch (error) {
        console.error('[v0] Error fetching documents:', error)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    fetchDocuments()
    return () => {
      cancelled = true
    }
  }, [scope, activeCompanyId])

  // Filtruj dokumenty
  const filteredDocuments = documents.filter(doc => {
    const matchesSearch = !searchQuery || 
      doc.file_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.company_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      doc.sender_phone?.includes(searchQuery) ||
      doc.message_body?.toLowerCase().includes(searchQuery.toLowerCase())
    
    const matchesCompany = selectedCompany === 'all' || doc.company_id === selectedCompany || doc.company_name === selectedCompany
    const matchesType = selectedType === 'all' || 
      (selectedType === 'image' && doc.file_type === 'image') ||
      (selectedType === 'pdf' && doc.file_type === 'pdf') ||
      (selectedType === 'text' && !doc.has_media)
    
    return matchesSearch && matchesCompany && matchesType
  })

  // Grupuj dokumenty po firmach
  const documentsByCompany = filteredDocuments.reduce((acc, doc) => {
    const companyName = doc.company_name || 'Nieprzypisane'
    if (!acc[companyName]) {
      acc[companyName] = []
    }
    acc[companyName].push(doc)
    return acc
  }, {} as Record<string, Document[]>)

  // Statystyki
  const stats = {
    total: documents.length,
    withMedia: documents.filter(d => d.has_media).length,
    textOnly: documents.filter(d => !d.has_media).length,
    companies: new Set(documents.map(d => d.company_name).filter(Boolean)).size,
  }

  // Reset preview state when opening new document
  const openPreview = (doc: Document) => {
    setPreviewDoc(doc)
    setImageZoom(100)
    setImageRotation(0)
    setImageError(false)
  }

  const getFileIcon = (doc: Document) => {
    if (doc.file_type === 'image') return <ImageIcon className="h-4 w-4" />
    if (doc.file_type === 'pdf') return <FileText className="h-4 w-4" />
    if (!doc.has_media) return <MessageSquare className="h-4 w-4" />
    return <FileQuestion className="h-4 w-4" />
  }

  // Unikalne firmy z dokumentów
  const uniqueCompanies = Array.from(new Set(documents.map(d => d.company_name).filter(Boolean)))

  if (viewMode === 'client') {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            Ta strona jest dostępna tylko dla księgowych.
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Wszystkie dokumenty</h1>
          <p className="text-muted-foreground">
            {scope === 'mine'
              ? 'Dokumenty przysłane przez WhatsApp do wszystkich Twoich firm'
              : `Dokumenty przysłane przez WhatsApp do firmy ${activeCompany?.name ?? ''}`}
          </p>
        </div>
        <Button asChild>
          <Link href="/client/documents">Dodaj dokument do firmy</Link>
        </Button>
      </div>

      {/* Statystyki */}
      <div className={`grid gap-4 ${scope === 'mine' ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Łącznie dokumentów</CardTitle>
            <FolderOpen className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Ze zdjęciami</CardTitle>
            <ImageIcon className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.withMedia}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Tylko tekst</CardTitle>
            <MessageSquare className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.textOnly}</div>
          </CardContent>
        </Card>
        {scope === 'mine' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Firm</CardTitle>
            <Building2 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.companies}</div>
          </CardContent>
        </Card>
        )}
      </div>

      {/* Filtry */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap gap-4">
            <div className="flex-1 min-w-[200px]">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Szukaj po nazwie, firmie, numerze telefonu..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
            <Select
              value={scope}
              onValueChange={v => {
                setScope(v as 'company' | 'mine')
                setSelectedCompany('all')
              }}
            >
              <SelectTrigger className="w-[220px]">
                <Building2 className="h-4 w-4 mr-2 shrink-0" />
                <SelectValue placeholder="Zakres" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="company">Tylko ta firma</SelectItem>
                <SelectItem value="mine">Wszystkie moje firmy</SelectItem>
              </SelectContent>
            </Select>
            {scope === 'mine' && uniqueCompanies.length > 1 && (
              <Select value={selectedCompany} onValueChange={setSelectedCompany}>
                <SelectTrigger className="w-[200px]">
                  <Building2 className="h-4 w-4 mr-2 shrink-0" />
                  <SelectValue placeholder="Firma" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Każda z moich firm</SelectItem>
                  {uniqueCompanies.map(company => (
                    <SelectItem key={company} value={company!}>{company}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Select value={selectedType} onValueChange={setSelectedType}>
              <SelectTrigger className="w-[150px]">
                <Filter className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Typ" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie typy</SelectItem>
                <SelectItem value="image">Zdjęcia</SelectItem>
                <SelectItem value="pdf">PDF</SelectItem>
                <SelectItem value="text">Tylko tekst</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Lista dokumentów */}
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <FolderOpen className="h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium">Brak dokumentów</h3>
              <p className="text-sm text-muted-foreground mt-1">
                {searchQuery || selectedCompany !== 'all' || selectedType !== 'all'
                  ? 'Nie znaleziono dokumentów pasujących do filtrów'
                  : scope === 'company'
                    ? 'Ta firma nie przysłała jeszcze żadnych dokumentów przez WhatsApp'
                    : 'Klienci nie przysłali jeszcze żadnych dokumentów przez WhatsApp'}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Dokument</TableHead>
                  {scope === 'mine' && <TableHead>Firma</TableHead>}
                  <TableHead>Nadawca</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredDocuments.map((doc) => (
                  <TableRow key={doc.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
                          {getFileIcon(doc)}
                        </div>
                        <div>
                          <div className="font-medium line-clamp-1">{doc.file_name}</div>
                          {doc.message_body && (
                            <div className="text-xs text-muted-foreground line-clamp-1">
                              {doc.message_body}
                            </div>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    {scope === 'mine' && (
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-muted-foreground" />
                        <span>{doc.company_name || 'Nieprzypisane'}</span>
                      </div>
                    </TableCell>
                    )}
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Phone className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm">{doc.sender_phone || '-'}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Clock className="h-4 w-4" />
                        {formatDate(doc.created_at)}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {doc.has_media && doc.file_url && (
                            <>
                              <DropdownMenuItem onClick={() => openPreview(doc)}>
                                <Eye className="h-4 w-4 mr-2" />
                                Podgląd
                              </DropdownMenuItem>
                              <DropdownMenuItem asChild>
                                <a 
                                  href={doc.file_url} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className="flex items-center"
                                >
                                  <ExternalLink className="h-4 w-4 mr-2" />
                                  Otwórz w nowej karcie
                                </a>
                              </DropdownMenuItem>
                              <DropdownMenuItem asChild>
                                <a 
                                  href={doc.file_url} 
                                  download={doc.file_name}
                                  className="flex items-center"
                                >
                                  <Download className="h-4 w-4 mr-2" />
                                  Pobierz
                                </a>
                              </DropdownMenuItem>
                            </>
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

      {/* Dialog podglądu */}
      <Dialog open={!!previewDoc} onOpenChange={() => setPreviewDoc(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {previewDoc && getFileIcon(previewDoc)}
              {previewDoc?.file_name}
            </DialogTitle>
          </DialogHeader>
          
          {previewDoc && (
            <div className="space-y-4">
              {/* Metadane */}
              <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
                <div className="flex items-center gap-1">
                  <Building2 className="h-4 w-4" />
                  {previewDoc.company_name || 'Nieprzypisane'}
                </div>
                <div className="flex items-center gap-1">
                  <Phone className="h-4 w-4" />
                  {previewDoc.sender_phone || '-'}
                </div>
                <div className="flex items-center gap-1">
                  <Calendar className="h-4 w-4" />
                  {formatDate(previewDoc.created_at)}
                </div>
              </div>

              {/* Treść wiadomości */}
              {previewDoc.message_body && (
                <div className="p-3 bg-muted rounded-lg">
                  <div className="text-xs text-muted-foreground mb-1">Treść wiadomości:</div>
                  <div className="text-sm">{previewDoc.message_body}</div>
                </div>
              )}

              {/* Kontrolki zoom dla obrazów */}
              {previewDoc.file_type === 'image' && previewDoc.file_url && (
                <div className="flex items-center justify-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageZoom(z => Math.max(25, z - 25))}
                  >
                    <ZoomOut className="h-4 w-4" />
                  </Button>
                  <span className="text-sm w-16 text-center">{imageZoom}%</span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageZoom(z => Math.min(200, z + 25))}
                  >
                    <ZoomIn className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setImageRotation(r => (r + 90) % 360)}
                  >
                    <RotateCw className="h-4 w-4" />
                  </Button>
                </div>
              )}

              {/* Podgląd pliku */}
              <div className="overflow-auto max-h-[50vh] flex items-center justify-center bg-muted/50 rounded-lg p-4">
                {previewDoc.file_type === 'image' && previewDoc.file_url ? (
                  imageError ? (
                    <div className="text-center py-8">
                      <FileQuestion className="h-12 w-12 mx-auto text-muted-foreground mb-2" />
                      <p className="text-sm text-muted-foreground">Nie można załadować obrazu</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        asChild
                      >
                        <a href={previewDoc.file_url} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="h-4 w-4 mr-2" />
                          Otwórz w nowej karcie
                        </a>
                      </Button>
                    </div>
                  ) : (
                    <img
                      src={previewDoc.file_url}
                      alt={previewDoc.file_name}
                      className="max-w-full h-auto transition-transform"
                      style={{
                        transform: `scale(${imageZoom / 100}) rotate(${imageRotation}deg)`,
                      }}
                      onError={() => setImageError(true)}
                    />
                  )
                ) : previewDoc.file_type === 'pdf' && previewDoc.file_url ? (
                  <iframe
                    src={previewDoc.file_url}
                    className="w-full h-[50vh] border-0"
                    title={previewDoc.file_name}
                  />
                ) : (
                  <div className="text-center py-8">
                    <MessageSquare className="h-12 w-12 mx-auto text-muted-foreground mb-2" />
                    <p className="text-sm text-muted-foreground">Wiadomość tekstowa bez załącznika</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
