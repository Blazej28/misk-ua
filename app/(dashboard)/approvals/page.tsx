'use client'

import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { 
  CheckSquare,
  FileCheck,
  FileText,
  MessageSquare,
  FileQuestion,
  Bot,
  Receipt,
  Building2,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Filter,
  Eye,
  ArrowRight,
  User,
  Sparkles,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import { Textarea } from '@/components/ui/textarea'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import { mockDocuments } from '@/lib/mock-data'
import { toast } from 'sonner'
import Image from 'next/image'
import type { Approval } from '@/lib/types'

const approvalTypeLabels: Record<string, string> = {
  document: 'Dokument',
  draft_invoice: 'Faktura robocza',
  client_question: 'Pytanie klienta',
  unreadable_document: 'Nieczytelny dokument',
  tax_matter: 'Sprawa podatkowa',
  ai_handoff: 'Przekazane przez AI',
}

const priorityLabels: Record<string, string> = {
  low: 'Niski',
  medium: 'Średni',
  high: 'Wysoki',
  urgent: 'Pilny',
}

const priorityColors: Record<string, string> = {
  low: 'bg-gray-50 text-gray-600',
  medium: 'bg-blue-50 text-blue-600',
  high: 'bg-amber-50 text-amber-600',
  urgent: 'bg-red-50 text-red-600',
}

const approvalTypeIcons: Record<string, typeof FileCheck> = {
  document: FileCheck,
  draft_invoice: FileText,
  client_question: MessageSquare,
  unreadable_document: FileQuestion,
  tax_matter: Receipt,
  ai_handoff: Bot,
}

export default function ApprovalsPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { viewMode } = useApp()
  const { approvals, companies, users, updateApproval } = useDataStore()
  const [selectedApproval, setSelectedApproval] = useState<Approval | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)

  useEffect(() => {
    const approvalId = searchParams.get('approvalId')
    if (approvalId) {
      const found = approvals.find(a => a.id === approvalId)
      if (found) setSelectedApproval(found)
    }
  }, [searchParams, approvals])
  const [note, setNote] = useState('')
  
  const getCompanyById = (id: string) => companies.find(c => c.id === id)
  const getUserById = (id: string) => users.find(u => u.id === id)
  const getDocumentById = (id: string | undefined) => id ? mockDocuments.find(d => d.id === id) : undefined
  
  // Filter approvals
  const pendingApprovals = approvals.filter(a => a.status === 'pending' || a.status === 'new' || a.status === 'in_progress')
  const completedApprovals = approvals.filter(a => a.status === 'approved' || a.status === 'rejected' || a.status === 'closed')
  
  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'new':
      case 'pending':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Nowe</Badge>
      case 'in_progress':
        return <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">W trakcie</Badge>
      case 'needs_data':
        return <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">Wymaga danych</Badge>
      case 'approved':
        return <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">Zatwierdzone</Badge>
      case 'rejected':
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200">Odrzucone</Badge>
      case 'closed':
        return <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200">Zamknięte</Badge>
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }
  
  const openDetail = (approval: Approval) => {
    // For draft invoices, navigate to the invoice detail page
    if (approval.approval_type === 'draft_invoice' && approval.related_invoice_id) {
      router.push(`/invoices/${approval.related_invoice_id}`)
      return
    }
    setSelectedApproval(approval)
    setNote('')
    setIsDetailOpen(true)
  }
  
  const handleApprove = () => {
    if (!selectedApproval) return
    
    updateApproval(selectedApproval.id, { 
      status: 'approved',
      resolved_at: new Date().toISOString(),
    })
    
    toast.success('Sprawa została zatwierdzona', {
      description: selectedApproval.title,
    })
    
    setIsDetailOpen(false)
    setSelectedApproval(null)
    setNote('')
  }
  
  const handleReject = () => {
    if (!selectedApproval) return
    
    updateApproval(selectedApproval.id, { 
      status: 'rejected',
      resolved_at: new Date().toISOString(),
    })
    
    toast.error('Sprawa została odrzucona', {
      description: selectedApproval.title,
    })
    
    setIsDetailOpen(false)
    setSelectedApproval(null)
    setNote('')
  }
  
  const renderApprovalRow = (approval: Approval) => {
    const company = getCompanyById(approval.company_id)
    const user = getUserById(approval.user_id)
    const Icon = approvalTypeIcons[approval.approval_type] || FileCheck
    
    return (
      <TableRow key={approval.id} className="cursor-pointer hover:bg-muted/50" onClick={() => openDetail(approval)}>
        <TableCell>
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg ${priorityColors[approval.priority]}`}>
              <Icon className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="font-medium">{approval.title}</p>
                {approval.ai_generated && (
                  <Badge variant="outline" className="bg-indigo-50 text-indigo-600 border-indigo-200 text-xs">
                    <Sparkles className="h-3 w-3 mr-1" />
                    AI
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground truncate max-w-[300px]">
                {approval.description}
              </p>
            </div>
          </div>
        </TableCell>
        <TableCell>
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" />
            {company?.name || '-'}
          </div>
        </TableCell>
        <TableCell>
          <div className="flex items-center gap-2">
            <User className="h-4 w-4 text-muted-foreground" />
            {user?.name || 'System'}
          </div>
        </TableCell>
        <TableCell>
          <Badge variant="outline" className="text-xs">
            {approvalTypeLabels[approval.approval_type] || approval.approval_type}
          </Badge>
        </TableCell>
        <TableCell>
          <Badge variant="outline" className={`text-xs ${priorityColors[approval.priority]}`}>
            {priorityLabels[approval.priority] || approval.priority}
          </Badge>
        </TableCell>
        <TableCell>
          {getStatusBadge(approval.status)}
        </TableCell>
        <TableCell className="text-muted-foreground text-sm">
          {new Date(approval.created_at).toLocaleDateString('pl-PL')}
        </TableCell>
        <TableCell>
          <Button variant="ghost" size="sm">
            <Eye className="h-4 w-4 mr-1" />
            Otwórz
          </Button>
        </TableCell>
      </TableRow>
    )
  }
  
  if (viewMode !== 'accountant') {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Ta strona jest dostępna tylko dla księgowych.</p>
      </div>
    )
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <CheckSquare className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Kolejka do zatwierdzenia
            </h1>
          </div>
          <p className="text-muted-foreground">
            Dokumenty, faktury i sprawy wymagające decyzji księgowej
          </p>
        </div>
        
        <Button variant="outline" size="sm">
          <Filter className="h-4 w-4 mr-2" />
          Filtruj
        </Button>
      </div>
      
      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50">
                <FileCheck className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Dokumenty</p>
                <p className="text-xl font-bold">
                  {pendingApprovals.filter(a => a.approval_type === 'document').length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-50">
                <FileText className="h-5 w-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Faktury robocze</p>
                <p className="text-xl font-bold">
                  {pendingApprovals.filter(a => a.approval_type === 'draft_invoice').length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-50">
                <MessageSquare className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Pytania klientów</p>
                <p className="text-xl font-bold">
                  {pendingApprovals.filter(a => a.approval_type === 'client_question').length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-indigo-50">
                <Bot className="h-5 w-5 text-indigo-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Przekazane przez AI</p>
                <p className="text-xl font-bold">
                  {pendingApprovals.filter(a => a.approval_type === 'ai_handoff').length}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Approvals Table */}
      <Tabs defaultValue="pending" className="space-y-4">
        <TabsList>
          <TabsTrigger value="pending">
            Oczekujące
            <Badge variant="secondary" className="ml-2">{pendingApprovals.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="completed">
            Zakończone
            <Badge variant="secondary" className="ml-2">{completedApprovals.length}</Badge>
          </TabsTrigger>
        </TabsList>
        
        <TabsContent value="pending">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sprawa</TableHead>
                    <TableHead>Firma</TableHead>
                    <TableHead>Zgłosił</TableHead>
                    <TableHead>Typ</TableHead>
                    <TableHead>Priorytet</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendingApprovals.length > 0 ? (
                    pendingApprovals.map(renderApprovalRow)
                  ) : (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        Brak spraw do zatwierdzenia
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
        
        <TabsContent value="completed">
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sprawa</TableHead>
                    <TableHead>Firma</TableHead>
                    <TableHead>Zgłosił</TableHead>
                    <TableHead>Typ</TableHead>
                    <TableHead>Priorytet</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {completedApprovals.length > 0 ? (
                    completedApprovals.map(renderApprovalRow)
                  ) : (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        Brak zakończonych spraw
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      
      {/* Approval Detail Dialog */}
      <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <DialogContent className="sm:max-w-[600px]">
          {selectedApproval && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  {(() => {
                    const Icon = approvalTypeIcons[selectedApproval.approval_type] || FileCheck
                    return (
                      <div className={`p-2 rounded-lg ${priorityColors[selectedApproval.priority]}`}>
                        <Icon className="h-5 w-5" />
                      </div>
                    )
                  })()}
                  <div>
                    <div className="flex items-center gap-2">
                      <DialogTitle>{selectedApproval.title}</DialogTitle>
                      {selectedApproval.ai_generated && (
                        <Badge variant="outline" className="bg-indigo-50 text-indigo-600 border-indigo-200 text-xs">
                          <Sparkles className="h-3 w-3 mr-1" />
                          AI
                        </Badge>
                      )}
                    </div>
                    <DialogDescription>
                      {approvalTypeLabels[selectedApproval.approval_type]} - {getCompanyById(selectedApproval.company_id)?.name}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>
              
              <div className="space-y-4 py-4">
                {/* Status and Priority */}
                <div className="flex items-center gap-4">
                  <div>
                    <p className="text-sm text-muted-foreground mb-1">Status</p>
                    {getStatusBadge(selectedApproval.status)}
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground mb-1">Priorytet</p>
                    <Badge variant="outline" className={`text-xs ${priorityColors[selectedApproval.priority]}`}>
                      {priorityLabels[selectedApproval.priority]}
                    </Badge>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground mb-1">Data zgłoszenia</p>
                    <p className="text-sm font-medium">
                      {new Date(selectedApproval.created_at).toLocaleString('pl-PL')}
                    </p>
                  </div>
                </div>
                
                {/* Description */}
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Opis sprawy</p>
                  <p className="text-sm">{selectedApproval.description}</p>
                </div>
                
                {/* User Info */}
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Zgłosił</p>
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">
                      {getUserById(selectedApproval.user_id)?.name || 'System'}
                    </span>
                  </div>
                </div>
                
                {/* Document Scan Preview */}
                {selectedApproval.related_document_id && (() => {
                  const doc = getDocumentById(selectedApproval.related_document_id)
                  if (!doc) return null
                  return (
                    <div>
                      <p className="text-sm text-muted-foreground mb-2">Skan dokumentu</p>
                      <div className="border rounded-lg overflow-hidden bg-muted/30">
                        <div className="relative aspect-[4/3] w-full">
                          <Image
                            src={doc.file_url}
                            alt={doc.file_name}
                            fill
                            className="object-contain"
                          />
                        </div>
                        <div className="p-2 border-t bg-muted/50 flex items-center justify-between">
                          <span className="text-xs text-muted-foreground">{doc.file_name}</span>
                          <Button variant="ghost" size="sm" className="h-6 text-xs" asChild>
                            <a href={doc.file_url} target="_blank" rel="noopener noreferrer">
                              Otwórz w nowym oknie
                            </a>
                          </Button>
                        </div>
                      </div>
                      {doc.ai_confidence && (
                        <p className="text-xs text-muted-foreground mt-2">
                          Rozpoznanie AI: {Math.round(doc.ai_confidence * 100)}% pewności
                        </p>
                      )}
                    </div>
                  )
                })()}
                
                {/* AI Suggested Action */}
                {selectedApproval.ai_generated && selectedApproval.suggested_action && (
                  <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-100">
                    <div className="flex items-center gap-2 mb-1">
                      <Sparkles className="h-4 w-4 text-indigo-600" />
                      <p className="text-sm font-medium text-indigo-700">Sugestia AI</p>
                    </div>
                    <p className="text-sm text-indigo-600">
                      {selectedApproval.suggested_action}
                    </p>
                    {selectedApproval.ai_confidence && (
                      <p className="text-xs text-indigo-500 mt-1">
                        Pewność AI: {Math.round(selectedApproval.ai_confidence * 100)}%
                      </p>
                    )}
                  </div>
                )}
                
                {/* Notes */}
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Notatka (opcjonalnie)</p>
                  <Textarea 
                    placeholder="Dodaj notatkę do tej sprawy..." 
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              </div>
              
              <DialogFooter className="flex gap-2 sm:gap-2">
                <Button variant="outline" onClick={() => setIsDetailOpen(false)}>
                  Anuluj
                </Button>
                <Button 
                  variant="outline" 
                  className="text-red-600 hover:text-red-700 hover:bg-red-50"
                  onClick={handleReject}
                >
                  <XCircle className="h-4 w-4 mr-2" />
                  Odrzuć
                </Button>
                <Button onClick={handleApprove}>
                  <CheckCircle2 className="h-4 w-4 mr-2" />
                  Zatwierdź
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
