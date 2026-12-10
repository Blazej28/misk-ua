'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import Link from 'next/link'
import { 
  Building2, Users, Shield, FileWarning, AlertTriangle, 
  FileText, Calculator, Bot, Brain, Activity, Settings,
  ChevronRight, RefreshCw, Check, X, Loader2, Plus, UserPlus,
  Search, Filter, ArrowUpDown, MoreHorizontal, Trash2, Edit, UserMinus,
  Pause, Play, Bell, Key, AlertCircle, Archive,
  Receipt, MousePointerClick, MessageSquareHeart, MessagesSquare, Sparkles,
  UserCheck,
  ShieldAlert,
  Gift,
  Percent,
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
import { Checkbox } from '@/components/ui/checkbox'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { USER_ROLE_LABELS, COMPANY_USER_ROLE_LABELS } from '@/lib/types'
import { ASSIGNABLE_ROLES, TEAM_ROLES, TEAM_ROLE_HINTS } from '@/lib/team'

/** Dla kont klientów pokazujemy role w firmach (np. „Kadry”), a nie rolę konta. */
function companyRolesLabel(user: { role: string; company_users?: { role: string }[] | null }): string | null {
  if (['super_admin', 'accountant', 'accountant_admin'].includes(user.role)) return null
  const roles = [...new Set((user.company_users ?? []).map(r => r.role))]
  if (roles.length === 0) return null
  return roles.map(r => COMPANY_USER_ROLE_LABELS[r as keyof typeof COMPANY_USER_ROLE_LABELS] || r).join(', ')
}
import { toast } from 'sonner'
import type { Company, User, CompanyUserRole } from '@/lib/types'
import { AQ_UI } from '@/lib/si-msk/answer-quality-texts'
import { AddCompanyDialog } from '@/components/nimda/add-company-dialog'
import { DeletedCompaniesPanel } from '@/components/nimda/deleted-companies-panel'
import { NipAttemptsPanel } from '@/components/nimda/nip-attempts-panel'
import { KsefXmlPanel } from '@/components/nimda/ksef-xml-panel'
import { NewAddressPushPanel } from '@/components/nimda/new-address-push-panel'
import { TeamManager } from '@/components/team/team-manager'
import { ConfirmationDialog, type ConfirmationState, initialConfirmationState, type ConfirmationVariant } from '@/components/nimda/confirmation-dialog'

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
  const [deletedCount, setDeletedCount] = useState(0)
  const [nipAttempts24h, setNipAttempts24h] = useState(0)
  const [teamCompany, setTeamCompany] = useState<{ id: string; name: string } | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState<'problems' | 'name' | 'newest' | 'most-problems'>('problems')
  const [filterStatus, setFilterStatus] = useState<'all' | 'problems' | 'no-accountant' | 'ok' | 'suspended'>('all')
  
  // Dialog state
  const [isAssignDialogOpen, setIsAssignDialogOpen] = useState(false)
  const [isManageDialogOpen, setIsManageDialogOpen] = useState(false)
  
  // Manage users dialog states
  const [manageSubView, setManageSubView] = useState<'main' | 'add-accountant' | 'add-owner' | 'add-user' | 'edit-roles' | 'search-user'>('main')
  const [editingUserRoles, setEditingUserRoles] = useState<{ userId: string; userName: string; currentRoles: string[] } | null>(null)
  const [selectedRoles, setSelectedRoles] = useState<string[]>([])
  const [searchUserQuery, setSearchUserQuery] = useState('')
  const [searchUserResults, setSearchUserResults] = useState<Array<{ id: string; name: string; email: string; role: string }>>([])
  const [isSearching, setIsSearching] = useState(false)
  const [newCompanyUser, setNewCompanyUser] = useState({ name: '', email: '', globalRole: 'client', companyRoles: [] as string[] })
  const [isAddUserDialogOpen, setIsAddUserDialogOpen] = useState(false)
  const [isAddCompanyDialogOpen, setIsAddCompanyDialogOpen] = useState(false)
  const [selectedCompany, setSelectedCompany] = useState<CompanyWithProblems | null>(null)
  const [selectedAccountantId, setSelectedAccountantId] = useState<string>('')
  const [isSaving, setIsSaving] = useState(false)
  
  // Confirmation dialog state
  const [confirmation, setConfirmation] = useState<ConfirmationState>(initialConfirmationState)
  
  // New user form
  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    role: 'client' as string,
    phone: '',
    password: '',
  })
  
  // Settings state
  const [autoAssignAccountant, setAutoAssignAccountant] = useState(false)
  const [autoAssignEnabledAt, setAutoAssignEnabledAt] = useState<string | null>(null)
  const [defaultAccountantId, setDefaultAccountantId] = useState<string>('')
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [isAssigningToExisting, setIsAssigningToExisting] = useState(false)
  
  // ==================== DATA FETCHING ====================
  
  const fetchData = useCallback(async () => {
    setIsLoading(true)
    try {
      const [usersRes, companiesRes, accountantsRes, statsRes, settingsRes] = await Promise.all([
        fetch('/api/nimda?type=users'),
        fetch('/api/nimda?type=companies-with-users'),
        fetch('/api/nimda?type=accountants'),
        fetch('/api/nimda?type=stats'),
        fetch('/api/nimda?type=settings'),
      ])
      
      const usersData = await usersRes.json()
      const companiesData = await companiesRes.json()
      const accountantsData = await accountantsRes.json()
      const statsData = await statsRes.json()
      const settingsData = await settingsRes.json()
      
      if (usersData.success) setUsers(usersData.users)
      if (companiesData.success) setCompanies(companiesData.companies)
      if (accountantsData.success) setAccountants(accountantsData.accountants)
      if (statsData.success) setStats(statsData.stats)
      if (settingsData.success) {
        setAutoAssignAccountant(settingsData.settings.auto_assign_default_accountant === 'true')
        setAutoAssignEnabledAt(settingsData.settings.auto_assign_default_accountant_enabled_at || null)
        setDefaultAccountantId(settingsData.settings.default_accountant_user_id || '')
      }
    } catch (error) {
      console.error('Error fetching data:', error)
      toast.error('Błąd pobierania danych')
    } finally {
      setIsLoading(false)
    }
  }, [])
  
  // Helper function to refresh companies and update selectedCompany
  const refreshCompaniesAndSelectedCompany = useCallback(async (companyId: string) => {
    try {
      const res = await fetch('/api/nimda?type=companies-with-users')
      const data = await res.json()
      if (data.success) {
        setCompanies(data.companies)
        const updatedCompany = data.companies.find((c: Company) => c.id === companyId)
        if (updatedCompany) {
          setSelectedCompany(updatedCompany)
        }
      }
    } catch (error) {
      console.error('[v0] Error refreshing companies:', error)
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
        result = result.filter(c => c.problemCount === 0 && c.status !== 'suspended')
        break
      case 'suspended':
        result = result.filter(c => c.status === 'suspended')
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
    ok: companiesWithProblems.filter(c => c.problemCount === 0 && c.status !== 'suspended').length,
    suspended: companiesWithProblems.filter(c => c.status === 'suspended').length,
  }), [companiesWithProblems])
  
  // Available accountants for assignment (excluding those already assigned as accountant to selected company)
  const availableAccountants = useMemo(() => {
    if (!selectedCompany) return accountants
    
    // Only filter out users who are already accountants in this company
    // Allow owners/admins to also be added as accountants
    const existingAccountantIds = selectedCompany.accountants.map(a => a.id)
    return accountants.filter(a => !existingAccountantIds.includes(a.id))
  }, [accountants, selectedCompany])
  
  // Kafelki liczników: przejście do właściwej zakładki/filtra i przewinięcie do niej
  const goToSection = (tab: string, filter?: typeof filterStatus) => {
    setActiveTab(tab)
    if (filter) {
      setFilterStatus(filter)
      setSearchQuery('')
    }
    requestAnimationFrame(() => document.getElementById('nimda-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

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
  
  // Remove accountant using userId (removes only accountant role, not other roles)
  const handleRemoveAccountant = async (userId: string) => {
    if (!selectedCompany) return
    
    setIsSaving(true)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'remove-accountant',
          companyId: selectedCompany.id,
          userId: userId,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success('Księgowa została usunięta z firmy')
        fetchData()
        // Update selected company in dialog
        if (selectedCompany) {
          const updatedCompany = {
            ...selectedCompany,
            accountants: selectedCompany.accountants.filter(a => a.id !== userId),
            users: selectedCompany.users.filter(u => !(u.user_id === userId && u.role === 'accountant')),
          }
          setSelectedCompany(updatedCompany)
        }
      } else {
        toast.error(data.error || 'Błąd usuwania księgowej')
      }
    } catch (error) {
      toast.error('Błąd usuwania księgowej')
    } finally {
      setIsSaving(false)
    }
  }
  
  // Remove specific role from user in company
  const handleRemoveUserRole = async (userId: string, role: string, userName: string) => {
    if (!selectedCompany) return
    
    // Check if this is the last owner/admin
    if (role === 'company_owner' || role === 'company_admin') {
      const ownersAndAdmins = selectedCompany.users.filter(u => 
        u.role === 'company_owner' || u.role === 'company_admin'
      )
      if (ownersAndAdmins.length <= 1) {
        // Show warning modal for last owner/admin
        setConfirmation({
          open: true,
          title: 'Firma zostanie bez właściciela lub administratora',
          description: `To ostatni właściciel lub administrator przypisany do firmy "${selectedCompany.name}".`,
          helperText: 'Po tej operacji firma nie będzie miała osoby odpowiedzialnej po stronie klienta. Możesz to zrobić jako Super Admin, ale wymaga to świadomego potwierdzenia.',
          confirmLabel: 'Kontynuuj mimo ryzyka',
          cancelLabel: 'Anuluj',
          variant: 'danger',
          loading: false,
          onConfirm: () => executeRemoveUserRole(userId, role, userName),
        })
        return
      }
    }
    
    // Check if this is the last accountant
    if (role === 'accountant') {
      const accountants = selectedCompany.users.filter(u => u.role === 'accountant')
      if (accountants.length <= 1) {
        // Show warning modal for last accountant
        setConfirmation({
          open: true,
          title: 'Firma zostanie bez księgowej',
          description: `To ostatnia księgowa przypisana do firmy "${selectedCompany.name}".`,
          helperText: 'Po tej operacji firma trafi do alertów jako firma bez przypisanej księgowej.',
          confirmLabel: 'Usuń mimo to',
          cancelLabel: 'Anuluj',
          variant: 'warning',
          loading: false,
          onConfirm: () => executeRemoveUserRole(userId, role, userName),
        })
        return
      }
    }
    
    // Show standard confirmation for role removal
    const roleLabel = COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role
    setConfirmation({
      open: true,
      title: 'Usuń rolę użytkownika',
      description: `Czy na pewno chcesz usunąć rolę "${roleLabel}" użytkownika ${userName} w firmie "${selectedCompany.name}"?`,
      helperText: 'Konto użytkownika nie zostanie usunięte. Usunięta zostanie tylko wybrana rola w tej firmie.',
      confirmLabel: 'Usuń rolę',
      cancelLabel: 'Anuluj',
      variant: 'danger',
      loading: false,
      onConfirm: () => executeRemoveUserRole(userId, role, userName),
    })
  }
  
  // Execute the actual role removal
  const executeRemoveUserRole = async (userId: string, role: string, userName: string) => {
    if (!selectedCompany) return
    
    setConfirmation(prev => ({ ...prev, loading: true }))
    
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk-update-user-roles',
          companyId: selectedCompany.id,
          userId: userId,
          rolesToAdd: [],
          rolesToRemove: [role],
        }),
      })
      
      const data = await res.json()
      
      if (data.success || data.removed?.length > 0) {
        toast.success(`Rola "${COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role}" została usunięta`)
        await refreshCompaniesAndSelectedCompany(selectedCompany.id)
        setConfirmation(initialConfirmationState)
      } else {
        toast.error(data.errors?.[0] || 'Błąd usuwania roli')
        setConfirmation(prev => ({ ...prev, loading: false }))
      }
    } catch (error) {
      toast.error('Błąd usuwania roli')
      setConfirmation(prev => ({ ...prev, loading: false }))
    }
  }
  
  // Add role to existing user in company
  const handleAddRoleToUser = async (userId: string, role: string) => {
    if (!selectedCompany) return
    
    setIsSaving(true)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add-company-user',
          companyId: selectedCompany.id,
          userId: userId,
          role: role,
        }),
      })
      
      const data = await res.json()
      console.log('[v0] handleAddRoleToUser response', data)
      
      if (data.success) {
        toast.success(`Rola "${COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role}" została dodana`)
        await refreshCompaniesAndSelectedCompany(selectedCompany.id)
        setManageSubView('main')
      } else {
        toast.error(data.error || 'Błąd dodawania roli')
      }
    } catch (error) {
      console.error('[v0] handleAddRoleToUser error', error)
      toast.error('Błąd dodawania roli')
    } finally {
      setIsSaving(false)
    }
  }
  
  // Search users
  const handleSearchUsers = async (query: string) => {
    if (query.length < 2) {
      setSearchUserResults([])
      return
    }
    
    setIsSearching(true)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search-users',
          query: query,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        setSearchUserResults(data.users)
      }
    } catch (error) {
      console.error('Search error:', error)
    } finally {
      setIsSearching(false)
    }
  }
  
  // Add existing user to company with roles
  const handleAddExistingUserToCompany = async (userId: string, roles: string[]) => {
    if (!selectedCompany || roles.length === 0) return
    
    setIsSaving(true)
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk-update-user-roles',
          companyId: selectedCompany.id,
          userId: userId,
          rolesToAdd: roles,
          rolesToRemove: [],
        }),
      })
      
      const data = await res.json()
      console.log('[v0] handleAddExistingUserToCompany response', data)
      
      if (data.success || data.added?.length > 0) {
        toast.success('Użytkownik został dodany do firmy')
        await refreshCompaniesAndSelectedCompany(selectedCompany.id)
        setManageSubView('main')
        setSearchUserQuery('')
        setSearchUserResults([])
        setSelectedRoles([])
      } else {
        toast.error(data.errors?.join(', ') || data.error || 'Błąd dodawania użytkownika')
      }
    } catch (error) {
      console.error('[v0] handleAddExistingUserToCompany error', error)
      toast.error('Błąd dodawania użytkownika')
    } finally {
      setIsSaving(false)
    }
  }
  
  // Create new user and add to company
  const handleCreateAndAddUserToCompany = async () => {
    if (!selectedCompany || !newCompanyUser.name || !newCompanyUser.email) {
      toast.error('Wypełnij wymagane pola')
      return
    }
    
    if (newCompanyUser.companyRoles.length === 0) {
      toast.error('Wybierz co najmniej jedną rolę w firmie')
      return
    }
    
    setIsSaving(true)
    try {
      // Get or create user
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'get-or-create-user',
          email: newCompanyUser.email,
          name: newCompanyUser.name,
          role: newCompanyUser.globalRole,
        }),
      })
      
      const data = await res.json()
      console.log('[v0] create user response', data)
      
      if (!data.success) {
        toast.error(data.error || 'Błąd tworzenia użytkownika')
        setIsSaving(false)
        return
      }
      
      const userId = data.user.id
      
      // Add roles to company
      const res2 = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk-update-user-roles',
          companyId: selectedCompany.id,
          userId: userId,
          rolesToAdd: newCompanyUser.companyRoles,
          rolesToRemove: [],
        }),
      })
      
      const data2 = await res2.json()
      console.log('[v0] add user roles response', data2)
      
      if (data2.success || data2.added?.length > 0) {
        toast.success(data.created 
          ? 'Użytkownik został utworzony i dodany do firmy' 
          : 'Użytkownik został dodany do firmy'
        )
        await refreshCompaniesAndSelectedCompany(selectedCompany.id)
        setManageSubView('main')
        setNewCompanyUser({ name: '', email: '', globalRole: 'client', companyRoles: [] })
      } else {
        toast.error(data2.errors?.join(', ') || data2.error || 'Błąd dodawania użytkownika do firmy')
      }
    } catch (error) {
      console.error('[v0] handleCreateAndAddUserToCompany error', error)
      toast.error('Błąd dodawania użytkownika')
    } finally {
      setIsSaving(false)
    }
  }
  
  // Update user roles (bulk)
  const handleSaveUserRoles = async () => {
    if (!selectedCompany || !editingUserRoles) return
    
    const currentRoles = editingUserRoles.currentRoles
    const newRoles = selectedRoles
    
    const rolesToAdd = newRoles.filter(r => !currentRoles.includes(r))
    const rolesToRemove = currentRoles.filter(r => !newRoles.includes(r))
    
    // Check if removing last owner/admin
    if (rolesToRemove.includes('company_owner') || rolesToRemove.includes('company_admin')) {
      const remainingOwnersAdmins = selectedCompany.users.filter(u => 
        (u.role === 'company_owner' || u.role === 'company_admin') &&
        u.user_id !== editingUserRoles.userId
      )
      const userKeepsOwnerAdmin = newRoles.includes('company_owner') || newRoles.includes('company_admin')
      
      if (remainingOwnersAdmins.length === 0 && !userKeepsOwnerAdmin) {
        setConfirmation({
          open: true,
          title: 'Firma zostanie bez właściciela lub administratora',
          description: `To ostatni właściciel lub administrator przypisany do firmy "${selectedCompany.name}".`,
          helperText: 'Po tej operacji firma nie będzie miała osoby odpowiedzialnej po stronie klienta. Możesz to zrobić jako Super Admin, ale wymaga to świadomego potwierdzenia.',
          confirmLabel: 'Kontynuuj mimo ryzyka',
          cancelLabel: 'Anuluj',
          variant: 'danger',
          loading: false,
          onConfirm: () => executeSaveUserRoles(rolesToAdd, rolesToRemove),
        })
        return
      }
    }
    
    // Check if removing last accountant
    if (rolesToRemove.includes('accountant')) {
      const remainingAccountants = selectedCompany.users.filter(u => 
        u.role === 'accountant' && u.user_id !== editingUserRoles.userId
      )
      const userKeepsAccountant = newRoles.includes('accountant')
      
      if (remainingAccountants.length === 0 && !userKeepsAccountant) {
        setConfirmation({
          open: true,
          title: 'Firma zostanie bez księgowej',
          description: `To ostatnia księgowa przypisana do firmy "${selectedCompany.name}".`,
          helperText: 'Po tej operacji firma trafi do alertów jako firma bez przypisanej księgowej.',
          confirmLabel: 'Usuń mimo to',
          cancelLabel: 'Anuluj',
          variant: 'warning',
          loading: false,
          onConfirm: () => executeSaveUserRoles(rolesToAdd, rolesToRemove),
        })
        return
      }
    }
    
    if (rolesToAdd.length === 0 && rolesToRemove.length === 0) {
      setManageSubView('main')
      setEditingUserRoles(null)
      return
    }
    
    // No warning needed, execute directly
    executeSaveUserRoles(rolesToAdd, rolesToRemove)
  }
  
  // Execute the actual role save
  const executeSaveUserRoles = async (rolesToAdd: string[], rolesToRemove: string[]) => {
    if (!selectedCompany || !editingUserRoles) return
    
    setConfirmation(prev => prev.open ? { ...prev, loading: true } : prev)
    setIsSaving(true)
    
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk-update-user-roles',
          companyId: selectedCompany.id,
          userId: editingUserRoles.userId,
          rolesToAdd,
          rolesToRemove,
        }),
      })
      
      const data = await res.json()
      
      if (data.success || data.added?.length > 0 || data.removed?.length > 0) {
        toast.success('Role użytkownika zostały zaktualizowane')
        await refreshCompaniesAndSelectedCompany(selectedCompany.id)
        setManageSubView('main')
        setEditingUserRoles(null)
        setSelectedRoles([])
        setConfirmation(initialConfirmationState)
      } else {
        toast.error(data.errors?.join(', ') || data.error || 'Błąd aktualizacji ról')
        setConfirmation(prev => prev.open ? { ...prev, loading: false } : prev)
      }
    } catch (error) {
      toast.error('Błąd aktualizacji ról')
      setConfirmation(prev => prev.open ? { ...prev, loading: false } : prev)
    } finally {
      setIsSaving(false)
    }
  }
  
  // Open edit roles dialog for user
  const openEditRoles = async (userId: string, userName: string) => {
    if (!selectedCompany) return
    
    // Get current roles for this user in this company
    const userRoles = selectedCompany.users
      .filter(u => u.user_id === userId)
      .map(u => u.role)
    
    setEditingUserRoles({ userId, userName, currentRoles: userRoles })
    setSelectedRoles([...userRoles])
    setManageSubView('edit-roles')
  }
  
  // Reset manage dialog state when closing
  const handleCloseManageDialog = () => {
    setIsManageDialogOpen(false)
    setManageSubView('main')
    setEditingUserRoles(null)
    setSelectedRoles([])
    setSearchUserQuery('')
    setSearchUserResults([])
    setNewCompanyUser({ name: '', email: '', globalRole: 'client', companyRoles: [] })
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
  
  const handleDeleteUser = async (userId: string, userName?: string) => {
    setConfirmation({
      open: true,
      title: 'Usuń użytkownika',
      description: `Czy na pewno chcesz usunąć użytkownika ${userName || 'tego użytkownika'}?`,
      helperText: 'Ta operacja jest nieodwracalna. Użytkownik zostanie trwale usunięty z systemu wraz ze wszystkimi swoimi rolami we wszystkich firmach.',
      confirmLabel: 'Usuń użytkownika',
      cancelLabel: 'Anuluj',
      variant: 'danger',
      loading: false,
      onConfirm: () => executeDeleteUser(userId),
    })
  }
  
  const executeDeleteUser = async (userId: string) => {
    setConfirmation(prev => ({ ...prev, loading: true }))
    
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
        setConfirmation(initialConfirmationState)
      } else {
        toast.error(data.error || 'Błąd usuwania użytkownika')
        setConfirmation(prev => ({ ...prev, loading: false }))
      }
    } catch (error) {
      toast.error('Błąd usuwania użytkownika')
      setConfirmation(prev => ({ ...prev, loading: false }))
    }
  }
  
  const handleDeleteCompany = async (companyId: string, companyName?: string) => {
    setConfirmation({
      open: true,
      title: 'Usuń firmę',
      description: `Firma ${companyName || ''} zniknie z list, a dane trafią do zakładki „Usunięte podmioty”. Stamtąd możesz ją przywrócić albo usunąć trwale.`,
      helperText: 'Ta operacja jest nieodwracalna. Firma zostanie trwale usunięta z systemu wraz ze wszystkimi dokumentami i powiązaniami z użytkownikami.',
      confirmLabel: 'Usuń firmę',
      cancelLabel: 'Anuluj',
      variant: 'danger',
      loading: false,
      onConfirm: () => executeDeleteCompany(companyId),
    })
  }
  
  const executeDeleteCompany = async (companyId: string) => {
    setConfirmation(prev => ({ ...prev, loading: true }))
    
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
        setConfirmation(initialConfirmationState)
      } else {
        toast.error(data.error || 'Błąd podczas usuwania firmy')
        setConfirmation(prev => ({ ...prev, loading: false }))
      }
    } catch {
      toast.error('Błąd podczas usuwania firmy')
      setConfirmation(prev => ({ ...prev, loading: false }))
    }
  }
  
  const handleToggleSuspend = async (companyId: string, currentStatus: string, companyName?: string) => {
    const newStatus = currentStatus === 'suspended' ? 'active' : 'suspended'
    const isSuspending = newStatus === 'suspended'
    
    setConfirmation({
      open: true,
      title: isSuspending ? 'Zawieś firmę' : 'Aktywuj firmę',
      description: isSuspending 
        ? `Czy na pewno chcesz zawiesić firmę "${companyName || 'tę firmę'}"?`
        : `Czy na pewno chcesz aktywować firmę "${companyName || 'tę firmę'}"?`,
      helperText: isSuspending
        ? 'Firma zostanie oznaczona jako zawieszona. Dane nie zostaną usunięte. Status będzie można później zmienić z powrotem na aktywny.'
        : 'Firma ponownie otrzyma status aktywnej.',
      confirmLabel: isSuspending ? 'Zawieś firmę' : 'Aktywuj firmę',
      cancelLabel: 'Anuluj',
      variant: isSuspending ? 'warning' : 'success',
      loading: false,
      onConfirm: () => executeToggleSuspend(companyId, newStatus),
    })
  }
  
  const executeToggleSuspend = async (companyId: string, newStatus: string) => {
    setConfirmation(prev => ({ ...prev, loading: true }))
    
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update-company',
          companyId,
          updates: { status: newStatus },
        }),
      })
      const data = await res.json()
      if (data.success) {
        toast.success(newStatus === 'suspended' ? 'Firma została zawieszona' : 'Firma została aktywowana')
        fetchData()
        setConfirmation(initialConfirmationState)
      } else {
        toast.error(data.error || `Błąd podczas ${newStatus === 'suspended' ? 'zawieszania' : 'aktywowania'} firmy`)
        setConfirmation(prev => ({ ...prev, loading: false }))
      }
    } catch {
      toast.error(`Błąd podczas ${newStatus === 'suspended' ? 'zawieszania' : 'aktywowania'} firmy`)
      setConfirmation(prev => ({ ...prev, loading: false }))
    }
  }
  
  // ==================== SETTINGS HANDLERS ====================
  
  // Handle toggling auto-assign accountant
  const handleToggleAutoAssign = (enabled: boolean) => {
    if (enabled) {
      // Show confirmation modal for enabling
      setConfirmation({
        open: true,
        title: 'Włączyć automatyczne przypisywanie księgowych?',
        description: 'Od teraz nowe firmy będą automatycznie przypisywane do wybranej domyślnej księgowej.',
        helperText: 'To ustawienie nie zmieni księgowych przypisanych wcześniej do istniejących firm.',
        confirmLabel: 'Włącz od teraz',
        cancelLabel: 'Anuluj',
        variant: 'info',
        loading: false,
        onConfirm: () => executeToggleAutoAssign(true),
      })
    } else {
      // Show confirmation modal for disabling
      setConfirmation({
        open: true,
        title: 'Wyłączyć automatyczne przypisywanie księgowych?',
        description: 'Nowe firmy nie będą już automatycznie przypisywane do domyślnej księgowej.',
        helperText: 'Istniejące przypisania księgowych pozostaną bez zmian.',
        confirmLabel: 'Wyłącz',
        cancelLabel: 'Anuluj',
        variant: 'warning',
        loading: false,
        onConfirm: () => executeToggleAutoAssign(false),
      })
    }
  }
  
  const executeToggleAutoAssign = async (enabled: boolean) => {
    setConfirmation(prev => ({ ...prev, loading: true }))
    
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update-setting',
          key: 'auto_assign_default_accountant',
          value: enabled ? 'true' : 'false',
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        setAutoAssignAccountant(enabled)
        if (enabled) {
          setAutoAssignEnabledAt(new Date().toISOString())
          toast.success('Automatyczne przypisywanie księgowych zostało włączone dla nowych firm.')
        } else {
          toast.success('Automatyczne przypisywanie księgowych zostało wyłączone.')
        }
        setConfirmation(initialConfirmationState)
      } else {
        toast.error(data.error || 'Błąd zapisywania ustawienia')
        setConfirmation(prev => ({ ...prev, loading: false }))
      }
    } catch {
      toast.error('Błąd zapisywania ustawienia')
      setConfirmation(prev => ({ ...prev, loading: false }))
    }
  }
  
  // Handle changing default accountant
  const handleChangeDefaultAccountant = async (accountantId: string) => {
    // Handle special "__none__" value
    const actualValue = accountantId === '__none__' ? '' : accountantId
    
    setIsSavingSettings(true)
    
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update-setting',
          key: 'default_accountant_user_id',
          value: actualValue,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        setDefaultAccountantId(actualValue)
        if (actualValue) {
          toast.success('Nowa domyślna księgowa będzie przypisywana tylko do nowych firm tworzonych od teraz.')
        } else {
          toast.success('Domyślna księgowa została usunięta.')
        }
      } else {
        toast.error(data.error || 'Błąd zapisywania ustawienia')
      }
    } catch {
      toast.error('Błąd zapisywania ustawienia')
    } finally {
      setIsSavingSettings(false)
    }
  }
  
  // Handle assigning default accountant to existing companies without one
  const handleAssignToExistingCompanies = () => {
    if (!defaultAccountantId) {
      toast.error('Najpierw wybierz domyślną księgową')
      return
    }
    
    const defaultAccountant = accountants.find(a => a.id === defaultAccountantId)
    
    setConfirmation({
      open: true,
      title: 'Przypisać domyślną księgową do istniejących firm bez księgowej?',
      description: `Ta akcja przypisze "${defaultAccountant?.name || 'wybraną księgową'}" tylko do firm, które obecnie nie mają żadnej księgowej.`,
      helperText: 'Firmy, które już mają przypisaną księgową, nie zostaną zmienione.',
      confirmLabel: 'Przypisz do firm bez księgowej',
      cancelLabel: 'Anuluj',
      variant: 'info',
      loading: false,
      onConfirm: executeAssignToExistingCompanies,
    })
  }
  
  const executeAssignToExistingCompanies = async () => {
    setConfirmation(prev => ({ ...prev, loading: true }))
    
    try {
      const res = await fetch('/api/nimda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign-accountant-to-companies-without-one',
          accountantId: defaultAccountantId,
        }),
      })
      
      const data = await res.json()
      
      if (data.success) {
        toast.success(`Księgowa została przypisana do ${data.updatedCount} firm.`)
        fetchData()
        setConfirmation(initialConfirmationState)
      } else {
        toast.error(data.error || 'Błąd przypisywania księgowej')
        setConfirmation(prev => ({ ...prev, loading: false }))
      }
    } catch {
      toast.error('Błąd przypisywania księgowej')
      setConfirmation(prev => ({ ...prev, loading: false }))
    }
  }
  
  // ==================== RENDER ====================
  
  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black">
        <Loader2 className="h-8 w-8 animate-spin text-zinc-400" />
      </div>
    )
  }
  
  return (
    <div className="space-y-6 bg-black min-h-screen p-0 sm:p-6 min-w-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Panel Super Admina</h1>
          <p className="text-zinc-400">Zarządzanie całym systemem</p>
        </div>
        <Button variant="outline" onClick={fetchData} className="border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white">
          <RefreshCw className="h-4 w-4 mr-2" />
          Odśwież
        </Button>
      </div>
      
      {/* Quick Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-5">
        <Card
          role="button"
          tabIndex={0}
          onClick={() => goToSection('users')}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), goToSection('users'))}
          className="bg-zinc-900 border-zinc-800 hover:border-zinc-600 hover:bg-zinc-800/60 transition-colors cursor-pointer h-full"
        >
          <CardContent className="p-4 sm:p-6">
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
              <div className="shrink-0 p-2 sm:p-3 rounded-full bg-blue-500/20">
                <Users className="h-6 w-6 text-blue-400" />
              </div>
              <div className="min-w-0 break-words">
                <p className="text-2xl font-bold text-white">{stats.totalUsers}</p>
                <p className="text-xs sm:text-sm text-zinc-400">Użytkowników</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card
          role="button"
          tabIndex={0}
          onClick={() => goToSection('companies', 'all')}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), goToSection('companies', 'all'))}
          className="bg-zinc-900 border-zinc-800 hover:border-zinc-600 hover:bg-zinc-800/60 transition-colors cursor-pointer h-full"
        >
          <CardContent className="p-4 sm:p-6">
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
              <div className="shrink-0 p-2 sm:p-3 rounded-full bg-emerald-500/20">
                <Building2 className="h-6 w-6 text-emerald-400" />
              </div>
              <div className="min-w-0 break-words">
                <p className="text-2xl font-bold text-white">{stats.totalCompanies}</p>
                <p className="text-xs sm:text-sm text-zinc-400">Firm</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card
          role="button"
          tabIndex={0}
          onClick={() => goToSection('accountants')}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), goToSection('accountants'))}
          className="bg-zinc-900 border-zinc-800 hover:border-zinc-600 hover:bg-zinc-800/60 transition-colors cursor-pointer h-full"
        >
          <CardContent className="p-4 sm:p-6">
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
              <div className="shrink-0 p-2 sm:p-3 rounded-full bg-purple-500/20">
                <Shield className="h-6 w-6 text-purple-400" />
              </div>
              <div className="min-w-0 break-words">
                <p className="text-2xl font-bold text-white">{stats.totalAccountants}</p>
                <p className="text-xs sm:text-sm text-zinc-400">Księgowych</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Card
          role="button"
          tabIndex={0}
          onClick={() => goToSection('companies', 'no-accountant')}
          onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), goToSection('companies', 'no-accountant'))}
          className="bg-zinc-900 border-zinc-800 hover:border-zinc-600 hover:bg-zinc-800/60 transition-colors cursor-pointer h-full"
        >
          <CardContent className="p-4 sm:p-6">
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
              <div className="shrink-0 p-2 sm:p-3 rounded-full bg-amber-500/20">
                <AlertTriangle className="h-6 w-6 text-amber-400" />
              </div>
              <div className="min-w-0 break-words">
                <p className="text-2xl font-bold text-white">{stats.companiesWithoutAccountant}</p>
                <p className="text-xs sm:text-sm text-zinc-400">Bez księgowej</p>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <Link href="/nimda/si-msk">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-amber-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-amber-500/20">
                  <Brain className="h-6 w-6 text-amber-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">MiSKA</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Pytania do administracji, oceny i zgłoszenia</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/skutecznosc-miski">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-emerald-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-emerald-500/20">
                  <Brain className="h-6 w-6 text-emerald-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">{AQ_UI.statsTitle}</p>
                  <p className="text-xs sm:text-sm text-zinc-400">{AQ_UI.statsTile}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/rozmowy-miska">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-violet-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-violet-500/20">
                  <Brain className="h-6 w-6 text-violet-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Rozmowy z MiSKA</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Wszystkie pytania i odpowiedzi do testów</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/koszt-miski">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-violet-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-violet-500/20">
                  <Brain className="h-6 w-6 text-violet-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Koszt MiSKI</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Pytania, tokeny i koszt AI na firmy w miesiącu</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/czat-na-stronie">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-rose-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-rose-500/20">
                  <MessagesSquare className="h-6 w-6 text-rose-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Czat na stronie</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Kontakty gości i pytania bez odpowiedzi</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/leady-demo">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-sky-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-sky-500/20">
                  <UserPlus className="h-6 w-6 text-sky-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Leady z demo</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Osoby, które weszły w „Wypróbuj demo”</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/rozliczenia">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-emerald-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-emerald-500/20">
                  <Receipt className="h-6 w-6 text-emerald-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Rozliczenia aplikacji</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Zużycie firm, cennik, faktury VTask</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/program-polecajacy">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-emerald-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-emerald-500/20">
                  <Gift className="h-6 w-6 text-emerald-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Program polecający</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Prowizje 5% / 3,5% / 1,5%, linki osób i firm, salda</p>
                </div>
              </div>
            </CardContent>
          </Card>
    

        <Link href="/nimda/komunikacja-klientow">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-emerald-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-emerald-500/20">
                  <MessagesSquare className="h-6 w-6 text-emerald-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Komunikacja firm z klientami</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Numery od MiSK, cennik SMS/WhatsApp, salda, pakiety i marża</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/prowizja-biur">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-emerald-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-emerald-500/20">
                  <Percent className="h-6 w-6 text-emerald-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Prowizja od biur</p>
                  <p className="text-xs sm:text-sm text-zinc-400">11% od faktur biur dla klientów, faktury prowizyjne</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>    </Link>

        <Link href="/nimda/bledy">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-red-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-red-500/20">
                  <AlertTriangle className="h-6 w-6 text-red-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Błędy użytkowników</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Czerwone komunikaty: kto, kiedy, firma, ekran</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/aktywnosc">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-violet-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-violet-500/20">
                  <MousePointerClick className="h-6 w-6 text-violet-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Aktywność użytkowników</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Wejścia i czas na panelach per firma</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/ankieta-wartosci">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-pink-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-pink-500/20">
                  <MessageSquareHeart className="h-6 w-6 text-pink-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Ankieta wartości produktu</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Oceny, deklarowane ceny (UAH), branże, ranking potrzeb</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/onboarding">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-emerald-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-emerald-500/20">
                  <Sparkles className="h-6 w-6 text-emerald-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Onboarding firm</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Profile działalności, moduły, potrzeby klientów</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/ksiegowe-prywatne">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-amber-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-amber-500/20">
                  <UserCheck className="h-6 w-6 text-amber-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">Księgowe dla osób prywatnych</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Lista do wyboru w koncie prywatnym</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/nimda/ai-analytics">
          <Card className="bg-zinc-900 border-zinc-800 hover:border-cyan-500/50 transition-colors cursor-pointer h-full">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
                <div className="shrink-0 p-2 sm:p-3 rounded-full bg-cyan-500/20">
                  <Brain className="h-6 w-6 text-cyan-400" />
                </div>
                <div className="min-w-0 break-words">
                  <p className="text-base sm:text-lg font-bold text-white leading-tight">FAQ / AI</p>
                  <p className="text-xs sm:text-sm text-zinc-400">Statystyki i ustawienia</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>
      </div>
      
      {/* Main Tabs */}
      <Tabs id="nimda-tabs" value={activeTab} onValueChange={setActiveTab} className="space-y-4 scroll-mt-4">
        <TabsList className="bg-zinc-900 border border-zinc-800 w-full max-w-full justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 [&>*]:flex-none">
          <TabsTrigger value="companies" className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400">
            <Building2 className="h-4 w-4 mr-2" />
            Wszystkie firmy
          </TabsTrigger>
          <TabsTrigger value="users" className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400">
            <Users className="h-4 w-4 mr-2" />
            Użytkownicy
          </TabsTrigger>
          <TabsTrigger value="accountants" className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400">
            <Shield className="h-4 w-4 mr-2" />
            Księgowe
          </TabsTrigger>
          <TabsTrigger value="settings" className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400">
            <Settings className="h-4 w-4 mr-2" />
            Ustawienia
          </TabsTrigger>
          <TabsTrigger value="referral-codes" className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400">
            <Key className="h-4 w-4 mr-2" />
            Kody referencyjne
          </TabsTrigger>
          <TabsTrigger value="notifications" className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400">
            <Bell className="h-4 w-4 mr-2" />
            Routing powiadomień
          </TabsTrigger>
          <TabsTrigger value="deleted" className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400">
            <Archive className="h-4 w-4 mr-2" />
            Usunięte podmioty
            {deletedCount > 0 && (
              <span className="ml-2 rounded-full bg-amber-500/20 px-1.5 text-xs text-amber-300">{deletedCount}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="nip-attempts" className="data-[state=active]:bg-zinc-800 data-[state=active]:text-white text-zinc-400">
            <ShieldAlert className="h-4 w-4 mr-2" />
            Próby NIP
            {nipAttempts24h > 0 && (
              <span className="ml-2 rounded-full bg-red-500/20 px-1.5 text-xs text-red-300">{nipAttempts24h}</span>
            )}
          </TabsTrigger>
        </TabsList>

        <Dialog open={!!teamCompany} onOpenChange={o => !o && setTeamCompany(null)}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Użytkownicy i zaproszenia: {teamCompany?.name}</DialogTitle>
              <DialogDescription>Jako superadmin możesz zaprosić osobę, zaakceptować prośbę i zmienić uprawnienia.</DialogDescription>
            </DialogHeader>
            {teamCompany && <TeamManager companyId={teamCompany.id} />}
          </DialogContent>
        </Dialog>

        <TabsContent value="nip-attempts" className="space-y-4" forceMount hidden={activeTab !== 'nip-attempts'}>
          <NipAttemptsPanel onCount={setNipAttempts24h} />
        </TabsContent>

        <TabsContent value="deleted" className="space-y-4" forceMount hidden={activeTab !== 'deleted'}>
          <DeletedCompaniesPanel onChanged={setDeletedCount} />
        </TabsContent>
        
        {/* Companies Tab */}
        <TabsContent value="companies" className="space-y-4">
          <NewAddressPushPanel />
          <KsefXmlPanel />
          {/* Filter Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card 
              className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'all' ? 'ring-2 ring-blue-500' : ''}`}
              onClick={() => setFilterStatus('all')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-white">{companyStats.total}</p>
                  <p className="text-sm text-zinc-400">Wszystkie</p>
                </div>
              </CardContent>
            </Card>
            
            <Card 
              className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'problems' ? 'ring-2 ring-red-500' : ''}`}
              onClick={() => setFilterStatus('problems')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-red-400">{companyStats.withProblems}</p>
                  <p className="text-sm text-zinc-400">Z problemami</p>
                </div>
              </CardContent>
            </Card>
            
            <Card 
              className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'no-accountant' ? 'ring-2 ring-amber-500' : ''}`}
              onClick={() => setFilterStatus('no-accountant')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-amber-400">{companyStats.withoutAccountant}</p>
                  <p className="text-sm text-zinc-400">Bez księgowej</p>
                </div>
              </CardContent>
            </Card>
            
            <Card 
              className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'ok' ? 'ring-2 ring-emerald-500' : ''}`}
              onClick={() => setFilterStatus('ok')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-emerald-400">{companyStats.ok}</p>
                  <p className="text-sm text-zinc-400">OK</p>
                </div>
              </CardContent>
            </Card>
            
            <Card 
              className={`cursor-pointer transition-all bg-zinc-900 border-zinc-800 hover:bg-zinc-800 ${filterStatus === 'suspended' ? 'ring-2 ring-orange-500' : ''}`}
              onClick={() => setFilterStatus('suspended')}
            >
              <CardContent className="pt-4 pb-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-orange-400">{companyStats.suspended}</p>
                  <p className="text-sm text-zinc-400">Zawieszone</p>
                </div>
              </CardContent>
            </Card>
          </div>
          
          {/* Search and Sort */}
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
              <Input
                placeholder="Szukaj po nazwie lub NIP..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 bg-zinc-900 border-zinc-700 text-white placeholder:text-zinc-500 focus:border-zinc-600"
              />
            </div>
            
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
              <SelectTrigger className="w-full sm:w-[200px] bg-zinc-900 border-zinc-700 text-white">
                <ArrowUpDown className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Sortuj" />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700">
                <SelectItem value="problems" className="text-white hover:bg-zinc-800">Problemy na górze</SelectItem>
                <SelectItem value="name" className="text-white hover:bg-zinc-800">Nazwa A-Z</SelectItem>
                <SelectItem value="newest" className="text-white hover:bg-zinc-800">Najnowsze</SelectItem>
                <SelectItem value="most-problems" className="text-white hover:bg-zinc-800">Najwięcej problemów</SelectItem>
              </SelectContent>
            </Select>
            
            <Button onClick={() => setIsAddCompanyDialogOpen(true)} className="bg-blue-600 hover:bg-blue-700 text-white">
              <Plus className="h-4 w-4 mr-2" />
              Dodaj firmę
            </Button>
          </div>
          
          {/* Companies Table */}
          <Card className="bg-zinc-900 border-zinc-800 overflow-hidden">
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow className="border-zinc-800 hover:bg-zinc-800/50">
                  <TableHead className="text-zinc-400">Firma</TableHead>
                  <TableHead className="text-zinc-400">NIP</TableHead>
                  <TableHead className="text-zinc-400">Status</TableHead>
                  <TableHead className="text-zinc-400">Księgowe</TableHead>
                  <TableHead className="text-zinc-400">Właściciele</TableHead>
                  <TableHead className="text-right text-zinc-400">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredCompanies.map((company) => (
                  <TableRow key={company.id} className="border-zinc-800 hover:bg-zinc-800/50">
                    <TableCell>
                      <div>
                        <p className="font-medium text-white">{company.name}</p>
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
                    <TableCell className="font-mono text-sm text-zinc-300">{company.nip || '-'}</TableCell>
                    <TableCell>
                      <Badge 
                        variant={company.status === 'active' ? 'default' : company.status === 'suspended' ? 'destructive' : 'secondary'} 
                        className={
                          company.status === 'active' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 
                          company.status === 'suspended' ? 'bg-orange-500/20 text-orange-400 border-orange-500/30' : ''
                        }
                      >
                        {company.status === 'active' ? 'Aktywna' : company.status === 'suspended' ? 'Zawieszona' : 'Nieaktywna'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {company.accountants.length > 0 ? (
                        <div className="space-y-1">
                          {company.accountants.map((acc, idx) => (
                            <Badge key={idx} variant="outline" className="mr-1 border-zinc-700 text-zinc-300">
                              {acc.name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-amber-400 text-sm">Brak księgowej</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {company.owners.length > 0 ? (
                        <div className="space-y-1">
                          {company.owners.map((owner, idx) => (
                            <Badge key={idx} variant="outline" className="mr-1 border-zinc-700 text-zinc-300">
                              {owner.name}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-red-400 text-sm">Brak właściciela</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="text-zinc-400 hover:text-white hover:bg-zinc-800">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-zinc-900 border-zinc-700">
                          <DropdownMenuLabel className="text-zinc-400">Akcje</DropdownMenuLabel>
                          <DropdownMenuSeparator className="bg-zinc-700" />
                          <DropdownMenuItem
                            className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
                            onClick={() => setTeamCompany({ id: company.id, name: company.name })}
                          >
                            <Users className="h-4 w-4 mr-2" />
                            Użytkownicy i zaproszenia
                          </DropdownMenuItem>
                          <DropdownMenuItem 
                            className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
                            onClick={() => {
                              setSelectedCompany(company)
                              setIsAssignDialogOpen(true)
                            }}
                          >
                            <UserPlus className="h-4 w-4 mr-2" />
                            Przypisz księgową
                          </DropdownMenuItem>
                          <DropdownMenuItem 
                            className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer"
                            onClick={() => {
                              setSelectedCompany(company)
                              setIsManageDialogOpen(true)
                            }}
                          >
                          <Users className="h-4 w-4 mr-2" />
                          Zarządzaj użytkownikami
                          </DropdownMenuItem>
                          <DropdownMenuSeparator className="bg-zinc-700" />
                          <DropdownMenuItem 
                            className={company.status === 'suspended' 
                              ? "text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300 cursor-pointer"
                              : "text-orange-400 hover:bg-orange-500/20 hover:text-orange-300 cursor-pointer"
                            }
                            onClick={() => handleToggleSuspend(company.id, company.status, company.name)}
                          >
                            {company.status === 'suspended' ? (
                              <>
                                <Play className="h-4 w-4 mr-2" />
                                Odwie�� firmę
                              </>
                            ) : (
                              <>
                                <Pause className="h-4 w-4 mr-2" />
                                Zawieś firmę
                              </>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator className="bg-zinc-700" />
                          <DropdownMenuItem
                            className="text-red-400 hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                            onClick={() => handleDeleteCompany(company.id, company.name)}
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
                    <TableCell colSpan={6} className="text-center py-8 text-zinc-500">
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
            <h2 className="text-xl font-semibold text-white">Wszyscy użytkownicy ({users.length})</h2>
            <Button onClick={() => setIsAddUserDialogOpen(true)} className="bg-blue-600 hover:bg-blue-700 text-white">
              <Plus className="h-4 w-4 mr-2" />
              Dodaj użytkownika
            </Button>
          </div>
          
          <Card className="bg-zinc-900 border-zinc-800 overflow-hidden">
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow className="border-zinc-800 hover:bg-zinc-800/50">
                  <TableHead className="text-zinc-400">Nazwa</TableHead>
                  <TableHead className="text-zinc-400">Email</TableHead>
                  <TableHead className="text-zinc-400">Rola</TableHead>
                  <TableHead className="text-zinc-400">Telefon</TableHead>
                  <TableHead className="text-zinc-400">Data utworzenia</TableHead>
                  <TableHead className="text-right text-zinc-400">Akcje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id} className="border-zinc-800 hover:bg-zinc-800/50">
                    <TableCell className="font-medium text-white">{user.name}</TableCell>
                    <TableCell className="text-zinc-300">{user.email}</TableCell>
                    <TableCell>
                      <Badge variant={
                        user.role === 'super_admin' ? 'destructive' :
                        user.role === 'accountant' || user.role === 'accountant_admin' ? 'default' :
                        'secondary'
                      } className={
                        user.role === 'super_admin' ? 'bg-red-500/20 text-red-400 border-red-500/30' :
                        user.role === 'accountant' || user.role === 'accountant_admin' ? 'bg-purple-500/20 text-purple-400 border-purple-500/30' :
                        'bg-zinc-700 text-zinc-300'
                      }>
                        {companyRolesLabel(user) ?? (USER_ROLE_LABELS[user.role as keyof typeof USER_ROLE_LABELS] || user.role)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-zinc-300">{user.phone || '-'}</TableCell>
                    <TableCell className="text-zinc-300">{new Date(user.created_at).toLocaleDateString('pl-PL')}</TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="text-zinc-400 hover:text-white hover:bg-zinc-800">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-zinc-900 border-zinc-700">
                          <DropdownMenuItem className="text-zinc-300 hover:bg-zinc-800 hover:text-white cursor-pointer">
                            <Edit className="h-4 w-4 mr-2" />
                            Edytuj
                          </DropdownMenuItem>
                          <DropdownMenuSeparator className="bg-zinc-700" />
                          <DropdownMenuItem 
                            className="text-red-400 hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                            onClick={() => handleDeleteUser(user.id, user.name)}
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
          <h2 className="text-xl font-semibold text-white">Księgowe ({accountants.length})</h2>
          
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {accountants.map((accountant) => {
              const clientCount = companies.filter(c => 
                c.accountants.some(a => a.id === accountant.id)
              ).length
              
              return (
                <Card key={accountant.id} className="bg-zinc-900 border-zinc-800">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-lg text-white">{accountant.name}</CardTitle>
                    <CardDescription className="text-zinc-400">{accountant.email}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-zinc-500" />
                        <span className="text-sm text-zinc-300">{clientCount} firm</span>
                      </div>
                      <Badge variant={
                        accountant.role === 'super_admin' ? 'destructive' :
                        accountant.role === 'accountant_admin' ? 'default' :
                        'secondary'
                      } className={
                        accountant.role === 'super_admin' ? 'bg-red-500/20 text-red-400 border-red-500/30' :
                        accountant.role === 'accountant_admin' ? 'bg-purple-500/20 text-purple-400 border-purple-500/30' :
                        'bg-zinc-700 text-zinc-300'
                      }>
                        {USER_ROLE_LABELS[(['super_admin', 'accountant_admin'].includes(accountant.role) ? accountant.role : 'accountant') as keyof typeof USER_ROLE_LABELS] || accountant.role}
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
          {/* Auto-assign accountant settings */}
          <Card className="bg-zinc-900 border-zinc-800">
            <CardContent className="pt-6 space-y-6">
              {/* Toggle auto-assign */}
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="font-medium text-white">Włącz automatyczne przypisywanie</p>
                  <p className="text-sm text-zinc-400">
                    Nowe firmy będą automatycznie przypisywane do domyślnej księgowej.
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">
                    Dotyczy tylko nowych firm tworzonych od momentu włączenia.
                  </p>
                  {autoAssignAccountant && autoAssignEnabledAt && (
                    <p className="text-xs text-emerald-500 mt-1">
                      Włączone od: {new Date(autoAssignEnabledAt).toLocaleDateString('pl-PL', { 
                        day: '2-digit', 
                        month: '2-digit', 
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </p>
                  )}
                </div>
                <Switch 
                  checked={autoAssignAccountant}
                  onCheckedChange={handleToggleAutoAssign}
                />
              </div>
              
              {/* Show only when auto-assign is enabled */}
              {autoAssignAccountant && (
                <>
                  {/* Warning if enabled but no default accountant */}
                  {!defaultAccountantId && (
                    <div className="p-3 bg-amber-900/20 border border-amber-800/30 rounded-lg">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                        <p className="text-sm text-amber-500">
                          Automatyczne przypisywanie jest włączone, ale nie wybrano domyślnej księgowej.
                        </p>
                      </div>
                    </div>
                  )}
                  
                  {/* Default accountant select */}
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-white">Domyślna księgowa</label>
                    <Select 
                      value={defaultAccountantId} 
                      onValueChange={handleChangeDefaultAccountant}
                      disabled={isSavingSettings}
                    >
                      <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                        <SelectValue placeholder="Wybierz domyślną księgową" />
                      </SelectTrigger>
                      <SelectContent className="bg-zinc-900 border-zinc-700">
                        <SelectItem value="__none__" className="text-zinc-400 hover:bg-zinc-800">
                          -- Brak domyślnej księgowej --
                        </SelectItem>
                        {accountants.map((accountant) => (
                          <SelectItem 
                            key={accountant.id} 
                            value={accountant.id}
                            className="text-white hover:bg-zinc-800"
                          >
                            {accountant.name} ({accountant.email})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-zinc-500">
                      Nowa domyślna księgowa będzie przypisywana tylko do nowych firm tworzonych od teraz.
                    </p>
                  </div>
                  
                  {/* Separator */}
                  <div className="border-t border-zinc-800 pt-4">
                    <p className="text-sm font-medium text-white mb-2">Akcje jednorazowe</p>
                    <p className="text-sm text-zinc-400 mb-4">
                      Przypisz domyślną księgową do istniejących firm, które obecnie nie mają żadnej księgowej.
                    </p>
                    <Button 
                      variant="outline" 
                      onClick={handleAssignToExistingCompanies}
                      disabled={!defaultAccountantId || isAssigningToExisting}
                      className="border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700"
                    >
                      {isAssigningToExisting ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <UserPlus className="h-4 w-4 mr-2" />
                      )}
                      Przypisz domyślną księgową do firm bez księgowej ({stats.companiesWithoutAccountant})
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
          
          {/* Other settings */}
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="text-white">Inne ustawienia</CardTitle>
              <CardDescription className="text-zinc-400">Dodatkowa konfiguracja systemu</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium text-white">Tryb demo</p>
                  <p className="text-sm text-zinc-400">Włącz dane demonstracyjne</p>
                </div>
                <Switch />
              </div>
              
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium text-white">Powiadomienia WhatsApp</p>
                  <p className="text-sm text-zinc-400">Włącz integrację z WhatsApp</p>
                </div>
                <Switch defaultChecked />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Referral Codes Tab */}
        <TabsContent value="referral-codes" className="space-y-4">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Key className="h-5 w-5" />
                Kody referencyjne księgowych
              </CardTitle>
              <CardDescription>
                Zarządzanie wszystkimi kodami referencyjnymi w systemie
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <p className="text-zinc-400">
                  Przejdź do panelu ustawień aby zarządzać kodami referencyjnymi:
                </p>
                <div className="flex gap-2">
                  <Button asChild variant="outline" className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white">
                    <Link href="/settings/accountant-referral-codes">
                      <Key className="h-4 w-4 mr-2" />
                      Zarządzaj kodami
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white">
                    <Link href="/my-link">
                      <FileText className="h-4 w-4 mr-2" />
                      Mój link referencyjny
                    </Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Notifications Routing Tab */}
        <TabsContent value="notifications" className="space-y-4">
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Bell className="h-5 w-5" />
                Routing i zarządzanie powiadomieniami
              </CardTitle>
              <CardDescription>
                Konfiguracja routingu powiadomień i logów systemu
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <p className="text-zinc-400">
                  System powiadomień inteligentnie routuje wiadomości dla odpowiednich osób i umożliwia forwarding.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Card className="bg-zinc-800 border-zinc-700">
                    <CardContent className="pt-6">
                      <div className="flex items-start gap-4">
                        <AlertCircle className="h-6 w-6 text-amber-500 flex-shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-medium text-white mb-1">Routing powiadomień</h4>
                          <p className="text-sm text-zinc-400">
                            Powiadomienia filtrują się na podstawie assigned_to i forwarded_to
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  <Card className="bg-zinc-800 border-zinc-700">
                    <CardContent className="pt-6">
                      <div className="flex items-start gap-4">
                        <Bell className="h-6 w-6 text-blue-500 flex-shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-medium text-white mb-1">Forwarding</h4>
                          <p className="text-sm text-zinc-400">
                            Możliwość przesyłania powiadomień do członków zespołu
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      
      {/* Assign Accountant Dialog */}
      <Dialog open={isAssignDialogOpen} onOpenChange={setIsAssignDialogOpen}>
        <DialogContent className="bg-zinc-900 border-zinc-700 text-white">
          <DialogHeader>
            <DialogTitle className="text-white">Przypisz księgową</DialogTitle>
            <DialogDescription className="text-zinc-400">
              Wybierz księgową dla firmy: {selectedCompany?.name}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <Select value={selectedAccountantId} onValueChange={setSelectedAccountantId}>
              <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                <SelectValue placeholder="Wybierz księgową" />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700">
                {availableAccountants.length === 0 ? (
                  <div className="p-2 text-zinc-400 text-sm">Wszystkie księgowe są już przypisane</div>
                ) : (
                  availableAccountants.map((accountant) => (
                    <SelectItem 
                      key={accountant.id} 
                      value={accountant.id}
                      className="text-white hover:bg-zinc-800"
                    >
                      {accountant.name} ({accountant.email})
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            
            {selectedCompany && selectedCompany.owners.length > 0 && (
              <p className="text-xs text-zinc-500">
                Właściciele firmy mogą być również przypisani jako księgowi.
              </p>
            )}
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAssignDialogOpen(false)} className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white">
              Anuluj
            </Button>
            <Button onClick={handleAssignAccountant} disabled={!selectedAccountantId || isSaving} className="bg-blue-600 hover:bg-blue-700 text-white">
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Przypisz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Manage Users Dialog */}
      <Dialog open={isManageDialogOpen} onOpenChange={handleCloseManageDialog}>
        <DialogContent className="max-w-3xl max-h-[90vh] bg-zinc-900 border-zinc-700 text-white">
          <DialogHeader>
            <DialogTitle className="text-white flex items-center gap-2">
              {manageSubView !== 'main' && (
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => {
                    setManageSubView('main')
                    setEditingUserRoles(null)
                    setSelectedRoles([])
                    setSearchUserQuery('')
                    setSearchUserResults([])
                  }}
                  className="text-zinc-400 hover:text-white p-1"
                >
                  <ChevronRight className="h-4 w-4 rotate-180" />
                </Button>
              )}
              {manageSubView === 'main' && 'Zarządzaj użytkownikami'}
              {manageSubView === 'add-accountant' && 'Dodaj księgową'}
              {manageSubView === 'add-owner' && 'Dodaj właściciela/admina'}
              {manageSubView === 'add-user' && 'Dodaj nowego użytkownika'}
              {manageSubView === 'edit-roles' && `Edytuj role: ${editingUserRoles?.userName}`}
              {manageSubView === 'search-user' && 'Wyszukaj użytkownika'}
            </DialogTitle>
            <DialogDescription className="text-zinc-400">
              Firma: {selectedCompany?.name}
            </DialogDescription>
          </DialogHeader>
          
          <ScrollArea className="max-h-[60vh] pr-4">
            {/* Main View */}
            {manageSubView === 'main' && (
              <div className="space-y-6">
                {/* Accountants Section */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-medium text-white flex items-center gap-2">
                      <Shield className="h-4 w-4 text-emerald-400" />
                      Księgowe ({selectedCompany?.accountants.length || 0})
                    </h4>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => setManageSubView('add-accountant')}
                      className="border-emerald-600 text-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-300"
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Dodaj księgową
                    </Button>
                  </div>
                  {selectedCompany?.accountants.length === 0 ? (
                    <p className="text-sm text-zinc-500 p-3 bg-zinc-800/50 rounded-lg border border-dashed border-zinc-700">
                      Brak przypisanych księgowych
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {selectedCompany?.accountants.map((acc) => {
                        const userAllRoles = selectedCompany.users
                          .filter(u => u.user_id === acc.id)
                          .map(u => u.role)
                        
                        return (
                          <div key={acc.id} className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                            <div className="flex-1">
                              <p className="font-medium text-white">{acc.name}</p>
                              <p className="text-sm text-zinc-400">{acc.email}</p>
                              {userAllRoles.length > 1 && (
                                <div className="flex gap-1 mt-1">
                                  {userAllRoles.map(role => (
                                    <Badge key={role} variant="outline" className="text-xs border-zinc-600 text-zinc-400">
                                      {COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role}
                                    </Badge>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <Button 
                                variant="ghost" 
                                size="sm"
                                onClick={() => openEditRoles(acc.id, acc.name)}
                                className="text-zinc-400 hover:text-white hover:bg-zinc-700"
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button 
                                variant="ghost" 
                                size="sm"
                                onClick={() => handleRemoveAccountant(acc.id)}
                                disabled={isSaving}
                                className="text-red-400 hover:text-red-300 hover:bg-red-500/20"
                              >
                                <UserMinus className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
                
                <Separator className="bg-zinc-700" />
                
                {/* Owners & Admins Section */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-medium text-white flex items-center gap-2">
                      <Users className="h-4 w-4 text-amber-400" />
                      Właściciele i admini ({selectedCompany?.owners.length || 0})
                    </h4>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => setManageSubView('add-owner')}
                      className="border-amber-600 text-amber-400 hover:bg-amber-500/20 hover:text-amber-300"
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Dodaj właściciela/admina
                    </Button>
                  </div>
                  {selectedCompany?.owners.length === 0 ? (
                    <p className="text-sm text-zinc-500 p-3 bg-zinc-800/50 rounded-lg border border-dashed border-zinc-700">
                      Brak właścicieli lub adminów
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {/* Group by user to show all roles */}
                      {(() => {
                        const ownerUsers = new Map<string, { name: string; email: string; roles: string[] }>()
                        selectedCompany?.users
                          .filter(u => u.role === 'company_owner' || u.role === 'company_admin')
                          .forEach(u => {
                            const existing = ownerUsers.get(u.user_id)
                            if (existing) {
                              existing.roles.push(u.role)
                            } else {
                              ownerUsers.set(u.user_id, { name: u.user_name, email: u.user_email, roles: [u.role] })
                            }
                          })
                        
                        return Array.from(ownerUsers.entries()).map(([userId, user]) => (
                          <div key={userId} className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                            <div className="flex-1">
                              <p className="font-medium text-white">{user.name}</p>
                              <p className="text-sm text-zinc-400">{user.email}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="flex gap-1">
                                {user.roles.includes('company_owner') && (
                                  <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30">Właściciel</Badge>
                                )}
                                {user.roles.includes('company_admin') && (
                                  <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30">Admin</Badge>
                                )}
                              </div>
                              <Button 
                                variant="ghost" 
                                size="sm"
                                onClick={() => openEditRoles(userId, user.name)}
                                className="text-zinc-400 hover:text-white hover:bg-zinc-700"
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        ))
                      })()}
                    </div>
                  )}
                </div>
                
                <Separator className="bg-zinc-700" />
                
                {/* Other Users Section */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-medium text-white flex items-center gap-2">
                      <UserPlus className="h-4 w-4 text-zinc-400" />
                      Pozostali użytkownicy
                    </h4>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => setManageSubView('search-user')}
                      className="border-zinc-600 text-zinc-300 hover:bg-zinc-700 hover:text-white"
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Dodaj użytkownika
                    </Button>
                  </div>
                  {(() => {
                    const otherUsers = new Map<string, { name: string; email: string; roles: string[] }>()
                    selectedCompany?.users
                      .filter(u => u.role !== 'accountant' && u.role !== 'company_owner' && u.role !== 'company_admin')
                      .forEach(u => {
                        const existing = otherUsers.get(u.user_id)
                        if (existing) {
                          existing.roles.push(u.role)
                        } else {
                          otherUsers.set(u.user_id, { name: u.user_name, email: u.user_email, roles: [u.role] })
                        }
                      })
                    
                    if (otherUsers.size === 0) {
                      return (
                        <p className="text-sm text-zinc-500 p-3 bg-zinc-800/50 rounded-lg border border-dashed border-zinc-700">
                          Brak innych użytkowników
                        </p>
                      )
                    }
                    
                    return (
                      <div className="space-y-2">
                        {Array.from(otherUsers.entries()).map(([userId, user]) => (
                          <div key={userId} className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                            <div className="flex-1">
                              <p className="font-medium text-white">{user.name}</p>
                              <p className="text-sm text-zinc-400">{user.email}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className="flex gap-1 flex-wrap">
                                {user.roles.map(role => (
                                  <Badge key={role} variant="outline" className="text-xs border-zinc-600 text-zinc-300">
                                    {COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role}
                                  </Badge>
                                ))}
                              </div>
                              <Button 
                                variant="ghost" 
                                size="sm"
                                onClick={() => openEditRoles(userId, user.name)}
                                className="text-zinc-400 hover:text-white hover:bg-zinc-700"
                              >
                                <Edit className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  })()}
                </div>
                
                <Separator className="bg-zinc-700" />
                
                {/* Add New User Section */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="font-medium text-white flex items-center gap-2">
                      <UserPlus className="h-4 w-4 text-blue-400" />
                      Dodaj nowego użytkownika do firmy
                    </h4>
                  </div>
                  <Button 
                    variant="outline" 
                    onClick={() => setManageSubView('add-user')}
                    className="w-full border-blue-600 text-blue-400 hover:bg-blue-500/20 hover:text-blue-300"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Utwórz i dodaj nowego użytkownika
                  </Button>
                </div>
              </div>
            )}
            
            {/* Add Accountant View */}
            {manageSubView === 'add-accountant' && (
              <div className="space-y-4">
                <p className="text-sm text-zinc-400">
                  Wybierz księgową do przypisania. Pokazani są użytkownicy z rolą globalną: Księgowa, Administrator biura lub Super Admin.
                </p>
                <div className="space-y-2">
                  {accountants
                    .filter(acc => {
                      // Filter out those already assigned as accountant to this company
                      const alreadyAccountant = selectedCompany?.users.some(
                        u => u.user_id === acc.id && u.role === 'accountant'
                      )
                      return !alreadyAccountant
                    })
                    .map((acc) => (
                      <div 
                        key={acc.id} 
                        className="flex items-center justify-between p-3 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                        onClick={() => handleAddRoleToUser(acc.id, 'accountant')}
                      >
                        <div>
                          <p className="font-medium text-white">{acc.name}</p>
                          <p className="text-sm text-zinc-400">{acc.email}</p>
                        </div>
                        <Badge variant="outline" className="border-zinc-600 text-zinc-400">
                          {USER_ROLE_LABELS[acc.role as keyof typeof USER_ROLE_LABELS] || acc.role}
                        </Badge>
                      </div>
                    ))}
                  {accountants.filter(acc => !selectedCompany?.users.some(u => u.user_id === acc.id && u.role === 'accountant')).length === 0 && (
                    <p className="text-sm text-zinc-500 p-4 text-center">Wszystkie księgowe są już przypisane do tej firmy</p>
                  )}
                </div>
              </div>
            )}
            
            {/* Add Owner/Admin View */}
            {manageSubView === 'add-owner' && (
              <div className="space-y-4">
                <p className="text-sm text-zinc-400">
                  Wyszukaj użytkownika i dodaj go jako właściciela lub admina.
                </p>
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                    <Input
                      placeholder="Szukaj po imieniu lub emailu..."
                      value={searchUserQuery}
                      onChange={(e) => {
                        setSearchUserQuery(e.target.value)
                        handleSearchUsers(e.target.value)
                      }}
                      className="pl-10 bg-zinc-800 border-zinc-700 text-white"
                    />
                  </div>
                  
                  {isSearching && (
                    <div className="flex items-center justify-center p-4">
                      <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
                    </div>
                  )}
                  
                  {!isSearching && searchUserResults.length > 0 && (
                    <div className="space-y-2">
                      {searchUserResults.map((user) => {
                        const existingRoles = selectedCompany?.users
                          .filter(u => u.user_id === user.id)
                          .map(u => u.role) || []
                        
                        return (
                          <div key={user.id} className="p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                            <div className="flex items-center justify-between mb-2">
                              <div>
                                <p className="font-medium text-white">{user.name}</p>
                                <p className="text-sm text-zinc-400">{user.email}</p>
                              </div>
                            </div>
                            <div className="flex gap-2">
                              {!existingRoles.includes('company_owner') && (
                                <Button
                                  size="sm"
                                  onClick={() => handleAddRoleToUser(user.id, 'company_owner')}
                                  disabled={isSaving}
                                  className="bg-amber-600 hover:bg-amber-700 text-white"
                                >
                                  + Właściciel
                                </Button>
                              )}
                              {!existingRoles.includes('company_admin') && (
                                <Button
                                  size="sm"
                                  onClick={() => handleAddRoleToUser(user.id, 'company_admin')}
                                  disabled={isSaving}
                                  className="bg-blue-600 hover:bg-blue-700 text-white"
                                >
                                  + Admin
                                </Button>
                              )}
                              {existingRoles.includes('company_owner') && existingRoles.includes('company_admin') && (
                                <p className="text-sm text-zinc-500">Użytkownik ma już obie role</p>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                  
                  {!isSearching && searchUserQuery.length >= 2 && searchUserResults.length === 0 && (
                    <p className="text-sm text-zinc-500 p-4 text-center">Nie znaleziono użytkowników</p>
                  )}
                </div>
              </div>
            )}
            
            {/* Search & Add User View */}
            {manageSubView === 'search-user' && (
              <div className="space-y-4">
                <p className="text-sm text-zinc-400">
                  Wyszukaj istniejącego użytkownika i przypisz mu role w tej firmie.
                </p>
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                    <Input
                      placeholder="Szukaj po imieniu lub emailu..."
                      value={searchUserQuery}
                      onChange={(e) => {
                        setSearchUserQuery(e.target.value)
                        handleSearchUsers(e.target.value)
                      }}
                      className="pl-10 bg-zinc-800 border-zinc-700 text-white"
                    />
                  </div>
                  
                  {isSearching && (
                    <div className="flex items-center justify-center p-4">
                      <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
                    </div>
                  )}
                  
                  {!isSearching && searchUserResults.length > 0 && (
                    <div className="space-y-2">
                      {searchUserResults.map((user) => {
                        const existingRoles = selectedCompany?.users
                          .filter(u => u.user_id === user.id)
                          .map(u => u.role) || []
                        
                        return (
                          <div key={user.id} className="p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                            <div className="flex items-center justify-between mb-3">
                              <div>
                                <p className="font-medium text-white">{user.name}</p>
                                <p className="text-sm text-zinc-400">{user.email}</p>
                                {existingRoles.length > 0 && (
                                  <div className="flex gap-1 mt-1">
                                    <span className="text-xs text-zinc-500">Aktualne role:</span>
                                    {existingRoles.map(r => (
                                      <Badge key={r} variant="outline" className="text-xs border-zinc-600 text-zinc-400">
                                        {COMPANY_USER_ROLE_LABELS[r as keyof typeof COMPANY_USER_ROLE_LABELS] || r}
                                      </Badge>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="space-y-2">
                              <p className="text-xs text-zinc-500">Dodaj role:</p>
                              <div className="flex flex-wrap gap-2">
                                {ASSIGNABLE_ROLES.map(role => (
                                  !existingRoles.includes(role) && (
                                    <Button
                                      key={role}
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleAddRoleToUser(user.id, role)}
                                      disabled={isSaving}
                                      className="border-zinc-600 text-zinc-300 hover:bg-zinc-700"
                                    >
                                      + {COMPANY_USER_ROLE_LABELS[role]}
                                    </Button>
                                  )
                                ))}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
            
            {/* Add New User View */}
            {manageSubView === 'add-user' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-zinc-300">Imię i nazwisko *</Label>
                  <Input
                    value={newCompanyUser.name}
                    onChange={(e) => setNewCompanyUser({ ...newCompanyUser, name: e.target.value })}
                    placeholder="Jan Kowalski"
                    className="bg-zinc-800 border-zinc-700 text-white"
                  />
                </div>
                
                <div className="space-y-2">
                  <Label className="text-zinc-300">Email *</Label>
                  <Input
                    type="email"
                    value={newCompanyUser.email}
                    onChange={(e) => setNewCompanyUser({ ...newCompanyUser, email: e.target.value })}
                    placeholder="jan@example.com"
                    className="bg-zinc-800 border-zinc-700 text-white"
                  />
                  <p className="text-xs text-zinc-500">
                    Jeśli użytkownik z tym emailem już istnieje, zostanie przypisany do firmy bez tworzenia duplikatu.
                  </p>
                </div>
                
                <div className="space-y-2">
                  <Label className="text-zinc-300">Role w tej firmie *</Label>
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-lg border border-zinc-700 bg-zinc-800">
                    {TEAM_ROLES.map(role => (
                      <div key={role} className="flex items-center space-x-2">
                        <Checkbox
                          id={`new-user-role-${role}`}
                          checked={newCompanyUser.companyRoles.includes(role)}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setNewCompanyUser({ 
                                ...newCompanyUser, 
                                companyRoles: [...newCompanyUser.companyRoles, role] 
                              })
                            } else {
                              setNewCompanyUser({ 
                                ...newCompanyUser, 
                                companyRoles: newCompanyUser.companyRoles.filter(r => r !== role) 
                              })
                            }
                          }}
                          className="border-zinc-600 data-[state=checked]:bg-blue-600"
                        />
                        <label 
                          htmlFor={`new-user-role-${role}`}
                          title={TEAM_ROLE_HINTS[role]}
                          className="text-sm text-zinc-300 cursor-pointer"
                        >
                          {COMPANY_USER_ROLE_LABELS[role]}
                        </label>
                      </div>
                    ))}
                  </div>
                </div>
                
                <Button 
                  onClick={handleCreateAndAddUserToCompany}
                  disabled={isSaving || !newCompanyUser.name || !newCompanyUser.email || newCompanyUser.companyRoles.length === 0}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Utwórz i dodaj do firmy
                </Button>
              </div>
            )}
            
            {/* Edit Roles View */}
            {manageSubView === 'edit-roles' && editingUserRoles && (
              <div className="space-y-4">
                <p className="text-sm text-zinc-400">
                  Wybierz role dla użytkownika <span className="text-white font-medium">{editingUserRoles.userName}</span> w tej firmie.
                  Użytkownik może mieć wiele ról jednocześnie.
                </p>
                
                <div className="grid grid-cols-2 gap-3 p-4 rounded-lg border border-zinc-700 bg-zinc-800">
                  {TEAM_ROLES.map(role => (
                    <div key={role} className="flex items-center space-x-3">
                      <Checkbox
                        id={`edit-role-${role}`}
                        checked={selectedRoles.includes(role)}
                        onCheckedChange={(checked) => {
                          if (checked) {
                            setSelectedRoles([...selectedRoles, role])
                          } else {
                            setSelectedRoles(selectedRoles.filter(r => r !== role))
                          }
                        }}
                        className="border-zinc-600 data-[state=checked]:bg-blue-600"
                      />
                      <label 
                        htmlFor={`edit-role-${role}`}
                        title={TEAM_ROLE_HINTS[role]}
                        className="text-sm text-zinc-300 cursor-pointer"
                      >
                        {COMPANY_USER_ROLE_LABELS[role]}
                      </label>
                    </div>
                  ))}
                </div>
                
                {selectedRoles.length === 0 && (
                  <p className="text-sm text-amber-400">
                    Uwaga: Usunięcie wszystkich ról spowoduje odłączenie użytkownika od tej firmy.
                  </p>
                )}
                
                <div className="flex gap-2">
                  <Button 
                    variant="outline"
                    onClick={() => {
                      setManageSubView('main')
                      setEditingUserRoles(null)
                      setSelectedRoles([])
                    }}
                    className="flex-1 border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                  >
                    Anuluj
                  </Button>
                  <Button 
                    onClick={handleSaveUserRoles}
                    disabled={isSaving}
                    className="flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Zapisz zmiany
                  </Button>
                </div>
              </div>
            )}
          </ScrollArea>
          
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={handleCloseManageDialog} 
              className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"
            >
              Zamknij
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add User Dialog */}
      <Dialog open={isAddUserDialogOpen} onOpenChange={setIsAddUserDialogOpen}>
        <DialogContent className="bg-zinc-900 border-zinc-700 text-white">
          <DialogHeader>
            <DialogTitle className="text-white">Dodaj użytkownika</DialogTitle>
            <DialogDescription className="text-zinc-400">
              Utwórz nowego użytkownika w systemie
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="user-name" className="text-zinc-300">Imię i nazwisko *</Label>
              <Input 
                id="user-name"
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                placeholder="Jan Kowalski"
                className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="user-email" className="text-zinc-300">Email *</Label>
              <Input 
                id="user-email"
                type="email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                placeholder="jan@example.com"
                className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="user-role" className="text-zinc-300">Rola</Label>
              <Select value={newUser.role} onValueChange={(v) => setNewUser({ ...newUser, role: v })}>
                <SelectTrigger className="bg-zinc-800 border-zinc-700 text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-zinc-900 border-zinc-700">
                  <SelectItem value="client" className="text-white hover:bg-zinc-800">Klient</SelectItem>
                  <SelectItem value="accountant" className="text-white hover:bg-zinc-800">Księgowa</SelectItem>
                  <SelectItem value="accountant_admin" className="text-white hover:bg-zinc-800">Administrator biura</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="user-phone" className="text-zinc-300">Telefon</Label>
              <Input 
                id="user-phone"
                value={newUser.phone}
                onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                placeholder="+48 600 100 200"
                className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
              />
            </div>
            
            <div className="space-y-2">
                <Label htmlFor="user-password" className="text-zinc-300">Hasło (domyślne testowe: 12345678)</Label>
              <Input 
                id="user-password"
                type="password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                placeholder="Zostaw puste dla domyślnego"
                className="bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500"
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsAddUserDialogOpen(false)} className="border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white">
              Anuluj
            </Button>
            <Button onClick={handleAddUser} disabled={isSaving} className="bg-blue-600 hover:bg-blue-700 text-white">
              {isSaving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Dodaj
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      {/* Add Company Dialog - Full version with NIP lookup, owner, accountants */}
      <AddCompanyDialog
        open={isAddCompanyDialogOpen}
        onOpenChange={setIsAddCompanyDialogOpen}
        accountants={accountants}
        onSuccess={fetchData}
      />
      
      {/* Confirmation Dialog for dangerous actions */}
      <ConfirmationDialog
        open={confirmation.open}
        onOpenChange={(open) => !confirmation.loading && setConfirmation(prev => ({ ...prev, open }))}
        title={confirmation.title}
        description={confirmation.description}
        helperText={confirmation.helperText}
        confirmLabel={confirmation.confirmLabel}
        cancelLabel={confirmation.cancelLabel}
        variant={confirmation.variant}
        loading={confirmation.loading}
        onConfirm={confirmation.onConfirm}
        onCancel={() => setConfirmation(initialConfirmationState)}
      />
    </div>
  )
}
