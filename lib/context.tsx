'use client'

import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react'
import { mockUsers } from './mock-data'
import { useDataStore } from './store'
import { useAuth } from './auth'
import type { Company, User, UserRole } from './types'

interface AppContextType {
  // Current user
  currentUser: User
  
  // Company management
  activeCompany: Company | null
  setActiveCompany: (company: Company) => void
  userCompanies: Company[]
  
  // Role in active company
  activeRole: UserRole | null
  
  // View mode (for demo switching between accountant and client view)
  viewMode: 'accountant' | 'client'
  setViewMode: (mode: 'accountant' | 'client') => void
  
  // User switching (for demo purposes)
  switchUser: (userId: string) => void
  
  // Refresh companies from database
  refreshCompanies: () => Promise<void>
}

const AppContext = createContext<AppContextType | null>(null)

interface AppProviderProps {
  children: ReactNode
  initialUserId?: string
}

export function AppProvider({ children, initialUserId }: AppProviderProps) {
  // Get authenticated user from AuthProvider
  const { user: authUser, userType, isLoading: authLoading } = useAuth()
  
  // Use store's functions which include DB data - MUST be before any conditional returns
  const { getUserCompanies, loadUserCompaniesFromDb, getUserRoleInCompany } = useDataStore()
  
  // For database users, ALWAYS use authUser. Only fall back to mock for demo users.
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [activeCompany, setActiveCompanyState] = useState<Company | null>(null)
  const [viewMode, setViewMode] = useState<'accountant' | 'client'>('client')
  
  // Initialize user from auth when available
  useEffect(() => {
    console.log('[v0] AppProvider useEffect - authLoading:', authLoading, 'authUser:', authUser?.email, 'userType:', userType)
    if (authLoading) return // Wait for auth to load
    
    if (authUser) {
      // Real user from database
      console.log('[v0] Setting currentUser from authUser:', authUser.email, 'viewMode:', userType)
      setCurrentUser(authUser)
      setViewMode(userType === 'accountant' ? 'accountant' : 'client')
    } else if (initialUserId) {
      // Mock user for demo
      const mockUser = mockUsers.find(u => u.id === initialUserId) || mockUsers[0]
      setCurrentUser(mockUser)
    } else {
      // Fallback to first mock user
      setCurrentUser(mockUsers[0])
    }
  }, [authUser, authLoading, userType, initialUserId])
  
  // Get companies for current user (or empty array if no user yet)
  const userCompanies = currentUser ? getUserCompanies(currentUser.id) : []
  
  // Get role from store (which includes DB company_users)
  const activeRole = activeCompany && currentUser
    ? getUserRoleInCompany(currentUser.id, activeCompany.id)
    : null
  
  // Load companies from database on mount and user change
  useEffect(() => {
    if (currentUser) {
      loadUserCompaniesFromDb(currentUser.id)
    }
  }, [currentUser, loadUserCompaniesFromDb])
  
  // Initialize active company when userCompanies changes
  useEffect(() => {
    if (userCompanies.length > 0 && !activeCompany) {
      setActiveCompanyState(userCompanies[0])
    } else if (userCompanies.length > 0 && activeCompany) {
      // Check if active company is still in the list
      const stillExists = userCompanies.find(c => c.id === activeCompany.id)
      if (!stillExists) {
        setActiveCompanyState(userCompanies[0])
      }
    } else if (userCompanies.length === 0) {
      setActiveCompanyState(null)
    }
  }, [userCompanies, activeCompany])
  
  // Auto-switch view mode for mock users only (auth users get viewMode from main useEffect)
  useEffect(() => {
    // Skip if we have an authenticated user - their viewMode comes from auth
    if (authUser || !currentUser) return
    
    if (userCompanies.length > 0) {
      // Check if user has accountant role in ANY company
      const hasAccountantRole = userCompanies.some(company => {
        const role = getUserRoleInCompany(currentUser.id, company.id)
        return role === 'accountant' || role === 'accountant_admin' || role === 'super_admin'
      })
      
      if (hasAccountantRole) {
        setViewMode('accountant')
      } else {
        setViewMode('client')
      }
    }
  }, [authUser, currentUser, userCompanies, getUserRoleInCompany])
  
  const setActiveCompany = useCallback((company: Company) => {
    setActiveCompanyState(company)
  }, [])
  
  const switchUser = useCallback((userId: string) => {
    const user = mockUsers.find(u => u.id === userId)
    if (user) {
      setCurrentUser(user)
    }
  }, [])
  
  const refreshCompanies = useCallback(async () => {
    if (currentUser) {
      await loadUserCompaniesFromDb(currentUser.id)
    }
  }, [currentUser, loadUserCompaniesFromDb])
  
  // Show loading while we don't have a user
  if (!currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-muted-foreground">Ladowanie danych uzytkownika...</p>
        </div>
      </div>
    )
  }
  
  return (
    <AppContext.Provider value={{
      currentUser,
      activeCompany,
      setActiveCompany,
      userCompanies,
      activeRole,
      viewMode,
      setViewMode,
      switchUser,
      refreshCompanies,
    }}>
      {children}
    </AppContext.Provider>
  )
}

export function useApp() {
  const context = useContext(AppContext)
  if (!context) {
    throw new Error('useApp must be used within AppProvider')
  }
  return context
}
