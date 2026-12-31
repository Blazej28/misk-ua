'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  MessageSquare,
  Search,
  Filter,
  Archive,
  CheckCircle2,
  Clock,
  Building2,
  Phone,
  User,
  Image as ImageIcon,
  FileText,
  Bot,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { AQ_UI } from '@/lib/si-msk/answer-quality-texts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import type { Conversation, AIDocumentClass } from '@/lib/types'
import { AI_DOCUMENT_CLASS_LABELS } from '@/lib/types'
import { formatDistanceToNow } from 'date-fns'
import { pl } from 'date-fns/locale'

export default function AICenterPage() {
  const router = useRouter()
  const { activeCompany, currentUser, userCompanies } = useApp()
  const { currentUser: authUser } = useAuth()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'unread' | 'with_attachments'>('all')
  const [refreshing, setRefreshing] = useState(false)
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0)
  const [questionsCount, setQuestionsCount] = useState(0)

  // Get the actual user (prefer authUser, fallback to currentUser from context)
  const user = authUser || currentUser

  // Pobierz konwersacje
  useEffect(() => {
    fetchConversations()
  }, [activeCompany, user])

  const fetchConversations = async () => {
    // SECURITY: Don't fetch if no user or no company for non-super_admin
    if (!user) {
      setLoading(false)
      return
    }

    // For clients/regular users, require active company
    if (user.role !== 'super_admin' && !activeCompany) {
      setConversations([])
      setLoading(false)
      return
    }

    setLoading(true)
    try {
      const params = new URLSearchParams()

      // SECURITY: Always pass user_id and user_role for access control
      params.set('user_id', user.id)
      params.set('user_role', user.role)

      // For non-super_admin, always filter by active company
      if (activeCompany?.id) {
        params.set('company_id', activeCompany.id)
      }

      const pendingParams = new URLSearchParams()
      pendingParams.set('status', 'pending_accountant_approval')
      pendingParams.set('limit', '100')
      if (user) {
        pendingParams.set('user_id', user.id)
        pendingParams.set('user_role', user.role)
      }
      if (activeCompany?.id) {
        pendingParams.set('company_id', activeCompany.id)
      }

      const questionsParams = new URLSearchParams({ status: 'open' })
      if (activeCompany?.id) questionsParams.set('company_id', activeCompany.id)
      const [convResponse, pendingResponse] = await Promise.all([
        fetch(`/api/ai-center/conversations?${params.toString()}`),
        fetch(`/api/ai-approval-queue?${pendingParams.toString()}`),
      ])
      // Pytania klientów przekazane przez MiSKę księgowej (licznik na przycisku)
      fetch(`/api/ai-center/questions?${questionsParams.toString()}`)
        .then(r => r.json())
        .then(d => setQuestionsCount(d?.open ?? 0))
        .catch(() => undefined)

      const [convData, pendingData] = await Promise.all([convResponse.json(), pendingResponse.json()])

      if (convData.success) {
        setConversations(convData.conversations)
      }

      if (pendingData.success) {
        setPendingApprovalCount(pendingData.count || 0)
      }
    } catch (error) {
      console.error('Error fetching conversations:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    await fetchConversations()
    setRefreshing(false)
  }

  // Filtrowanie konwersacji
  const filteredConversations = conversations.filter(conv => {
    // Wyszukiwanie
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      const matchesName = conv.contact_name?.toLowerCase().includes(query)
      const matchesPhone = conv.contact_phone.includes(query)
      const matchesCompany = conv.company?.name?.toLowerCase().includes(query)
      if (!matchesName && !matchesPhone && !matchesCompany) return false
    }

    // Filtr statusu
    if (statusFilter === 'unread' && conv.unread_count === 0) return false

    return true
  })

  // Statystyki
  const totalUnread = conversations.reduce((sum, c) => sum + c.unread_count, 0)
  const activeCount = conversations.filter(c => c.status === 'active').length

  const getInitials = (name?: string, phone?: string) => {
    if (name) {
      return name
        .split(' ')
        .map(n => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase()
    }
    return phone?.slice(-2) || '??'
  }

  const formatTime = (dateStr: string) => {
    try {
      return formatDistanceToNow(new Date(dateStr), { addSuffix: true, locale: pl })
    } catch {
      return ''
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-green-500'
      case 'resolved':
        return 'bg-blue-500'
      case 'archived':
        return 'bg-gray-400'
      default:
        return 'bg-gray-400'
    }
  }

  // No active company state for non-super_admin
  if (user && user.role !== 'super_admin' && !activeCompany) {
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center justify-between p-6 border-b">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Bot className="h-6 w-6" />
              Centrum AI
            </h1>
            <p className="text-muted-foreground">Zarządzaj konwersacjami WhatsApp i analizuj dokumenty</p>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center max-w-md">
            <Building2 className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Wybierz firmę</h3>
            <p className="text-muted-foreground">
              Aby zobaczyć konwersacje WhatsApp AI, wybierz firmę z listy w górnym menu.
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between p-6 border-b">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Bot className="h-6 w-6" />
            Centrum AI
          </h1>
          <p className="text-muted-foreground">Zarządzaj konwersacjami WhatsApp i analizuj dokumenty</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={questionsCount > 0 ? 'default' : 'outline'} size="sm" asChild>
            <Link href="/ai-center/pytania">
              <MessageSquare className="h-4 w-4 mr-2" />
              Pytania do księgowej{questionsCount > 0 ? ` (${questionsCount})` : ''}
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/ai-center/weryfikacja">
              <CheckCircle2 className="h-4 w-4 mr-2" />
              {AQ_UI.reviewButton}
            </Link>
          </Button>
          {pendingApprovalCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="border-amber-500/50 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10"
              asChild
            >
              <Link href="/ai-center/approval-queue">
                <AlertTriangle className="h-4 w-4 mr-2" />
                {pendingApprovalCount} do zatwierdzenia
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
            Odśwież
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4 p-6 border-b">
        <Card>
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 rounded-full bg-primary/10">
              <MessageSquare className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-2xl font-bold">{conversations.length}</p>
              <p className="text-sm text-muted-foreground">Konwersacji</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 rounded-full bg-amber-100">
              <Clock className="h-5 w-5 text-amber-700 dark:text-amber-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{totalUnread}</p>
              <p className="text-sm text-muted-foreground">Nieprzeczytanych</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-4">
            <div className="p-3 rounded-full bg-green-100">
              <CheckCircle2 className="h-5 w-5 text-green-700 dark:text-green-400" />
            </div>
            <div>
              <p className="text-2xl font-bold">{activeCount}</p>
              <p className="text-sm text-muted-foreground">Aktywnych</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-4 p-4 border-b">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Szukaj po nazwie, telefonie lub firmie..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <Tabs value={statusFilter} onValueChange={v => setStatusFilter(v as typeof statusFilter)}>
          <TabsList>
            <TabsTrigger value="all">Wszystkie</TabsTrigger>
            <TabsTrigger value="unread" className="gap-2">
              Nieprzeczytane
              {totalUnread > 0 && (
                <Badge variant="destructive" className="h-5 px-1.5 text-xs">
                  {totalUnread}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Conversations List */}
      <div className="flex-1 overflow-auto">
        {loading ? (
          <div className="flex items-center justify-center h-64">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-center">
            <MessageSquare className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="font-medium">Brak konwersacji</h3>
            <p className="text-sm text-muted-foreground">
              {searchQuery
                ? 'Nie znaleziono konwersacji pasujących do wyszukiwania'
                : 'Konwersacje pojawią się po otrzymaniu wiadomości WhatsApp'}
            </p>
          </div>
        ) : (
          <div className="divide-y">
            {filteredConversations.map(conversation => (
              <div
                key={conversation.id}
                className={`flex items-center gap-4 p-4 hover:bg-muted/50 cursor-pointer transition-colors ${
                  conversation.unread_count > 0 ? 'bg-primary/5' : ''
                }`}
                onClick={() => router.push(`/ai-center/${conversation.id}`)}
              >
                {/* Avatar */}
                <div className="relative">
                  <Avatar className="h-12 w-12">
                    <AvatarFallback className={conversation.company ? 'bg-primary/10 text-primary' : 'bg-muted'}>
                      {conversation.company ? (
                        <Building2 className="h-5 w-5" />
                      ) : (
                        getInitials(conversation.contact_name, conversation.contact_phone)
                      )}
                    </AvatarFallback>
                  </Avatar>
                  {/* Status indicator */}
                  <span
                    className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-background ${getStatusColor(conversation.status)}`}
                  />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <span className={`font-medium truncate ${conversation.unread_count > 0 ? 'font-semibold' : ''}`}>
                        {conversation.company?.name || conversation.contact_name || 'Nieznany kontakt'}
                      </span>
                      {conversation.company && (
                        <Badge variant="outline" className="text-xs">
                          <Building2 className="h-3 w-3 mr-1" />
                          Firma
                        </Badge>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground whitespace-nowrap">
                      {formatTime(conversation.last_message_at)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                    <span className="text-sm text-muted-foreground">
                      {conversation.contact_phone.replace('whatsapp:', '')}
                    </span>
                  </div>
                  <p
                    className={`text-sm truncate mt-1 ${conversation.unread_count > 0 ? 'text-foreground' : 'text-muted-foreground'}`}
                  >
                    {conversation.last_message_preview || 'Brak wiadomości'}
                  </p>
                </div>

                {/* Right side */}
                <div className="flex items-center gap-2">
                  {conversation.unread_count > 0 && (
                    <Badge className="bg-primary text-primary-foreground">{conversation.unread_count}</Badge>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
                      <Button aria-label="Więcej opcji" variant="ghost" size="icon" className="h-8 w-8">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem>
                        <CheckCircle2 className="h-4 w-4 mr-2" />
                        Oznacz jako rozwiązane
                      </DropdownMenuItem>
                      <DropdownMenuItem>
                        <Archive className="h-4 w-4 mr-2" />
                        Archiwizuj
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
