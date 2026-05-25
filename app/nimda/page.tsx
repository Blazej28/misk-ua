'use client'

import { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { 
  Building2, Users, Shield, FileWarning, AlertTriangle, 
  FileText, Calculator, Bot, Brain, Activity, Settings,
  ChevronRight, RefreshCw, Check, X, Loader2, Plus, UserPlus,
  Search, Filter, ArrowUpDown, MoreHorizontal, Trash2, Edit, UserMinus
} from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { mockUsers, mockCompanies, mockCompanyUsers, mockDocuments } from '@/lib/mock-data'
import { USER_ROLE_LABELS, COMPANY_USER_ROLE_LABELS } from '@/lib/types'
import { toast } from 'sonner'
import type { Company, User, CompanyUser } from '@/lib/types'

// ==================== TYPES ====================

interface CompanyProblem {
  type: 'no_accountant' | 'no_owner' | 'overdue_taxes' | 'docs_no_company'
  label: string
  severity: 'critical' | 'warning'
}

interface CompanyWithProblems extends Company {
  problems: CompanyProblem[]
  accountants: { userId: string; userName: string; companyUserId: string }[]
  owners: { userId: string; userName: string; role: string }[]
  problemCount: number
}

// ==================== HELPER FUNCTIONS ====================

function getCompanyProblems(companyId: string): CompanyProblem[] {
  const problems: CompanyProblem[] = []
  const companyUsers = mockCompanyUsers.filter(cu => cu.company_id === companyId)
  
  // 1. Check for accountant
  const hasAccountant = companyUsers.some(cu => cu.role === 'accountant')
  if (!hasAccountant) {
    problems.push({
      type: 'no_accountant',
      label: 'Brak księgowej',
      severity: 'critical'
    })
  }
  
  // 2. Check for owner/admin
  const hasOwner = companyUsers.some(cu => 
    cu.role === 'company_owner' || cu.role === 'company_admin'
  )
  if (!hasOwner) {
    problems.push({
      type: 'no_owner',
      label: 'Brak właściciela/admina',
      severity: 'critical'
    })
  }
  
  // 3. Check for documents without company (simplified - would need real data)
  // This would require checking documents table
  
  // 4. Check for overdue taxes (simplified - would need real data)
  // This would require checking tax_obligations table
  
  return problems
}

function getCompanyAccountants(companyId: string) {
  const companyUsers = mockCompanyUsers.filter(cu => 
    cu.company_id === companyId && cu.role === 'accountant'
  )
  
  return companyUsers.map(cu => {
    const user = mockUsers.find(u => u.id === cu.user_id)
    return {
      userId: cu.user_id,
      userName: user?.name || 'Nieznany użytkownik',
      companyUserId: cu.id
    }
  })
}

function getCompanyOwners(companyId: string) {
  const companyUsers = mockCompanyUsers.filter(cu => 
    cu.company_id === companyId && 
    (cu.role === 'company_owner' || cu.role === 'company_admin')
  )
  
  return companyUsers.map(cu => {
    const user = mockUsers.find(u => u.id === cu.user_id)
    return {
      userId: cu.user_id,
      userName: user?.name || 'Nieznany użytkownik',
      role: cu.role
    }
  })
}

function getAvailableAccountants() {
  // Get users with global role: accountant, accountant_admin, or super_admin
  return mockUsers.filter(user => 
    user.role === 'accountant' || 
    user.role === 'accountant_admin' || 
    user.role === 'super_admin'
  )
}

function companyHasAccountant(companyId: string, accountantUserId: string): boolean {
  return mockCompanyUsers.some(cu => 
    cu.company_id === companyId && 
    cu.user_id === accountantUserId && 
    cu.role === 'accountant'
  )
}

// ==================== SYSTEM ALERTS ====================

interface SystemAlert {
  id: string
  name: string
  description: string
  count: number
  severity: 'critical' | 'warning' | 'info'
  link: string
}

function calculateSystemAlerts(): SystemAlert[] {
  const alerts: SystemAlert[] = []
  
  const companiesWithoutAccountant = mockCompanies.filter(company => {
    const companyUsers = mockCompanyUsers.filter(cu => cu.company_id === company.id)
    return !companyUsers.some(cu => cu.role === 'accountant')
  })
  if (companiesWithoutAccountant.length > 0) {
    alerts.push({
      id: 'companies-no-accountant',
      name: 'Firmy bez księgowej',
      description: 'Firmy bez przypisanej księgowej w company_users',
      count: companiesWithoutAccountant.length,
      severity: 'critical',
      link: '#companies',
    })
  }
  
  const companiesWithoutOwnerOrAdmin = mockCompanies.filter(company => {
    const companyUsers = mockCompanyUsers.filter(cu => cu.company_id === company.id)
    return !companyUsers.some(cu => cu.role === 'company_owner' || cu.role === 'company_admin')
  })
  if (companiesWithoutOwnerOrAdmin.length > 0) {
    alerts.push({
      id: 'companies-no-owner',
      name: 'Firmy bez właściciela/admina',
      description: 'Firmy bez właściciela lub administratora',
      count: companiesWithoutOwnerOrAdmin.length,
      severity: 'critical',
      link: '#companies',
    })
  }
  
  const documentsWithoutCompany = mockDocuments.filter(doc => !doc.company_id)
  if (documentsWithoutCompany.length > 0) {
    alerts.push({
      id: 'documents-no-company',
      name: 'Dokumenty bez firmy',
      description: 'Dokumenty bez przypisanej firmy (company_id)',
      count: documentsWithoutCompany.length,
      severity: 'warning',
      link: '#documents',
    })
  }
  
  const usersWithoutRole = mockUsers.filter(user => !user.role)
  if (usersWithoutRole.length > 0) {
    alerts.push({
      id: 'users-no-role',
      name: 'Użytkownicy bez roli',
      description: 'Użytkownicy bez przypisanej roli globalnej',
      count: usersWithoutRole.length,
      severity: 'warning',
      link: '#users',
    })
  }
  
  return alerts
}

// ==================== AI CONFIG ====================

interface AIIntent {
  id: string
  name: string
  description: string
  keywords: string[]
  active: boolean
  priority: number
  action: string
}

const defaultAIIntents: AIIntent[] = [
  {
    id: 'tax_obligations_query',
    name: 'Zapytanie o zobowiązania podatkowe',
    description: 'Pytania o ZUS, VAT, PIT, CIT, PPE, PPK, PFRON',
    keywords: ['ZUS', 'VAT', 'PIT', 'CIT', 'PPE', 'PPK', 'PFRON', 'podatki', 'do zapłaty', 'zapłacić', 'zaległości', 'płatności'],
    active: true,
    priority: 1,
    action: 'check_tax_obligations',
  },
  {
    id: 'document_upload',
    name: 'Przesyłanie dokumentów',
    description: 'Wysyłanie faktur, rachunków, dokumentów',
    keywords: ['faktura', 'rachunek', 'dokument', 'przesyłam', 'wysyłam', 'załączam'],
    active: true,
    priority: 2,
    action: 'process_document',
  },
  {
    id: 'invoice_question',
    name: 'Pytania o faktury',
    description: 'Pytania dotyczące faktur i rozliczeń',
    keywords: ['faktura', 'FV', 'rachunek', 'numer faktury', 'kwota', 'termin płatności'],
    active: true,
    priority: 3,
    action: 'query_invoices',
  },
  {
    id: 'missing_documents',
    name: 'Brakujące dokumenty',
    description: 'Pytania o brakujące dokumenty',
    keywords: ['brakuje', 'brakujące', 'dokumenty', 'nie mam', 'potrzebuję'],
    active: true,
    priority: 4,
    action: 'list_missing_documents',
  },
  {
    id: 'payment_deadline',
    name: 'Terminy płatności',
    description: 'Pytania o terminy i daty płatności',
    keywords: ['termin', 'kiedy', 'data', 'deadline', 'do kiedy'],
    active: true,
    priority: 5,
    action: 'check_deadlines',
  },
  {
    id: 'accountant_contact',
    name: 'Kontakt z księgową',
    description: 'Prośby o kontakt z księgową',
    keywords: ['księgowa', 'kontakt', 'zadzwonić', 'spotkanie', 'rozmowa'],
    active: true,
    priority: 6,
    action: 'forward_to_accountant',
  },
  {
    id: 'greeting',
    name: 'Powitanie',
    description: 'Powitania i pozdrowienia',
    keywords: ['cześć', 'hej', 'dzień dobry', 'witam', 'siema'],
    active: true,
    priority: 100,
    action: 'greeting_response',
  },
  {
    id: 'unknown_intent',
    name: 'Nieznana intencja',
    description: 'Wiadomość nie pasuje do żadnego wzorca',
    keywords: [],
    active: true,
    priority: 999,
    action: 'fallback_response',
  },
]

// ==================== ENV STATUS ====================

interface EnvVariable {
  name: string
  status: 'configured' | 'missing' | 'required'
  category: string
}

const envVariables: EnvVariable[] = [
  { name: 'NEXT_PUBLIC_SUPABASE_URL', status: 'configured', category: 'Supabase' },
  { name: 'NEXT_PUBLIC_SUPABASE_ANON_KEY', status: 'configured', category: 'Supabase' },
  { name: 'SUPABASE_SERVICE_ROLE_KEY', status: 'configured', category: 'Supabase' },
  { name: 'TWILIO_ACCOUNT_SID', status: 'configured', category: 'WhatsApp' },
  { name: 'TWILIO_AUTH_TOKEN', status: 'configured', category: 'WhatsApp' },
  { name: 'TWILIO_WHATSAPP_NUMBER', status: 'configured', category: 'WhatsApp' },
  { name: 'CEIDG_API_TOKEN', status: 'missing', category: 'CEIDG' },
  { name: 'BLOB_READ_WRITE_TOKEN', status: 'configured', category: 'Storage' },
]

// ==================== COMPANIES TAB COMPONENT ====================

type CompanyFilter = 'all' | 'problems' | 'no_accountant' | 'ok'
type CompanySort = 'problems' | 'name_asc' | 'newest' | 'most_problems'

function CompaniesTab() {
  const [searchQuery, setSearchQuery] = useState('')
  const [filter, setFilter] = useState<CompanyFilter>('all')
  const [sortBy, setSortBy] = useState<CompanySort>('problems')
  const [selectedCompany, setSelectedCompany] = useState<CompanyWithProblems | null>(null)
  const [isAssignDialogOpen, setIsAssignDialogOpen] = useState(false)
  const [isManageDialogOpen, setIsManageDialogOpen] = useState(false)
  const [selectedAccountant, setSelectedAccountant] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  
  // Process companies with problems
  const companiesWithProblems: CompanyWithProblems[] = useMemo(() => {
    return mockCompanies.map(company => {
      const problems = getCompanyProblems(company.id)
      const accountants = getCompanyAccountants(company.id)
      const owners = getCompanyOwners(company.id)
      
      return {
        ...company,
        problems,
        accountants,
        owners,
        problemCount: problems.length
      }
    })
  }, [])
  
  // Filter and sort companies
  const filteredCompanies = useMemo(() => {
    let result = [...companiesWithProblems]
    
    // Apply search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      result = result.filter(c => 
        c.name.toLowerCase().includes(query) ||
        c.nip?.toLowerCase().includes(query)
      )
    }
    
    // Apply status filter
    switch (filter) {
      case 'problems':
        result = result.filter(c => c.problemCount > 0)
        break
      case 'no_accountant':
        result = result.filter(c => c.problems.some(p => p.type === 'no_accountant'))
        break
      case 'ok':
        result = result.filter(c => c.problemCount === 0)
        break
    }
    
    // Apply sorting
    switch (sortBy) {
      case 'problems':
        result.sort((a, b) => b.problemCount - a.problemCount)
        break
      case 'name_asc':
        result.sort((a, b) => a.name.localeCompare(b.name))
        break
      case 'newest':
        result.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime())
        break
      case 'most_problems':
        result.sort((a, b) => b.problemCount - a.problemCount)
        break
    }
    
    return result
  }, [companiesWithProblems, searchQuery, filter, sortBy])
  
  // Available accountants for assignment
  const availableAccountants = useMemo(() => getAvailableAccountants(), [])
  
  // Get accountants not yet assigned to selected company
  const unassignedAccountants = useMemo(() => {
    if (!selectedCompany) return availableAccountants
    return availableAccountants.filter(acc => 
      !companyHasAccountant(selectedCompany.id, acc.id)
    )
  }, [selectedCompany, availableAccountants])
  
  // Assign accountant to company
  const handleAssignAccountant = async () => {
    if (!selectedCompany || !selectedAccountant) return
    
    // Check if already assigned
    if (companyHasAccountant(selectedCompany.id, selectedAccountant)) {
      toast.error('Ta księgowa jest już przypisana do tej firmy')
      return
    }
    
    setIsLoading(true)
    
    try {
      // In real app, this would be an API call
      // For now, we show success message (mock data won't persist)
      const accountant = availableAccountants.find(a => a.id === selectedAccountant)
      
      // Simulate API call
      await new Promise(resolve => setTimeout(resolve, 500))
      
      toast.success(`Przypisano ${accountant?.name} do firmy ${selectedCompany.name}`)
      setIsAssignDialogOpen(false)
      setSelectedAccountant('')
      setSelectedCompany(null)
    } catch (error) {
      toast.error('Wystąpił błąd podczas przypisywania księgowej')
    } finally {
      setIsLoading(false)
    }
  }
  
  // Remove accountant from company
  const handleRemoveAccountant = async (companyId: string, accountantUserId: string, accountantName: string) => {
    setIsLoading(true)
    
    try {
      // In real app, this would be an API call to delete from company_users
      await new Promise(resolve => setTimeout(resolve, 500))
      
      toast.success(`Usunięto ${accountantName} z firmy`)
      setIsManageDialogOpen(false)
    } catch (error) {
      toast.error('Wystąpił błąd podczas usuwania księgowej')
    } finally {
      setIsLoading(false)
    }
  }
  
  // Stats
  const stats = useMemo(() => ({
    total: mockCompanies.length,
    withProblems: companiesWithProblems.filter(c => c.problemCount > 0).length,
    noAccountant: companiesWithProblems.filter(c => c.problems.some(p => p.type === 'no_accountant')).length,
    ok: companiesWithProblems.filter(c => c.problemCount === 0).length
  }), [companiesWithProblems])

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card 
          className={`bg-zinc-900 border-zinc-800 cursor-pointer transition-colors ${filter === 'all' ? 'ring-2 ring-zinc-600' : 'hover:border-zinc-700'}`}
          onClick={() => setFilter('all')}
        >
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-zinc-400">Wszystkie firmy</p>
                <p className="text-2xl font-bold text-white">{stats.total}</p>
              </div>
              <Building2 className="h-8 w-8 text-zinc-600" />
            </div>
          </CardContent>
        </Card>
        
        <Card 
          className={`bg-zinc-900 border-zinc-800 cursor-pointer transition-colors ${filter === 'problems' ? 'ring-2 ring-red-500/50' : 'hover:border-zinc-700'}`}
          onClick={() => setFilter('problems')}
        >
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-zinc-400">Z problemami</p>
                <p className="text-2xl font-bold text-red-400">{stats.withProblems}</p>
              </div>
              <AlertTriangle className="h-8 w-8 text-red-500/50" />
            </div>
          </CardContent>
        </Card>
        
        <Card 
          className={`bg-zinc-900 border-zinc-800 cursor-pointer transition-colors ${filter === 'no_accountant' ? 'ring-2 ring-amber-500/50' : 'hover:border-zinc-700'}`}
          onClick={() => setFilter('no_accountant')}
        >
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-zinc-400">Bez księgowej</p>
                <p className="text-2xl font-bold text-amber-400">{stats.noAccountant}</p>
              </div>
              <UserMinus className="h-8 w-8 text-amber-500/50" />
            </div>
          </CardContent>
        </Card>
        
        <Card 
          className={`bg-zinc-900 border-zinc-800 cursor-pointer transition-colors ${filter === 'ok' ? 'ring-2 ring-green-500/50' : 'hover:border-zinc-700'}`}
          onClick={() => setFilter('ok')}
        >
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-zinc-400">OK</p>
                <p className="text-2xl font-bold text-green-400">{stats.ok}</p>
              </div>
              <Check className="h-8 w-8 text-green-500/50" />
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Filters and Search */}
      <Card className="bg-zinc-900 border-zinc-800">
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
              <Input 
                placeholder="Szukaj po nazwie lub NIP..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
              />
            </div>
            
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as CompanySort)}>
              <SelectTrigger className="w-[200px] bg-zinc-800 border-zinc-700 text-white">
                <ArrowUpDown className="h-4 w-4 mr-2 text-zinc-500" />
                <SelectValue placeholder="Sortuj" />
              </SelectTrigger>
              <SelectContent className="bg-zinc-800 border-zinc-700">
                <SelectItem value="problems">Problemy na górze</SelectItem>
                <SelectItem value="name_asc">Nazwa A-Z</SelectItem>
                <SelectItem value="newest">Najnowsze</SelectItem>
                <SelectItem value="most_problems">Najwięcej problemów</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>
      
      {/* Companies Table */}
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <CardTitle className="text-white">
            Wszystkie firmy 
            <Badge variant="outline" className="ml-2 border-zinc-600 text-zinc-400">
              {filteredCompanies.length}
            </Badge>
          </CardTitle>
          <CardDescription className="text-zinc-400">
            Firmy posortowane według problemów. Kliknij na firmę, aby zarządzać księgowymi.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow className="border-zinc-800">
                <TableHead className="text-zinc-400">Nazwa firmy</TableHead>
                <TableHead className="text-zinc-400">NIP</TableHead>
                <TableHead className="text-zinc-400">Księgowe</TableHead>
                <TableHead className="text-zinc-400">Właściciel/Admin</TableHead>
                <TableHead className="text-zinc-400">Status</TableHead>
                <TableHead className="text-zinc-400 text-right">Akcje</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredCompanies.map(company => (
                <TableRow 
                  key={company.id} 
                  className={`border-zinc-800 ${company.problemCount > 0 ? 'bg-red-500/5' : ''}`}
                >
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-2">
                      <span className="text-white">{company.name}</span>
                      {company.problemCount > 0 && (
                        <Badge variant="outline" className="border-red-500/50 text-red-400 text-xs">
                          {company.problemCount} {company.problemCount === 1 ? 'problem' : 'problemy'}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-zinc-400">{company.nip || '-'}</TableCell>
                  <TableCell>
                    {company.accountants.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {company.accountants.map(acc => (
                          <Badge key={acc.userId} variant="outline" className="border-emerald-500/50 text-emerald-400 text-xs">
                            {acc.userName}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <Badge variant="outline" className="border-red-500 text-red-400 text-xs">
                        Brak księgowej
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {company.owners.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {company.owners.map(owner => (
                          <Badge key={owner.userId} variant="outline" className="border-blue-500/50 text-blue-400 text-xs">
                            {owner.userName}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <Badge variant="outline" className="border-red-500 text-red-400 text-xs">
                        Brak
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {company.problems.length === 0 ? (
                        <Badge variant="outline" className="border-green-500 text-green-400">
                          <Check className="h-3 w-3 mr-1" />
                          OK
                        </Badge>
                      ) : (
                        company.problems.map(problem => (
                          <Badge 
                            key={problem.type} 
                            variant="outline" 
                            className={
                              problem.severity === 'critical' 
                                ? 'border-red-500 text-red-400' 
                                : 'border-amber-500 text-amber-400'
                            }
                          >
                            {problem.label}
                          </Badge>
                        ))
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" className="text-zinc-400 hover:text-white">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="bg-zinc-800 border-zinc-700">
                        <DropdownMenuLabel className="text-zinc-400">Akcje</DropdownMenuLabel>
                        <DropdownMenuSeparator className="bg-zinc-700" />
                        
                        {company.accountants.length === 0 ? (
                          <DropdownMenuItem 
                            className="text-white hover:bg-zinc-700 cursor-pointer"
                            onClick={() => {
                              setSelectedCompany(company)
                              setIsAssignDialogOpen(true)
                            }}
                          >
                            <UserPlus className="h-4 w-4 mr-2 text-emerald-400" />
                            Przypisz księgową
                          </DropdownMenuItem>
                        ) : (
                          <>
                            <DropdownMenuItem 
                              className="text-white hover:bg-zinc-700 cursor-pointer"
                              onClick={() => {
                                setSelectedCompany(company)
                                setIsAssignDialogOpen(true)
                              }}
                            >
                              <Plus className="h-4 w-4 mr-2 text-blue-400" />
                              Dodaj kolejną księgową
                            </DropdownMenuItem>
                            <DropdownMenuItem 
                              className="text-white hover:bg-zinc-700 cursor-pointer"
                              onClick={() => {
                                setSelectedCompany(company)
                                setIsManageDialogOpen(true)
                              }}
                            >
                              <Edit className="h-4 w-4 mr-2 text-amber-400" />
                              Zarządzaj księgowymi
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          
          {filteredCompanies.length === 0 && (
            <div className="text-center py-8 text-zinc-500">
              Brak firm spełniających kryteria wyszukiwania
            </div>
          )}
        </CardContent>
      </Card>
      
      {/* Assign Accountant Dialog */}
      <Dialog open={isAssignDialogOpen} onOpenChange={setIsAssignDialogOpen}>
        <DialogContent className="bg-zinc-900 border-zinc-800 text-white">
          <DialogHeader>
            <DialogTitle>Przypisz księgową do firmy</DialogTitle>
            <DialogDescription className="text-zinc-400">
              {selectedCompany?.name}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            {unassignedAccountants.length === 0 ? (
              <div className="text-center py-4 text-zinc-500">
                Wszystkie dostępne księgowe są już przypisane do tej firmy
              </div>
            ) : (
              <div className="space-y-2">
                <label className="text-sm text-zinc-400">Wybierz księgową</label>
                <Select value={selectedAccountant} onValueChange={setSelectedAccountant}>
                  <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                    <SelectValue placeholder="Wybierz księgową..." />
                  </SelectTrigger>
                  <SelectContent className="bg-zinc-800 border-zinc-700">
                    {unassignedAccountants.map(acc => (
                      <SelectItem key={acc.id} value={acc.id}>
                        <div className="flex items-center gap-2">
                          <span>{acc.name}</span>
                          <Badge variant="outline" className="border-zinc-600 text-zinc-400 text-xs">
                            {USER_ROLE_LABELS[acc.role] || acc.role}
                          </Badge>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => {
                setIsAssignDialogOpen(false)
                setSelectedAccountant('')
              }}
              className="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
            >
              Anuluj
            </Button>
            <Button 
              onClick={handleAssignAccountant}
              disabled={!selectedAccountant || isLoading}
              className="bg-emerald-600 hover:bg-emerald-700"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4 mr-2" />
              )}
              Przypisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Manage Accountants Dialog */}
      <Dialog open={isManageDialogOpen} onOpenChange={setIsManageDialogOpen}>
        <DialogContent className="bg-zinc-900 border-zinc-800 text-white max-w-lg">
          <DialogHeader>
            <DialogTitle>Zarządzaj księgowymi</DialogTitle>
            <DialogDescription className="text-zinc-400">
              {selectedCompany?.name}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm text-zinc-400">Przypisane księgowe</label>
              {selectedCompany?.accountants.map(acc => (
                <div 
                  key={acc.userId} 
                  className="flex items-center justify-between p-3 bg-zinc-800/50 rounded-lg"
                >
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-emerald-400" />
                    <span className="text-white">{acc.userName}</span>
                  </div>
                  <Button 
                    variant="ghost" 
                    size="sm"
                    onClick={() => handleRemoveAccountant(selectedCompany!.id, acc.userId, acc.userName)}
                    className="text-red-400 hover:text-red-300 hover:bg-red-500/10"
                    disabled={isLoading}
                  >
                    {isLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              ))}
              
              {selectedCompany?.accountants.length === 0 && (
                <div className="text-center py-4 text-zinc-500">
                  Brak przypisanych księgowych
                </div>
              )}
            </div>
            
            <div className="border-t border-zinc-800 pt-4">
              <Button 
                variant="outline"
                onClick={() => {
                  setIsManageDialogOpen(false)
                  setIsAssignDialogOpen(true)
                }}
                className="w-full border-zinc-700 text-zinc-300 hover:bg-zinc-800"
              >
                <Plus className="h-4 w-4 mr-2" />
                Dodaj kolejną księgową
              </Button>
            </div>
          </div>
          
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => setIsManageDialogOpen(false)}
              className="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
            >
              Zamknij
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ==================== MAIN COMPONENT ====================

export default function NimdaPage() {
  const [activeTab, setActiveTab] = useState('dashboard')
  const [alerts, setAlerts] = useState<SystemAlert[]>([])
  const [aiIntents, setAIIntents] = useState<AIIntent[]>(defaultAIIntents)
  const [isRefreshing, setIsRefreshing] = useState(false)
  
  useEffect(() => {
    setAlerts(calculateSystemAlerts())
  }, [])
  
  const refreshAlerts = () => {
    setIsRefreshing(true)
    setTimeout(() => {
      setAlerts(calculateSystemAlerts())
      setIsRefreshing(false)
    }, 500)
  }
  
  const toggleIntentActive = (intentId: string) => {
    setAIIntents(prev => prev.map(intent => 
      intent.id === intentId ? { ...intent, active: !intent.active } : intent
    ))
  }
  
  const criticalAlerts = alerts.filter(a => a.severity === 'critical')
  const warningAlerts = alerts.filter(a => a.severity === 'warning')

  return (
    <div className="space-y-8">
      {/* System Alerts */}
      {alerts.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Alerty systemowe
            </h2>
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={refreshAlerts}
              className="text-zinc-400 hover:text-white"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
              Odśwież
            </Button>
          </div>
          
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {alerts.map(alert => (
              <Card 
                key={alert.id} 
                className={`bg-zinc-900 border-zinc-800 ${
                  alert.severity === 'critical' ? 'border-l-4 border-l-red-500' : 
                  alert.severity === 'warning' ? 'border-l-4 border-l-amber-500' : ''
                }`}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-medium text-white">
                      {alert.name}
                    </CardTitle>
                    <Badge 
                      variant="outline" 
                      className={
                        alert.severity === 'critical' ? 'border-red-500 text-red-400' :
                        alert.severity === 'warning' ? 'border-amber-500 text-amber-400' :
                        'border-zinc-600 text-zinc-400'
                      }
                    >
                      {alert.count}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-zinc-400 mb-3">{alert.description}</p>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="text-zinc-400 hover:text-white p-0 h-auto"
                    onClick={() => setActiveTab(alert.link.replace('#', ''))}
                  >
                    Zobacz <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-zinc-900 border border-zinc-800 p-1 flex flex-wrap h-auto gap-1">
          <TabsTrigger value="dashboard" className="data-[state=active]:bg-zinc-700">Dashboard</TabsTrigger>
          <TabsTrigger value="companies" className="data-[state=active]:bg-zinc-700">Wszystkie firmy</TabsTrigger>
          <TabsTrigger value="users" className="data-[state=active]:bg-zinc-700">Użytkownicy</TabsTrigger>
          <TabsTrigger value="roles" className="data-[state=active]:bg-zinc-700">Role</TabsTrigger>
          <TabsTrigger value="ai-config" className="data-[state=active]:bg-zinc-700">Konfiguracja AI</TabsTrigger>
          <TabsTrigger value="settings" className="data-[state=active]:bg-zinc-700">Ustawienia</TabsTrigger>
        </TabsList>

        {/* Dashboard Tab */}
        <TabsContent value="dashboard" className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: Building2, label: 'Firmy', count: mockCompanies.length, tab: 'companies' },
              { icon: Users, label: 'Użytkownicy', count: mockUsers.length, tab: 'users' },
              { icon: Shield, label: 'Przypisania', count: mockCompanyUsers.length, tab: 'companies' },
              { icon: FileText, label: 'Dokumenty', count: mockDocuments.length, tab: 'documents' },
              { icon: Bot, label: 'Wzorce AI', count: aiIntents.length, tab: 'ai-config' },
              { icon: Settings, label: 'Ustawienia', count: envVariables.length, tab: 'settings' },
            ].map(item => (
              <Card 
                key={item.label} 
                className="bg-zinc-900 border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer"
                onClick={() => setActiveTab(item.tab)}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <item.icon className="h-5 w-5 text-zinc-400" />
                    <span className="text-2xl font-bold text-white">{item.count}</span>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-zinc-400">{item.label}</p>
                </CardContent>
              </Card>
            ))}
          </div>
          
          {/* Summary Stats */}
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-white text-base">Status systemu</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-400">Alerty krytyczne</span>
                  <Badge variant={criticalAlerts.length > 0 ? 'destructive' : 'outline'} className={criticalAlerts.length === 0 ? 'border-green-500 text-green-400' : ''}>
                    {criticalAlerts.length}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-400">Ostrzeżenia</span>
                  <Badge variant="outline" className={warningAlerts.length > 0 ? 'border-amber-500 text-amber-400' : 'border-green-500 text-green-400'}>
                    {warningAlerts.length}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-400">Baza danych</span>
                  <Badge variant="outline" className="border-green-500 text-green-400">Połączona</Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-zinc-400">WhatsApp</span>
                  <Badge variant="outline" className="border-green-500 text-green-400">Aktywny</Badge>
                </div>
              </CardContent>
            </Card>
            
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-white text-base">Reguła krytyczna AI</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
                  <p className="text-sm text-red-400">
                    Jeśli wiadomość WhatsApp zawiera słowa związane z podatkami lub płatnościami 
                    (ZUS, VAT, PIT, CIT, PPE, PPK, PFRON, podatki, do zapłaty, zapłacić, zaległości, płatności), 
                    AI <strong>nie może</strong> odpowiadać powitaniem. 
                    AI musi sprawdzić tax_obligations i odpowiedzieć konkretnie.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Companies Tab - New expanded version */}
        <TabsContent value="companies" className="space-y-6">
          <CompaniesTab />
        </TabsContent>

        {/* Users Tab */}
        <TabsContent value="users" className="space-y-6">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-white">Wszyscy użytkownicy</CardTitle>
              <CardDescription className="text-zinc-400">Lista wszystkich użytkowników w systemie</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-800">
                    <TableHead className="text-zinc-400">Nazwa</TableHead>
                    <TableHead className="text-zinc-400">Email</TableHead>
                    <TableHead className="text-zinc-400">Rola globalna</TableHead>
                    <TableHead className="text-zinc-400">Telefon</TableHead>
                    <TableHead className="text-zinc-400">Firmy</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mockUsers.map(user => {
                    const userCompanies = mockCompanyUsers.filter(cu => cu.user_id === user.id)
                    
                    return (
                      <TableRow key={user.id} className="border-zinc-800">
                        <TableCell className="text-white font-medium">{user.name}</TableCell>
                        <TableCell className="text-zinc-400">{user.email}</TableCell>
                        <TableCell>
                          <Badge 
                            variant="outline" 
                            className={
                              user.role === 'super_admin' ? 'border-amber-500 text-amber-400' :
                              user.role === 'accountant' || user.role === 'accountant_admin' ? 'border-emerald-500 text-emerald-400' :
                              'border-zinc-600 text-zinc-400'
                            }
                          >
                            {USER_ROLE_LABELS[user.role] || user.role}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-zinc-400">{user.phone || '-'}</TableCell>
                        <TableCell className="text-zinc-400">{userCompanies.length}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Roles Tab */}
        <TabsContent value="roles" className="space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-white">Role globalne użytkownika</CardTitle>
                <CardDescription className="text-zinc-400">
                  Rola globalna decyduje o domyślnym panelu użytkownika
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {Object.entries(USER_ROLE_LABELS).map(([role, label]) => (
                  <div key={role} className="flex items-center justify-between p-3 bg-zinc-800/50 rounded-lg">
                    <div>
                      <p className="text-sm font-medium text-white">{label}</p>
                      <p className="text-xs text-zinc-500">{role}</p>
                    </div>
                    <Badge variant="outline" className="border-zinc-600 text-zinc-400">
                      {mockUsers.filter(u => u.role === role).length} użytkowników
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
            
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-white">Role użytkownika w firmie</CardTitle>
                <CardDescription className="text-zinc-400">
                  Rola w firmie decyduje o uprawnieniach w konkretnej firmie
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {Object.entries(COMPANY_USER_ROLE_LABELS).map(([role, label]) => (
                  <div key={role} className="flex items-center justify-between p-3 bg-zinc-800/50 rounded-lg">
                    <div>
                      <p className="text-sm font-medium text-white">{label}</p>
                      <p className="text-xs text-zinc-500">{role}</p>
                    </div>
                    <Badge variant="outline" className="border-zinc-600 text-zinc-400">
                      {mockCompanyUsers.filter(cu => cu.role === role).length} przypisań
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
          
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-white">Ważne zasady</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-lg">
                <p className="text-sm text-amber-400">
                  <strong>Nie mieszaj tych dwóch poziomów ról.</strong><br />
                  Rola globalna (user.role) to inny poziom niż rola w firmie (company_users.role).
                </p>
              </div>
              <div className="p-4 bg-blue-500/10 border border-blue-500/30 rounded-lg">
                <p className="text-sm text-blue-400">
                  W tabeli <code className="bg-zinc-800 px-1 rounded">company_users</code> używaj ról: 
                  company_owner, company_admin, accountant, invoicer, document_uploader, viewer, notification_contact.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* AI Config Tab */}
        <TabsContent value="ai-config" className="space-y-6">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-white">Wzorce intencji AI</CardTitle>
              <CardDescription className="text-zinc-400">
                Konfiguracja rozpoznawania intencji w wiadomościach WhatsApp
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-800">
                    <TableHead className="text-zinc-400">Intencja</TableHead>
                    <TableHead className="text-zinc-400">Opis</TableHead>
                    <TableHead className="text-zinc-400">Słowa kluczowe</TableHead>
                    <TableHead className="text-zinc-400">Priorytet</TableHead>
                    <TableHead className="text-zinc-400">Akcja</TableHead>
                    <TableHead className="text-zinc-400">Aktywna</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {aiIntents.sort((a, b) => a.priority - b.priority).map(intent => (
                    <TableRow key={intent.id} className="border-zinc-800">
                      <TableCell className="text-white font-medium">{intent.name}</TableCell>
                      <TableCell className="text-zinc-400 text-xs max-w-[200px]">{intent.description}</TableCell>
                      <TableCell className="max-w-[200px]">
                        <div className="flex flex-wrap gap-1">
                          {intent.keywords.slice(0, 3).map(kw => (
                            <Badge key={kw} variant="outline" className="border-zinc-700 text-zinc-400 text-xs">
                              {kw}
                            </Badge>
                          ))}
                          {intent.keywords.length > 3 && (
                            <Badge variant="outline" className="border-zinc-700 text-zinc-500 text-xs">
                              +{intent.keywords.length - 3}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-zinc-400">{intent.priority}</TableCell>
                      <TableCell>
                        <code className="text-xs bg-zinc-800 px-2 py-1 rounded text-emerald-400">
                          {intent.action}
                        </code>
                      </TableCell>
                      <TableCell>
                        <Switch 
                          checked={intent.active} 
                          onCheckedChange={() => toggleIntentActive(intent.id)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          
          <Card className="bg-zinc-900 border-zinc-800 border-l-4 border-l-red-500">
            <CardHeader>
              <CardTitle className="text-white">Reguła krytyczna</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <p className="text-sm text-zinc-300">
                  Jeśli wiadomość WhatsApp zawiera słowa związane z podatkami lub płatnościami, 
                  AI <strong className="text-red-400">nie może</strong> odpowiadać powitaniem.
                </p>
                <div className="flex flex-wrap gap-2">
                  {['ZUS', 'VAT', 'PIT', 'CIT', 'PPE', 'PPK', 'PFRON', 'podatki', 'do zapłaty', 'zapłacić', 'zaległości', 'płatności'].map(kw => (
                    <Badge key={kw} variant="outline" className="border-red-500/50 text-red-400">
                      {kw}
                    </Badge>
                  ))}
                </div>
                <p className="text-sm text-zinc-400">
                  AI musi sprawdzić <code className="bg-zinc-800 px-1 rounded">tax_obligations</code> i odpowiedzieć konkretnie.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Settings Tab */}
        <TabsContent value="settings" className="space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-white">Zmienne środowiskowe</CardTitle>
                <CardDescription className="text-zinc-400">
                  Status konfiguracji (wartości ukryte)
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {envVariables.map(env => (
                  <div key={env.name} className="flex items-center justify-between p-3 bg-zinc-800/50 rounded-lg">
                    <div>
                      <p className="text-sm font-mono text-white">{env.name}</p>
                      <p className="text-xs text-zinc-500">{env.category}</p>
                    </div>
                    <Badge 
                      variant="outline" 
                      className={
                        env.status === 'configured' ? 'border-green-500 text-green-400' :
                        env.status === 'missing' ? 'border-red-500 text-red-400' :
                        'border-amber-500 text-amber-400'
                      }
                    >
                      {env.status === 'configured' ? 'Skonfigurowane' : 
                       env.status === 'missing' ? 'Brak' : 'Wymagane'}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
            
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle className="text-white">Ustawienia systemu</CardTitle>
                <CardDescription className="text-zinc-400">
                  Konfiguracja globalna aplikacji
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {[
                  { name: 'Stawki podatkowe', status: 'configured' },
                  { name: 'Typy zobowiązań podatkowych', status: 'configured' },
                  { name: 'Statusy dokumentów', status: 'configured' },
                  { name: 'Statusy zobowiązań', status: 'configured' },
                  { name: 'Domyślne terminy płatności', status: 'configured' },
                  { name: 'Ustawienia OCR', status: 'missing' },
                  { name: 'Ustawienia WhatsApp', status: 'configured' },
                  { name: 'Ustawienia powiadomień', status: 'configured' },
                ].map(setting => (
                  <div key={setting.name} className="flex items-center justify-between p-3 bg-zinc-800/50 rounded-lg">
                    <p className="text-sm text-white">{setting.name}</p>
                    <Badge 
                      variant="outline" 
                      className={
                        setting.status === 'configured' ? 'border-green-500 text-green-400' :
                        'border-amber-500 text-amber-400'
                      }
                    >
                      {setting.status === 'configured' ? 'Skonfigurowane' : 'Wymaga ustawienia'}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
