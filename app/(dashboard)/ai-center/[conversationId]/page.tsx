'use client'

import { useState, useEffect, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { 
  ArrowLeft,
  Send,
  Paperclip,
  Image as ImageIcon,
  FileText,
  Phone,
  Building2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Bot,
  Loader2,
  MoreVertical,
  RefreshCw,
  ExternalLink,
  Sparkles,
  Eye,
  ChevronRight,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Textarea } from '@/components/ui/textarea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import type { Conversation, WhatsAppMessage, AIDocumentClass, MissingDocument } from '@/lib/types'
import { AI_DOCUMENT_CLASS_LABELS } from '@/lib/types'
import { formatDistanceToNow, format } from 'date-fns'
import { pl } from 'date-fns/locale'
import { toast } from 'sonner'
import { AIFeedbackPanel } from '@/components/ai-feedback-panel'
import { isSendEnter } from '@/lib/send-on-enter'

export default function ConversationPage() {
  const params = useParams()
  const router = useRouter()
  const conversationId = params.conversationId as string
  const { activeCompany, missingDocuments, currentUser } = useApp()
  const { currentUser: authUser } = useAuth()
  
  // Get the actual user
  const user = authUser || currentUser
  
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [messages, setMessages] = useState<WhatsAppMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [messageText, setMessageText] = useState('')
  const [previewImage, setPreviewImage] = useState<string | null>(null)
  const [accessDenied, setAccessDenied] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Pobierz dane konwersacji
  useEffect(() => {
    if (conversationId && user) {
      fetchConversation()
    }
  }, [conversationId, user])

  // Scroll do dołu przy nowych wiadomościach
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const fetchConversation = async () => {
    if (!user) return
    
    setLoading(true)
    setAccessDenied(false)
    try {
      // SECURITY: Pass user_id and user_role for access control
      const params = new URLSearchParams()
      params.set('user_id', user.id)
      params.set('user_role', user.role)
      
      const response = await fetch(`/api/ai-center/conversations/${conversationId}?${params.toString()}`)
      const data = await response.json()
      
      if (response.status === 403) {
        setAccessDenied(true)
        toast.error('Brak dostępu do tej konwersacji')
        return
      }
      
      if (data.success) {
        setConversation(data.conversation)
        setMessages(data.messages || [])
      } else {
        toast.error('Nie udało się pobrać konwersacji')
      }
    } catch (error) {
      console.error('[v0] Error fetching conversation:', error)
      toast.error('Błąd połączenia')
    } finally {
      setLoading(false)
    }
  }

  const handleSendMessage = async () => {
    if (!messageText.trim() || !conversation) return

    setSending(true)
    try {
      const response = await fetch('/api/ai-center/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: conversationId,
          to_number: conversation.contact_phone,
          body: messageText,
        }),
      })

      const data = await response.json()

      if (data.success) {
        setMessages(prev => [...prev, data.message])
        setMessageText('')
        toast.success('Wiadomość wysłana')
      } else {
        toast.error(data.error || 'Nie udało się wysłać wiadomości')
      }
    } catch (error) {
      toast.error('Błąd wysyłania')
    } finally {
      setSending(false)
    }
  }

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (isSendEnter(e)) {
      e.preventDefault()
      handleSendMessage()
    }
  }

  const formatTime = (dateStr: string) => {
    try {
      return format(new Date(dateStr), 'HH:mm', { locale: pl })
    } catch {
      return ''
    }
  }

  const formatDate = (dateStr: string) => {
    try {
      return format(new Date(dateStr), 'd MMMM yyyy', { locale: pl })
    } catch {
      return ''
    }
  }

  // Grupuj wiadomości po dniu
  const groupedMessages = messages.reduce((groups, message) => {
    const date = format(new Date(message.created_at), 'yyyy-MM-dd')
    if (!groups[date]) {
      groups[date] = []
    }
    groups[date].push(message)
    return groups
  }, {} as Record<string, WhatsAppMessage[]>)

  // Braki dla firmy konwersacji
  const companyMissing = conversation?.company_id && Array.isArray(missingDocuments)
    ? missingDocuments.filter(d => d.company_id === conversation.company_id && !d.resolved)
    : []

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (accessDenied) {
    return (
      <div className="flex flex-col items-center justify-center h-full">
        <AlertTriangle className="h-12 w-12 text-destructive mb-4" />
        <h3 className="font-medium text-lg">Brak dostępu</h3>
        <p className="text-muted-foreground text-center mt-2 max-w-md">
          Nie masz uprawnień do przeglądania tej konwersacji. Możesz widzieć tylko rozmowy firm, do których masz dostęp.
        </p>
        <Button variant="outline" className="mt-4" onClick={() => router.push('/ai-center')}>
          Wróć do listy
        </Button>
      </div>
    )
  }

  if (!conversation) {
    return (
      <div className="flex flex-col items-center justify-center h-full">
        <AlertTriangle className="h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="font-medium">Nie znaleziono konwersacji</h3>
        <Button variant="outline" className="mt-4" onClick={() => router.push('/ai-center')}>
          Wróć do listy
        </Button>
      </div>
    )
  }

  return (
    <div className="flex h-full">
      {/* Main Chat Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Chat Header */}
        <div className="flex items-center gap-4 p-4 border-b bg-background">
          <Button variant="ghost" size="icon" onClick={() => router.push('/ai-center')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          
          <Avatar className="h-10 w-10">
            <AvatarFallback className={conversation.company ? 'bg-primary/10 text-primary' : 'bg-muted'}>
              {conversation.company ? (
                <Building2 className="h-5 w-5" />
              ) : (
                conversation.contact_name?.substring(0, 2).toUpperCase() || '??'
              )}
            </AvatarFallback>
          </Avatar>

          <div className="flex-1 min-w-0">
            <h2 className="font-semibold truncate">
              {conversation.company?.name || conversation.contact_name || 'Nieznany kontakt'}
            </h2>
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <Phone className="h-3 w-3" />
              {conversation.contact_phone.replace('whatsapp:', '')}
            </p>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon">
                <MoreVertical className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={fetchConversation}>
                <RefreshCw className="h-4 w-4 mr-2" />
                Odśwież
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem>
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Oznacz jako rozwiązane
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Messages */}
        <ScrollArea className="flex-1 p-4">
          <div className="space-y-4 max-w-3xl mx-auto">
            {Object.entries(groupedMessages).map(([date, dayMessages]) => (
              <div key={date}>
                {/* Date separator */}
                <div className="flex items-center gap-4 my-6">
                  <Separator className="flex-1" />
                  <span className="text-xs text-muted-foreground bg-background px-2">
                    {formatDate(dayMessages[0].created_at)}
                  </span>
                  <Separator className="flex-1" />
                </div>

                {/* Messages for this day */}
                {dayMessages.map((message) => (
                  <MessageBubble 
                    key={message.id} 
                    message={message} 
                    onImageClick={setPreviewImage}
                    accountantId={user?.id}
                    companyId={conversation.company?.id}
                    conversationPhone={conversation.contact_phone}
                    onFeedbackSubmitted={(messageId, feedbackType) => {
                      // Update local state to hide the panel
                      setMessages(prev => prev.map(m => 
                        m.id === messageId 
                          ? { ...m, ai_feedback_id: 'submitted', ai_feedback_type: feedbackType } as typeof m
                          : m
                      ))
                    }}
                  />
                ))}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
        </ScrollArea>

        {/* Message Input */}
        <div className="p-4 border-t bg-background">
          <div className="flex items-end gap-2 max-w-3xl mx-auto">
            <Button variant="ghost" size="icon" className="flex-shrink-0">
              <Paperclip className="h-5 w-5" />
            </Button>
            <Textarea
              placeholder="Napisz wiadomość..."
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              onKeyDown={handleKeyPress}
              className="min-h-[44px] max-h-32 resize-none"
              rows={1}
            />
            <Button 
              onClick={handleSendMessage} 
              disabled={!messageText.trim() || sending}
              className="flex-shrink-0"
            >
              {sending ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Send className="h-5 w-5" />
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Context Panel */}
      <div className="w-80 border-l bg-muted/30 flex flex-col overflow-hidden">
        <div className="p-4 border-b">
          <h3 className="font-semibold">Kontekst</h3>
        </div>
        
        <ScrollArea className="flex-1">
          <div className="p-4 space-y-6">
            {/* Company Info */}
            {conversation.company && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Building2 className="h-4 w-4" />
                    Dane firmy
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm space-y-1">
                  <p className="font-medium">{conversation.company.name}</p>
                  {conversation.company.nip && (
                    <p className="text-muted-foreground">NIP: {conversation.company.nip}</p>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Missing Documents */}
            {companyMissing.length > 0 && (
              <Card className="border-amber-200 bg-amber-50/50">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2 text-amber-700">
                    <AlertTriangle className="h-4 w-4" />
                    Brakujące dokumenty ({companyMissing.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-sm">
                  <ul className="space-y-2">
                    {companyMissing.slice(0, 5).map((doc) => (
                      <li key={doc.id} className="flex items-start gap-2">
                        <FileText className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
                        <span className="text-amber-800">{doc.description}</span>
                      </li>
                    ))}
                  </ul>
                  {companyMissing.length > 5 && (
                    <p className="text-xs text-amber-600 mt-2">
                      + {companyMissing.length - 5} więcej
                    </p>
                  )}
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="w-full mt-3 border-amber-300 text-amber-700 hover:bg-amber-100"
                  >
                    <Send className="h-4 w-4 mr-2" />
                    Wyślij listę braków
                  </Button>
                </CardContent>
              </Card>
            )}

            {/* Recent Documents */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  Ostatnie dokumenty
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                {messages.filter(m => m.num_media > 0).length === 0 ? (
                  <p className="text-muted-foreground">Brak przesłanych dokumentów</p>
                ) : (
                  <ul className="space-y-2">
                    {messages
                      .filter(m => m.num_media > 0)
                      .slice(-5)
                      .reverse()
                      .map((msg) => (
                        <li key={msg.id} className="flex items-center gap-2 text-xs">
                          {msg.media_content_type?.startsWith('image/') ? (
                            <ImageIcon className="h-4 w-4 text-blue-500" />
                          ) : (
                            <FileText className="h-4 w-4 text-red-500" />
                          )}
                          <span className="truncate flex-1">
                            {msg.ai_document_class 
                              ? AI_DOCUMENT_CLASS_LABELS[msg.ai_document_class as AIDocumentClass]
                              : 'Załącznik'}
                          </span>
                          <span className="text-muted-foreground">
                            {formatTime(msg.created_at)}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* AI Analysis Summary */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Sparkles className="h-4 w-4" />
                  Analiza AI
                </CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <div className="space-y-2">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Przeanalizowanych:</span>
                    <span className="font-medium">
                      {messages.filter(m => m.ai_analysis_status === 'completed').length}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Oczekujących:</span>
                    <span className="font-medium">
                      {messages.filter(m => m.ai_analysis_status === 'pending').length}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </ScrollArea>
      </div>

      {/* Image Preview Dialog */}
      <Dialog open={!!previewImage} onOpenChange={() => setPreviewImage(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Podgląd załącznika</DialogTitle>
          </DialogHeader>
          {previewImage && (
            <div className="flex items-center justify-center">
              <img 
                src={previewImage} 
                alt="Preview" 
                className="max-h-[70vh] object-contain rounded-lg"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Komponent bąbelka wiadomości
function MessageBubble({ 
  message, 
  onImageClick,
  accountantId,
  companyId,
  conversationPhone,
  onFeedbackSubmitted
}: { 
  message: WhatsAppMessage
  onImageClick: (url: string) => void
  accountantId?: string
  companyId?: string
  conversationPhone?: string
  onFeedbackSubmitted?: (messageId: string, feedbackType: string) => void
}) {
  const isOutgoing = message.direction === 'outgoing'
  const isAiMessage = message.answer_source?.toLowerCase().includes('ai') || 
                       message.answer_source?.toLowerCase().includes('pattern') ||
                       (isOutgoing && message.ai_confidence !== undefined && message.ai_confidence !== null)
  
  const formatTime = (dateStr: string) => {
    try {
      return format(new Date(dateStr), 'HH:mm', { locale: pl })
    } catch {
      return ''
    }
  }

  return (
    <div className={`flex ${isOutgoing ? 'justify-end' : 'justify-start'} mb-2`}>
      <div 
        className={`max-w-[70%] rounded-2xl px-4 py-2 ${
          isOutgoing 
            ? 'bg-primary text-primary-foreground rounded-br-md' 
            : 'bg-muted rounded-bl-md'
        }`}
      >
        {/* Media attachment */}
        {message.num_media > 0 && (message.stored_file_url || message.media_url) && (
          <div className="mb-2">
            {message.media_content_type?.startsWith('image/') ? (
              <img 
                src={message.stored_file_url || message.media_url}
                alt="Załącznik"
                className="max-w-full rounded-lg cursor-pointer hover:opacity-90 transition-opacity"
                style={{ maxHeight: '300px' }}
                onClick={() => onImageClick(message.stored_file_url || message.media_url || '')}
              />
            ) : (
              <a 
                href={message.stored_file_url || message.media_url} 
                target="_blank" 
                rel="noopener noreferrer"
                className={`flex items-center gap-2 p-2 rounded-lg ${
                  isOutgoing ? 'bg-primary-foreground/10' : 'bg-background'
                }`}
              >
                <FileText className="h-8 w-8" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">
                    {message.file_name || 'Dokument'}
                  </p>
                  <p className="text-xs opacity-70">
                    {message.media_content_type}
                  </p>
                </div>
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </div>
        )}

        {/* AI Analysis Badge */}
        {message.ai_document_class && (
          <div className={`flex items-center gap-1 mb-1 text-xs ${
            isOutgoing ? 'text-primary-foreground/80' : 'text-muted-foreground'
          }`}>
            <Sparkles className="h-3 w-3" />
            <span>
              {AI_DOCUMENT_CLASS_LABELS[message.ai_document_class as AIDocumentClass]}
            </span>
          </div>
        )}

        {/* Message body */}
        {(message as { raw_payload?: { voice?: boolean } | null }).raw_payload?.voice && (
          <p className="mb-1 text-xs opacity-70">🎤 Wiadomość głosowa – przepisana na tekst</p>
        )}
        {message.body && (
          <p className="text-sm whitespace-pre-wrap break-words">{message.body}</p>
        )}

        {/* AI Feedback Panel - for AI messages without feedback yet */}
        {isAiMessage && accountantId && !(message as unknown as { ai_feedback_id?: string }).ai_feedback_id && (
          <div className="mt-2 pt-2 border-t border-primary-foreground/20">
            <AIFeedbackPanel
              messageId={message.id}
              aiAnswer={message.body || ''}
              companyId={companyId}
              conversationId={conversationPhone}
              accountantId={accountantId}
              intentKey={message.detected_intent || undefined}
              detectedIntent={message.detected_intent || undefined}
              aiConfidence={message.ai_confidence || undefined}
              compact
              onFeedbackSubmitted={(feedbackType) => {
                onFeedbackSubmitted?.(message.id, feedbackType)
              }}
            />
          </div>
        )}

        {/* Time */}
        <div className={`flex justify-end mt-1 ${
          isOutgoing ? 'text-primary-foreground/60' : 'text-muted-foreground'
        }`}>
          <span className="text-xs">{formatTime(message.created_at)}</span>
          {isOutgoing && (
            <CheckCircle2 className="h-3 w-3 ml-1" />
          )}
        </div>
      </div>
    </div>
  )
}
