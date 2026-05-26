'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { 
  ArrowLeft, Bot, Clock, CheckCircle, XCircle, Edit3, Send,
  Building2, User, MessageSquare, AlertTriangle, RefreshCw,
  Loader2, ChevronRight, ThumbsUp, ThumbsDown, Filter, Search
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import { useApp } from '@/lib/context'
import { formatDistanceToNow } from 'date-fns'
import { pl } from 'date-fns/locale'

interface PendingAIResponse {
  id: string
  company_id?: string
  company_name?: string
  customer_user_id?: string
  customer_name?: string
  customer_phone?: string
  customer_message: string
  detected_intent?: string
  confidence: number
  ai_draft_answer?: string
  status: string
  created_at: string
  conversation_id?: string
}

export default function AIApprovalQueuePage() {
  const { activeCompany } = useApp()
  const [pendingResponses, setPendingResponses] = useState<PendingAIResponse[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [companyFilter, setCompanyFilter] = useState<string>('all')
  
  // Dialog states
  const [selectedResponse, setSelectedResponse] = useState<PendingAIResponse | null>(null)
  const [editedAnswer, setEditedAnswer] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [dialogMode, setDialogMode] = useState<'approve' | 'edit' | 'reject' | null>(null)
  
  // Fetch pending responses
  const fetchPendingResponses = useCallback(async () => {
    try {
      const params = new URLSearchParams()
      params.set('status', 'pending_accountant_approval')
      if (activeCompany?.id) params.set('company_id', activeCompany.id)
      
      const response = await fetch(`/api/ai-approval-queue?${params.toString()}`)
      const data = await response.json()
      
      if (data.success) {
        setPendingResponses(data.responses || [])
      }
    } catch (error) {
      console.error('[v0] Error fetching pending responses:', error)
      toast.error('Błąd pobierania odpowiedzi')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [activeCompany])
  
  useEffect(() => {
    fetchPendingResponses()
    
    // Auto-refresh every 30 seconds
    const interval = setInterval(() => {
      fetchPendingResponses()
    }, 30000)
    
    return () => clearInterval(interval)
  }, [fetchPendingResponses])
  
  const handleRefresh = () => {
    setRefreshing(true)
    fetchPendingResponses()
  }
  
  // Open dialog for action
  const openDialog = (response: PendingAIResponse, mode: 'approve' | 'edit' | 'reject') => {
    setSelectedResponse(response)
    setEditedAnswer(response.ai_draft_answer || '')
    setDialogMode(mode)
  }
  
  // Handle approve without changes
  const handleApprove = async () => {
    if (!selectedResponse) return
    
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/ai-approval-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'approve',
          interactionId: selectedResponse.id,
          sendToClient: true,
        }),
      })
      
      const data = await res.json()
      if (data.success) {
        toast.success('Odpowiedź zatwierdzona i wysłana')
        setPendingResponses(prev => prev.filter(r => r.id !== selectedResponse.id))
        setDialogMode(null)
        setSelectedResponse(null)
      } else {
        toast.error(data.error || 'Błąd zatwierdzania')
      }
    } catch (error) {
      toast.error('Błąd połączenia')
    } finally {
      setIsSubmitting(false)
    }
  }
  
  // Handle edit and send
  const handleEditAndSend = async () => {
    if (!selectedResponse || !editedAnswer.trim()) return
    
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/ai-approval-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'edit',
          interactionId: selectedResponse.id,
          editedAnswer: editedAnswer.trim(),
          sendToClient: true,
        }),
      })
      
      const data = await res.json()
      if (data.success) {
        toast.success('Odpowiedź poprawiona i wysłana')
        setPendingResponses(prev => prev.filter(r => r.id !== selectedResponse.id))
        setDialogMode(null)
        setSelectedResponse(null)
      } else {
        toast.error(data.error || 'Błąd wysyłania')
      }
    } catch (error) {
      toast.error('Błąd połączenia')
    } finally {
      setIsSubmitting(false)
    }
  }
  
  // Handle reject
  const handleReject = async () => {
    if (!selectedResponse) return
    
    setIsSubmitting(true)
    try {
      const res = await fetch('/api/ai-approval-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reject',
          interactionId: selectedResponse.id,
        }),
      })
      
      const data = await res.json()
      if (data.success) {
        toast.success('Odpowiedź odrzucona')
        setPendingResponses(prev => prev.filter(r => r.id !== selectedResponse.id))
        setDialogMode(null)
        setSelectedResponse(null)
      } else {
        toast.error(data.error || 'Błąd odrzucania')
      }
    } catch (error) {
      toast.error('Błąd połączenia')
    } finally {
      setIsSubmitting(false)
    }
  }
  
  // Filter responses
  const filteredResponses = pendingResponses.filter(r => {
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      const matchesMessage = r.customer_message?.toLowerCase().includes(query)
      const matchesCompany = r.company_name?.toLowerCase().includes(query)
      const matchesName = r.customer_name?.toLowerCase().includes(query)
      if (!matchesMessage && !matchesCompany && !matchesName) return false
    }
    
    if (companyFilter !== 'all' && r.company_id !== companyFilter) return false
    
    return true
  })
  
  // Get unique companies for filter
  const companies = [...new Set(pendingResponses.filter(r => r.company_id).map(r => ({
    id: r.company_id!,
    name: r.company_name || 'Nieznana firma'
  })))]
  
  const getConfidenceBadgeVariant = (confidence: number) => {
    if (confidence >= 60) return 'secondary'
    if (confidence >= 40) return 'outline'
    return 'destructive'
  }
  
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-zinc-500" />
      </div>
    )
  }
  
  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-col gap-4">
        <Button variant="ghost" className="w-fit -ml-2" asChild>
          <Link href="/ai-center">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do AI Center
          </Link>
        </Button>
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2 text-white">
              <Clock className="h-6 w-6 text-amber-500" />
              Odpowiedzi AI do zatwierdzenia
            </h1>
            <p className="text-zinc-400">
              Propozycje odpowiedzi AI z niską pewnością lub wymagające zatwierdzenia
            </p>
          </div>
          
          <div className="flex items-center gap-3">
            <Badge variant="outline" className="text-amber-500 border-amber-500/50">
              {pendingResponses.length} oczekujących
            </Badge>
            
            <Button 
              variant="outline" 
              size="icon" 
              onClick={handleRefresh} 
              disabled={refreshing}
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>
      </div>
      
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
          <Input
            placeholder="Szukaj w wiadomościach..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10 bg-zinc-900 border-zinc-700 text-white"
          />
        </div>
        
        {companies.length > 1 && (
          <Select value={companyFilter} onValueChange={setCompanyFilter}>
            <SelectTrigger className="w-[200px] bg-zinc-900 border-zinc-700 text-white">
              <Filter className="h-4 w-4 mr-2" />
              <SelectValue placeholder="Wszystkie firmy" />
            </SelectTrigger>
            <SelectContent className="bg-zinc-900 border-zinc-700">
              <SelectItem value="all">Wszystkie firmy</SelectItem>
              {companies.map(c => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      
      {/* Pending responses list */}
      {filteredResponses.length === 0 ? (
        <Card className="bg-zinc-900 border-zinc-800">
          <CardContent className="p-12 text-center">
            <CheckCircle className="h-12 w-12 text-emerald-500 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-white mb-2">
              Brak oczekujących odpowiedzi
            </h3>
            <p className="text-zinc-400">
              Wszystkie odpowiedzi AI zostały przetworzone
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredResponses.map((response) => (
            <Card key={response.id} className="bg-zinc-900 border-zinc-800 hover:border-zinc-700 transition-colors">
              <CardContent className="p-4">
                <div className="flex flex-col lg:flex-row gap-4">
                  {/* Left side - Customer message */}
                  <div className="flex-1 space-y-3">
                    {/* Header with company and time */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {response.company_name && (
                        <Badge variant="outline" className="text-xs">
                          <Building2 className="h-3 w-3 mr-1" />
                          {response.company_name}
                        </Badge>
                      )}
                      {response.customer_name && (
                        <Badge variant="secondary" className="text-xs">
                          <User className="h-3 w-3 mr-1" />
                          {response.customer_name}
                        </Badge>
                      )}
                      <span className="text-xs text-zinc-500">
                        {formatDistanceToNow(new Date(response.created_at), { 
                          addSuffix: true, 
                          locale: pl 
                        })}
                      </span>
                    </div>
                    
                    {/* Customer message */}
                    <div className="p-3 bg-zinc-800/50 rounded-lg border-l-2 border-blue-500">
                      <p className="text-sm text-zinc-400 mb-1">Wiadomość klienta:</p>
                      <p className="text-white">{response.customer_message}</p>
                    </div>
                    
                    {/* AI draft response */}
                    {response.ai_draft_answer && (
                      <div className="p-3 bg-zinc-800/50 rounded-lg border-l-2 border-amber-500">
                        <p className="text-sm text-zinc-400 mb-1">Propozycja AI:</p>
                        <p className="text-zinc-300">{response.ai_draft_answer}</p>
                      </div>
                    )}
                    
                    {/* Intent and confidence */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {response.detected_intent && (
                        <Badge variant="outline" className="text-xs">
                          Intencja: {response.detected_intent}
                        </Badge>
                      )}
                      <Badge variant={getConfidenceBadgeVariant(response.confidence)} className="text-xs">
                        {response.confidence.toFixed(0)}% pewności
                      </Badge>
                      {response.confidence < 50 && (
                        <Badge variant="destructive" className="text-xs">
                          <AlertTriangle className="h-3 w-3 mr-1" />
                          Niska pewność
                        </Badge>
                      )}
                    </div>
                  </div>
                  
                  {/* Right side - Actions */}
                  <div className="flex lg:flex-col gap-2 lg:w-40">
                    <Button 
                      variant="default" 
                      size="sm" 
                      className="flex-1 bg-emerald-600 hover:bg-emerald-700"
                      onClick={() => openDialog(response, 'approve')}
                    >
                      <CheckCircle className="h-4 w-4 mr-1" />
                      Zatwierdź
                    </Button>
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="flex-1"
                      onClick={() => openDialog(response, 'edit')}
                    >
                      <Edit3 className="h-4 w-4 mr-1" />
                      Popraw
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="flex-1 text-red-500 hover:text-red-400 hover:bg-red-900/20"
                      onClick={() => openDialog(response, 'reject')}
                    >
                      <XCircle className="h-4 w-4 mr-1" />
                      Odrzuć
                    </Button>
                    
                    {response.conversation_id && (
                      <Button variant="ghost" size="sm" className="flex-1" asChild>
                        <Link href={`/ai-center/${response.conversation_id}`}>
                          <MessageSquare className="h-4 w-4 mr-1" />
                          Konwersacja
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      
      {/* Approve Dialog */}
      <Dialog open={dialogMode === 'approve'} onOpenChange={() => setDialogMode(null)}>
        <DialogContent className="bg-zinc-900 border-zinc-800">
          <DialogHeader>
            <DialogTitle className="text-white">Zatwierdź odpowiedź AI</DialogTitle>
            <DialogDescription className="text-zinc-400">
              Odpowiedź zostanie wysłana do klienta bez zmian
            </DialogDescription>
          </DialogHeader>
          
          {selectedResponse && (
            <div className="space-y-4">
              <div className="p-3 bg-zinc-800/50 rounded-lg">
                <p className="text-sm text-zinc-400 mb-1">Wiadomość klienta:</p>
                <p className="text-white text-sm">{selectedResponse.customer_message}</p>
              </div>
              
              <div className="p-3 bg-emerald-900/20 border border-emerald-800/30 rounded-lg">
                <p className="text-sm text-emerald-500 mb-1">Odpowiedź do wysłania:</p>
                <p className="text-white text-sm">{selectedResponse.ai_draft_answer}</p>
              </div>
            </div>
          )}
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogMode(null)}>
              Anuluj
            </Button>
            <Button 
              className="bg-emerald-600 hover:bg-emerald-700"
              onClick={handleApprove}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Send className="h-4 w-4 mr-2" />
              )}
              Zatwierdź i wyślij
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Edit Dialog */}
      <Dialog open={dialogMode === 'edit'} onOpenChange={() => setDialogMode(null)}>
        <DialogContent className="bg-zinc-900 border-zinc-800 max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-white">Popraw odpowiedź</DialogTitle>
            <DialogDescription className="text-zinc-400">
              Edytuj odpowiedź AI przed wysłaniem do klienta
            </DialogDescription>
          </DialogHeader>
          
          {selectedResponse && (
            <div className="space-y-4">
              <div className="p-3 bg-zinc-800/50 rounded-lg">
                <p className="text-sm text-zinc-400 mb-1">Wiadomość klienta:</p>
                <p className="text-white text-sm">{selectedResponse.customer_message}</p>
              </div>
              
              <div className="space-y-2">
                <Label className="text-zinc-300">Twoja odpowiedź:</Label>
                <Textarea
                  value={editedAnswer}
                  onChange={(e) => setEditedAnswer(e.target.value)}
                  rows={5}
                  className="bg-zinc-800 border-zinc-700 text-white resize-none"
                  placeholder="Wpisz odpowiedź..."
                />
              </div>
            </div>
          )}
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogMode(null)}>
              Anuluj
            </Button>
            <Button 
              onClick={handleEditAndSend}
              disabled={isSubmitting || !editedAnswer.trim()}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Send className="h-4 w-4 mr-2" />
              )}
              Wyślij poprawioną
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Reject Dialog */}
      <Dialog open={dialogMode === 'reject'} onOpenChange={() => setDialogMode(null)}>
        <DialogContent className="bg-zinc-900 border-zinc-800">
          <DialogHeader>
            <DialogTitle className="text-white">Odrzuć odpowiedź AI</DialogTitle>
            <DialogDescription className="text-zinc-400">
              Odpowiedź zostanie odrzucona. Możesz później napisać własną odpowiedź w konwersacji.
            </DialogDescription>
          </DialogHeader>
          
          {selectedResponse && (
            <div className="p-3 bg-red-900/20 border border-red-800/30 rounded-lg">
              <p className="text-sm text-red-500 mb-1">Odpowiedź do odrzucenia:</p>
              <p className="text-zinc-300 text-sm">{selectedResponse.ai_draft_answer}</p>
            </div>
          )}
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogMode(null)}>
              Anuluj
            </Button>
            <Button 
              variant="destructive"
              onClick={handleReject}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <XCircle className="h-4 w-4 mr-2" />
              )}
              Odrzuć
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
