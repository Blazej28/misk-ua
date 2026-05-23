'use client'

import { useState } from 'react'
import {
  History,
  Search,
  Filter,
  FileText,
  User,
  CheckCircle2,
  XCircle,
  Upload,
  Send,
  CreditCard,
  UserPlus,
  Settings,
  MessageSquare,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useApp } from '@/lib/context'
import { useDataStore } from '@/lib/store'
import type { ActivityAction } from '@/lib/types'

const actionIcons: Record<ActivityAction, typeof FileText> = {
  invoice_created: FileText,
  invoice_updated: FileText,
  invoice_issued: Send,
  document_uploaded: Upload,
  document_approved: CheckCircle2,
  document_rejected: XCircle,
  month_status_changed: Settings,
  user_added: UserPlus,
  user_removed: XCircle,
  permission_changed: Settings,
  tax_approved: CreditCard,
  message_sent: MessageSquare,
  message_received: MessageSquare,
}

const actionLabels: Record<ActivityAction, string> = {
  invoice_created: 'Faktura utworzona',
  invoice_updated: 'Faktura zaktualizowana',
  invoice_issued: 'Faktura wystawiona',
  document_uploaded: 'Dokument dodany',
  document_approved: 'Dokument zatwierdzony',
  document_rejected: 'Dokument odrzucony',
  month_status_changed: 'Status miesiąca zmieniony',
  user_added: 'Użytkownik dodany',
  user_removed: 'Użytkownik usunięty',
  permission_changed: 'Uprawnienia zmienione',
  tax_approved: 'Podatek zatwierdzony',
  message_sent: 'Wiadomość wysłana',
  message_received: 'Wiadomość otrzymana',
}

const actionColors: Record<ActivityAction, string> = {
  invoice_created: 'bg-blue-100 text-blue-700',
  invoice_updated: 'bg-blue-100 text-blue-700',
  invoice_issued: 'bg-green-100 text-green-700',
  document_uploaded: 'bg-purple-100 text-purple-700',
  document_approved: 'bg-green-100 text-green-700',
  document_rejected: 'bg-red-100 text-red-700',
  month_status_changed: 'bg-yellow-100 text-yellow-700',
  user_added: 'bg-teal-100 text-teal-700',
  user_removed: 'bg-red-100 text-red-700',
  permission_changed: 'bg-orange-100 text-orange-700',
  tax_approved: 'bg-emerald-100 text-emerald-700',
  message_sent: 'bg-indigo-100 text-indigo-700',
  message_received: 'bg-indigo-100 text-indigo-700',
}

export default function ActivityPage() {
  const { activeCompany } = useApp()
  const { getCompanyActivityLogs, getUserById } = useDataStore()
  
  const [searchQuery, setSearchQuery] = useState('')
  const [actionFilter, setActionFilter] = useState<string>('all')
  
  if (!activeCompany) {
    return (
      <div className="flex items-center justify-center h-[50vh]">
        <p className="text-muted-foreground">Wybierz firmę, aby zobaczyć historię działań</p>
      </div>
    )
  }
  
  const activityLogs = getCompanyActivityLogs(activeCompany.id)
  
  const filteredLogs = activityLogs.filter(log => {
    const matchesSearch = log.description.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesAction = actionFilter === 'all' || log.action === actionFilter
    return matchesSearch && matchesAction
  })
  
  const formatDate = (date: string) => {
    const d = new Date(date)
    const now = new Date()
    const diff = now.getTime() - d.getTime()
    const hours = Math.floor(diff / (1000 * 60 * 60))
    const days = Math.floor(hours / 24)
    
    if (hours < 1) return 'Przed chwilą'
    if (hours < 24) return `${hours} godz. temu`
    if (days < 7) return `${days} dni temu`
    return d.toLocaleDateString('pl-PL')
  }
  
  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }
  
  // Group by date
  const groupedLogs = filteredLogs.reduce((acc, log) => {
    const date = new Date(log.created_at).toLocaleDateString('pl-PL')
    if (!acc[date]) {
      acc[date] = []
    }
    acc[date].push(log)
    return acc
  }, {} as Record<string, typeof filteredLogs>)
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Historia działań</h1>
          <p className="text-muted-foreground">
            Log aktywności firmy {activeCompany.name}
          </p>
        </div>
      </div>
      
      {/* Filters */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Szukaj w historii..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={actionFilter} onValueChange={setActionFilter}>
              <SelectTrigger className="w-[200px]">
                <SelectValue placeholder="Typ działania" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Wszystkie działania</SelectItem>
                {Object.entries(actionLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>
      
      {/* Activity Log */}
      {filteredLogs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <History className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">Brak historii działań</h3>
            <p className="text-muted-foreground">Działania pojawią się tutaj</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {Object.entries(groupedLogs).map(([date, logs]) => (
            <div key={date}>
              <h3 className="text-sm font-medium text-muted-foreground mb-3">{date}</h3>
              <Card>
                <CardContent className="p-0">
                  <div className="divide-y">
                    {logs.map((log) => {
                      const user = getUserById(log.user_id)
                      const Icon = actionIcons[log.action]
                      
                      return (
                        <div key={log.id} className="flex items-start gap-4 p-4">
                          <Avatar className="h-9 w-9">
                            <AvatarFallback className="text-xs bg-primary/10 text-primary">
                              {user ? getInitials(user.name) : '??'}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="font-medium">{user?.name || 'Nieznany'}</span>
                              <Badge className={actionColors[log.action]} variant="secondary">
                                <Icon className="h-3 w-3 mr-1" />
                                {actionLabels[log.action]}
                              </Badge>
                            </div>
                            <p className="text-sm text-muted-foreground">{log.description}</p>
                          </div>
                          <span className="text-xs text-muted-foreground whitespace-nowrap">
                            {formatDate(log.created_at)}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
