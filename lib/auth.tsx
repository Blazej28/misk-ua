'use client'

import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { mockUsers, mockCompanyUsers, getUserCompanies, getUserRoleInCompany } from './mock-data'
import type { User, UserRole } from './types'

// Default password for all users in demo mode
const DEFAULT_PASSWORD = '123'

interface AuthContextType {
  // Auth state
  isAuthenticated: boolean
  isLoading: boolean
  
  // Current user
  currentUser: User | null
  
  // User's role type (accountant or client)
  userType: 'accountant' | 'client' | null
  
  // Auth actions
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>
  logout: () => void
}

const AuthContext = createContext<AuthContextType | null>(null)

// Check if user is an accountant
function isAccountantUser(userId: string): boolean {
  const userRoles = mockCompanyUsers.filter(cu => cu.user_id === userId)
  return userRoles.some(cu => 
    cu.role === 'accountant' || 
    cu.role === 'accountant_admin' || 
    cu.role === 'super_admin'
  )
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const router = useRouter()
  
  // Check for existing session on mount
  useEffect(() => {
    const savedUserId = localStorage.getItem('auth_user_id')
    if (savedUserId) {
      const user = mockUsers.find(u => u.id === savedUserId)
      if (user) {
        setCurrentUser(user)
      }
    }
    setIsLoading(false)
  }, [])
  
  const userType = currentUser 
    ? (isAccountantUser(currentUser.id) ? 'accountant' : 'client')
    : null
  
  const login = useCallback(async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    // Find user by email
    const user = mockUsers.find(u => u.email.toLowerCase() === email.toLowerCase())
    
    if (!user) {
      return { success: false, error: 'Nie znaleziono użytkownika o podanym adresie e-mail' }
    }
    
    // Check password (all users have default password "123")
    if (password !== DEFAULT_PASSWORD) {
      return { success: false, error: 'Nieprawidłowe hasło' }
    }
    
    // Check if user has any company access
    const companies = getUserCompanies(user.id)
    if (companies.length === 0) {
      return { success: false, error: 'Użytkownik nie ma dostępu do żadnej firmy' }
    }
    
    // Login successful
    setCurrentUser(user)
    localStorage.setItem('auth_user_id', user.id)
    
    // Redirect based on user type
    const isAccountant = isAccountantUser(user.id)
    if (isAccountant) {
      router.push('/')
    } else {
      router.push('/client')
    }
    
    return { success: true }
  }, [router])
  
  const logout = useCallback(() => {
    setCurrentUser(null)
    localStorage.removeItem('auth_user_id')
    router.push('/login')
  }, [router])
  
  return (
    <AuthContext.Provider value={{
      isAuthenticated: !!currentUser,
      isLoading,
      currentUser,
      userType,
      login,
      logout,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}

// Hook to protect routes
export function useRequireAuth(redirectTo: string = '/login') {
  const { isAuthenticated, isLoading } = useAuth()
  const router = useRouter()
  
  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push(redirectTo)
    }
  }, [isAuthenticated, isLoading, router, redirectTo])
  
  return { isAuthenticated, isLoading }
}
