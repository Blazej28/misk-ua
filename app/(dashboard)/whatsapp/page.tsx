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
  Filter,
  Loader2,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
}

// Typ konwersacji
interface Conversation {
  phone: string
  displayName: string
  companyName: string | null
  messages: WhatsAppMessage[]
  lastMessageTime: string
  unreadCount: number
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
  
  // Get the actual user (prefer authUser, fallback to currentUser from context)
  const user = authUser || currentUser
  
  // Get user's accessible company IDs - memoized to prevent infinite re-renders
  const accessibleCompanyIds = useMemo(() => {
    return userCompanies.map(c => c.id)
  }, [userCompanies])
  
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
  
  // Pobierz wiadomości przy montowaniu i zmianie firmy
  useEffect(() => {
    fetchMessages()
  }, [fetchMessages])
  
  // Grupuj wiadomości w konwersacje
  const conversations: Record<string, Conversation> = messages.reduce((acc, msg) => {
    // Użyj numeru telefonu użytkownika jako klucza konwersacji
    const phone = msg.user_phone || (msg.direction === 'incoming' ? msg.from_number : msg.to_number)
    const cleanPhone = phone.replace('whatsapp:', '')
    
    if (!acc[cleanPhone]) {
      acc[cleanPhone] = {
        phone: cleanPhone,
        displayName: msg.user_name || cleanPhone,
        companyName: msg.company_name,
        messages: [],
        lastMessageTime: msg.created_at,
        unreadCount: 0,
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
    
    return acc
  }, {} as Record<string, Conversation>)
  
  const conversationList = Object.values(conversations).sort(
    (a, b) => new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime()
  )
  
  // Oznacz wiadomości jako przeczytane (pokaże niebieskie ptaszki na telefonie nadawcy)
  // MUSI być przed handleSelectConversation który tego używa
  const markMessagesAsRead = useCallback(async (conv: Conversation) => {
    // Znajdź nieprzeczytane przychodzące wiadomości z message_sid
    const unreadMessages = conv.messages.filter(
      msg => msg.direction === 'incoming' && msg.status !== 'read' && msg.message_sid
    )
    
    // Oznacz każdą jako przeczytaną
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
    
    // Odśwież wiadomości jeśli coś zostało oznaczone
    if (unreadMessages.length > 0) {
      await fetchMessages()
    }
  }, [fetchMessages])
  
  // Obsłuż wybór konwersacji i oznacz jako przeczytane
  const handleSelectConversation = useCallback(async (phone: string) => {
    setSelectedConversation(phone)
    const conv = conversations[phone]
    if (conv) {
      await markMessagesAsRead(conv)
    }
  }, [conversations, markMessagesAsRead])
  
  const selectedConv = selectedConversation ? conversations[selectedConversation] : null
  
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
      // Odśwież wiadomości
      await fetchMessages()
    } catch (err) {
      console.error('[whatsapp] Error sending message:', err)
      alert('Nie udało się wysłać wiadomości')
    } finally {
      setSending(false)
    }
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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 whatsapp-header">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="whatsapp-header-icon p-2 rounded-xl bg-emerald-50">
              <MessageSquare className="h-5 w-5 text-emerald-600" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              WhatsApp AI
            </h1>
          </div>
          <p className="text-muted-foreground text-sm">
            Komunikacja z klientami przez WhatsApp z asystentem AI
          </p>
        </div>
        
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="font-medium">
            <Filter className="h-4 w-4 mr-2" />
            Filtruj
          </Button>
          <Button variant="outline" size="sm" onClick={fetchMessages} className="font-medium">
            <RefreshCw className="h-4 w-4 mr-2" />
            Odśwież
          </Button>
        </div>
      </div>
      
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="stat-card whatsapp-stat-card stat-total" style={{ '--stat-color': '#10B981', '--stat-color-end': '#34D399' } as React.CSSProperties}>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="stat-icon bg-emerald-50">
                <MessageSquare className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <div className="text-3xl font-bold stat-value">{messages.length}</div>
                <p className="text-sm text-muted-foreground stat-title">Wszystkie wiadomości</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="stat-card whatsapp-stat-card stat-conversations" style={{ '--stat-color': '#14B8A6', '--stat-color-end': '#2DD4BF' } as React.CSSProperties}>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="stat-icon bg-teal-50">
                <User className="h-5 w-5 text-teal-600" />
              </div>
              <div>
                <div className="text-3xl font-bold stat-value">{conversationList.length}</div>
                <p className="text-sm text-muted-foreground stat-title">Konwersacje</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="stat-card whatsapp-stat-card stat-incoming" style={{ '--stat-color': '#0EA5E9', '--stat-color-end': '#38BDF8' } as React.CSSProperties}>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="stat-icon bg-sky-50">
                <ArrowRight className="h-5 w-5 text-sky-600 rotate-180" />
              </div>
              <div>
                <div className="text-3xl font-bold stat-value">{messages.filter(m => m.direction === 'incoming').length}</div>
                <p className="text-sm text-muted-foreground stat-title">Przychodzące</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card className="stat-card whatsapp-stat-card stat-attachments" style={{ '--stat-color': '#F59E0B', '--stat-color-end': '#FBBF24' } as React.CSSProperties}>
          <CardContent className="pt-5 pb-4">
            <div className="flex items-center gap-3">
              <div className="stat-icon bg-amber-50">
                <FileText className="h-5 w-5 text-amber-600" />
              </div>
              <div>
                <div className="text-3xl font-bold stat-value">{messages.filter(m => m.num_media > 0).length}</div>
                <p className="text-sm text-muted-foreground stat-title">Z załącznikami</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Main Content */}
      <div className="grid lg:grid-cols-3 gap-4 h-[calc(100vh-380px)]">
        {/* Conversations List */}
        <Card className="lg:col-span-1 whatsapp-conversations-card">
          <CardHeader className="pb-3 bg-muted/30">
            <CardTitle className="text-lg font-semibold">Konwersacje ({conversationList.length})</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ScrollArea className="h-[calc(100vh-500px)]">
              {conversationList.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground">
                  <MessageSquare className="h-12 w-12 mx-auto mb-4 opacity-30" />
                  <p className="font-medium">Brak wiadomości</p>
                  <p className="text-sm mt-2">Gdy klient napisze na WhatsApp, rozmowa pojawi się tutaj.</p>
                </div>
              ) : (
                conversationList.map((conv) => (
                  <div
                    key={conv.phone}
                    className={`whatsapp-conversation-item p-4 border-b border-muted/30 cursor-pointer transition-all ${
                      selectedConversation === conv.phone 
                        ? 'active bg-emerald-50/50 border-l-[3px] border-l-emerald-500' 
                        : 'hover:bg-muted/30'
                    }`}
                    onClick={() => handleSelectConversation(conv.phone)}
                  >
                    <div className="flex items-start gap-3">
                      <Avatar className="h-10 w-10 whatsapp-avatar">
                        <AvatarFallback className="bg-emerald-100 text-emerald-700 text-sm font-medium">
                          {getInitials(conv.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1">
                          <span className="conversation-name font-medium text-sm truncate text-foreground">
                            {conv.displayName}
                          </span>
                          {conv.unreadCount > 0 && (
                            <Badge className="ml-2 bg-emerald-500 text-white">
                              {conv.unreadCount}
                            </Badge>
                          )}
                        </div>
                        {conv.companyName && (
                          <span className="conversation-company inline-flex items-center gap-1 text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full mb-1">
                            <Building2 className="h-3 w-3" />
                            {conv.companyName}
                          </span>
                        )}
                        <p className="conversation-preview text-xs text-muted-foreground truncate leading-relaxed mt-1">
                          {conv.messages[conv.messages.length - 1]?.body || '[Media]'}
                        </p>
                        <p className="text-xs text-muted-foreground/70 mt-1">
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
        <Card className="lg:col-span-2 flex flex-col whatsapp-chat-card">
          {selectedConv ? (
            <>
              <CardHeader className="pb-3 border-b bg-gradient-to-r from-muted/30 to-transparent">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-11 w-11 whatsapp-avatar">
                      <AvatarFallback className="bg-emerald-100 text-emerald-700 font-semibold">
                        {getInitials(selectedConv.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <h3 className="font-semibold text-foreground">{selectedConv.displayName}</h3>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Phone className="h-3 w-3" />
                        {selectedConv.phone}
                        {selectedConv.companyName && (
                          <>
                            <Separator orientation="vertical" className="h-4" />
                            <Building2 className="h-3 w-3" />
                            {selectedConv.companyName}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="whatsapp-message-count text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 rounded-full">
                    {selectedConv.messages.length} wiadomości
                  </span>
                </div>
              </CardHeader>
              
              <ScrollArea className="flex-1 p-4">
                <div className="space-y-4">
                  {selectedConv.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.direction === 'outgoing' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[80%] p-3 ${
                          msg.direction === 'outgoing'
                            ? 'whatsapp-message-outgoing bg-emerald-800 text-white rounded-2xl rounded-br-sm'
                            : 'whatsapp-message-incoming bg-muted/50 border border-border text-foreground rounded-2xl rounded-bl-sm'
                        }`}
                      >
                        {/* Media indicator */}
                        {msg.num_media > 0 && (
                          <div className="whatsapp-attachment flex items-center gap-2 mb-2 p-2 bg-white/10 rounded-lg text-xs">
                            {getMessageTypeIcon(msg)}
                            <span>{msg.media_content_type?.startsWith('image') ? 'Zdjęcie' : 'Załącznik'}</span>
                            {msg.media_url && (
                              <a 
                                href={msg.media_url} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                className="whatsapp-attachment-btn ml-auto px-2 py-0.5 bg-white/20 hover:bg-white/30 rounded text-xs font-medium transition-colors"
                              >
                                Otwórz
                              </a>
                            )}
                          </div>
                        )}
                        
                        {/* Content */}
                        <p className="text-sm whitespace-pre-wrap leading-relaxed">
                          {msg.body || <span className="whatsapp-no-content italic opacity-60">[Brak treści]</span>}
                        </p>
                        
                        {/* Timestamp and status */}
                        <div className={`flex items-center gap-2 text-xs mt-2 ${
                          msg.direction === 'outgoing' ? 'text-white/60' : 'text-muted-foreground'
                        }`}>
                          <span>{formatTime(msg.created_at)}</span>
                          {msg.direction === 'outgoing' && (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>
              
              {/* Reply Input */}
              {viewMode === 'accountant' && (
                <div className="whatsapp-reply-area p-4 border-t bg-muted/20">
                  <div className="flex gap-2">
                    <Input
                      placeholder="Napisz odpowiedź..."
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendReply()}
                      className="flex-1 bg-background"
                      disabled={sending}
                    />
                    <Button onClick={handleSendReply} disabled={!replyText.trim() || sending} className="bg-emerald-600 hover:bg-emerald-700">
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
                  <p className="text-xs text-muted-foreground mt-2">
                    Odpowiedź zostanie wysłana przez WhatsApp
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
              <MessageSquare className="h-16 w-16 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium mb-2">Wybierz konwersację</h3>
              <p className="text-muted-foreground text-sm">
                Kliknij konwersację po lewej stronie, aby wyświetlić szczegóły
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
