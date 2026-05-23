'use client'

import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react'
import { mockCompanies, mockUsers, mockCompanyUsers, getUserCompanies, getUserRoleInCompany } from './mock-data'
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
  
  const userCompanies = getUserCompanies(currentUser.id)
  
  const activeRole = activeCompany 
    ? (getUserRoleInCompany(currentUser.id, activeCompany.id) as UserRole | undefined) ?? null
    : null
  
  // Initialize on user change
  useEffect(() => {
    const companies = getUserCompanies(currentUser.id)
    if (companies.length > 0) {
      setActiveCompanyState(companies[0])
    } else {
      setActiveCompanyState(null)
    }
    
    // Auto-switch view mode based on role
    const firstRole = companies.length > 0 
      ? getUserRoleInCompany(currentUser.id, companies[0].id)
      : null
    
    if (firstRole === 'accountant' || firstRole === 'accountant_admin' || firstRole === 'super_admin') {
      setViewMode('accountant')
    } else {
      setViewMode('client')
    }
  }, [currentUser])
  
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
