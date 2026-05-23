'use client'

import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react'
import { mockUsers } from './mock-data'
import { useDataStore } from './store'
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
  // Find initial user - either from initialUserId prop or default to first user
  const initialUser = initialUserId 
    ? mockUsers.find(u => u.id === initialUserId) || mockUsers[0]
    : mockUsers[0]
  
  const [currentUser, setCurrentUser] = useState<User>(initialUser)
  const [activeCompany, setActiveCompanyState] = useState<Company | null>(null)
  const [viewMode, setViewMode] = useState<'accountant' | 'client'>('accountant')
  
  // Use store's functions which include DB data
  const { getUserCompanies, loadUserCompaniesFromDb, getUserRoleInCompany } = useDataStore()
  const userCompanies = getUserCompanies(currentUser.id)
  
  // Get role from store (which includes DB company_users)
  const activeRole = activeCompany 
    ? getUserRoleInCompany(currentUser.id, activeCompany.id)
    : null
  
  // Load companies from database on mount and user change
  useEffect(() => {
    loadUserCompaniesFromDb(currentUser.id)
  }, [currentUser.id, loadUserCompaniesFromDb])
  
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
  
  // Auto-switch view mode based on ANY accountant role across all companies
  useEffect(() => {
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
  }, [currentUser.id, userCompanies, getUserRoleInCompany])
  
  // Also update when initialUserId changes
  useEffect(() => {
    if (initialUserId) {
      const user = mockUsers.find(u => u.id === initialUserId)
      if (user && user.id !== currentUser.id) {
        setCurrentUser(user)
      }
    }
  }, [initialUserId, currentUser.id])
  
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
    await loadUserCompaniesFromDb(currentUser.id)
  }, [currentUser.id, loadUserCompaniesFromDb])
  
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
