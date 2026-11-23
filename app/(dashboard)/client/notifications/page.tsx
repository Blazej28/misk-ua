'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import {
  Bell,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  Forward,
  Send,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { useApp } from '@/lib/context'
import { toast } from 'sonner'
import type { ClientNotification } from '@/lib/types'

export default function ClientNotificationsPage() {
  const { activeCompany, currentUser } = useApp()
  const [notifications, setNotifications] = useState<ClientNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [teamMembers, setTeamMembers] = useState<any[]>([])
  const [forwardingNotifId, setForwardingNotifId] = useState<string | null>(null)

  // Pobierz powiadomienia i zespół
  const fetchNotifications = async () => {
    if (!activeCompany) return
    
    setLoading(true)
    try {
      const response = await fetch(
        `/api/notifications?company_id=${activeCompany.id}&user_id=${currentUser.id}`
      )
      const data = await response.json()
      
      if (response.ok) {
        setNotifications(data.notifications || [])
        setUnreadCount(data.unread_count || 0)
      }

      // Pobierz członków zespołu (do forwarding)
      const teamResponse = await fetch(
        `/api/companies/${activeCompany.id}/team-members`
      )
      if (teamResponse.ok) {
        const teamData = await teamResponse.json()
        setTeamMembers(teamData.members || [])
      }
    } catch (error) {
      console.error('[v0] Error fetching notifications:', error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchNotifications()
  }, [activeCompany?.id, currentUser.id])

  // Oznacz jako przeczytane
  const markAllAsRead = () => {
    const ids = notifications.filter(n => n.status === 'unread').map(n => n.id)
    if (ids.length) markAsRead(ids)
  }

  const markAsRead = async (notificationIds: string[]) => {
    try {
      const response = await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notification_ids: notificationIds, status: 'read' }),
      })
      
      if (response.ok) {
        setNotifications(prev => 
          prev.map(n => 
            notificationIds.includes(n.id) 
              ? { ...n, status: 'read', read_at: new Date().toISOString() }
              : n
          )
        )
        setUnreadCount(prev => Math.max(0, prev - notificationIds.length))
        toast.success('Oznaczono jako przeczytane')
      }
    } catch (error) {
      toast.error('Błąd aktualizacji')
    }
  }

  // Prześlij powiadomienie do innej osoby
  const forwardNotification = async (notificationId: string, teamMemberId: string) => {
    try {
      const response = await fetch(`/api/notifications/${notificationId}/forward`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          forwarded_to_id: teamMemberId,
          forwarded_by_id: currentUser.id,
        }),
      })

      if (response.ok) {
        // Odśwież powiadomienia
        await fetchNotifications()
        toast.success('Powiadomienie przesłane pomyślnie')
      } else {
        const error = await response.json()
        toast.error(error.message || 'Błąd przesyłania powiadomienia')
      }
    } catch (error) {
      console.error('[v0] Forward error:', error)
      toast.error('Błąd przy przesyłaniu powiadomienia')
    }
  }

  // Toggle rozwinięcia szczegółów
  const toggleExpanded = (id: string) => {
    setExpandedIds(prev => {
      const newSet = new Set(prev)
      if (newSet.has(id)) {
        newSet.delete(id)
      } else {
        newSet.add(id)
      }
      return newSet
    })
  }

  // Formatowanie daty
  const formatDate = (date: string) => {
    const d = new Date(date)
    const now = new Date()
    const diffMs = now.getTime() - d.getTime()
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
    
    if (diffDays === 0) {
      return `Dzisiaj o ${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`
    } else if (diffDays === 1) {
      return `Wczoraj o ${d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`
    } else if (diffDays < 7) {
      return `${diffDays} dni temu`
    } else {
      return d.toLocaleDateString('pl-PL')
    }
  }

  // Ikona według typu
  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'missing_documents':
        return <AlertTriangle className="h-5 w-5 text-orange-500" />
      case 'document_received':
        return <CheckCircle2 className="h-5 w-5 text-green-500" />
      case 'reminder':
        return <Clock className="h-5 w-5 text-blue-500" />
      default:
        return <Bell className="h-5 w-5 text-muted-foreground" />
    }
  }

  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć powiadomienia</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <BellRing className="h-6 w-6" />
            Powiadomienia
            {unreadCount > 0 && (
              <Badge className="ml-2 bg-red-500 text-white">{unreadCount} nowych</Badge>
            )}
          </h1>
          <p className="text-muted-foreground">
            Informacje od księgowej dla firmy {activeCompany.name}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchNotifications}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Odśwież
          </Button>
          {unreadCount > 0 && (
            <Button variant="outline" size="sm" onClick={markAllAsRead}>
              <Check className="h-4 w-4 mr-2" />
              Oznacz wszystkie jako przeczytane
            </Button>
          )}
        </div>
      </div>

      {/* Lista powiadomień */}
      {loading ? (
        <Card>
          <CardContent className="flex items-center justify-center py-12">
            <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      ) : notifications.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Bell className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">Brak powiadomień</h3>
            <p className="text-muted-foreground">Nie masz żadnych nowych powiadomień</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {notifications.map((notification) => {
            const isExpanded = expandedIds.has(notification.id)
            const isUnread = notification.status === 'unread'
            const hasMissingDocs = notification.type === 'missing_documents' && notification.metadata?.missing_documents

            return (
              <Card 
                key={notification.id} 
                className={`transition-colors ${isUnread ? 'border-l-4 border-l-primary bg-primary/5' : ''}`}
              >
                <Collapsible open={isExpanded} onOpenChange={() => toggleExpanded(notification.id)}>
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        {getTypeIcon(notification.type)}
                        <div>
                          <CardTitle className="text-base flex items-center gap-2">
                            {notification.title}
                            {isUnread && (
                              <Badge variant="secondary" className="text-xs">Nowe</Badge>
                            )}
                          </CardTitle>
                          <CardDescription className="mt-1 whitespace-pre-line">
                            {notification.body}
                          </CardDescription>
                          {typeof notification.metadata?.link === 'string' && notification.metadata.link.startsWith('/') && !notification.metadata.link.startsWith('//') && (
                            <Button asChild variant="link" size="sm" className="mt-1 h-auto p-0">
                              <Link href={notification.metadata.link} onClick={() => isUnread && markAsRead([notification.id])}>
                                Otwórz
                              </Link>
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-muted-foreground">
                          {formatDate(notification.created_at)}
                        </span>
                        
                        {/* Forward button - jeśli powiadomienie nie jest dla mnie */}
                        {notification.assigned_to && notification.assigned_to !== currentUser.id && !notification.forwarded_to && (
                          <div className="relative group">
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Prześlij do członka zespołu"
                            >
                              <Forward className="h-4 w-4" />
                            </Button>
                            {forwardingNotifId === notification.id && (
                              <div className="absolute right-0 top-full mt-2 bg-popover border rounded-lg shadow-lg z-50 p-2 min-w-48">
                                <p className="text-xs font-medium px-2 py-1 text-muted-foreground">
                                  Prześlij do:
                                </p>
                                {teamMembers
                                  .filter(m => m.user_id !== currentUser.id && m.user_id !== notification.assigned_to)
                                  .map((member) => (
                                    <button
                                      key={member.user_id}
                                      onClick={() => {
                                        forwardNotification(notification.id, member.user_id)
                                        setForwardingNotifId(null)
                                      }}
                                      className="w-full text-left px-2 py-1 text-sm hover:bg-accent rounded transition-colors"
                                    >
                                      {member.name || member.email}
                                    </button>
                                  ))}
                                <button
                                  onClick={() => setForwardingNotifId(null)}
                                  className="w-full text-left px-2 py-1 text-xs text-muted-foreground hover:bg-accent rounded mt-1"
                                >
                                  Zamknij
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Show forwarded info */}
                        {notification.forwarded_to && (
                          <span className="text-xs text-blue-600 dark:text-blue-400 flex items-center gap-1">
                            <Send className="h-3 w-3" />
                            Przesłane
                          </span>
                        )}
                        
                        {isUnread && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              markAsRead([notification.id])
                            }}
                          >
                            <Check className="h-4 w-4" />
                          </Button>
                        )}
                        {hasMissingDocs && (
                          <CollapsibleTrigger asChild>
                            <Button variant="ghost" size="sm">
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </Button>
                          </CollapsibleTrigger>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  
                  {hasMissingDocs && (
                    <CollapsibleContent>
                      <CardContent className="pt-0">
                        <div className="mt-2 pl-8">
                          <h4 className="font-medium text-sm mb-2 flex items-center gap-2">
                            <FileText className="h-4 w-4" />
                            Lista brakujących dokumentów:
                          </h4>
                          <ul className="space-y-2">
                            {(notification.metadata?.missing_documents as any[])?.map((doc, i) => (
                              <li 
                                key={doc.id || i} 
                                className="flex items-start gap-2 text-sm p-2 bg-muted/50 rounded-lg"
                              >
                                <span className="text-muted-foreground font-medium">{i + 1}.</span>
                                <span>{doc.description}</span>
                              </li>
                            ))}
                          </ul>
                          <p className="text-xs text-muted-foreground mt-3">
                            Prosimy o przesłanie dokumentów przez WhatsApp lub dodanie ich w panelu.
                          </p>
                        </div>
                      </CardContent>
                    </CollapsibleContent>
                  )}
                </Collapsible>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
