'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { 
  MessageSquare,
  Send,
  Bot,
  User,
  Phone,
  Image,
  FileText,
  Mic,
  Building2,
  Clock,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  RefreshCw,
  Loader2,
  AlertTriangle,
  Paperclip,
  HelpCircle,
  X,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatTime } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'

// Typ wiadomości z bazy danych
interface WhatsAppMessage {
  id: string
  message_sid: string | null
  account_sid: string | null
  from_number: string
  to_number: string
  body: string | null
  media_url: string | null
  media_content_type: string | null
  num_media: number
  direction: 'incoming' | 'outgoing'
  status: string
  company_id: string | null
  company_name: string | null
  user_phone: string | null
  user_name: string | null
  processed: boolean
  processed_at: string | null
  document_type: string | null
  document_id: string | null
  raw_payload: Record<string, string> | null
  created_at: string
  updated_at: string
  // AI fields (may be null)
  answer_source?: string | null
  ai_confidence?: number | null
  detected_intent?: string | null
}

// Typ użytkownika z bazy
interface DbUser {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  role: string
}

// Typ company_users z bazy
interface DbCompanyUser {
  id: string
  user_id: string
  company_id: string
  role: string
}

// Status konwersacji
type ConversationStatus = 'action_required' | 'handled_by_ai' | 'has_attachments' | 'unrecognized' | 'normal'

// Typ konwersacji
interface Conversation {
  phone: string
  displayName: string
  userName: string | null
  userRole: string | null
  companyName: string | null
  companyId: string | null
  messages: WhatsAppMessage[]
  lastMessageTime: string
  unreadCount: number
  status: ConversationStatus
  lastIncoming: boolean
  hasAttachments: boolean
  handledByAi: boolean
  isUnrecognized: boolean
}

// Filtr kafelków
type StatFilter = 'all' | 'action_required' | 'handled_by_ai' | 'attachments' | 'unrecognized'

// Mapowanie ról na polskie nazwy
const roleLabels: Record<string, string> = {
  company_owner: 'Właściciel',
  company_admin: 'Administrator',
  company_employee: 'Pracownik',
  invoicer: 'Fakturzysta',
  viewer: 'Obserwator',
  accountant: 'Księgowa',
  accountant_admin: 'Główna księgowa',
  super_admin: 'Administrator',
  client: 'Klient',
}

// Formatuj numer telefonu
function formatPhoneNumber(phone: string): string {
  const cleaned = phone.replace(/\D/g, '')
  if (cleaned.length === 11 && cleaned.startsWith('48')) {
    return `+48 ${cleaned.slice(2, 5)} ${cleaned.slice(5, 8)} ${cleaned.slice(8)}`
  }
  if (cleaned.length === 9) {
    return `+48 ${cleaned.slice(0, 3)} ${cleaned.slice(3, 6)} ${cleaned.slice(6)}`
  }
  return phone
}

export default function WhatsAppPage() {
  const { viewMode, activeCompany, currentUser, userCompanies } = useApp()
  const { currentUser: authUser } = useAuth()
  const [messages, setMessages] = useState<WhatsAppMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)
  const [activeFilter, setActiveFilter] = useState<StatFilter>('all')
  
  // Cache użytkowników i ich ról
  const [usersCache, setUsersCache] = useState<Record<string, DbUser>>({})
  const [companyUsersCache, setCompanyUsersCache] = useState<DbCompanyUser[]>([])
  
  // Get the actual user (prefer authUser, fallback to currentUser from context)
  const user = authUser || currentUser
  
  // Get user's accessible company IDs - memoized to prevent infinite re-renders
  const accessibleCompanyIds = useMemo(() => {
    return userCompanies.map(c => c.id)
  }, [userCompanies])
  
  // Pobierz użytkowników z bazy (dla lookup po telefonie)
  const fetchUsers = useCallback(async () => {
    try {
      const supabase = createClient()
      const { data: users } = await supabase
        .from('users')
        .select('id, name, email, phone, role')
      
      if (users) {
        const cache: Record<string, DbUser> = {}
        users.forEach(u => {
          if (u.phone) {
            // Normalizuj numer telefonu jako klucz
            const normalizedPhone = u.phone.replace(/\D/g, '')
            cache[normalizedPhone] = u
          }
        })
        setUsersCache(cache)
      }
      
      // Pobierz company_users dla ról
      const { data: companyUsers } = await supabase
        .from('company_users')
        .select('id, user_id, company_id, role')
      
      if (companyUsers) {
        setCompanyUsersCache(companyUsers)
      }
    } catch (err) {
      console.error('[whatsapp] Error fetching users:', err)
    }
  }, [])
  
  // Pobierz wiadomości z bazy
  const fetchMessages = useCallback(async () => {
    // SECURITY: Don't fetch if no user
    if (!user) {
      setLoading(false)
      return
    }
    
    // For non-super_admin, require active company
    if (user.role !== 'super_admin' && !activeCompany) {
      setMessages([])
      setLoading(false)
      return
    }
    
    console.log('[whatsapp] fetch start', { userId: user.id, role: user.role, activeCompanyId: activeCompany?.id })
    
    setLoading(true)
    setError(null)
    
    // Timeout bezpieczeństwa - 10 sekund
    const timeoutId = setTimeout(() => {
      setLoading(false)
      setError('Nie udało się pobrać wiadomości WhatsApp. Sprawdź połączenie lub konfigurację.')
    }, 10000)
    
    try {
      const supabase = createClient()
      
      // SECURITY: Build query with proper company filtering
      let query = supabase
        .from('whatsapp_messages')
        .select('*')
        .order('created_at', { ascending: true })
      
      // Filter by company_id based on user role
      if (user.role === 'super_admin') {
        // Super admin can see all messages (no filter)
      } else if (activeCompany) {
        // Regular users: filter by active company only
        query = query.eq('company_id', activeCompany.id)
      } else if (accessibleCompanyIds.length > 0) {
        // Fallback: filter by all user's accessible companies
        query = query.in('company_id', accessibleCompanyIds)
      } else {
        // No companies = no messages
        clearTimeout(timeoutId)
        setMessages([])
        setLoading(false)
        return
      }
      
      const { data, error: fetchError } = await query
      
      clearTimeout(timeoutId)
      
      if (fetchError) {
        console.error('[whatsapp] fetch error', fetchError)
        throw fetchError
      }
      
      console.log('[whatsapp] fetch success', { count: data?.length ?? 0 })
      
      // Pusta tabela to nie błąd - po prostu brak wiadomości
      setMessages(data || [])
      setError(null)
    } catch (err) {
      clearTimeout(timeoutId)
      console.error('[whatsapp] fetch error', err)
      setError('Nie udało się pobrać wiadomości WhatsApp.')
    } finally {
      setLoading(false)
    }
  }, [user?.id, user?.role, activeCompany?.id, accessibleCompanyIds])
  
  // Pobierz wiadomości i użytkowników przy montowaniu i zmianie firmy
  useEffect(() => {
    fetchMessages()
    fetchUsers()
  }, [fetchMessages, fetchUsers])
  
  // Wyczyść wybraną konwersację przy zmianie firmy
  useEffect(() => {
    setSelectedConversation(null)
    setActiveFilter('all')
  }, [activeCompany?.id])
  
  // Lookup użytkownika po numerze telefonu
  const lookupUserByPhone = useCallback((phone: string): { user: DbUser | null, role: string | null } => {
    const normalizedPhone = phone.replace(/\D/g, '')
    // Spróbuj różne warianty
    const variants = [
      normalizedPhone,
      normalizedPhone.startsWith('48') ? normalizedPhone.slice(2) : `48${normalizedPhone}`,
    ]
    
    for (const variant of variants) {
      if (usersCache[variant]) {
        const foundUser = usersCache[variant]
        // Znajdź rolę w aktywnej firmie
        let role: string | null = null
        if (activeCompany) {
          const cu = companyUsersCache.find(
            cu => cu.user_id === foundUser.id && cu.company_id === activeCompany.id
          )
          role = cu?.role || null
        }
        return { user: foundUser, role }
      }
    }
    
    return { user: null, role: null }
  }, [usersCache, companyUsersCache, activeCompany])
  
  // Grupuj wiadomości w konwersacje z rozbudowaną logiką
  const conversations: Record<string, Conversation> = useMemo(() => {
    return messages.reduce((acc, msg) => {
      // Użyj numeru telefonu użytkownika jako klucza konwersacji
      const phone = msg.user_phone || (msg.direction === 'incoming' ? msg.from_number : msg.to_number)
      const cleanPhone = phone.replace('whatsapp:', '')
      
      if (!acc[cleanPhone]) {
        // Lookup użytkownika po telefonie
        const { user: foundUser, role: foundRole } = lookupUserByPhone(cleanPhone)
        
        acc[cleanPhone] = {
          phone: cleanPhone,
          displayName: foundUser?.name || msg.user_name || 'Nieznany kontakt',
          userName: foundUser?.name || msg.user_name || null,
          userRole: foundRole,
          companyName: msg.company_name,
          companyId: msg.company_id,
          messages: [],
          lastMessageTime: msg.created_at,
          unreadCount: 0,
          status: 'normal',
          lastIncoming: false,
          hasAttachments: false,
          handledByAi: false,
          isUnrecognized: false,
        }
      }
      
      acc[cleanPhone].messages.push(msg)
      
      if (new Date(msg.created_at) > new Date(acc[cleanPhone].lastMessageTime)) {
        acc[cleanPhone].lastMessageTime = msg.created_at
      }
      
      // Licz nieprzeczytane (przychodzące, nieprzetworzone)
      if (msg.direction === 'incoming' && !msg.processed) {
        acc[cleanPhone].unreadCount++
      }
      
      // Sprawdź załączniki
      if (msg.num_media > 0 || msg.media_url) {
        acc[cleanPhone].hasAttachments = true
      }
      
      // Sprawdź obsługę przez AI
      if (msg.answer_source?.includes('ai') || msg.status === 'auto_sent') {
        acc[cleanPhone].handledByAi = true
      }
      
      // Sprawdź nierozpoznane
      if (msg.ai_confidence !== null && msg.ai_confidence !== undefined && msg.ai_confidence < 0.5) {
        acc[cleanPhone].isUnrecognized = true
      }
      if (msg.detected_intent === null && msg.direction === 'incoming') {
        acc[cleanPhone].isUnrecognized = true
      }
      
      return acc
    }, {} as Record<string, Conversation>)
  }, [messages, lookupUserByPhone])
  
  // Oblicz statusy konwersacji
  const conversationsWithStatus = useMemo(() => {
    return Object.values(conversations).map(conv => {
      // Sortuj wiadomości malejąco
      const sortedMessages = [...conv.messages].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      
      const lastMessage = sortedMessages[0]
      const lastIncoming = lastMessage?.direction === 'incoming'
      
      // Sprawdź czy wymaga akcji (ostatnia wiadomość jest od klienta i nie ma odpowiedzi)
      let actionRequired = false
      if (lastIncoming) {
        // Sprawdź czy jest późniejsza odpowiedź
        const lastIncomingTime = new Date(lastMessage.created_at).getTime()
        const hasLaterOutgoing = sortedMessages.some(
          m => m.direction === 'outgoing' && new Date(m.created_at).getTime() > lastIncomingTime
        )
        actionRequired = !hasLaterOutgoing
      }
      
      // Ustal status
      let status: ConversationStatus = 'normal'
      if (actionRequired) status = 'action_required'
      else if (conv.handledByAi) status = 'handled_by_ai'
      else if (conv.isUnrecognized) status = 'unrecognized'
      else if (conv.hasAttachments) status = 'has_attachments'
      
      return {
        ...conv,
        messages: sortedMessages, // Wiadomości posortowane malejąco
        lastIncoming,
        status,
      }
    })
  }, [conversations])
  
  // Sortuj konwersacje po ostatniej wiadomości (najnowsze na górze)
  // Konwersacje wymagające akcji na samej górze
  const sortedConversations = useMemo(() => {
    return [...conversationsWithStatus].sort((a, b) => {
      // Najpierw wymagające akcji
      if (a.status === 'action_required' && b.status !== 'action_required') return -1
      if (b.status === 'action_required' && a.status !== 'action_required') return 1
      // Potem po czasie
      return new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime()
    })
  }, [conversationsWithStatus])
  
  // Filtruj konwersacje według aktywnego filtra
  const filteredConversations = useMemo(() => {
    switch (activeFilter) {
      case 'action_required':
        return sortedConversations.filter(c => c.status === 'action_required')
      case 'handled_by_ai':
        return sortedConversations.filter(c => c.handledByAi)
      case 'attachments':
        return sortedConversations.filter(c => c.hasAttachments)
      case 'unrecognized':
        return sortedConversations.filter(c => c.isUnrecognized)
      default:
        return sortedConversations
    }
  }, [sortedConversations, activeFilter])
  
  // Statystyki dla kafelków
  const stats = useMemo(() => {
    const all = sortedConversations.length
    const actionRequired = sortedConversations.filter(c => c.status === 'action_required').length
    const handledByAi = sortedConversations.filter(c => c.handledByAi).length
    const withAttachments = sortedConversations.filter(c => c.hasAttachments).length
    const unrecognized = sortedConversations.filter(c => c.isUnrecognized).length
    
    console.log('[whatsapp] conversations computed', {
      total: all,
      actionRequired,
      handledByAi,
      withAttachments,
      unrecognized,
      activeFilter
    })
    
    return { all, actionRequired, handledByAi, withAttachments, unrecognized }
  }, [sortedConversations, activeFilter])
  
  // Oznacz wiadomości jako przeczytane
  const markMessagesAsRead = useCallback(async (conv: Conversation) => {
    const unreadMessages = conv.messages.filter(
      msg => msg.direction === 'incoming' && msg.status !== 'read' && msg.message_sid
    )
    
    for (const msg of unreadMessages) {
      try {
        await fetch('/api/whatsapp/mark-read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messageId: msg.id,
            messageSid: msg.message_sid,
          }),
        })
      } catch (err) {
        console.error('[whatsapp] Error marking message as read:', err)
      }
    }
    
    if (unreadMessages.length > 0) {
      await fetchMessages()
    }
  }, [fetchMessages])
  
  // Obsłuż wybór konwersacji
  const handleSelectConversation = useCallback(async (phone: string) => {
    setSelectedConversation(phone)
    const conv = conversations[phone]
    if (conv) {
      console.log('[whatsapp] active contact resolved', {
        phone,
        displayName: conv.displayName,
        role: conv.userRole,
        companyName: conv.companyName
      })
      await markMessagesAsRead(conv)
    }
  }, [conversations, markMessagesAsRead])
  
  const selectedConv = selectedConversation 
    ? filteredConversations.find(c => c.phone === selectedConversation) || conversationsWithStatus.find(c => c.phone === selectedConversation)
    : null
  
  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()
  }
  
  const getMessageTypeIcon = (msg: WhatsAppMessage) => {
    if (msg.num_media > 0) {
      if (msg.media_content_type?.startsWith('image')) {
        return <Image className="h-4 w-4" />
      }
      return <FileText className="h-4 w-4" />
    }
    return null
  }
  
  // Wyślij odpowiedź
  const handleSendReply = async () => {
    if (!replyText.trim() || !selectedConv) return
    
    setSending(true)
    try {
      const response = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: `whatsapp:${selectedConv.phone}`,
          message: replyText,
        }),
      })
      
      if (!response.ok) {
        throw new Error('Nie udało się wysłać wiadomości')
      }
      
      setReplyText('')
      await fetchMessages()
    } catch (err) {
      console.error('[whatsapp] Error sending message:', err)
      alert('Nie udało się wysłać wiadomości')
    } finally {
      setSending(false)
    }
  }
  
  // Obsłuż kliknięcie kafelka
  const handleStatClick = (filter: StatFilter) => {
    if (activeFilter === filter) {
      setActiveFilter('all')
    } else {
      setActiveFilter(filter)
    }
    setSelectedConversation(null)
  }
  
  // No active company state for non-super_admin
  if (user && user.role !== 'super_admin' && !activeCompany) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center">
            <Building2 className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Wybierz firmę</h3>
            <p className="text-muted-foreground mb-4">
              Aby zobaczyć wiadomości WhatsApp, wybierz firmę z listy w górnym menu.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }
  
  // Loading state
  if (loading) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-primary" />
          <p className="text-muted-foreground">Ładowanie wiadomości WhatsApp...</p>
        </div>
      </div>
    )
  }
  
  // Error state
  if (error) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Błąd połączenia</h3>
            <p className="text-muted-foreground mb-4">{error}</p>
            <Button onClick={fetchMessages}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Spróbuj ponownie
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }
  
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="p-2 rounded-xl bg-emerald-50">
              <MessageSquare className="h-5 w-5 text-emerald-600" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Wiadomości WhatsApp
            </h1>
          </div>
          <p className="text-muted-foreground text-sm">
            Centrum komunikacji z klientami
          </p>
        </div>
        
        <div className="flex gap-2">
          {activeFilter !== 'all' && (
            <Button variant="ghost" size="sm" onClick={() => setActiveFilter('all')} className="text-muted-foreground">
              <X className="h-4 w-4 mr-1" />
              Wyczyść filtr
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={fetchMessages} className="font-medium">
            <RefreshCw className="h-4 w-4 mr-2" />
            Odśwież
          </Button>
        </div>
      </div>
      
      {/* Operational Stats / Filters */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* Wszystkie konwersacje */}
        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${activeFilter === 'all' ? 'ring-2 ring-emerald-500 bg-emerald-50/50' : ''}`}
          onClick={() => handleStatClick('all')}
        >
          <CardContent className="pt-4 pb-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-100">
                <MessageSquare className="h-4 w-4 text-emerald-600" />
              </div>
              <div>
                <div className="text-2xl font-bold">{stats.all}</div>
                <p className="text-xs text-muted-foreground">Wszystkie konwersacje</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        {/* Wymagające akcji */}
        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${activeFilter === 'action_required' ? 'ring-2 ring-amber-500 bg-amber-50/50' : ''}`}
          onClick={() => handleStatClick('action_required')}
        >
          <CardContent className="pt-4 pb-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-100">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              </div>
              <div>
                <div className="text-2xl font-bold">{stats.actionRequired}</div>
                <p className="text-xs text-muted-foreground">Wymagające akcji</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        {/* Obsłużone przez AI */}
        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${activeFilter === 'handled_by_ai' ? 'ring-2 ring-blue-500 bg-blue-50/50' : ''}`}
          onClick={() => handleStatClick('handled_by_ai')}
        >
          <CardContent className="pt-4 pb-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-100">
                <Bot className="h-4 w-4 text-blue-600" />
              </div>
              <div>
                <div className="text-2xl font-bold">{stats.handledByAi}</div>
                <p className="text-xs text-muted-foreground">Obsłużone przez AI</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        {/* Z załącznikami */}
        <Card 
          className={`cursor-pointer transition-all hover:shadow-md ${activeFilter === 'attachments' ? 'ring-2 ring-purple-500 bg-purple-50/50' : ''}`}
          onClick={() => handleStatClick('attachments')}
        >
          <CardContent className="pt-4 pb-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-purple-100">
                <Paperclip className="h-4 w-4 text-purple-600" />
              </div>
              <div>
                <div className="text-2xl font-bold">{stats.withAttachments}</div>
                <p className="text-xs text-muted-foreground">Z załącznikami</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Main Content */}
      <div className="grid lg:grid-cols-3 gap-4 h-[calc(100vh-340px)]">
        {/* Conversations List */}
        <Card className="lg:col-span-1 flex flex-col">
          <CardHeader className="pb-2 border-b bg-muted/30">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold">
                Konwersacje ({filteredConversations.length})
              </CardTitle>
              {activeFilter !== 'all' && (
                <Badge variant="secondary" className="text-xs">
                  {activeFilter === 'action_required' && 'Wymagające akcji'}
                  {activeFilter === 'handled_by_ai' && 'AI'}
                  {activeFilter === 'attachments' && 'Załączniki'}
                  {activeFilter === 'unrecognized' && 'Nierozpoznane'}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0 flex-1 overflow-hidden">
            <ScrollArea className="h-full">
              {filteredConversations.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground">
                  <MessageSquare className="h-10 w-10 mx-auto mb-3 opacity-30" />
                  <p className="font-medium text-sm">
                    {activeFilter === 'all' 
                      ? 'Brak konwersacji' 
                      : 'Brak konwersacji dla wybranego filtra'}
                  </p>
                  {activeFilter !== 'all' && (
                    <Button variant="link" size="sm" onClick={() => setActiveFilter('all')} className="mt-2">
                      Wyczyść filtr
                    </Button>
                  )}
                </div>
              ) : (
                filteredConversations.map((conv) => (
                  <div
                    key={conv.phone}
                    className={`p-3 border-b cursor-pointer transition-all ${
                      selectedConversation === conv.phone 
                        ? 'bg-emerald-50 border-l-[3px] border-l-emerald-500' 
                        : conv.status === 'action_required'
                          ? 'bg-amber-50/30 hover:bg-amber-50/50'
                          : 'hover:bg-muted/50'
                    }`}
                    onClick={() => handleSelectConversation(conv.phone)}
                  >
                    <div className="flex items-start gap-3">
                      <Avatar className="h-9 w-9 flex-shrink-0">
                        <AvatarFallback className="bg-emerald-100 text-emerald-700 text-xs font-medium">
                          {getInitials(conv.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        {/* Name and badges row */}
                        <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                          <span className={`font-medium text-sm truncate ${conv.status === 'action_required' ? 'text-amber-900' : 'text-foreground'}`}>
                            {conv.displayName}
                          </span>
                          {conv.unreadCount > 0 && (
                            <Badge className="h-4 px-1.5 text-[10px] bg-emerald-500">
                              {conv.unreadCount}
                            </Badge>
                          )}
                          {conv.status === 'action_required' && (
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-amber-300 text-amber-700 bg-amber-50">
                              Wymaga odpowiedzi
                            </Badge>
                          )}
                        </div>
                        
                        {/* Phone number */}
                        <p className="text-xs text-muted-foreground mb-1">
                          {formatPhoneNumber(conv.phone)}
                        </p>
                        
                        {/* Role and company badges */}
                        <div className="flex items-center gap-1.5 flex-wrap mb-1">
                          {conv.userRole && (
                            <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                              {roleLabels[conv.userRole] || conv.userRole}
                            </Badge>
                          )}
                          {conv.companyName && (
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                              <Building2 className="h-2.5 w-2.5 mr-0.5" />
                              {conv.companyName}
                            </Badge>
                          )}
                          {!conv.userRole && !conv.userName && (
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px] text-muted-foreground">
                              Kontakt nieprzypisany
                            </Badge>
                          )}
                        </div>
                        
                        {/* Last message preview */}
                        <p className="text-xs text-muted-foreground truncate">
                          {conv.messages[0]?.body || '[Media]'}
                        </p>
                        
                        {/* Time */}
                        <p className="text-[10px] text-muted-foreground/70 mt-0.5">
                          {formatDateTime(conv.lastMessageTime)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </ScrollArea>
          </CardContent>
        </Card>
        
        {/* Conversation Detail */}
        <Card className="lg:col-span-2 flex flex-col overflow-hidden">
          {selectedConv ? (
            <>
              {/* Header */}
              <CardHeader className="pb-3 border-b bg-gradient-to-r from-muted/30 to-transparent flex-shrink-0">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10">
                      <AvatarFallback className="bg-emerald-100 text-emerald-700 font-semibold">
                        {getInitials(selectedConv.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <h3 className="font-semibold text-foreground">{selectedConv.displayName}</h3>
                      <div className="flex items-center gap-2 flex-wrap">
                        {selectedConv.userRole && (
                          <Badge variant="secondary" className="text-[10px] h-4">
                            {roleLabels[selectedConv.userRole] || selectedConv.userRole}
                          </Badge>
                        )}
                        {selectedConv.companyName && (
                          <Badge variant="outline" className="text-[10px] h-4">
                            <Building2 className="h-2.5 w-2.5 mr-0.5" />
                            {selectedConv.companyName}
                          </Badge>
                        )}
                        {!selectedConv.userRole && !selectedConv.userName && (
                          <Badge variant="outline" className="text-[10px] h-4 text-muted-foreground">
                            Kontakt nieprzypisany
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {formatPhoneNumber(selectedConv.phone)}
                      </p>
                    </div>
                  </div>
                  <Badge variant="outline" className="text-xs">
                    {selectedConv.messages.length} wiadomości
                  </Badge>
                </div>
              </CardHeader>
              
              {/* Reply Input - NA GÓRZE */}
              {viewMode === 'accountant' && (
                <div className="p-3 border-b bg-muted/10 flex-shrink-0">
                  <div className="flex gap-2">
                    <Textarea
                      placeholder="Napisz odpowiedź..."
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          handleSendReply()
                        }
                      }}
                      className="flex-1 min-h-[60px] max-h-[120px] resize-none bg-background"
                      disabled={sending}
                    />
                    <Button 
                      onClick={handleSendReply} 
                      disabled={!replyText.trim() || sending} 
                      className="bg-emerald-600 hover:bg-emerald-700 self-end"
                    >
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <>
                          <Send className="h-4 w-4 mr-2" />
                          Wyślij
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Odpowiedź zostanie wysłana przez WhatsApp. Enter = wyślij, Shift+Enter = nowa linia.
                  </p>
                </div>
              )}
              
              {/* Messages - najnowsze na górze */}
              <ScrollArea className="flex-1 p-4">
                <div className="space-y-3">
                  {selectedConv.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.direction === 'outgoing' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[80%] p-3 ${
                          msg.direction === 'outgoing'
                            ? 'bg-emerald-700 text-white rounded-2xl rounded-br-sm'
                            : 'bg-muted/50 border text-foreground rounded-2xl rounded-bl-sm'
                        }`}
                      >
                        {/* Media indicator */}
                        {msg.num_media > 0 && (
                          <div className={`flex items-center gap-2 mb-2 p-2 rounded-lg text-xs ${
                            msg.direction === 'outgoing' ? 'bg-white/10' : 'bg-muted'
                          }`}>
                            {getMessageTypeIcon(msg)}
                            <span>{msg.media_content_type?.startsWith('image') ? 'Zdjęcie' : 'Załącznik'}</span>
                            {msg.media_url && (
                              <a 
                                href={msg.media_url} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                className={`ml-auto px-2 py-0.5 rounded text-xs font-medium transition-colors ${
                                  msg.direction === 'outgoing' 
                                    ? 'bg-white/20 hover:bg-white/30' 
                                    : 'bg-primary/10 hover:bg-primary/20 text-primary'
                                }`}
                              >
                                Otwórz
                              </a>
                            )}
                          </div>
                        )}
                        
                        {/* Content */}
                        <p className="text-sm whitespace-pre-wrap leading-relaxed">
                          {msg.body || <span className="italic opacity-60">[Brak treści]</span>}
                        </p>
                        
                        {/* Timestamp and status */}
                        <div className={`flex items-center gap-2 text-xs mt-2 ${
                          msg.direction === 'outgoing' ? 'text-white/60' : 'text-muted-foreground'
                        }`}>
                          <span>{formatTime(msg.created_at)}</span>
                          {msg.direction === 'outgoing' && (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {msg.answer_source?.includes('ai') && (
                            <Badge variant="secondary" className="h-4 text-[9px] px-1">
                              <Bot className="h-2.5 w-2.5 mr-0.5" />
                              AI
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
              <MessageSquare className="h-14 w-14 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium mb-2">Wybierz konwersację</h3>
              <p className="text-muted-foreground text-sm">
                Kliknij konwersację po lewej stronie, aby wyświetlić szczegóły i odpowiedzieć
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
