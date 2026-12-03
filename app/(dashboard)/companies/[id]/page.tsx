'use client'

import { use } from 'react'
import Link from 'next/link'
import { 
  ArrowLeft,
  Building2,
  Users,
  FileText,
  FolderOpen,
  Calendar,
  Receipt,
  Edit,
  Trash2,
  Mail,
  Phone,
  MapPin,
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table'
import { useDataStore } from '@/lib/store'
import { InvoicingModeCard } from '@/components/company/invoicing-mode-card'
import { roleLabels, monthStatusLabels, monthStatusColors } from '@/lib/mock-data'
import { currentMonth, recentMonths, monthLabel } from '@/lib/months'

export default function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params)
  const { 
    getCompanyById, 
    getCompanyUsers, 
    getCompanyInvoices, 
    getCompanyDocuments,
    monthlyPeriods,
  } = useDataStore()
  
  const company = getCompanyById(resolvedParams.id)
  
  if (!company) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Building2 className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Firma nie znaleziona</h1>
        <p className="text-muted-foreground">Nie znaleziono firmy o podanym identyfikatorze</p>
        <Button asChild>
          <Link href="/users">Wróć do listy firm</Link>
        </Button>
      </div>
    )
  }
  
  const companyUsers = getCompanyUsers(company.id)
  const invoices = getCompanyInvoices(company.id)
  const documents = getCompanyDocuments(company.id)
  const periods = monthlyPeriods.filter(p => p.company_id === company.id)
  const currentPeriod = periods.find(p => p.month === currentMonth())
  
  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase()
  }
  
  const formatCurrency = (amount?: number) => {
    if (!amount) return '-'
    return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(amount)
  }
  
  // Calculate totals
  const totalInvoiceValue = invoices.reduce((sum, inv) => sum + inv.gross_amount, 0)
  const draftInvoices = invoices.filter(i => i.status === 'draft').length
  const paidInvoices = invoices.filter(i => i.status === 'paid').length
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4">
        <Button variant="ghost" className="w-fit -ml-2" asChild>
          <Link href="/users">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Wróć do listy firm
          </Link>
        </Button>
        
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-primary/10 rounded-lg">
              <Building2 className="h-8 w-8 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                {company.name}
              </h1>
              <p className="text-muted-foreground">NIP: {company.nip}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <Button variant="outline" asChild>
              <Link href="/settings">
                <Edit className="h-4 w-4 mr-2" />
                Edytuj
              </Link>
            </Button>
          </div>
        </div>
      </div>
      
      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-blue-50">
                <Users className="h-5 w-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Użytkownicy</p>
                <p className="text-xl font-bold">{companyUsers.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-50">
                <FileText className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Faktury</p>
                <p className="text-xl font-bold">{invoices.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-purple-50">
                <FolderOpen className="h-5 w-5 text-purple-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Dokumenty</p>
                <p className="text-xl font-bold">{documents.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-50">
                <Receipt className="h-5 w-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Wartość faktur</p>
                <p className="text-xl font-bold">{formatCurrency(totalInvoiceValue)}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Company Details */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Dane firmy</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Nazwa</p>
                  <p className="font-medium">{company.name}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">NIP</p>
                  <p className="font-medium">{company.nip}</p>
                </div>
              </div>
              
              <Separator />
              
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground flex items-center gap-2">
                  <MapPin className="h-4 w-4" />
                  Adres
                </p>
                <p className="font-medium">{company.address || '-'}</p>
                <p className="font-medium">{company.postal_code} {company.city}</p>
              </div>
              
              <Separator />
              
              <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Data utworzenia</p>
                  <p className="font-medium">{new Date(company.created_at).toLocaleDateString('pl-PL')}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Ostatnia aktualizacja</p>
                  <p className="font-medium">{new Date(company.updated_at).toLocaleDateString('pl-PL')}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          {/* Users */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Użytkownicy ({companyUsers.length})</CardTitle>
              <CardDescription>Osoby z dostępem do firmy</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Użytkownik</TableHead>
                    <TableHead>Rola</TableHead>
                    <TableHead>Data dodania</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companyUsers.map((cu) => (
                    <TableRow key={cu.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            <AvatarFallback className="text-xs bg-primary/10 text-primary">
                              {getInitials(cu.user.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <p className="font-medium">{cu.user.name}</p>
                            <p className="text-xs text-muted-foreground">{cu.user.email}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{roleLabels[cu.role]}</Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {new Date(cu.created_at).toLocaleDateString('pl-PL')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
        
        {/* Sidebar */}
        <div className="space-y-6">
          {/* Current Period */}
          {currentPeriod && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  Bieżący miesiąc
                </CardTitle>
                <CardDescription>{monthLabel(currentMonth())}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Status</span>
                  <Badge className={monthStatusColors[currentPeriod.status]}>
                    {monthStatusLabels[currentPeriod.status]}
                  </Badge>
                </div>
                <Separator />
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Dokumenty</span>
                  <span className="text-sm font-medium">{currentPeriod.received_documents}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Brakujące</span>
                  <span className="text-sm font-medium text-orange-600">{currentPeriod.missing_documents}</span>
                </div>
                <Separator />
                {currentPeriod.zus_amount && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">ZUS</span>
                    <span className="text-sm font-medium">{formatCurrency(currentPeriod.zus_amount)}</span>
                  </div>
                )}
                {currentPeriod.vat_amount && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">VAT</span>
                    <span className="text-sm font-medium">{formatCurrency(currentPeriod.vat_amount)}</span>
                  </div>
                )}
                {currentPeriod.pit_amount && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">PIT</span>
                    <span className="text-sm font-medium">{formatCurrency(currentPeriod.pit_amount)}</span>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          
          {/* Invoice Summary */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Podsumowanie faktur</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Wszystkie</span>
                <span className="text-sm font-medium">{invoices.length}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Robocze</span>
                <span className="text-sm font-medium">{draftInvoices}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Opłacone</span>
                <span className="text-sm font-medium text-green-600">{paidInvoices}</span>
              </div>
              <Separator />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Łączna wartość</span>
                <span className="text-sm font-bold">{formatCurrency(totalInvoiceValue)}</span>
              </div>
            </CardContent>
          </Card>
          
          <InvoicingModeCard companyId={company.id} />

          {/* Quick Links */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Szybkie akcje</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link href="/invoices">
                  <FileText className="h-4 w-4 mr-2" />
                  Zobacz faktury
                </Link>
              </Button>
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link href="/documents">
                  <FolderOpen className="h-4 w-4 mr-2" />
                  Zobacz dokumenty
                </Link>
              </Button>
              <Button variant="outline" className="w-full justify-start" asChild>
                <Link href={`/rozliczenie?company=${company.id}`}>
                  <Calendar className="h-4 w-4 mr-2" />
                  Rozliczenie miesiąca
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
