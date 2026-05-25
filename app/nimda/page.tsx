'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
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
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { USER_ROLE_LABELS, COMPANY_USER_ROLE_LABELS } from '@/lib/types'
import { toast } from 'sonner'
import type { Company, User, CompanyUserRole } from '@/lib/types'

// ==================== TYPES ====================

interface CompanyProblem {
  type: 'no_accountant' | 'no_owner' | 'overdue_taxes' | 'docs_no_company'
  label: string
  severity: 'critical' | 'warning'
}

interface CompanyWithUsers extends Company {
  users: Array<{
    id: string
    user_id: string
    user_name: string
    user_email: string
    role: CompanyUserRole
  }>
  accountants: Array<{
    id: string
    name: string
    email: string
  }>
  owners: Array<{
    id: string
    name: string
    email: string
  }>
}

interface CompanyWithProblems extends CompanyWithUsers {
  problems: CompanyProblem[]
  problemCount: number
}

// ==================== MAIN COMPONENT ====================

export default function NimdaPage() {
  // Data state
  const [users, setUsers] = useState<User[]>([])
  const [companies, setCompanies] = useState<CompanyWithUsers[]>([])
  const [accountants, setAccountants] = useState<User[]>([])
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalCompanies: 0,
    totalAccountants: 0,
    totalClients: 0,
    companiesWithoutAccountant: 0,
    companiesWithoutOwner: 0,
  })
  
  // UI state
  const [isLoading, setIsLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('companies')
  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState<'problems' | 'name' | 'newest' | 'most-problems'>('problems')
  const [filterStatus, setFilterStatus] = useState<'all' | 'problems' | 'no-accountant' | 'ok'>('all')
  
  // Dialog state
  const [isAssignDialogOpen, setIsAssignDialogOpen] = useState(false)
  const [isManageDialogOpen, setIsManageDialogOpen] = useState(false)
  const [isAddUserDialogOpen, setIsAddUserDialogOpen] = useState(false)
  const [isAddCompanyDialogOpen, setIsAddCompanyDialogOpen] = useState(false)
  const [selectedCompany, setSelectedCompany] = useState<CompanyWithProblems | null>(null)
  const [selectedAccountantId, setSelectedAccountantId] = useState<string>('')
  const [isSaving, setIsSaving] = useState(false)
  
  // New user form
  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    role: 'client' as string,
    phone: '',
    password: '',
  })
  
  // New company form
  const [newCompany, setNewCompany] = useState({
    name: '',
    nip: '',
    city: '',
  })
  
  // ==================== DATA FETCHING ====================
  
  const fetchData = useCallback(async () => {
    setIsLoading(true)
    try {
      const [usersRes, companiesRes, accountantsRes, statsRes] = await Promise.all([
        fetch('/api/nimda?type=users'),
        fetch('/api/nimda?type=companies-with-users'),
        fetch('/api/nimda?type=accountants'),
        fetch('/api/nimda?type=stats'),
      ])
      
      const usersData = await usersRes.json()
      const companiesData = await companiesRes.json()
      const accountantsData = await accountantsRes.json()
      const statsData = await statsRes.json()
      
      if (usersData.success) setUsers(usersData.users)
      if (companiesData.success) setCompanies(companiesData.companies)
      if (accountantsData.success) setAccountants(accountantsData.accountants)
      if (statsData.success) setStats(statsData.stats)
    } catch (error) {
      console.error('Error fetching data:', error)
      toast.error('Błąd pobierania danych')
    } finally {
      setIsLoading(false)
    }
  }, [])
  
  useEffect(() => {
    fetchData()
  }, [fetchData])
  
  // ==================== COMPUTED DATA ====================
  
  // Add problems to companies
  const companiesWithProblems: CompanyWithProblems[] = useMemo(() => {
    return companies.map(company => {
      const problems: CompanyProblem[] = []
      
      if (company.accountants.length === 0) {
        problems.push({
          type: 'no_accountant',
          label: 'Brak księgowej',
          severity: 'critical'
        })
      }
      
      if (company.owners.length === 0) {
        problems.push({
          type: 'no_owner',
          label: 'Brak właściciela',
          severity: 'critical'
        })
      }
      
      return {
        ...company,
        problems,
        problemCount: problems.length,
      }
    })
  }, [companies])
  
  // Filter and sort companies
  const filteredCompanies = useMemo(() => {
    let result = [...companiesWithProblems]
    
    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase()
      result = result.filter(c => 
        c.name.toLowerCase().includes(query) ||
        c.nip?.toLowerCase().includes(query)
      )
    }
    
    // Status filter
    switch (filterStatus) {
      case 'problems':
        result = result.filter(c => c.problemCount > 0)
        break
      case 'no-accountant':
        result = result.filter(c => c.accountants.length === 0)
        break
      case 'ok':
        result = result.filter(c => c.problemCount === 0)
        break
    }
    
    // Sort
    switch (sortBy) {
      case 'problems':
        result.sort((a, b) => b.problemCount - a.problemCount)
        break
      case 'name':
        result.sort((a, b) => a.name.localeCompare(b.name))
        break
      case 'newest':
        result.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        break
      case 'most-problems':
        result.sort((a, b) => b.problemCount - a.problemCount)
        break
    }
    
    return result
  }, [companiesWithProblems, searchQuery, filterStatus, sortBy])
  
  // Company stats for cards
  const companyStats = useMemo(() => ({
    total: companiesWithProblems.length,
    withProblems: companiesWithProblems.filter(c => c.problemCount > 0).length,
    withoutAccountant: companiesWithProblems.filter(c => c.accountants.length === 0).length,
    ok: companiesWithProblems.filter(c => c.problemCount === 0).length,
  }), [companiesWithProblems])
  
  // ==================== ACTIONS ====================
  
  const handleAssignAccountant = async () => {
    if (!selectedCompany || !selectedAccountantId) return
    
    setIsSaving(true)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add-company-user',
          companyId: selectedCompany.id,
          userId: selectedAccountantId,
          role: 'accountant',
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success('Księgowa została przypisana')
        setIsAssignDialogOpen(false)
        setSelectedAccountantId('')
        fetchData()
      } else {
        toast.error(data.error || 'Błąd przypisywania księgowej')
      }
    } catch (error) {
      toast.error('Błąd przypisywania księgowej')
    } finally {
      setIsSaving(false)
    }
  }
  
  const handleRemoveAccountant = async (companyUserId: string) => {
    setIsSaving(true)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'remove-company-user',
          companyUserId,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success('Księgowa została usunięta')
        fetchData()
      } else {
        toast.error(data.error || 'Błąd usuwania księgowej')
      }
    } catch (error) {
      toast.error('Błąd usuwania księgowej')
    } finally {
      setIsSaving(false)
    }
  }
  
  const handleAddUser = async () => {
    if (!newUser.name || !newUser.email) {
      toast.error('Wypełnij wymagane pola')
      return
    }
    
    setIsSaving(true)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create-user',
          ...newUser,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success('Użytkownik został dodany')
        setIsAddUserDialogOpen(false)
        setNewUser({ name: '', email: '', role: 'client', phone: '', password: '' })
        fetchData()
      } else {
        toast.error(data.error || 'Błąd dodawania użytkownika')
      }
    } catch (error) {
      toast.error('Błąd dodawania użytkownika')
    } finally {
      setIsSaving(false)
    }
  }
  
  const handleDeleteUser = async (userId: string) => {
    if (!confirm('Czy na pewno chcesz usunąć tego użytkownika?')) return
    
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete-user',
          userId,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success('Użytkownik został usunięty')
        fetchData()
      } else {
        toast.error(data.error || 'Błąd usuwania użytkownika')
      }
    } catch (error) {
      toast.error('Błąd usuwania użytkownika')
    }
  }
  
  const handleAddCompany = async () => {
    if (!newCompany.name) {
      toast.error('Podaj nazwę firmy')
      return
    }
    
    setIsSaving(true)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create-company',
          ...newCompany,
          status: 'active',
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success('Firma została dodana')
        setIsAddCompanyDialogOpen(false)
        setNewCompany({ name: '', nip: '', city: '' })
        fetchData()
      } else {
        toast.error(data.error || 'Błąd dodawania firmy')
      }
    } catch (error) {
      toast.error('Błąd dodawania firmy')
    } finally {
      setIsSaving(false)
    }
  }
  
  const handleDeleteCompany = async (companyId: string) => {
    if (!confirm('Czy na pewno chcesz usunąć tę firmę?')) return
    
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete-company',
          companyId,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success('Firma została usunięta')
        fetchData()
      } else {
        toast.error(data.error || 'Błąd usuwania firmy')
      }
    } catch (error) {
      toast.error('Błąd usuwania firmy')
    }
  }
  
  // ==================== RENDER ====================
  
  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }
  
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Panel Super Admina</h1>
          <p className="text-muted-foreground">Zarządzanie całym systemem</p>
        </div>
        <Button variant="outline" onClick={fetchData}>
          <RefreshCw className="h-4 w-4 mr-2" />
          Odśwież
        </Button>
      </div>
      
      {/* Quick Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-full bg-blue-100">
                <Users className="h-6 w-6 text-blue-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{stats.totalUsers}</p>
                <p className="text-sm text-muted-foreground">Użytkowników</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-full bg-emerald-100">
                <Building2 className="h-6 w-6 text-emerald-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{stats.totalCompanies}</p>
                <p className="text-sm text-muted-foreground">Firm</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-full bg-purple-100">
                <Shield className="h-6 w-6 text-purple-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{stats.totalAccountants}</p>
                <p className="text-sm text-muted-foreground">Księgowych</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-full bg-amber-100">
                <AlertTriangle className="h-6 w-6 text-amber-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{stats.companiesWithoutAccountant}</p>
                <p className="text-sm text-muted-foreground">Bez księgowej</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
      
      {/* Main Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="companies">
            <Building2 className="h-4 w-4 mr-2" />
            Wszystkie firmy
          </TabsTrigger>
          <TabsTrigger value="users">
            <Users className="h-4 w-4 mr-2" />
            Użytkownicy
          </TabsTrigger>
          <TabsTrigger value="accountants">
            <Shield className="h-4 w-4 mr-2" />
            Księgowe
          </TabsTrigger>
          <TabsTrigger value="settings">
            <Settings className="h-4 w-4 mr-2" />
            Ustawienia
          </TabsTrigger>
        </TabsList>
        
        {/* Companies Tab */}
        <TabsContent value="companies" className="space-y-4">
          {/* Filter Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card 
              className={`cursor-pointer transition-all ${filterStatus === 'all' ? 'ring-2 ring-primary' : 'hover:bg-muted/50'}`}
              onClick={() => setFilterStatus('all')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold">{companyStats.total}</p>
                  <p className="text-sm text-muted-foreground">Wszystkie</p>
                </div>
              </CardContent>
            </Card>
            
            <Card 
              className={`cursor-pointer transition-all ${filterStatus === 'problems' ? 'ring-2 ring-destructive' : 'hover:bg-muted/50'}`}
              onClick={() => setFilterStatus('problems')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-destructive">{companyStats.withProblems}</p>
                  <p className="text-sm text-muted-foreground">Z problemami</p>
                </div>
              </CardContent>
            </Card>
            
            <Card 
              className={`cursor-pointer transition-all ${filterStatus === 'no-accountant' ? 'ring-2 ring-amber-500' : 'hover:bg-muted/50'}`}
              onClick={() => setFilterStatus('no-accountant')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-amber-600">{companyStats.withoutAccountant}</p>
                  <p className="text-sm text-muted-foreground">Bez księgowej</p>
                </div>
              </CardContent>
            </Card>
            
            <Card 
              className={`cursor-pointer transition-all ${filterStatus === 'ok' ? 'ring-2 ring-emerald-500' : 'hover:bg-muted/50'}`}
              onClick={() => setFilterStatus('ok')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-emerald-600">{companyStats.ok}</p>
                  <p className="text-sm text-muted-foreground">OK</p>
                </div>
              </CardContent>
            </Card>
          </div>
          
          {/* Search and Sort */}
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Szukaj po nazwie lub NIP..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
              <SelectTrigger className="w-[200px]">
                <ArrowUpDown className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Sortuj" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="problems">Problemy na górze</SelectItem>
                <SelectItem value="name">Nazwa A-Z</SelectItem>
                <SelectItem value="newest">Najnowsze</SelectItem>
                <SelectItem value="most-problems">Najwięcej problemów</SelectItem>
              </SelectContent>
            </Select>
            
            <Button onClick={() => setIsAddCompanyDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Dodaj firmę
            </Button>
          </div>
          
          {/* Companies Table */}
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Firma</TableHead>
                  <TableHead>NIP</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Księgowe</TableHead>
                  <TableHead>Właściciele</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredCompanies.map((company) => (
                  <TableRow key={company.id}>
                    <TableCell>
                      <div>
                        <p className="font-medium">{company.name}</p>
                        {company.problems.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {company.problems.map((problem, idx) => (
                              <Badge 
                                key={idx} 
                                variant={problem.severity === 'critical' ? 'destructive' : 'secondary'}
                                className="text-xs"
                              >
                                {problem.label}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-sm">{company.nip || '-'}</TableCell>
                    <TableCell>
                      <Badge variant={company.status === 'active' ? 'default' : 'secondary'}>
                        {company.status === 'active' ? 'Aktywna' : 'Nieaktywna'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {company.accountants.length > 0 ? (
                        <div className="space-y-1">
                          {company.accountants.map((acc, idx) => (
                            <Badge key={idx} variant="outline" className="mr-1">
                              {acc.name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground text-sm">Brak księgowej</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {company.owners.length > 0 ? (
                        <div className="space-y-1">
                          {company.owners.map((owner, idx) => (
                            <Badge key={idx} variant="outline" className="mr-1">
                              {owner.name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground text-sm">Brak właściciela</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuLabel>Akcje</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => {
                            setSelectedCompany(company)
                            setIsAssignDialogOpen(true)
                          }}>
                            <UserPlus className="h-4 w-4 mr-2" />
                            Przypisz księgową
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => {
                            setSelectedCompany(company)
                            setIsManageDialogOpen(true)
                          }}>
                            <Users className="h-4 w-4 mr-2" />
                            Zarządzaj użytkownikami
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem 
                            className="text-destructive"
                            onClick={() => handleDeleteCompany(company.id)}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Usuń firmę
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
                
                {filteredCompanies.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                      Brak firm spełniających kryteria
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
        
        {/* Users Tab */}
        <TabsContent value="users" className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-xl font-semibold">Wszyscy użytkownicy ({users.length})</h2>
            <Button onClick={() => setIsAddUserDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Dodaj użytkownika
            </Button>
          </div>
          
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nazwa</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Rola</TableHead>
                  <TableHead>Telefon</TableHead>
                  <TableHead>Data utworzenia</TableHead>
                  <TableHead className="text-right">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">{user.name}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>
                      <Badge variant={
                        user.role === 'super_admin' ? 'destructive' :
                        user.role === 'accountant' || user.role === 'accountant_admin' ? 'default' :
                        'secondary'
                      }>
                        {USER_ROLE_LABELS[user.role as keyof typeof USER_ROLE_LABELS] || user.role}
                      </Badge>
                    </TableCell>
                    <TableCell>{user.phone || '-'}</TableCell>
                    <TableCell>{new Date(user.created_at).toLocaleDateString('pl-PL')}</TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem>
                            <Edit className="h-4 w-4 mr-2" />
                            Edytuj
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem 
                            className="text-destructive"
                            onClick={() => handleDeleteUser(user.id)}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Usuń
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </TabsContent>
        
        {/* Accountants Tab */}
        <TabsContent value="accountants" className="space-y-4">
          <h2 className="text-xl font-semibold">Księgowe ({accountants.length})</h2>
          
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {accountants.map((accountant) => {
              const clientCount = companies.filter(c => 
                c.accountants.some(a => a.id === accountant.id)
              ).length
              
              return (
                <Card key={accountant.id}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-lg">{accountant.name}</CardTitle>
                    <CardDescription>{accountant.email}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm">{clientCount} firm</span>
                      </div>
                      <Badge variant={
                        accountant.role === 'super_admin' ? 'destructive' :
                        accountant.role === 'accountant_admin' ? 'default' :
                        'secondary'
                      }>
                        {USER_ROLE_LABELS[accountant.role as keyof typeof USER_ROLE_LABELS] || accountant.role}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </TabsContent>
        
        {/* Settings Tab */}
        <TabsContent value="settings" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Ustawienia systemu</CardTitle>
              <CardDescription>Konfiguracja globalna aplikacji</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium">Tryb demo</p>
                  <p className="text-sm text-muted-foreground">Włącz dane demonstracyjne</p>
                </div>
                <Switch />
              </div>
              
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium">Automatyczne przypisywanie księgowych</p>
                  <p className="text-sm text-muted-foreground">Nowe firmy będą automatycznie przypisywane do domyślnej księgowej</p>
                </div>
                <Switch />
              </div>
              
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium">Powiadomienia WhatsApp</p>
                  <p className="text-sm text-muted-foreground">Włącz integrację z WhatsApp</p>
                </div>
                <Switch defaultChecked />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      
      {/* Assign Accountant Dialog */}
      <Dialog open={isAssignDialogOpen} onOpenChange={setIsAssignDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Przypisz księgową</DialogTitle>
            <DialogDescription>
              Wybierz księgową dla firmy: {selectedCompany?.name}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <Select value={selectedAccountantId} onValueChange={setSelectedAccountantId}>
              <SelectTrigger>
                <SelectValue placeholder="Wybierz księgową" />
              </SelectTrigger>
              <SelectContent>
                {accountants
                  .filter(a => !selectedCompany?.accountants.some(ca => ca.id === a.id))
                  .map((accountant) => (
                    <SelectItem key={accountant.id} value={accountant.id}>
                      {accountant.name} ({accountant.email})
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAssignDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAssignAccountant} disabled={!selectedAccountantId || isSaving}>
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Przypisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Manage Users Dialog */}
      <Dialog open={isManageDialogOpen} onOpenChange={setIsManageDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Zarządzaj użytkownikami</DialogTitle>
            <DialogDescription>
              Firma: {selectedCompany?.name}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div>
              <h4 className="font-medium mb-2">Księgowe ({selectedCompany?.accountants.length || 0})</h4>
              {selectedCompany?.accountants.length === 0 ? (
                <p className="text-sm text-muted-foreground">Brak przypisanych księgowych</p>
              ) : (
                <div className="space-y-2">
                  {selectedCompany?.users
                    .filter(u => u.role === 'accountant')
                    .map((user) => (
                      <div key={user.id} className="flex items-center justify-between p-2 rounded-lg border">
                        <div>
                          <p className="font-medium">{user.user_name}</p>
                          <p className="text-sm text-muted-foreground">{user.user_email}</p>
                        </div>
                        <Button 
                          variant="ghost" 
                          size="sm"
                          onClick={() => handleRemoveAccountant(user.id)}
                          disabled={isSaving}
                        >
                          <UserMinus className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                </div>
              )}
            </div>
            
            <div>
              <h4 className="font-medium mb-2">Właściciele i admini ({selectedCompany?.owners.length || 0})</h4>
              {selectedCompany?.owners.length === 0 ? (
                <p className="text-sm text-muted-foreground">Brak właścicieli lub adminów</p>
              ) : (
                <div className="space-y-2">
                  {selectedCompany?.owners.map((owner, idx) => (
                    <div key={idx} className="flex items-center justify-between p-2 rounded-lg border">
                      <div>
                        <p className="font-medium">{owner.name}</p>
                        <p className="text-sm text-muted-foreground">{owner.email}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            
            <div>
              <h4 className="font-medium mb-2">Pozostali użytkownicy</h4>
              {selectedCompany?.users
                .filter(u => u.role !== 'accountant' && u.role !== 'company_owner' && u.role !== 'company_admin')
                .map((user) => (
                  <div key={user.id} className="flex items-center justify-between p-2 rounded-lg border mb-2">
                    <div>
                      <p className="font-medium">{user.user_name}</p>
                      <p className="text-sm text-muted-foreground">{user.user_email}</p>
                    </div>
                    <Badge variant="outline">
                      {COMPANY_USER_ROLE_LABELS[user.role as keyof typeof COMPANY_USER_ROLE_LABELS] || user.role}
                    </Badge>
                  </div>
                ))}
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsManageDialogOpen(false)}>
              Zamknij
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add User Dialog */}
      <Dialog open={isAddUserDialogOpen} onOpenChange={setIsAddUserDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj użytkownika</DialogTitle>
            <DialogDescription>
              Utwórz nowego użytkownika w systemie
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="user-name">Imię i nazwisko *</Label>
              <Input 
                id="user-name"
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                placeholder="Jan Kowalski"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="user-email">Email *</Label>
              <Input 
                id="user-email"
                type="email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                placeholder="jan@example.com"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="user-role">Rola</Label>
              <Select value={newUser.role} onValueChange={(v) => setNewUser({ ...newUser, role: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="client">Klient</SelectItem>
                  <SelectItem value="accountant">Księgowa</SelectItem>
                  <SelectItem value="accountant_admin">Administrator biura</SelectItem>
                  <SelectItem value="super_admin">Super Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="user-phone">Telefon</Label>
              <Input 
                id="user-phone"
                value={newUser.phone}
                onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                placeholder="+48 600 100 200"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="user-password">Hasło (domyślne: demo123)</Label>
              <Input 
                id="user-password"
                type="password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                placeholder="Zostaw puste dla domyślnego"
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddUserDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddUser} disabled={isSaving}>
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Dodaj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add Company Dialog */}
      <Dialog open={isAddCompanyDialogOpen} onOpenChange={setIsAddCompanyDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Dodaj firmę</DialogTitle>
            <DialogDescription>
              Utwórz nową firmę w systemie
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="company-name">Nazwa firmy *</Label>
              <Input 
                id="company-name"
                value={newCompany.name}
                onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })}
                placeholder="Firma Sp. z o.o."
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="company-nip">NIP</Label>
              <Input 
                id="company-nip"
                value={newCompany.nip}
                onChange={(e) => setNewCompany({ ...newCompany, nip: e.target.value })}
                placeholder="1234567890"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="company-city">Miasto</Label>
              <Input 
                id="company-city"
                value={newCompany.city}
                onChange={(e) => setNewCompany({ ...newCompany, city: e.target.value })}
                placeholder="Warszawa"
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddCompanyDialogOpen(false)}>
              Anuluj
            </Button>
            <Button onClick={handleAddCompany} disabled={isSaving}>
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Dodaj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
