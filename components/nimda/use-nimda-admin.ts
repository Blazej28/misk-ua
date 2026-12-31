'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import { COMPANY_USER_ROLE_LABELS } from '@/lib/types'
import { toast } from 'sonner'
import type { Company, User, CompanyUserRole } from '@/lib/types'
import { type ConfirmationState, initialConfirmationState } from '@/components/nimda/confirmation-dialog'

export interface CompanyProblem {
  type: 'no_accountant' | 'no_owner' | 'overdue_taxes' | 'docs_no_company'
  label: string
  severity: 'critical' | 'warning'
}

export interface CompanyWithUsers extends Company {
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

export interface CompanyWithProblems extends CompanyWithUsers {
  problems: CompanyProblem[]
  problemCount: number
}

/** Dla kont klientów pokazujemy role w firmach (np. „Kadry”), a nie rolę konta. */
export function companyRolesLabel(user: { role: string; company_users?: { role: string }[] | null }): string | null {
  if (['super_admin', 'accountant', 'accountant_admin'].includes(user.role)) return null
  const roles = [...new Set((user.company_users ?? []).map(r => r.role))]
  if (roles.length === 0) return null
  return roles.map(r => COMPANY_USER_ROLE_LABELS[r as keyof typeof COMPANY_USER_ROLE_LABELS] || r).join(', ')
}

/** Stan i akcje panelu /nimda (dane, filtry, okna, zapisy) – wspólne dla zakładek i okien panelu. */
export function useNimdaAdmin() {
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
  const [manageSubView, setManageSubView] = useState<
    'main' | 'add-accountant' | 'add-owner' | 'add-user' | 'edit-roles' | 'search-user'
  >('main')
  const [editingUserRoles, setEditingUserRoles] = useState<{
    userId: string
    userName: string
    currentRoles: string[]
  } | null>(null)
  const [selectedRoles, setSelectedRoles] = useState<string[]>([])
  const [searchUserQuery, setSearchUserQuery] = useState('')
  const [searchUserResults, setSearchUserResults] = useState<
    Array<{ id: string; name: string; email: string; role: string }>
  >([])
  const [isSearching, setIsSearching] = useState(false)
  const [newCompanyUser, setNewCompanyUser] = useState({
    name: '',
    email: '',
    globalRole: 'client',
    companyRoles: [] as string[],
  })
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

  // Data fetching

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
      console.error('Error refreshing companies:', error)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Computed data

  // Add problems to companies
  const companiesWithProblems: CompanyWithProblems[] = useMemo(() => {
    return companies.map(company => {
      const problems: CompanyProblem[] = []

      if (company.accountants.length === 0) {
        problems.push({
          type: 'no_accountant',
          label: 'Brak księgowej',
          severity: 'critical',
        })
      }

      if (company.owners.length === 0) {
        problems.push({
          type: 'no_owner',
          label: 'Brak właściciela',
          severity: 'critical',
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
      result = result.filter(c => c.name.toLowerCase().includes(query) || c.nip?.toLowerCase().includes(query))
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
  const companyStats = useMemo(
    () => ({
      total: companiesWithProblems.length,
      withProblems: companiesWithProblems.filter(c => c.problemCount > 0).length,
      withoutAccountant: companiesWithProblems.filter(c => c.accountants.length === 0).length,
      ok: companiesWithProblems.filter(c => c.problemCount === 0 && c.status !== 'suspended').length,
      suspended: companiesWithProblems.filter(c => c.status === 'suspended').length,
    }),
    [companiesWithProblems],
  )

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
    requestAnimationFrame(() =>
      document.getElementById('nimda-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    )
  }

  // Actions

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
      const ownersAndAdmins = selectedCompany.users.filter(
        u => u.role === 'company_owner' || u.role === 'company_admin',
      )
      if (ownersAndAdmins.length <= 1) {
        // Show warning modal for last owner/admin
        setConfirmation({
          open: true,
          title: 'Firma zostanie bez właściciela lub administratora',
          description: `To ostatni właściciel lub administrator przypisany do firmy "${selectedCompany.name}".`,
          helperText:
            'Po tej operacji firma nie będzie miała osoby odpowiedzialnej po stronie klienta. Możesz to zrobić jako Super Admin, ale wymaga to świadomego potwierdzenia.',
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
        toast.success(
          `Rola "${COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role}" została usunięta`,
        )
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

      if (data.success) {
        toast.success(
          `Rola "${COMPANY_USER_ROLE_LABELS[role as keyof typeof COMPANY_USER_ROLE_LABELS] || role}" została dodana`,
        )
        await refreshCompaniesAndSelectedCompany(selectedCompany.id)
        setManageSubView('main')
      } else {
        toast.error(data.error || 'Błąd dodawania roli')
      }
    } catch (error) {
      console.error('handleAddRoleToUser error', error)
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
      console.error('handleAddExistingUserToCompany error', error)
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

      if (data2.success || data2.added?.length > 0) {
        toast.success(
          data.created ? 'Użytkownik został utworzony i dodany do firmy' : 'Użytkownik został dodany do firmy',
        )
        await refreshCompaniesAndSelectedCompany(selectedCompany.id)
        setManageSubView('main')
        setNewCompanyUser({ name: '', email: '', globalRole: 'client', companyRoles: [] })
      } else {
        toast.error(data2.errors?.join(', ') || data2.error || 'Błąd dodawania użytkownika do firmy')
      }
    } catch (error) {
      console.error('handleCreateAndAddUserToCompany error', error)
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
      const remainingOwnersAdmins = selectedCompany.users.filter(
        u => (u.role === 'company_owner' || u.role === 'company_admin') && u.user_id !== editingUserRoles.userId,
      )
      const userKeepsOwnerAdmin = newRoles.includes('company_owner') || newRoles.includes('company_admin')

      if (remainingOwnersAdmins.length === 0 && !userKeepsOwnerAdmin) {
        setConfirmation({
          open: true,
          title: 'Firma zostanie bez właściciela lub administratora',
          description: `To ostatni właściciel lub administrator przypisany do firmy "${selectedCompany.name}".`,
          helperText:
            'Po tej operacji firma nie będzie miała osoby odpowiedzialnej po stronie klienta. Możesz to zrobić jako Super Admin, ale wymaga to świadomego potwierdzenia.',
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
      const remainingAccountants = selectedCompany.users.filter(
        u => u.role === 'accountant' && u.user_id !== editingUserRoles.userId,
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

    setConfirmation(prev => (prev.open ? { ...prev, loading: true } : prev))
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
        setConfirmation(prev => (prev.open ? { ...prev, loading: false } : prev))
      }
    } catch (error) {
      toast.error('Błąd aktualizacji ról')
      setConfirmation(prev => (prev.open ? { ...prev, loading: false } : prev))
    } finally {
      setIsSaving(false)
    }
  }

  // Open edit roles dialog for user
  const openEditRoles = async (userId: string, userName: string) => {
    if (!selectedCompany) return

    // Get current roles for this user in this company
    const userRoles = selectedCompany.users.filter(u => u.user_id === userId).map(u => u.role)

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
        // Bez podanego hasła serwer nadaje losowe hasło tymczasowe – pokazujemy je raz, do przekazania osobie
        if (data.temporaryPassword) {
          toast.success(
            `Użytkownik dodany. Hasło tymczasowe: ${data.temporaryPassword} (przekaż osobie; może je zmienić albo użyć „Nie pamiętasz hasła?”)`,
            { duration: 60000 },
          )
        } else {
          toast.success('Użytkownik został dodany')
        }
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
      helperText:
        'Ta operacja jest nieodwracalna. Użytkownik zostanie trwale usunięty z systemu wraz ze wszystkimi swoimi rolami we wszystkich firmach.',
      confirmLabel: 'Usuń użytkownika',
      cancelLabel: 'Anuluj',
      variant: 'danger',
      loading: false,
      onConfirm: () => executeDeleteUser(userId),
    })
  }

  const handleDisable2fa = (userId: string, userName?: string) => {
    setConfirmation({
      open: true,
      title: 'Wyłącz weryfikację dwuetapową',
      description: `Wyłączyć 2FA dla ${userName || 'tej osoby'}?`,
      helperText:
        'Tylko gdy osoba zgubiła telefon i kody zapasowe (albo urządzenie z kluczem dostępu), a jej tożsamość jest potwierdzona. Usuwa też jej klucze dostępu (odcisk palca). Wszystkie jej sesje zostaną zakończone; 2FA i klucze doda ponownie w Ustawienia → Zmiana hasła.',
      confirmLabel: 'Wyłącz 2FA',
      cancelLabel: 'Anuluj',
      variant: 'danger',
      loading: false,
      onConfirm: async () => {
        setConfirmation(prev => ({ ...prev, loading: true }))
        try {
          const res = await fetch('/api/nimda', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'disable-2fa', userId }),
          })
          const data = await res.json()
          if (data.success) {
            toast.success('Weryfikacja dwuetapowa wyłączona')
            setConfirmation(initialConfirmationState)
          } else {
            toast.error(data.error || 'Nie udało się wyłączyć 2FA')
            setConfirmation(prev => ({ ...prev, loading: false }))
          }
        } catch {
          toast.error('Nie udało się wyłączyć 2FA')
          setConfirmation(prev => ({ ...prev, loading: false }))
        }
      },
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
      helperText:
        'Ta operacja jest nieodwracalna. Firma zostanie trwale usunięta z systemu wraz ze wszystkimi dokumentami i powiązaniami z użytkownikami.',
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

  // Settings handlers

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

  return {
    users,
    setUsers,
    companies,
    setCompanies,
    accountants,
    setAccountants,
    stats,
    setStats,
    isLoading,
    setIsLoading,
    activeTab,
    setActiveTab,
    deletedCount,
    setDeletedCount,
    nipAttempts24h,
    setNipAttempts24h,
    teamCompany,
    setTeamCompany,
    searchQuery,
    setSearchQuery,
    sortBy,
    setSortBy,
    filterStatus,
    setFilterStatus,
    isAssignDialogOpen,
    setIsAssignDialogOpen,
    isManageDialogOpen,
    setIsManageDialogOpen,
    manageSubView,
    setManageSubView,
    editingUserRoles,
    setEditingUserRoles,
    selectedRoles,
    setSelectedRoles,
    searchUserQuery,
    setSearchUserQuery,
    searchUserResults,
    setSearchUserResults,
    isSearching,
    setIsSearching,
    newCompanyUser,
    setNewCompanyUser,
    isAddUserDialogOpen,
    setIsAddUserDialogOpen,
    isAddCompanyDialogOpen,
    setIsAddCompanyDialogOpen,
    selectedCompany,
    setSelectedCompany,
    selectedAccountantId,
    setSelectedAccountantId,
    isSaving,
    setIsSaving,
    confirmation,
    setConfirmation,
    newUser,
    setNewUser,
    autoAssignAccountant,
    setAutoAssignAccountant,
    autoAssignEnabledAt,
    setAutoAssignEnabledAt,
    defaultAccountantId,
    setDefaultAccountantId,
    isSavingSettings,
    setIsSavingSettings,
    isAssigningToExisting,
    setIsAssigningToExisting,
    fetchData,
    refreshCompaniesAndSelectedCompany,
    companiesWithProblems,
    filteredCompanies,
    companyStats,
    availableAccountants,
    goToSection,
    handleAssignAccountant,
    handleRemoveAccountant,
    handleRemoveUserRole,
    executeRemoveUserRole,
    handleAddRoleToUser,
    handleSearchUsers,
    handleAddExistingUserToCompany,
    handleCreateAndAddUserToCompany,
    handleSaveUserRoles,
    executeSaveUserRoles,
    openEditRoles,
    handleCloseManageDialog,
    handleAddUser,
    handleDeleteUser,
    handleDisable2fa,
    executeDeleteUser,
    handleDeleteCompany,
    executeDeleteCompany,
    handleToggleSuspend,
    executeToggleSuspend,
    handleToggleAutoAssign,
    executeToggleAutoAssign,
    handleChangeDefaultAccountant,
    handleAssignToExistingCompanies,
    executeAssignToExistingCompanies,
  }
}

export type NimdaAdmin = ReturnType<typeof useNimdaAdmin>
