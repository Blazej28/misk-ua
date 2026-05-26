'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { 
  MessageSquare,
  Send,
  Bot,
  User,
  Phone,
  Image,
  FileText,
  Building2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Loader2,
  AlertTriangle,
  Paperclip,
  X,
  Reply,
  MoreHorizontal,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
  attachmentCount: number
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
  
  // User manually selected a conversation (don't auto-select)
  const [userManuallySelected, setUserManuallySelected] = useState(false)
  
  // Reply to specific message
  const [replyToMessage, setReplyToMessage] = useState<WhatsAppMessage | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  
  // Cache użytkowników i ich ról
  const [usersCache, setUsersCache] = useState<Record<string, DbUser>>({})
  const [companyUsersCache, setCompanyUsersCache] = useState<DbCompanyUser[]>([])
  
  const user = authUser || currentUser
  
  const accessibleCompanyIds = useMemo(() => {
    return userCompanies.map(c => c.id)
  }, [userCompanies])
  
  // Pobierz użytkowników z bazy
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
            const normalizedPhone = u.phone.replace(/\D/g, '')
            cache[normalizedPhone] = u
          }
        })
        setUsersCache(cache)
      }
      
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
    if (!user) {
      setLoading(false)
      return
    }
    
    if (user.role !== 'super_admin' && !activeCompany) {
      setMessages([])
      setLoading(false)
      return
    }
    
    setLoading(true)
    setError(null)
    
    const timeoutId = setTimeout(() => {
      setLoading(false)
      setError('Nie udało się pobrać wiadomości WhatsApp.')
    }, 10000)
    
    try {
      const supabase = createClient()
      
      let query = supabase
        .from('whatsapp_messages')
        .select('*')
        .order('created_at', { ascending: true })
      
      if (user.role === 'super_admin') {
        // Super admin can see all
      } else if (activeCompany) {
        query = query.eq('company_id', activeCompany.id)
      } else if (accessibleCompanyIds.length > 0) {
        query = query.in('company_id', accessibleCompanyIds)
      } else {
        clearTimeout(timeoutId)
        setMessages([])
        setLoading(false)
        return
      }
      
      const { data, error: fetchError } = await query
      
      clearTimeout(timeoutId)
      
      if (fetchError) throw fetchError
      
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
  
  useEffect(() => {
    fetchMessages()
    fetchUsers()
  }, [fetchMessages, fetchUsers])
  
  // Reset state when company changes
  useEffect(() => {
    setSelectedConversation(null)
    setActiveFilter('all')
    setReplyToMessage(null)
    setUserManuallySelected(false)
  }, [activeCompany?.id])
  
  // Lookup użytkownika po numerze telefonu
  const lookupUserByPhone = useCallback((phone: string): { user: DbUser | null, role: string | null } => {
    const normalizedPhone = phone.replace(/\D/g, '')
    const variants = [
      normalizedPhone,
      normalizedPhone.startsWith('48') ? normalizedPhone.slice(2) : `48${normalizedPhone}`,
    ]
    
    for (const variant of variants) {
      if (usersCache[variant]) {
        const foundUser = usersCache[variant]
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
  
  // Grupuj wiadomości w konwersacje
  const conversations: Record<string, Conversation> = useMemo(() => {
    return messages.reduce((acc, msg) => {
      const phone = msg.user_phone || (msg.direction === 'incoming' ? msg.from_number : msg.to_number)
      const cleanPhone = phone.replace('whatsapp:', '')
      
      if (!acc[cleanPhone]) {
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
          attachmentCount: 0,
          handledByAi: false,
          isUnrecognized: false,
        }
      }
      
      acc[cleanPhone].messages.push(msg)
      
      if (new Date(msg.created_at) > new Date(acc[cleanPhone].lastMessageTime)) {
        acc[cleanPhone].lastMessageTime = msg.created_at
      }
      
      if (msg.direction === 'incoming' && !msg.processed) {
        acc[cleanPhone].unreadCount++
      }
      
      // Count attachments per message
      if (msg.num_media > 0) {
        acc[cleanPhone].hasAttachments = true
        acc[cleanPhone].attachmentCount += msg.num_media
      } else if (msg.media_url) {
        acc[cleanPhone].hasAttachments = true
        acc[cleanPhone].attachmentCount += 1
      }
      
      if (msg.answer_source?.includes('ai') || msg.status === 'auto_sent') {
        acc[cleanPhone].handledByAi = true
      }
      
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
      const sortedMessages = [...conv.messages].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      
      const lastMessage = sortedMessages[0]
      const lastIncoming = lastMessage?.direction === 'incoming'
      
      let actionRequired = false
      if (lastIncoming) {
        const lastIncomingTime = new Date(lastMessage.created_at).getTime()
        const hasLaterOutgoing = sortedMessages.some(
          m => m.direction === 'outgoing' && new Date(m.created_at).getTime() > lastIncomingTime
        )
        actionRequired = !hasLaterOutgoing
      }
      
      let status: ConversationStatus = 'normal'
      if (actionRequired) status = 'action_required'
      else if (conv.handledByAi) status = 'handled_by_ai'
      else if (conv.isUnrecognized) status = 'unrecognized'
      else if (conv.hasAttachments) status = 'has_attachments'
      
      return {
        ...conv,
        messages: sortedMessages,
        lastIncoming,
        status,
      }
    })
  }, [conversations])
  
  // Sortuj konwersacje - TYLKO po dacie, najnowsze na górze
  const sortedConversations = useMemo(() => {
    return [...conversationsWithStatus].sort((a, b) => {
      return new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime()
    })
  }, [conversationsWithStatus])
  
  // Filtruj konwersacje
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
  
  // Auto-select first conversation
  useEffect(() => {
    if (!filteredConversations.length) {
      setSelectedConversation(null)
      return
    }
    
    // If user manually selected a conversation, don't auto-select
    if (userManuallySelected) {
      // But check if selected conversation still exists in filtered list
      const stillExists = selectedConversation 
        ? filteredConversations.some(c => c.phone === selectedConversation)
        : false
      
      if (!stillExists) {
        // Selected conversation was filtered out, auto-select first
        setSelectedConversation(filteredConversations[0].phone)
        setUserManuallySelected(false)
      }
      return
    }
    
    // Auto-select first conversation if none selected
    if (!selectedConversation) {
      setSelectedConversation(filteredConversations[0].phone)
    }
  }, [filteredConversations, selectedConversation, userManuallySelected])
  
  // Statystyki - liczba załączników (nie konwersacji)
  const stats = useMemo(() => {
    const all = sortedConversations.length
    const actionRequired = sortedConversations.filter(c => c.status === 'action_required').length
    const handledByAi = sortedConversations.filter(c => c.handledByAi).length
    
    // Count total attachments across all messages
    const totalAttachments = messages.reduce((count, msg) => {
      if (msg.num_media > 0) return count + msg.num_media
      if (msg.media_url) return count + 1
      return count
    }, 0)
    
    const conversationsWithAttachments = sortedConversations.filter(c => c.hasAttachments).length
    const unrecognized = sortedConversations.filter(c => c.isUnrecognized).length
    
    return { all, actionRequired, handledByAi, totalAttachments, conversationsWithAttachments, unrecognized }
  }, [sortedConversations, messages])
  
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
  
  // Obsłuż wybór konwersacji - manual selection
  const handleSelectConversation = useCallback(async (phone: string) => {
    setSelectedConversation(phone)
    setUserManuallySelected(true)
    setReplyToMessage(null)
    const conv = conversations[phone]
    if (conv) {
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
  
  // Handle reply to message
  const handleReplyToMessage = (msg: WhatsAppMessage) => {
    setReplyToMessage(msg)
    textareaRef.current?.focus()
  }
  
  // Cancel reply
  const handleCancelReply = () => {
    setReplyToMessage(null)
  }
  
  // Get short preview of message for reply indicator
  const getReplyPreview = (msg: WhatsAppMessage): string => {
    if (msg.num_media > 0 && !msg.body) {
      return msg.media_content_type?.startsWith('image') 
        ? `Zdjęcie z ${formatTime(msg.created_at)}`
        : `Załącznik z ${formatTime(msg.created_at)}`
    }
    const text = msg.body || ''
    return text.length > 50 ? text.substring(0, 50) + '...' : text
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
      setReplyToMessage(null)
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
    // Reset manual selection when filter changes
    setUserManuallySelected(false)
    setReplyToMessage(null)
  }
  
  // No active company state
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
          <p className="text-muted-foreground">Ładowanie wiadomości...</p>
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
    <div className="flex flex-col h-[calc(100vh-100px)]">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-4 mb-3 flex-shrink-0">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-emerald-50">
            <MessageSquare className="h-4 w-4 text-emerald-600" />
          </div>
          <h1 className="text-lg font-semibold text-foreground">Wiadomości WhatsApp</h1>
        </div>
        
        <div className="flex gap-2">
          {activeFilter !== 'all' && (
            <Button variant="ghost" size="sm" onClick={() => handleStatClick('all')} className="h-8 text-xs">
              <X className="h-3 w-3 mr-1" />
              Wyczyść filtr
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={fetchMessages} className="h-8 text-xs">
            <RefreshCw className="h-3 w-3 mr-1" />
            Odśwież
          </Button>
        </div>
      </div>
      
      {/* Compact Filter Tiles */}
      <div className="flex gap-2 mb-3 flex-shrink-0 flex-wrap">
        <button
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
            activeFilter === 'all' 
              ? 'bg-emerald-50 border-emerald-300 text-emerald-700' 
              : 'bg-background border-border hover:bg-muted/50'
          }`}
          onClick={() => handleStatClick('all')}
        >
          <MessageSquare className="h-4 w-4" />
          <span className="font-medium">{stats.all}</span>
          <span className="text-muted-foreground">Wszystkie</span>
        </button>
        
        <button
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
            activeFilter === 'action_required' 
              ? 'bg-amber-50 border-amber-300 text-amber-700' 
              : 'bg-background border-border hover:bg-muted/50'
          }`}
          onClick={() => handleStatClick('action_required')}
        >
          <AlertTriangle className="h-4 w-4" />
          <span className="font-medium">{stats.actionRequired}</span>
          <span className="text-muted-foreground">Wymagają odpowiedzi</span>
        </button>
        
        <button
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
            activeFilter === 'handled_by_ai' 
              ? 'bg-blue-50 border-blue-300 text-blue-700' 
              : 'bg-background border-border hover:bg-muted/50'
          }`}
          onClick={() => handleStatClick('handled_by_ai')}
        >
          <Bot className="h-4 w-4" />
          <span className="font-medium">{stats.handledByAi}</span>
          <span className="text-muted-foreground">AI</span>
        </button>
        
        <button
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
            activeFilter === 'attachments' 
              ? 'bg-purple-50 border-purple-300 text-purple-700' 
              : 'bg-background border-border hover:bg-muted/50'
          }`}
          onClick={() => handleStatClick('attachments')}
          title="Liczba załączników w wiadomościach WhatsApp"
        >
          <Paperclip className="h-4 w-4" />
          <span className="font-medium">{stats.totalAttachments}</span>
          <span className="text-muted-foreground">Załączniki</span>
        </button>
        
        {stats.unrecognized > 0 && (
          <button
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
              activeFilter === 'unrecognized' 
                ? 'bg-red-50 border-red-300 text-red-700' 
                : 'bg-background border-border hover:bg-muted/50'
            }`}
            onClick={() => handleStatClick('unrecognized')}
          >
            <AlertCircle className="h-4 w-4" />
            <span className="font-medium">{stats.unrecognized}</span>
            <span className="text-muted-foreground">Nierozpoznane</span>
          </button>
        )}
      </div>
      
      {/* Main Content */}
      <div className="grid lg:grid-cols-3 gap-3 flex-1 min-h-0">
        {/* Conversations List */}
        <Card className="lg:col-span-1 flex flex-col min-h-0">
          <CardHeader className="py-2 px-3 border-b flex-shrink-0">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-medium">
                Konwersacje ({filteredConversations.length})
              </CardTitle>
              {activeFilter !== 'all' && (
                <Badge variant="secondary" className="text-[10px] h-5">
                  {activeFilter === 'action_required' && 'Wymagające'}
                  {activeFilter === 'handled_by_ai' && 'AI'}
                  {activeFilter === 'attachments' && 'Załączniki'}
                  {activeFilter === 'unrecognized' && 'Nierozpoznane'}
                </Badge>
              )}
            </div>
          </CardHeader>
          <div className="flex-1 overflow-y-auto min-h-0">
            {filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-muted-foreground">
                <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-30" />
                <p className="text-sm">
                  {activeFilter === 'all' 
                    ? 'Brak konwersacji' 
                    : 'Brak konwersacji dla wybranego filtra'}
                </p>
              </div>
            ) : (
              filteredConversations.map((conv) => (
                <div
                  key={conv.phone}
                  className={`px-3 py-2.5 border-b cursor-pointer transition-all ${
                    selectedConversation === conv.phone 
                      ? 'bg-emerald-50 border-l-2 border-l-emerald-500' 
                      : conv.status === 'action_required'
                        ? 'bg-amber-50/50 hover:bg-amber-50'
                        : conv.unreadCount > 0
                          ? 'bg-blue-50/30 hover:bg-blue-50/50'
                          : 'hover:bg-muted/50'
                  }`}
                  onClick={() => handleSelectConversation(conv.phone)}
                >
                  <div className="flex items-start gap-2">
                    <Avatar className="h-8 w-8 flex-shrink-0">
                      <AvatarFallback className={`text-xs ${
                        conv.unreadCount > 0 
                          ? 'bg-emerald-200 text-emerald-800 font-bold' 
                          : 'bg-emerald-100 text-emerald-700'
                      }`}>
                        {getInitials(conv.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      {/* Name row */}
                      <div className="flex items-center gap-1 mb-0.5">
                        <span className={`text-sm truncate ${
                          conv.unreadCount > 0 || conv.status === 'action_required' 
                            ? 'font-semibold' 
                            : 'font-medium'
                        } ${
                          conv.status === 'action_required' ? 'text-amber-900' : ''
                        }`}>
                          {conv.displayName}
                        </span>
                        {conv.unreadCount > 0 && (
                          <Badge className="h-4 min-w-[16px] p-0 text-[9px] bg-emerald-500 justify-center">
                            {conv.unreadCount}
                          </Badge>
                        )}
                      </div>
                      
                      {/* Badges row - compact */}
                      <div className="flex items-center gap-1 flex-wrap">
                        {conv.status === 'action_required' && (
                          <Badge variant="outline" className="h-4 px-1 text-[9px] border-amber-300 text-amber-700 bg-amber-50">
                            Nowa
                          </Badge>
                        )}
                        {conv.userRole && (
                          <Badge variant="secondary" className="h-4 px-1 text-[9px]">
                            {roleLabels[conv.userRole] || conv.userRole}
                          </Badge>
                        )}
                        {conv.companyName && (
                          <Badge variant="outline" className="h-4 px-1 text-[9px]">
                            {conv.companyName}
                          </Badge>
                        )}
                        {conv.hasAttachments && (
                          <Paperclip className="h-3 w-3 text-muted-foreground" />
                        )}
                        {conv.handledByAi && (
                          <Bot className="h-3 w-3 text-blue-500" />
                        )}
                      </div>
                      
                      {/* Time */}
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {formatDateTime(conv.lastMessageTime)}
                      </p>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
        
        {/* Conversation Detail */}
        <Card className="lg:col-span-2 flex flex-col min-h-0">
          {selectedConv ? (
            <>
              {/* Minimal context bar */}
              <div className="flex items-center justify-between px-4 py-2 border-b bg-muted/20 flex-shrink-0">
                <span className="text-sm text-muted-foreground">
                  Rozmowa WhatsApp · {selectedConv.companyName || 'Brak firmy'} · {selectedConv.messages.length} wiadomości
                </span>
                {selectedConv.hasAttachments && (
                  <Badge variant="outline" className="text-[10px]">
                    <Paperclip className="h-3 w-3 mr-1" />
                    {selectedConv.attachmentCount} załączników
                  </Badge>
                )}
              </div>
              
              {/* Composer - always at top, visible */}
              {viewMode === 'accountant' && (
                <div className="px-4 py-3 border-b bg-background flex-shrink-0">
                  {/* Reply indicator */}
                  {replyToMessage && (
                    <div className="flex items-center gap-2 mb-2 p-2 bg-muted/50 rounded-lg border-l-2 border-emerald-500">
                      <Reply className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                      <span className="text-xs text-muted-foreground flex-1 truncate">
                        Odpowiadasz na: {getReplyPreview(replyToMessage)}
                      </span>
                      <Button 
                        variant="ghost" 
                        size="sm" 
                        className="h-6 w-6 p-0"
                        onClick={handleCancelReply}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
                  
                  <div className="flex gap-2">
                    <Textarea
                      ref={textareaRef}
                      placeholder="Napisz odpowiedź..."
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          handleSendReply()
                        }
                      }}
                      className="flex-1 min-h-[50px] max-h-[100px] resize-none text-sm"
                      disabled={sending}
                    />
                    <Button 
                      onClick={handleSendReply} 
                      disabled={!replyText.trim() || sending} 
                      className="bg-emerald-600 hover:bg-emerald-700 self-end h-10"
                    >
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Enter = wyślij, Shift+Enter = nowa linia
                  </p>
                </div>
              )}
              
              {/* Messages - scrollable, newest first */}
              <div className="flex-1 overflow-y-auto min-h-0 p-4">
                <div className="space-y-2">
                  {selectedConv.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex group ${msg.direction === 'outgoing' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div className="relative max-w-[80%]">
                        {/* Message bubble */}
                        <div
                          className={`p-2.5 transition-all ${
                            replyToMessage?.id === msg.id 
                              ? 'ring-2 ring-emerald-400 ring-offset-1' 
                              : ''
                          } ${
                            msg.direction === 'outgoing'
                              ? 'bg-emerald-700 text-white rounded-xl rounded-br-sm'
                              : 'bg-muted/60 border text-foreground rounded-xl rounded-bl-sm'
                          }`}
                        >
                          {/* Media indicator */}
                          {msg.num_media > 0 && (
                            <div className={`flex items-center gap-2 mb-1.5 p-1.5 rounded text-xs ${
                              msg.direction === 'outgoing' ? 'bg-white/10' : 'bg-muted'
                            }`}>
                              {getMessageTypeIcon(msg)}
                              <span>{msg.media_content_type?.startsWith('image') ? 'Zdjęcie' : 'Załącznik'}</span>
                              {msg.media_url && (
                                <a 
                                  href={msg.media_url} 
                                  target="_blank" 
                                  rel="noopener noreferrer"
                                  className={`ml-auto px-1.5 py-0.5 rounded text-[10px] font-medium ${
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
                          
                          {/* Footer */}
                          <div className={`flex items-center gap-1.5 text-[10px] mt-1 ${
                            msg.direction === 'outgoing' ? 'text-white/60' : 'text-muted-foreground'
                          }`}>
                            <span>{formatTime(msg.created_at)}</span>
                            {msg.direction === 'outgoing' && (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            {msg.answer_source?.includes('ai') && (
                              <Badge variant="secondary" className="h-3.5 text-[8px] px-1">
                                AI
                              </Badge>
                            )}
                          </div>
                        </div>
                        
                        {/* Reply action - visible on hover */}
                        {viewMode === 'accountant' && msg.direction === 'incoming' && (
                          <div className={`absolute top-1 ${msg.direction === 'outgoing' ? 'left-0 -translate-x-full pr-1' : 'right-0 translate-x-full pl-1'} opacity-0 group-hover:opacity-100 transition-opacity`}>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-6 w-6 p-0">
                                  <MoreHorizontal className="h-3 w-3" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align={msg.direction === 'outgoing' ? 'start' : 'end'}>
                                <DropdownMenuItem onClick={() => handleReplyToMessage(msg)}>
                                  <Reply className="h-3 w-3 mr-2" />
                                  Odpowiedz
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
              <MessageSquare className="h-12 w-12 text-muted-foreground/30 mb-3" />
              <h3 className="text-base font-medium mb-1">Wybierz konwersację</h3>
              <p className="text-muted-foreground text-sm">
                Kliknij konwersację po lewej stronie
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
