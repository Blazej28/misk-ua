'use client'

import { LoadOlder } from '@/components/load-older'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { MyWhatsAppNumberButton } from '@/components/whatsapp/my-number-button'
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
  Check,
  Eye,
  EyeOff,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useApp } from '@/lib/context'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatTime } from '@/lib/utils'
import { AIFeedbackPanel } from '@/components/ai-feedback-panel'

// Typ wiadomości z bazy danych (rozszerzony o pola review)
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
  // Review status fields
  is_read?: boolean
  is_reviewed?: boolean
  reviewed_by?: string | null
  reviewed_at?: string | null
  attachment_reviewed?: boolean
  attachment_reviewed_by?: string | null
  attachment_reviewed_at?: string | null
  ai_response_reviewed?: boolean
  ai_response_reviewed_by?: string | null
  ai_response_reviewed_at?: string | null
  ai_feedback_id?: string | null
  ai_feedback_type?: string | null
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
type ConversationStatus = 'action_required' | 'handled_by_ai' | 'has_attachments' | 'normal'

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
  // Computed review counts
  unreadCount: number
  unviewedAiCount: number
  unviewedAttachmentCount: number
  status: ConversationStatus
  lastIncoming: boolean
  hasAttachments: boolean
  attachmentCount: number
  handledByAi: boolean
}

// Filtr kafelków - nowe nazwy
type StatFilter = 'all' | 'unread' | 'action_required' | 'ai_replied' | 'new_attachments'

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
  if (cleaned.length === 12 && cleaned.startsWith('380')) {
    return `+380 ${cleaned.slice(3, 5)} ${cleaned.slice(5, 8)} ${cleaned.slice(8, 10)} ${cleaned.slice(10)}`
  }
  if (cleaned.length === 9) {
    return `+380 ${cleaned.slice(0, 2)} ${cleaned.slice(2, 5)} ${cleaned.slice(5, 7)} ${cleaned.slice(7)}`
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

  // Local review state (for optimistic updates before DB migration)
  const [localReviewState, setLocalReviewState] = useState<
    Record<
      string,
      {
        is_reviewed?: boolean
        attachment_reviewed?: boolean
        ai_response_reviewed?: boolean
      }
    >
  >({})

  const user = authUser || currentUser

  const accessibleCompanyIds = useMemo(() => {
    return userCompanies.map(c => c.id)
  }, [userCompanies])

  // Pobierz użytkowników firm (przez API; przeglądarka nie czyta tabel bezpośrednio)
  const fetchUsers = useCallback(async () => {
    const seq = ++usersRequest.current
    try {
      const qs = activeCompany ? `?companyId=${encodeURIComponent(activeCompany.id)}` : ''
      const res = await fetch(`/api/whatsapp/messages${qs}`, { cache: 'no-store' })
      if (seq !== usersRequest.current || !res.ok) return
      const { users, companyUsers } = (await res.json()) as { users: DbUser[]; companyUsers: DbCompanyUser[] }
      const cache: Record<string, DbUser> = {}
      ;(users ?? []).forEach(u => {
        if (u.phone) cache[u.phone.replace(/\D/g, '')] = u
      })
      setUsersCache(cache)
      setCompanyUsersCache(companyUsers ?? [])
    } catch (err) {
      console.error('[whatsapp] Error fetching users:', err)
    }
  }, [activeCompany?.id])

  // Numer ostatniego zapytania: starsza, wolniejsza odpowiedź (np. wszystkie firmy przed wyborem firmy)
  // nie może nadpisać wyniku dla aktualnie wybranej firmy
  const messagesRequest = useRef(0)
  const usersRequest = useRef(0)

  // Pobierz wiadomości z bazy
  // „Wczytaj starsze”: limit rośnie dla wybranej firmy, zmiana firmy wraca do 1000 najnowszych
  const [older, setOlder] = useState({ company: '', limit: 1000 })
  const [hasOlder, setHasOlder] = useState(false)
  const companyKey = activeCompany?.id ?? ''
  const messageLimit = older.company === companyKey ? older.limit : 1000
  const fetchMessages = useCallback(async () => {
    const seq = ++messagesRequest.current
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
      if (user.role !== 'super_admin' && !activeCompany && accessibleCompanyIds.length === 0) {
        clearTimeout(timeoutId)
        setMessages([])
        setLoading(false)
        return
      }
      const qs = `?limit=${messageLimit}${activeCompany ? `&companyId=${encodeURIComponent(activeCompany.id)}` : ''}`
      const res = await fetch(`/api/whatsapp/messages${qs}`, { cache: 'no-store' })
      clearTimeout(timeoutId)
      if (seq !== messagesRequest.current) return
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const { messages: data, more } = (await res.json()) as { messages: WhatsAppMessage[]; more?: boolean }
      if (seq !== messagesRequest.current) return
      // W wybranej firmie tylko jej rozmowy
      const companyId = activeCompany?.id
      setMessages((data || []).filter(m => !companyId || m.company_id === companyId))
      setHasOlder(!!more)
      setError(null)
    } catch (err) {
      clearTimeout(timeoutId)
      console.error('[whatsapp] fetch error', err)
      setError('Nie udało się pobrać wiadomości WhatsApp.')
    } finally {
      setLoading(false)
    }
  }, [user?.id, user?.role, activeCompany?.id, accessibleCompanyIds, messageLimit])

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
  const lookupUserByPhone = useCallback(
    (phone: string): { user: DbUser | null; role: string | null } => {
      const normalizedPhone = phone.replace(/\D/g, '')
      const variants = [
        normalizedPhone,
        normalizedPhone.startsWith('380') ? normalizedPhone.slice(3) : `380${normalizedPhone.replace(/^0/, '')}`,
      ]

      for (const variant of variants) {
        if (usersCache[variant]) {
          const foundUser = usersCache[variant]
          let role: string | null = null
          if (activeCompany) {
            const cu = companyUsersCache.find(cu => cu.user_id === foundUser.id && cu.company_id === activeCompany.id)
            role = cu?.role || null
          }
          return { user: foundUser, role }
        }
      }

      return { user: null, role: null }
    },
    [usersCache, companyUsersCache, activeCompany],
  )

  // Get effective review state for a message (local state takes precedence)
  const getMessageReviewState = useCallback(
    (msg: WhatsAppMessage) => {
      const local = localReviewState[msg.id]
      return {
        is_reviewed: local?.is_reviewed ?? msg.is_reviewed ?? false,
        attachment_reviewed: local?.attachment_reviewed ?? msg.attachment_reviewed ?? false,
        ai_response_reviewed: local?.ai_response_reviewed ?? msg.ai_response_reviewed ?? false,
      }
    },
    [localReviewState],
  )

  // Check if message is from AI
  const isAiMessage = (msg: WhatsAppMessage): boolean => {
    return (
      msg.direction === 'outgoing' &&
      (msg.answer_source?.includes('ai') ||
        msg.status === 'auto_sent' ||
        msg.answer_source === 'pattern_match' ||
        msg.answer_source === 'ai_generated')
    )
  }

  // Check if message has attachments
  const hasAttachment = (msg: WhatsAppMessage): boolean => {
    return msg.num_media > 0 || !!msg.media_url
  }

  // Grupuj wiadomości w konwersacje
  const conversations: Record<string, Conversation> = useMemo(() => {
    return messages.reduce(
      (acc, msg) => {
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
            unviewedAiCount: 0,
            unviewedAttachmentCount: 0,
            status: 'normal',
            lastIncoming: false,
            hasAttachments: false,
            attachmentCount: 0,
            handledByAi: false,
          }
        }

        acc[cleanPhone].messages.push(msg)

        if (new Date(msg.created_at) > new Date(acc[cleanPhone].lastMessageTime)) {
          acc[cleanPhone].lastMessageTime = msg.created_at
        }

        // Get effective review state
        const reviewState = getMessageReviewState(msg)

        // Count unread incoming messages (client messages not reviewed)
        if (msg.direction === 'incoming' && !reviewState.is_reviewed) {
          acc[cleanPhone].unreadCount++
        }

        // Count unreviewed AI responses
        if (isAiMessage(msg) && !reviewState.ai_response_reviewed) {
          acc[cleanPhone].unviewedAiCount++
        }

        // Count unreviewed attachments
        if (hasAttachment(msg)) {
          acc[cleanPhone].hasAttachments = true
          acc[cleanPhone].attachmentCount += msg.num_media || 1
          if (!reviewState.attachment_reviewed) {
            acc[cleanPhone].unviewedAttachmentCount++
          }
        }

        if (isAiMessage(msg)) {
          acc[cleanPhone].handledByAi = true
        }

        return acc
      },
      {} as Record<string, Conversation>,
    )
  }, [messages, lookupUserByPhone, getMessageReviewState])

  // Oblicz statusy konwersacji
  const conversationsWithStatus = useMemo(() => {
    return Object.values(conversations).map(conv => {
      const sortedMessages = [...conv.messages].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )

      const lastMessage = sortedMessages[0]
      const lastIncoming = lastMessage?.direction === 'incoming'

      // Action required: last message is from client and no later response
      let actionRequired = false
      if (lastIncoming) {
        const lastIncomingTime = new Date(lastMessage.created_at).getTime()
        const hasLaterOutgoing = sortedMessages.some(
          m => m.direction === 'outgoing' && new Date(m.created_at).getTime() > lastIncomingTime,
        )
        actionRequired = !hasLaterOutgoing
      }

      let status: ConversationStatus = 'normal'
      if (actionRequired) status = 'action_required'
      else if (conv.handledByAi) status = 'handled_by_ai'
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
      case 'unread':
        return sortedConversations.filter(c => c.unreadCount > 0)
      case 'action_required':
        return sortedConversations.filter(c => c.status === 'action_required')
      case 'ai_replied':
        return sortedConversations.filter(c => c.unviewedAiCount > 0)
      case 'new_attachments':
        return sortedConversations.filter(c => c.unviewedAttachmentCount > 0)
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

    if (userManuallySelected) {
      const stillExists = selectedConversation
        ? filteredConversations.some(c => c.phone === selectedConversation)
        : false

      if (!stillExists) {
        setSelectedConversation(filteredConversations[0].phone)
        setUserManuallySelected(false)
      }
      return
    }

    if (!selectedConversation) {
      setSelectedConversation(filteredConversations[0].phone)
    }
  }, [filteredConversations, selectedConversation, userManuallySelected])

  // Statystyki - nowe kafelki
  const stats = useMemo(() => {
    // 1. Nieprzeczytane: incoming messages not reviewed
    const unread = messages.filter(msg => {
      if (msg.direction !== 'incoming') return false
      const reviewState = getMessageReviewState(msg)
      return !reviewState.is_reviewed
    }).length

    // 2. Wymagają odpowiedzi: conversations where last is incoming with no later response
    const actionRequired = sortedConversations.filter(c => c.status === 'action_required').length

    // 3. AI odpowiedziało: AI messages not reviewed
    const aiReplied = messages.filter(msg => {
      if (!isAiMessage(msg)) return false
      const reviewState = getMessageReviewState(msg)
      return !reviewState.ai_response_reviewed
    }).length

    // 4. Nowe załączniki: messages with attachments not reviewed
    const newAttachments = messages.filter(msg => {
      if (!hasAttachment(msg)) return false
      const reviewState = getMessageReviewState(msg)
      return !reviewState.attachment_reviewed
    }).length

    return { unread, actionRequired, aiReplied, newAttachments }
  }, [messages, sortedConversations, getMessageReviewState])

  // Toggle message reviewed state
  const handleToggleMessageReviewed = useCallback(
    async (messageId: string, reviewType: 'message' | 'attachment' | 'ai_response', checked: boolean) => {
      // Optimistic update
      setLocalReviewState(prev => {
        const current = prev[messageId] || {}
        const key =
          reviewType === 'message'
            ? 'is_reviewed'
            : reviewType === 'attachment'
              ? 'attachment_reviewed'
              : 'ai_response_reviewed'
        return {
          ...prev,
          [messageId]: {
            ...current,
            [key]: checked,
          },
        }
      })

      // Send to API
      try {
        const response = await fetch('/api/whatsapp/messages/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messageId,
            reviewType,
            checked,
            userId: user?.id,
          }),
        })

        if (!response.ok) {
          throw new Error('Failed to update review status')
        }
      } catch (err) {
        console.error('[whatsapp] Error updating review status:', err)
        // Revert optimistic update on error
        setLocalReviewState(prev => {
          const current = prev[messageId] || {}
          const key =
            reviewType === 'message'
              ? 'is_reviewed'
              : reviewType === 'attachment'
                ? 'attachment_reviewed'
                : 'ai_response_reviewed'
          return {
            ...prev,
            [messageId]: {
              ...current,
              [key]: !checked,
            },
          }
        })
      }
    },
    [user?.id],
  )

  // Mark all messages in conversation as reviewed
  const handleMarkAllReviewed = useCallback(
    async (conv: Conversation) => {
      const messagesToUpdate = conv.messages.filter(msg => {
        const reviewState = getMessageReviewState(msg)
        if (msg.direction === 'incoming' && !reviewState.is_reviewed) return true
        if (isAiMessage(msg) && !reviewState.ai_response_reviewed) return true
        if (hasAttachment(msg) && !reviewState.attachment_reviewed) return true
        return false
      })

      // Optimistic update all
      const updates: Record<
        string,
        { is_reviewed?: boolean; attachment_reviewed?: boolean; ai_response_reviewed?: boolean }
      > = {}
      messagesToUpdate.forEach(msg => {
        updates[msg.id] = {
          is_reviewed: msg.direction === 'incoming' ? true : undefined,
          ai_response_reviewed: isAiMessage(msg) ? true : undefined,
          attachment_reviewed: hasAttachment(msg) ? true : undefined,
        }
      })
      setLocalReviewState(prev => ({ ...prev, ...updates }))

      // Send bulk update
      for (const msg of messagesToUpdate) {
        if (msg.direction === 'incoming') {
          await handleToggleMessageReviewed(msg.id, 'message', true)
        }
        if (isAiMessage(msg)) {
          await handleToggleMessageReviewed(msg.id, 'ai_response', true)
        }
        if (hasAttachment(msg)) {
          await handleToggleMessageReviewed(msg.id, 'attachment', true)
        }
      }
    },
    [getMessageReviewState, handleToggleMessageReviewed],
  )

  // Obsłuż wybór konwersacji - manual selection
  const handleSelectConversation = useCallback(async (phone: string) => {
    setSelectedConversation(phone)
    setUserManuallySelected(true)
    setReplyToMessage(null)
  }, [])

  const selectedConv = selectedConversation
    ? filteredConversations.find(c => c.phone === selectedConversation) ||
      conversationsWithStatus.find(c => c.phone === selectedConversation)
    : null

  // Jak w WhatsAppie: moje wiadomości po prawej na zielonym tle.
  // Gdy oglądam własną rozmowę z MiSKa, moje są przychodzące; w cudzej rozmowie moje są wychodzące (odpowiedzi firmy).
  const ownDigits = (user?.phone ?? '').replace(/\D/g, '').slice(-9)
  const isMine = (msg: WhatsAppMessage, convPhone: string) => {
    const own = !!ownDigits && convPhone.replace(/\D/g, '').slice(-9) === ownDigits
    return own ? msg.direction === 'incoming' : msg.direction === 'outgoing'
  }
  const chronological = (list: WhatsAppMessage[]) =>
    [...list].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

  // Po otwarciu rozmowy i po nowej wiadomości przewijamy na dół, do najnowszej
  const messagesScrollRef = useRef<HTMLDivElement>(null)
  const lastMessageId = selectedConv ? chronological(selectedConv.messages).at(-1)?.id : undefined
  useEffect(() => {
    const el = messagesScrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [selectedConversation, lastMessageId])

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(n => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase()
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
    <TooltipProvider>
      <div className="flex flex-col h-[calc(100vh-100px)]">
        {/* Compact Header */}
        <div className="flex items-center justify-between gap-4 mb-3 flex-shrink-0">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-50">
              <MessageSquare className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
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
            <MyWhatsAppNumberButton />
            <Button variant="outline" size="sm" onClick={fetchMessages} className="h-8 text-xs">
              <RefreshCw className="h-3 w-3 mr-1" />
              Odśwież
            </Button>
          </div>
        </div>

        {/* New Filter Tiles - Accountant Work Queue */}
        <div className="flex gap-2 mb-3 flex-shrink-0 flex-wrap">
          {/* Nieprzeczytane */}
          <button
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
              activeFilter === 'unread'
                ? 'bg-blue-50 border-blue-300 text-blue-700'
                : stats.unread > 0
                  ? 'bg-blue-50/50 border-blue-200 hover:bg-blue-50'
                  : 'bg-background border-border hover:bg-muted/50'
            }`}
            onClick={() => handleStatClick('unread')}
          >
            <Eye className="h-4 w-4" />
            <span className="font-medium">{stats.unread}</span>
            <span className="text-muted-foreground">Nieprzeczytane</span>
          </button>

          {/* Wymagają odpowiedzi */}
          <button
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
              activeFilter === 'action_required'
                ? 'bg-amber-50 border-amber-300 text-amber-700'
                : stats.actionRequired > 0
                  ? 'bg-amber-50/50 border-amber-200 hover:bg-amber-50'
                  : 'bg-background border-border hover:bg-muted/50'
            }`}
            onClick={() => handleStatClick('action_required')}
          >
            <AlertTriangle className="h-4 w-4" />
            <span className="font-medium">{stats.actionRequired}</span>
            <span className="text-muted-foreground">Wymagają odpowiedzi</span>
          </button>

          {/* AI odpowiedziało */}
          <button
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
              activeFilter === 'ai_replied'
                ? 'bg-purple-50 border-purple-300 text-purple-700'
                : stats.aiReplied > 0
                  ? 'bg-purple-50/50 border-purple-200 hover:bg-purple-50'
                  : 'bg-background border-border hover:bg-muted/50'
            }`}
            onClick={() => handleStatClick('ai_replied')}
          >
            <Bot className="h-4 w-4" />
            <span className="font-medium">{stats.aiReplied}</span>
            <span className="text-muted-foreground">AI odpowiedziało</span>
          </button>

          {/* Nowe załączniki */}
          <button
            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition-all ${
              activeFilter === 'new_attachments'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                : stats.newAttachments > 0
                  ? 'bg-emerald-50/50 border-emerald-200 hover:bg-emerald-50'
                  : 'bg-background border-border hover:bg-muted/50'
            }`}
            onClick={() => handleStatClick('new_attachments')}
          >
            <Paperclip className="h-4 w-4" />
            <span className="font-medium">{stats.newAttachments}</span>
            <span className="text-muted-foreground">Nowe załączniki</span>
          </button>
        </div>

        {/* Main Content */}
        <div className="grid lg:grid-cols-3 gap-3 flex-1 min-h-0">
          {/* Conversations List */}
          <Card className="lg:col-span-1 flex flex-col min-h-0">
            <CardHeader className="py-2 px-3 border-b flex-shrink-0">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium">Konwersacje ({filteredConversations.length})</CardTitle>
                {activeFilter !== 'all' && (
                  <Badge variant="secondary" className="text-[10px] h-5">
                    {activeFilter === 'unread' && 'Nieprzeczytane'}
                    {activeFilter === 'action_required' && 'Wymagające'}
                    {activeFilter === 'ai_replied' && 'AI'}
                    {activeFilter === 'new_attachments' && 'Załączniki'}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <div className="flex-1 overflow-y-auto min-h-0">
              {filteredConversations.length === 0 ? (
                <div className="p-6 text-center text-muted-foreground">
                  <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-30" />
                  <p className="text-sm">Brak konwersacji dla tego filtra</p>
                </div>
              ) : (
                filteredConversations.map(conv => (
                  <div
                    key={conv.phone}
                    className={`px-3 py-2.5 border-b cursor-pointer transition-all ${
                      selectedConversation === conv.phone
                        ? 'bg-emerald-50 border-l-2 border-l-emerald-500'
                        : conv.unreadCount > 0
                          ? 'bg-blue-50/30 hover:bg-blue-50/50'
                          : conv.status === 'action_required'
                            ? 'bg-amber-50/50 hover:bg-amber-50'
                            : 'hover:bg-muted/50'
                    }`}
                    onClick={() => handleSelectConversation(conv.phone)}
                  >
                    <div className="flex items-start gap-2">
                      <Avatar className="h-8 w-8 flex-shrink-0">
                        <AvatarFallback
                          className={`text-xs ${
                            conv.unreadCount > 0
                              ? 'bg-blue-200 text-blue-800 font-bold'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {getInitials(conv.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        {/* Name row */}
                        <div className="flex items-center gap-1 mb-0.5">
                          <span
                            className={`text-sm truncate ${
                              conv.unreadCount > 0 || conv.status === 'action_required'
                                ? 'font-semibold'
                                : 'font-medium'
                            }`}
                          >
                            {conv.displayName}
                          </span>
                        </div>

                        {/* Badges row - compact with counts */}
                        <div className="flex items-center gap-1 flex-wrap">
                          {conv.unreadCount > 0 && (
                            <Badge className="h-4 min-w-[16px] p-0 px-1 text-[9px] bg-blue-500 justify-center">
                              {conv.unreadCount} nowe
                            </Badge>
                          )}
                          {conv.status === 'action_required' && (
                            <Badge
                              variant="outline"
                              className="h-4 px-1 text-[9px] border-amber-300 text-amber-700 bg-amber-50"
                            >
                              Wymaga odpowiedzi
                            </Badge>
                          )}
                          {conv.unviewedAiCount > 0 && (
                            <Badge
                              variant="outline"
                              className="h-4 px-1 text-[9px] border-purple-300 text-purple-700 bg-purple-50"
                            >
                              <Bot className="h-2.5 w-2.5 mr-0.5" />
                              {conv.unviewedAiCount}
                            </Badge>
                          )}
                          {conv.unviewedAttachmentCount > 0 && (
                            <Badge
                              variant="outline"
                              className="h-4 px-1 text-[9px] border-emerald-300 text-emerald-700 bg-emerald-50"
                            >
                              <Paperclip className="h-2.5 w-2.5 mr-0.5" />
                              {conv.unviewedAttachmentCount}
                            </Badge>
                          )}
                          {conv.userRole && (
                            <Badge variant="secondary" className="h-4 px-1 text-[9px]">
                              {roleLabels[conv.userRole] || conv.userRole}
                            </Badge>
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
              {hasOlder && (
                <LoadOlder
                  shown={messages.length}
                  total={null}
                  what="wiadomości"
                  busy={loading}
                  onMore={() => setOlder({ company: companyKey, limit: messageLimit + 1000 })}
                />
              )}
            </div>
          </Card>

          {/* Conversation Detail */}
          <Card className="lg:col-span-2 flex flex-col min-h-0">
            {selectedConv ? (
              <>
                {/* Minimal context bar with Mark All Reviewed button */}
                <div className="flex items-center justify-between px-4 py-2 border-b bg-muted/20 flex-shrink-0">
                  <span className="text-sm text-muted-foreground">
                    Rozmowa WhatsApp · {selectedConv.companyName || 'Brak firmy'} · {selectedConv.messages.length}{' '}
                    wiadomości
                  </span>
                  <div className="flex items-center gap-2">
                    {(selectedConv.unreadCount > 0 ||
                      selectedConv.unviewedAiCount > 0 ||
                      selectedConv.unviewedAttachmentCount > 0) && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => handleMarkAllReviewed(selectedConv)}
                          >
                            <CheckCircle2 className="h-3 w-3 mr-1" />
                            Oznacz wszystko
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Oznacz wszystkie wiadomości jako sprawdzone</TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>

                {/* Wiadomości jak w WhatsAppie: najstarsze u góry, najnowsze na dole */}
                <div ref={messagesScrollRef} className="flex-1 overflow-y-auto min-h-0 p-4">
                  <div className="space-y-2">
                    {chronological(selectedConv.messages).map(msg => {
                      const mine = isMine(msg, selectedConv.phone)
                      const reviewState = getMessageReviewState(msg)
                      const isIncoming = msg.direction === 'incoming'
                      const isAi = isAiMessage(msg)
                      const hasAttach = hasAttachment(msg)

                      // Determine what checkboxes to show
                      const showMessageCheck = isIncoming
                      const showAiCheck = isAi
                      const showAttachmentCheck = hasAttach

                      return (
                        <div key={msg.id} className={`flex group ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div className="relative max-w-[80%]">
                            {/* Message bubble */}
                            <div
                              className={`p-2.5 transition-all ${
                                replyToMessage?.id === msg.id ? 'ring-2 ring-emerald-400 ring-offset-1' : ''
                              } ${
                                mine
                                  ? 'bg-[#d9fdd3] text-foreground dark:bg-emerald-800 dark:text-white rounded-xl rounded-br-sm'
                                  : 'bg-muted/60 border text-foreground rounded-xl rounded-bl-sm'
                              } ${isIncoming && !reviewState.is_reviewed ? 'border-l-2 border-l-blue-400' : ''}`}
                            >
                              {/* Media indicator */}
                              {msg.num_media > 0 && (
                                <div
                                  className={`flex items-center gap-2 mb-1.5 p-1.5 rounded text-xs ${
                                    mine ? 'bg-black/5 dark:bg-white/10' : 'bg-muted'
                                  }`}
                                >
                                  {getMessageTypeIcon(msg)}
                                  <span>{msg.media_content_type?.startsWith('image') ? 'Zdjęcie' : 'Załącznik'}</span>
                                  {msg.media_url && (
                                    <a
                                      href={msg.media_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className={`ml-auto px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                        mine
                                          ? 'bg-black/10 hover:bg-black/20 dark:bg-white/20 dark:hover:bg-white/30'
                                          : 'bg-primary/10 hover:bg-primary/20 text-primary'
                                      }`}
                                    >
                                      Otwórz
                                    </a>
                                  )}
                                </div>
                              )}

                              {/* Content */}
                              {(msg as { raw_payload?: { voice?: boolean } | null }).raw_payload?.voice && (
                                <p className="mb-1 text-xs opacity-70">🎤 Wiadomość głosowa – przepisana na tekst</p>
                              )}
                              <p className="text-sm whitespace-pre-wrap leading-relaxed">
                                {msg.body || <span className="italic opacity-60">[Brak treści]</span>}
                              </p>

                              {/* Footer */}
                              <div
                                className={`flex items-center gap-1.5 text-[10px] mt-1 ${
                                  mine ? 'text-foreground/60 dark:text-white/60' : 'text-muted-foreground'
                                }`}
                              >
                                <span>{formatTime(msg.created_at)}</span>
                                {msg.direction === 'outgoing' && <CheckCircle2 className="h-3 w-3" />}
                                {isAi && (
                                  <Badge variant="secondary" className="h-3.5 text-[8px] px-1">
                                    AI
                                  </Badge>
                                )}
                              </div>
                            </div>

                            {/* Review checkboxes - visible on hover or if not reviewed */}
                            {viewMode === 'accountant' && (showMessageCheck || showAiCheck || showAttachmentCheck) && (
                              <div
                                className={`absolute -bottom-5 ${mine ? 'right-0' : 'left-0'} flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity bg-background/90 rounded px-2 py-0.5 shadow-sm border ${
                                  (!reviewState.is_reviewed && isIncoming) ||
                                  (!reviewState.ai_response_reviewed && isAi) ||
                                  (!reviewState.attachment_reviewed && hasAttach)
                                    ? 'opacity-100'
                                    : ''
                                }`}
                              >
                                {showMessageCheck && (
                                  <label className="flex items-center gap-1 text-[10px] cursor-pointer">
                                    <Checkbox
                                      checked={reviewState.is_reviewed}
                                      onCheckedChange={checked =>
                                        handleToggleMessageReviewed(msg.id, 'message', checked as boolean)
                                      }
                                      className="h-3 w-3"
                                    />
                                    <span
                                      className={
                                        reviewState.is_reviewed ? 'text-muted-foreground' : 'text-blue-600 font-medium'
                                      }
                                    >
                                      Sprawdzone
                                    </span>
                                  </label>
                                )}
                                {showAiCheck && (
                                  <label className="flex items-center gap-1 text-[10px] cursor-pointer">
                                    <Checkbox
                                      checked={reviewState.ai_response_reviewed}
                                      onCheckedChange={checked =>
                                        handleToggleMessageReviewed(msg.id, 'ai_response', checked as boolean)
                                      }
                                      className="h-3 w-3"
                                    />
                                    <span
                                      className={
                                        reviewState.ai_response_reviewed
                                          ? 'text-muted-foreground'
                                          : 'text-purple-600 font-medium'
                                      }
                                    >
                                      Sprawdzone AI
                                    </span>
                                  </label>
                                )}
                                {showAttachmentCheck && (
                                  <label className="flex items-center gap-1 text-[10px] cursor-pointer">
                                    <Checkbox
                                      checked={reviewState.attachment_reviewed}
                                      onCheckedChange={checked =>
                                        handleToggleMessageReviewed(msg.id, 'attachment', checked as boolean)
                                      }
                                      className="h-3 w-3"
                                    />
                                    <span
                                      className={
                                        reviewState.attachment_reviewed
                                          ? 'text-muted-foreground'
                                          : 'text-emerald-700 dark:text-emerald-400 font-medium'
                                      }
                                    >
                                      Załącznik sprawdzony
                                    </span>
                                  </label>
                                )}
                              </div>
                            )}

                            {/* AI Feedback Panel - for AI messages without feedback yet */}
                            {viewMode === 'accountant' && isAi && !msg.ai_feedback_id && (
                              <div className="mt-1">
                                <AIFeedbackPanel
                                  messageId={msg.id}
                                  aiAnswer={msg.body || ''}
                                  companyId={selectedConv.companyId || undefined}
                                  conversationId={selectedConv.phone}
                                  accountantId={user?.id || ''}
                                  intentKey={msg.detected_intent || undefined}
                                  detectedIntent={msg.detected_intent || undefined}
                                  aiConfidence={msg.ai_confidence || undefined}
                                  compact
                                  onFeedbackSubmitted={feedbackType => {
                                    // Update local state to hide the panel
                                    setMessages(prev =>
                                      prev.map(m =>
                                        m.id === msg.id
                                          ? {
                                              ...m,
                                              ai_feedback_id: 'submitted',
                                              ai_feedback_type: feedbackType,
                                              ai_response_reviewed: true,
                                            }
                                          : m,
                                      ),
                                    )
                                  }}
                                />
                              </div>
                            )}

                            {/* Reply action - visible on hover */}
                            {viewMode === 'accountant' && isIncoming && (
                              <div
                                className={`absolute top-1 ${mine ? 'left-0 -translate-x-full pr-1' : 'right-0 translate-x-full pl-1'} opacity-0 group-hover:opacity-100 transition-opacity`}
                              >
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button aria-label="Więcej opcji" variant="ghost" size="sm" className="h-6 w-6 p-0">
                                      <MoreHorizontal className="h-3 w-3" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align={mine ? 'start' : 'end'}>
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
                      )
                    })}
                  </div>
                </div>
                {/* Composer na dole, jak w WhatsAppie */}
                {viewMode === 'accountant' && (
                  <div className="px-4 py-3 border-t bg-background flex-shrink-0">
                    {/* Reply indicator */}
                    {replyToMessage && (
                      <div className="flex items-center gap-2 mb-2 p-2 bg-muted/50 rounded-lg border-l-2 border-emerald-500">
                        <Reply className="h-4 w-4 text-emerald-700 dark:text-emerald-400 flex-shrink-0" />
                        <span className="text-xs text-muted-foreground flex-1 truncate">
                          Odpowiadasz na: {getReplyPreview(replyToMessage)}
                        </span>
                        <Button
                          aria-label="Zamknij"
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
                        onChange={e => setReplyText(e.target.value)}
                        onKeyDown={e => {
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
                        className="bg-emerald-700 hover:bg-emerald-800 self-end h-10"
                      >
                        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </Button>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">Enter = wyślij, Shift+Enter = nowa linia</p>
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
                <MessageSquare className="h-12 w-12 text-muted-foreground/30 mb-3" />
                <h3 className="text-base font-medium mb-1">Wybierz konwersację</h3>
                <p className="text-muted-foreground text-sm">Kliknij konwersację po lewej stronie</p>
              </div>
            )}
          </Card>
        </div>
      </div>
    </TooltipProvider>
  )
}
