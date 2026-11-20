'use client'

import { 
  FileCheck, 
  FileText, 
  MessageSquare, 
  AlertCircle,
  FileQuestion,
  Bot,
  Calendar,
  CreditCard,
  ArrowRight,
  Building2,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table'
import { useApp } from '@/lib/context'
import { 
  mockCompanies, 
  mockMonthlyPeriods, 
  mockApprovals,
  mockMissingDocuments,
  mockWhatsAppMessages,
  monthStatusLabels,
  monthStatusColors,
  getCompanyUsers,
  priorityColors,
  priorityLabels,
} from '@/lib/mock-data'
import { useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { formatDate, formatDateTime } from '@/lib/utils'
import { currentMonth, recentMonths, monthLabel } from '@/lib/months'

// Summary cards for accountant
const summaryCards = [
  {
    title: 'Dokumenty do zatwierdzenia',
    value: 5,
    icon: FileCheck,
    color: 'text-blue-600',
    bgColor: 'bg-blue-50',
    href: '/approvals',
  },
  {
    title: 'Faktury robocze',
    value: 2,
    icon: FileText,
    color: 'text-amber-600',
    bgColor: 'bg-amber-50',
    href: '/approvals?type=draft_invoice',
  },
  {
    title: 'Pytania klientów',
    value: 3,
    icon: MessageSquare,
    color: 'text-emerald-600',
    bgColor: 'bg-emerald-50',
    href: '/whatsapp',
  },
  {
    title: 'Brakujące dokumenty',
    value: 4,
    icon: AlertCircle,
    color: 'text-orange-600',
    bgColor: 'bg-orange-50',
    href: '/missing',
  },
  {
    title: 'Nieczytelne dokumenty',
    value: 1,
    icon: FileQuestion,
    color: 'text-red-600',
    bgColor: 'bg-red-50',
    href: '/approvals?type=unreadable',
  },
  {
    title: 'Przekazane przez AI',
    value: 2,
    icon: Bot,
    color: 'text-indigo-600',
    bgColor: 'bg-indigo-50',
    href: '/approvals?type=ai_handoff',
  },
  {
    title: 'Nadchodzące terminy',
    value: 8,
    icon: Calendar,
    color: 'text-cyan-600',
    bgColor: 'bg-cyan-50',
    href: '/taxes',
  },
  {
    title: 'Opóźnione płatności',
    value: 1,
    icon: CreditCard,
    color: 'text-rose-600',
    bgColor: 'bg-rose-50',
    href: '/taxes?filter=overdue',
  },
]

export default function AccountantDashboard() {
  const { viewMode } = useApp()
  const router = useRouter()

  // Widok klienta: od razu na pulpit klienta (bez pośredniej strony z przyciskiem)
  useEffect(() => {
    if (viewMode === 'client') router.replace('/client')
  }, [viewMode, router])

  if (viewMode === 'client') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <h1 className="text-2xl font-semibold">Panel klienta</h1>
        <p className="text-muted-foreground">Przejdź do panelu klienta</p>
        <Button asChild>
          <Link href="/client">Otwórz panel klienta</Link>
        </Button>
      </div>
    )
  }
  
  // Get pending approvals
  const pendingApprovals = mockApprovals.filter(a => a.status === 'new' || a.status === 'in_progress')
  
  // Get unhandled WhatsApp messages
  const unhandledMessages = mockWhatsAppMessages.filter(m => m.needs_human && !m.human_handled)
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Panel księgowej
        </h1>
        <p className="text-lg text-muted-foreground">
          Co wymaga mojej uwagi?
        </p>
      </div>
      
      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {summaryCards.map((card) => (
          <Link key={card.title} href={card.href}>
            <Card className="hover:shadow-md transition-all cursor-pointer h-full stat-card group">
              <CardContent className="p-5">
                <div className="flex items-start gap-4">
                  <div className={`p-3 rounded-xl ${card.bgColor} group-hover:scale-105 transition-transform`}>
                    <card.icon className={`h-5 w-5 ${card.color}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-muted-foreground leading-tight stat-title">
                      {card.title}
                    </p>
                    <p className="text-3xl font-bold text-foreground mt-1 stat-value">
                      {card.value !== null ? card.value : 'Konfiguruj'}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
      
      {/* Clients Table */}
      <Card className="table-card">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-lg">Przegląd klientów</CardTitle>
              <CardDescription>
                Status rozliczeń wszystkich firm - {monthLabel(currentMonth())}
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild className="font-medium">
              <Link href="/monthly-settlement">
                Zobacz szczegóły
                <ArrowRight className="h-4 w-4 ml-1" />
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Firma</TableHead>
                <TableHead>Aktywny miesiąc</TableHead>
                <TableHead className="text-center">Dokumenty</TableHead>
                <TableHead className="text-center">Braki</TableHead>
                <TableHead className="text-center">Do zatwierdzenia</TableHead>
                <TableHead>Ostatnia wiadomość</TableHead>
                <TableHead>Status miesiąca</TableHead>
                <TableHead>Księgowa</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mockCompanies.map((company) => {
                const period = mockMonthlyPeriods.find(p => p.company_id === company.id && p.month === currentMonth())
                const companyApprovals = mockApprovals.filter(a => a.company_id === company.id && (a.status === 'new' || a.status === 'in_progress'))
                const companyMissing = mockMissingDocuments.filter(m => m.company_id === company.id && !m.resolved)
                const lastMessage = mockWhatsAppMessages.filter(m => m.company_id === company.id).sort((a, b) => 
                  new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
                )[0]
                
                return (
                  <TableRow key={company.id} className="cursor-pointer hover:bg-muted/50">
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-muted-foreground" />
                        <span className="font-medium">{company.name}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm">{monthLabel(currentMonth())}</span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="font-medium">{period?.received_documents || 0}</span>
                    </TableCell>
                    <TableCell className="text-center">
                      {companyMissing.length > 0 ? (
                        <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">
                          {companyMissing.length}
                        </Badge>
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 mx-auto" />
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      {companyApprovals.length > 0 ? (
                        <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
                          {companyApprovals.length}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {lastMessage ? (
                        <div className="flex items-center gap-2">
                          <Clock className="h-3 w-3 text-muted-foreground" />
                          <span className="text-xs text-muted-foreground truncate max-w-[120px]">
                            {formatDate(lastMessage.created_at)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {period ? (
                        <Badge 
                          variant="outline" 
                          className={`${monthStatusColors[period.status]} border-0 text-xs`}
                        >
                          {monthStatusLabels[period.status]}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="text-sm">Anna K.</span>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      
      {/* Two Column Layout */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Pending Approvals */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg">Kolejka do zatwierdzenia</CardTitle>
                <CardDescription>
                  Sprawy wymagające uwagi
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href="/approvals">
                  Zobacz wszystkie
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {pendingApprovals.slice(0, 4).map((approval) => {
              const company = mockCompanies.find(c => c.id === approval.company_id)
              return (
                <div 
                  key={approval.id}
                  className="flex items-start gap-3 p-3 rounded-lg border bg-card hover:bg-muted/50 cursor-pointer transition-colors"
                >
                  <div className={`p-2 rounded-lg ${priorityColors[approval.priority]}`}>
                    {approval.approval_type === 'ai_handoff' ? (
                      <Bot className="h-4 w-4" />
                    ) : approval.approval_type === 'unreadable_document' ? (
                      <FileQuestion className="h-4 w-4" />
                    ) : approval.approval_type === 'client_question' ? (
                      <MessageSquare className="h-4 w-4" />
                    ) : (
                      <FileCheck className="h-4 w-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-medium text-sm truncate">{approval.title}</span>
                      <Badge variant="outline" className="text-xs">
                        {priorityLabels[approval.priority]}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {company?.name} - {approval.description}
                    </p>
                  </div>
                  <Button 
                    variant="ghost" 
                    size="sm"
                    asChild
                  >
                    <Link href={`/approvals?approvalId=${approval.id}`}>
                      Otwórz
                    </Link>
                  </Button>
                </div>
              )
            })}
          </CardContent>
        </Card>
        
        {/* Recent WhatsApp Messages */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg">WhatsApp AI</CardTitle>
                <CardDescription>
                  Ostatnie wiadomości wymagające uwagi
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href="/whatsapp">
                  Zobacz wszystkie
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {unhandledMessages.slice(0, 4).map((message) => {
              const company = mockCompanies.find(c => c.id === message.company_id)
              return (
                <div 
                  key={message.id}
                  className="flex items-start gap-3 p-3 rounded-lg border bg-card hover:bg-muted/50 cursor-pointer transition-colors"
                >
                  <div className="p-2 rounded-lg bg-emerald-50">
                    <MessageSquare className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-medium text-sm">{company?.name}</span>
                      <Badge variant="outline" className="text-xs bg-amber-50 text-amber-700 border-amber-200">
                        Wymaga uwagi
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {message.voice_transcription || message.content}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {formatDateTime(message.created_at)}
                    </p>
                  </div>
                  <Button 
                    variant="ghost" 
                    size="sm"
                    asChild
                  >
                    <Link href={`/whatsapp?messageId=${message.id}`}>
                      Odpowiedz
                    </Link>
                  </Button>
                </div>
              )
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
