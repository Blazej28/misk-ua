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
  Image,
  Loader2
} from 'lucide-react'
import { formatDate } from '@/lib/utils'

interface Document {
  id: string
  company_id: string
  file_name: string
  file_url: string
  file_type: string
  category: string
  status: string
  extracted_data?: Record<string, unknown>
  sender_phone?: string
  company_name?: string
  message_body?: string
  created_at: string
  updated_at: string
  source: string
}

export default function ClientDocumentsPage() {
  const { activeCompany } = useApp()
  const [documents, setDocuments] = useState<Document[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')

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

  // Filter by search query
  const filteredDocuments = documents.filter(doc =>
    doc.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    doc.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (doc.message_body && doc.message_body.toLowerCase().includes(searchQuery.toLowerCase()))
  )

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
        
        <Button>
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
            <Button variant="outline">
              <Filter className="h-4 w-4 mr-2" />
              Filtry
            </Button>
            <Button variant="outline">
              <Calendar className="h-4 w-4 mr-2" />
              Data
            </Button>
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
              <Button>
                <Upload className="h-4 w-4 mr-2" />
                Dodaj pierwszy dokument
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
                  <TableRow key={doc.id}>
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
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {doc.file_url && (
                            <DropdownMenuItem onClick={() => window.open(doc.file_url, '_blank')}>
                              <Eye className="h-4 w-4 mr-2" />
                              Podgląd
                            </DropdownMenuItem>
                          )}
                          {doc.file_url && (
                            <DropdownMenuItem>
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
    </div>
  )
}
