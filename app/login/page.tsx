'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Separator } from '@/components/ui/separator'
import { Eye, EyeOff, LogIn, AlertCircle, User, Building2 } from 'lucide-react'
import { mockUsers, mockCompanyUsers, getUserCompanies } from '@/lib/mock-data'

// Group users by type for demo login
function getAccountantUsers() {
  return mockUsers.filter(user => {
    const roles = mockCompanyUsers.filter(cu => cu.user_id === user.id)
    return roles.some(r => r.role === 'accountant' || r.role === 'accountant_admin' || r.role === 'super_admin')
  })
}

function getClientUsers() {
  return mockUsers.filter(user => {
    const roles = mockCompanyUsers.filter(cu => cu.user_id === user.id)
    return roles.every(r => r.role !== 'accountant' && r.role !== 'accountant_admin' && r.role !== 'super_admin')
  })
}

// Helper function to get redirect path based on user role
function getRedirectPath(user: { role?: string }): string {
  const role = user.role || 'client'
  switch (role) {
    case 'super_admin':
      return '/nimda'
    case 'accountant_admin':
    case 'accountant':
      return '/'
    case 'company_owner':
    case 'company_admin':
    case 'company_employee':
    case 'client':
    default:
      return '/client'
  }
}

export default function LoginPage() {
  const { login, isAuthenticated, currentUser } = useAuth()
  const router = useRouter()
  
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isRedirecting, setIsRedirecting] = useState(false)
  
  // Redirect if already authenticated
  useEffect(() => {
    if (isAuthenticated && currentUser && !isRedirecting) {
      setIsRedirecting(true)
      const redirectPath = getRedirectPath(currentUser)
      router.push(redirectPath)
    }
  }, [isAuthenticated, currentUser, router, isRedirecting])
  
  // Show loading while redirecting
  if (isAuthenticated || isRedirecting) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <span className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-muted-foreground">Przekierowanie do panelu...</p>
        </div>
      </div>
    )
  }
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setIsLoading(true)
    
    const result = await login(email, password)
    
    if (!result.success) {
      setError(result.error || 'Wystąpił błąd podczas logowania')
    }
    
    setIsLoading(false)
  }
  
  const handleQuickLogin = async (userEmail: string) => {
    setEmail(userEmail)
    setPassword('12345678')
    setError('')
    setIsLoading(true)
    
    const result = await login(userEmail, '12345678')
    
    if (!result.success) {
      setError(result.error || 'Wystąpił błąd podczas logowania')
    }
    
    setIsLoading(false)
  }
  
  const accountantUsers = getAccountantUsers()
  const clientUsers = getClientUsers()
  
  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-indigo-50 to-sky-100 flex items-center justify-center p-4">
      <div className="w-full max-w-5xl grid lg:grid-cols-2 gap-8 items-start">
        {/* Login Form */}
        <Card className="w-full bg-white/95 backdrop-blur border-blue-100 shadow-xl shadow-blue-100/50">
          <CardHeader className="text-center">
            <div className="flex justify-center mb-4">
              <div className="relative h-16 w-16 overflow-hidden rounded-xl ring-2 ring-blue-100">
                <Image
                  src="/images/logo.png"
                  alt="Twoja Super Księgowa"
                  fill
                  className="object-cover"
                />
              </div>
            </div>
            <CardTitle className="text-2xl text-blue-900">Twoja Super Księgowa</CardTitle>
            <CardDescription className="text-blue-600/70">
              Zaloguj sie do systemu ksiegowego
            </CardDescription>
          </CardHeader>
          
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              
              <div className="space-y-2">
                <Label htmlFor="email" className="text-blue-800">Adres e-mail</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="nazwa@firma.pl"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  className="bg-white border-blue-200 text-blue-900 placeholder:text-blue-300 focus:border-blue-400 focus:ring-blue-400"
                />
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="password" className="text-blue-800">Haslo</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Wprowadz haslo"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    className="pr-10 bg-white border-blue-200 text-blue-900 placeholder:text-blue-300 focus:border-blue-400 focus:ring-blue-400"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute right-0 top-0 h-full px-3 hover:bg-transparent"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4 text-blue-400" />
                    ) : (
                      <Eye className="h-4 w-4 text-blue-400" />
                    )}
                  </Button>
                </div>
              </div>
              
              <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white" disabled={isLoading}>
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    Logowanie...
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <LogIn className="h-4 w-4" />
                    Zaloguj sie
                  </span>
                )}
              </Button>
            </form>
          </CardContent>
          
          <CardFooter className="flex flex-col">
            <p className="text-xs text-blue-500 text-center">
              Domyslne haslo testowe dla wszystkich uzytkownikow: <strong className="text-blue-700">12345678</strong>
            </p>
          </CardFooter>
        </Card>
        
        {/* Quick Login Panel */}
        <div className="space-y-6">
          {/* Accountant Users */}
          <Card className="bg-white/95 backdrop-blur border-blue-100 shadow-xl shadow-blue-100/50">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-blue-500 text-white">
                  <User className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-lg text-blue-900">Panel Ksiegowej</CardTitle>
                  <CardDescription className="text-xs text-blue-600/70">
                    Dostep do wszystkich firm i funkcji administracyjnych
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {accountantUsers.map(user => {
                const companies = getUserCompanies(user.id)
                return (
                  <Button
                    key={user.id}
                    variant="outline"
                    className="w-full justify-start h-auto py-3 bg-blue-50/50 border-blue-200 hover:bg-blue-100 hover:border-blue-300 text-blue-900"
                    onClick={() => handleQuickLogin(user.email)}
                    disabled={isLoading}
                  >
                    <div className="flex flex-col items-start text-left">
                      <span className="font-medium text-blue-900">{user.name}</span>
                      <span className="text-xs text-blue-500">{user.email}</span>
                      <span className="text-xs text-blue-600 font-medium mt-1">
                        {companies.length} {companies.length === 1 ? 'firma' : companies.length < 5 ? 'firmy' : 'firm'}
                      </span>
                    </div>
                  </Button>
                )
              })}
            </CardContent>
          </Card>
          
          {/* Client Users */}
          <Card className="bg-white/95 backdrop-blur border-sky-100 shadow-xl shadow-sky-100/50">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-sky-500 text-white">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-lg text-sky-900">Panel Klienta</CardTitle>
                  <CardDescription className="text-xs text-sky-600/70">
                    Dostep do dokumentow i faktur wlasnych firm
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 max-h-[300px] overflow-y-auto">
              {clientUsers.map(user => {
                const companies = getUserCompanies(user.id)
                const roles = mockCompanyUsers.filter(cu => cu.user_id === user.id)
                const isAdmin = roles.some(r => r.role === 'company_admin' || r.role === 'company_owner')
                return (
                  <Button
                    key={user.id}
                    variant="outline"
                    className="w-full justify-start h-auto py-3 bg-sky-50/50 border-sky-200 hover:bg-sky-100 hover:border-sky-300 text-sky-900"
                    onClick={() => handleQuickLogin(user.email)}
                    disabled={isLoading}
                  >
                    <div className="flex flex-col items-start text-left">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sky-900">{user.name}</span>
                        {isAdmin && (
                          <span className="text-[10px] bg-sky-500 text-white px-1.5 py-0.5 rounded">
                            Admin
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-sky-500">{user.email}</span>
                      <span className="text-xs text-sky-600 mt-1">
                        {companies.map(c => c.name).join(', ')}
                      </span>
                    </div>
                  </Button>
                )
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
