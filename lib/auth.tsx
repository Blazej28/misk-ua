'use client'

import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { mockUsers, mockCompanyUsers, getUserCompanies } from './mock-data'
import { createClient } from '@/lib/supabase/client'
import type { User } from './types'

// Default password for demo users only
const DEFAULT_PASSWORD = '12345678'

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
  clearSession: () => void // Clear session without redirect (for use after registration)
}

const AuthContext = createContext<AuthContextType | null>(null)

// Check if user is an accountant based on role
function isAccountantRole(role: string): boolean {
  return role === 'accountant' || role === 'accountant_admin' || role === 'super_admin'
}

// Get default dashboard path based on user's global role
function getDefaultDashboardForUser(user: User): string {
  const role = user.role
  console.log('[v0] getDefaultDashboardForUser:', user.name, 'role:', role)
  
  switch (role) {
    case 'super_admin':
      return '/nimda'
    case 'accountant_admin':
    case 'accountant':
      return '/' // Panel księgowej
    case 'company_owner':
    case 'company_admin':
    case 'company_employee':
    case 'client':
    default:
      return '/client' // Panel klienta
  }
}

// Check if mock user is an accountant (for backward compatibility)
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
    const loadUser = async () => {
      const savedUserId = localStorage.getItem('auth_user_id')
      const userSource = localStorage.getItem('auth_user_source')
      
      if (savedUserId) {
        if (userSource === 'database') {
          // Load from database
          const supabase = createClient()
          const { data: dbUser } = await supabase
            .from('users')
            .select('*')
            .eq('id', savedUserId)
            .single()
          
          if (dbUser) {
            setCurrentUser({
              id: dbUser.id,
              email: dbUser.email,
              name: dbUser.name,
              role: dbUser.role,
              phone: dbUser.phone,
              avatar: dbUser.avatar,
              created_at: dbUser.created_at,
              updated_at: dbUser.updated_at,
            })
          }
        } else {
          // Load from mock data
          const user = mockUsers.find(u => u.id === savedUserId)
          if (user) {
            setCurrentUser(user)
          }
        }
      }
      setIsLoading(false)
    }
    
    loadUser()
  }, [])
  
  // Determine user type based on role from user object (works for both db and mock users)
  const userType = currentUser 
    ? (isAccountantRole(currentUser.role) ? 'accountant' : 'client')
    : null
  
  console.log('[v0] Auth: currentUser:', currentUser?.email, 'role:', currentUser?.role, 'userType:', userType)
  
  const login = useCallback(async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    const supabase = createClient()
    
    console.log('[auth] trying login', email)
    
    // First, try to find user in database
    const { data: dbUser, error: dbError } = await supabase
      .from('users')
      .select('*')
      .eq('email', email.toLowerCase())
      .single()
    
    console.log('[auth] dbUser found', !!dbUser, dbUser?.role)
    console.log('[auth] demo password used', password === '12345678')
    
    if (dbUser) {
      // DEMO ONLY — universal password for preview/development
      // If password is the demo password, allow login without checking bcrypt hash
      let passwordValid = false
      
      if (password === '12345678') {
        // Demo mode: accept universal password
        passwordValid = true
        console.log('[auth] using universal demo password')
      } else {
        // Production mode: verify password with bcrypt
        const bcryptResponse = await fetch('/api/auth/verify-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            password, 
            passwordHash: dbUser.password_hash 
          }),
        })
        
        const bcryptResult = await bcryptResponse.json()
        passwordValid = bcryptResult.valid
      }
      
      if (!passwordValid) {
        return { success: false, error: 'Nieprawidlowe haslo' }
      }
      
      // Convert db user to User type
      const user: User = {
        id: dbUser.id,
        email: dbUser.email,
        name: dbUser.name,
        role: dbUser.role,
        phone: dbUser.phone,
        avatar: dbUser.avatar,
        created_at: dbUser.created_at,
        updated_at: dbUser.updated_at,
      }
      
      // For super_admin, skip company access check
      if (user.role !== 'super_admin') {
        // Check if user has any company access
        const { data: companyAccess } = await supabase
          .from('company_users')
          .select('id')
          .eq('user_id', user.id)
          .limit(1)
        
        if (!companyAccess || companyAccess.length === 0) {
          // Also check mock data for backward compatibility
          const mockCompanies = getUserCompanies(user.id)
          if (mockCompanies.length === 0) {
            return { success: false, error: 'Uzytkownik nie ma dostepu do zadnej firmy' }
          }
        }
      }
      
      // Login successful
      console.log('[auth] Login successful for:', user.email, 'role:', user.role, 'isAccountant:', isAccountantRole(user.role))
      setCurrentUser(user)
      localStorage.setItem('auth_user_id', user.id)
      localStorage.setItem('auth_user_source', 'database')
      
      // Redirect based on user's global role
      const redirectPath = getDefaultDashboardForUser(user)
      console.log('[auth] Redirecting to:', redirectPath, 'user:', user.name, 'role:', user.role)
      router.push(redirectPath)
      
      return { success: true }
    }
    
    // Fallback to mock users for demo
    const mockUser = mockUsers.find(u => u.email.toLowerCase() === email.toLowerCase())
    
    if (!mockUser) {
      return { success: false, error: 'Nie znaleziono uzytkownika o podanym adresie e-mail' }
    }
    
    // Check password for mock users (all have default password "12345678")
    if (password !== DEFAULT_PASSWORD) {
      return { success: false, error: 'Nieprawidlowe haslo' }
    }
    
    // For super_admin, skip company access check
    if (mockUser.role !== 'super_admin') {
      // Check if user has any company access
      const companies = getUserCompanies(mockUser.id)
      if (companies.length === 0) {
        return { success: false, error: 'Uzytkownik nie ma dostepu do zadnej firmy' }
      }
    }
    
    // Login successful
    setCurrentUser(mockUser)
    localStorage.setItem('auth_user_id', mockUser.id)
    localStorage.setItem('auth_user_source', 'mock')
    
    // Redirect based on mock user's role
    const redirectPath = getDefaultDashboardForUser(mockUser)
    console.log('[auth] Mock user redirect to:', redirectPath, 'user:', mockUser.name, 'role:', mockUser.role)
    router.push(redirectPath)
    
    return { success: true }
  }, [router])
  
  const logout = useCallback(() => {
    setCurrentUser(null)
    localStorage.removeItem('auth_user_id')
    localStorage.removeItem('auth_user_source')
    router.push('/login')
  }, [router])
  
  // Clear session without redirect (for use after registration)
  const clearSession = useCallback(() => {
    setCurrentUser(null)
    localStorage.removeItem('auth_user_id')
    localStorage.removeItem('auth_user_source')
  }, [])
  
  return (
    <AuthContext.Provider value={{
      isAuthenticated: !!currentUser,
      isLoading,
      currentUser,
      userType,
      login,
      logout,
      clearSession,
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
