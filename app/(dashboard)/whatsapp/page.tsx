'use client'

import { useState } from 'react'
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
import { 
  mockWhatsAppMessages,
  mockCompanies,
  mockUsers,
  getUserById,
  getCompanyById,
} from '@/lib/mock-data'
import { formatDateTime, formatTime } from '@/lib/utils'

export default function WhatsAppPage() {
  const { viewMode } = useApp()
  const [selectedConversation, setSelectedConversation] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  
  // Get unique conversations (by phone number)
  const conversations = mockWhatsAppMessages.reduce((acc, msg) => {
    const key = msg.phone_number
    if (!acc[key]) {
      const user = msg.user_id ? getUserById(msg.user_id) : null
      const company = msg.company_id ? getCompanyById(msg.company_id) : null
      acc[key] = {
        phone: key,
        user,
        company,
        messages: [],
        needsHuman: false,
        lastMessageTime: msg.created_at,
      }
    }
    acc[key].messages.push(msg)
    if (msg.needs_human && !msg.human_handled) {
      acc[key].needsHuman = true
    }
    if (new Date(msg.created_at) > new Date(acc[key].lastMessageTime)) {
      acc[key].lastMessageTime = msg.created_at
    }
    return acc
  }, {} as Record<string, { phone: string; user: any; company: any; messages: typeof mockWhatsAppMessages; needsHuman: boolean; lastMessageTime: string }>)
  
  const conversationList = Object.values(conversations).sort(
    (a, b) => new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime()
  )
  
  const selectedConv = selectedConversation ? conversations[selectedConversation] : null
  
  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }
  
  const getMessageTypeIcon = (type: string) => {
    switch (type) {
      case 'image':
        return <Image className="h-4 w-4" />
      case 'document':
        return <FileText className="h-4 w-4" />
      case 'voice':
        return <Mic className="h-4 w-4" />
      default:
        return null
    }
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <MessageSquare className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              WhatsApp AI
            </h1>
          </div>
          <p className="text-muted-foreground">
            Komunikacja z klientami przez WhatsApp z asystentem AI
          </p>
        </div>
        
        <div className="flex gap-2">
          <Button variant="outline" size="sm">
            <Filter className="h-4 w-4 mr-2" />
            Filtruj
          </Button>
          <Button variant="outline" size="sm">
            <RefreshCw className="h-4 w-4 mr-2" />
            Odśwież
          </Button>
        </div>
      </div>
      
      {/* Main Content */}
      <div className="grid lg:grid-cols-3 gap-4 h-[calc(100vh-220px)]">
        {/* Conversations List */}
        <Card className="lg:col-span-1">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Konwersacje</CardTitle>
            <Tabs defaultValue="needs_attention" className="w-full">
              <TabsList className="w-full">
                <TabsTrigger value="needs_attention" className="flex-1 text-xs">
                  Wymaga uwagi
                  <Badge variant="destructive" className="ml-1 h-5 px-1.5">
                    {conversationList.filter(c => c.needsHuman).length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger value="all" className="flex-1 text-xs">Wszystkie</TabsTrigger>
              </TabsList>
            </Tabs>
          </CardHeader>
          <CardContent className="p-0">
            <ScrollArea className="h-[calc(100vh-380px)]">
              {conversationList.map((conv) => (
                <div
                  key={conv.phone}
                  className={`p-4 border-b cursor-pointer hover:bg-muted/50 transition-colors ${
                    selectedConversation === conv.phone ? 'bg-muted' : ''
                  }`}
                  onClick={() => setSelectedConversation(conv.phone)}
                >
                  <div className="flex items-start gap-3">
                    <Avatar className="h-10 w-10">
                      <AvatarFallback className="bg-emerald-100 text-emerald-700 text-sm">
                        {conv.user ? getInitials(conv.user.name) : '?'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-medium text-sm truncate">
                          {conv.user?.name || conv.phone}
                        </span>
                        {conv.needsHuman && (
                          <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-xs shrink-0 ml-2">
                            Wymaga uwagi
                          </Badge>
                        )}
                      </div>
                      {conv.company && (
                        <div className="flex items-center gap-1 text-xs text-muted-foreground mb-1">
                          <Building2 className="h-3 w-3" />
                          {conv.company.name}
                        </div>
                      )}
                      <p className="text-xs text-muted-foreground truncate">
                        {conv.messages[conv.messages.length - 1]?.content || 
                         conv.messages[conv.messages.length - 1]?.voice_transcription || 
                         'Wiadomość głosowa'}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {formatDateTime(conv.lastMessageTime)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </ScrollArea>
          </CardContent>
        </Card>
        
        {/* Conversation Detail */}
        <Card className="lg:col-span-2 flex flex-col">
          {selectedConv ? (
            <>
              <CardHeader className="pb-3 border-b">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10">
                      <AvatarFallback className="bg-emerald-100 text-emerald-700">
                        {selectedConv.user ? getInitials(selectedConv.user.name) : '?'}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <h3 className="font-semibold">{selectedConv.user?.name || selectedConv.phone}</h3>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Phone className="h-3 w-3" />
                        {selectedConv.phone}
                        {selectedConv.company && (
                          <>
                            <Separator orientation="vertical" className="h-4" />
                            <Building2 className="h-3 w-3" />
                            {selectedConv.company.name}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  {selectedConv.needsHuman && viewMode === 'accountant' && (
                    <Button size="sm">
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                      Oznacz jako obsłużone
                    </Button>
                  )}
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
                        className={`max-w-[80%] rounded-lg p-3 ${
                          msg.direction === 'outgoing'
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted'
                        }`}
                      >
                        {/* Message Type Icon */}
                        {msg.message_type !== 'text' && (
                          <div className="flex items-center gap-2 mb-2 text-xs opacity-70">
                            {getMessageTypeIcon(msg.message_type)}
                            {msg.message_type === 'voice' && 'Wiadomość głosowa'}
                            {msg.message_type === 'image' && 'Zdjęcie'}
                            {msg.message_type === 'document' && 'Dokument'}
                          </div>
                        )}
                        
                        {/* Voice Transcription */}
                        {msg.voice_transcription && (
                          <div className="mb-2 p-2 rounded bg-black/10 text-xs">
                            <span className="opacity-70">Transkrypcja: </span>
                            {msg.voice_transcription}
                          </div>
                        )}
                        
                        {/* Content */}
                        <p className="text-sm">{msg.content || msg.ai_response}</p>
                        
                        {/* AI Intent */}
                        {msg.ai_intent && msg.direction === 'incoming' && (
                          <div className="flex items-center gap-1 mt-2 text-xs opacity-70">
                            <Bot className="h-3 w-3" />
                            Intencja: {msg.ai_intent}
                            {msg.ai_confidence && ` (${Math.round(msg.ai_confidence * 100)}%)`}
                          </div>
                        )}
                        
                        {/* Needs Human Badge */}
                        {msg.needs_human && !msg.human_handled && msg.direction === 'incoming' && (
                          <Badge variant="outline" className="mt-2 bg-amber-100 text-amber-800 border-amber-200 text-xs">
                            <AlertCircle className="h-3 w-3 mr-1" />
                            Wymaga odpowiedzi księgowej
                          </Badge>
                        )}
                        
                        {/* Timestamp */}
                        <p className={`text-xs mt-2 ${
                          msg.direction === 'outgoing' ? 'text-primary-foreground/70' : 'text-muted-foreground'
                        }`}>
                          {formatTime(msg.created_at)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>
              
              {/* Reply Input */}
              {viewMode === 'accountant' && (
                <div className="p-4 border-t">
                  <div className="flex gap-2">
                    <Input
                      placeholder="Napisz odpowiedź..."
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      className="flex-1"
                    />
                    <Button disabled={!replyText.trim()}>
                      <Send className="h-4 w-4 mr-2" />
                      Wyślij
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    Odpowiedź zostanie wysłana przez główny numer WhatsApp biura
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
              <MessageSquare className="h-16 w-16 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-medium mb-2">Wybierz konwersację</h3>
              <p className="text-muted-foreground text-sm">
                Kliknij na konwersację po lewej stronie, aby wyświetlić szczegóły
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
