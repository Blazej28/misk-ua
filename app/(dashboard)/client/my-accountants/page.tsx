'use client'

import { useState, useEffect } from 'react'
import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Users, Mail, Phone, Star, Shield, Building2, Bell, MessageSquare, Crown, Briefcase } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'

interface CompanyUser {
  id: string
  user_id: string
  company_id: string
  role: string
  created_at: string
  user: {
    id: string
    name: string
    email: string
    phone: string | null
    avatar_url?: string | null
  }
  is_primary_accountant?: boolean
  receives_whatsapp?: boolean
  receives_notifications?: boolean
}

// Map role to Polish label
const getRoleLabel = (role: string): string => {
  const roleMap: Record<string, string> = {
    'company_owner': 'Wlasciciel firmy',
    'company_admin': 'Administrator firmy',
    'company_employee': 'Pracownik',
    'accountant': 'Ksiegowa',
    'accountant_admin': 'Glowna ksiegowa',
    'super_admin': 'Super administrator',
    'client': 'Klient',
    'owner': 'Wlasciciel',
    'admin': 'Administrator',
    'invoicer': 'Fakturzysta',
    'viewer': 'Podglad'
  }
  return roleMap[role] || 'Uzytkownik'
}

// Get role category for grouping
const getRoleCategory = (role: string): 'management' | 'accounting' | 'employee' => {
  if (['company_owner', 'company_admin', 'owner', 'admin'].includes(role)) {
    return 'management'
  }
  if (['accountant', 'accountant_admin'].includes(role)) {
    return 'accounting'
  }
  return 'employee'
}

// Get role badge variant
const getRoleBadgeVariant = (role: string): 'default' | 'secondary' | 'outline' => {
  const category = getRoleCategory(role)
  if (category === 'management') return 'default'
  if (category === 'accounting') return 'secondary'
  return 'outline'
}

export default function CompanyAccessPage() {
  const { currentUser, activeCompany } = useApp()
  const [companyUsers, setCompanyUsers] = useState<CompanyUser[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Fetch company users
  useEffect(() => {
    const fetchCompanyUsers = async () => {
      if (!activeCompany?.id) {
        setCompanyUsers([])
        setIsLoading(false)
        return
      }

      setIsLoading(true)
      setError(null)

      try {
        // Lista osób z dostępem do firmy przez API (sprawdza sesję i dostęp do firmy)
        let data: Array<{ id: string; user_id: string; company_id: string; role: string; created_at: string; users: { id: string; name: string; email: string; phone: string | null; avatar_url?: string | null } }> | null = null
        let fetchError: unknown = null
        try {
          const res = await fetch(`/api/companies/${encodeURIComponent(activeCompany.id)}/team-members`, { cache: 'no-store' })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const json = await res.json()
          data = (json.members ?? []).map((m: { id: string; user_id: string; company_id: string; role: string; created_at: string; name: string; email: string; phone: string; avatar_url: string }) => ({
            id: m.id,
            user_id: m.user_id,
            company_id: m.company_id,
            role: m.role,
            created_at: m.created_at,
            users: { id: m.user_id, name: m.name, email: m.email, phone: m.phone || null, avatar_url: m.avatar_url || null },
          }))
        } catch (e) {
          fetchError = e
        }

        if (fetchError) {
          console.error('[client-company-access] error fetching users:', fetchError)
          setError('Nie udalo sie pobrac listy uzytkownikow')
          setCompanyUsers([])
        } else {
          // Transform data to match our interface
          const users: CompanyUser[] = (data || [])
            .filter((item: { users: unknown }) => item.users) // Filter out items without user data
            .map((item: { id: string; user_id: string; company_id: string; role: string; created_at: string; users: { id: string; name: string; email: string; phone: string | null; avatar_url?: string | null } }) => ({
              id: item.id,
              user_id: item.user_id,
              company_id: item.company_id,
              role: item.role,
              created_at: item.created_at,
              user: item.users,
              is_primary_accountant: item.role === 'accountant_admin',
              receives_whatsapp: ['accountant', 'accountant_admin', 'company_owner'].includes(item.role),
              receives_notifications: true
            }))

          console.log('[client-company-access] active company access users', {
            companyId: activeCompany.id,
            count: users.length
          })

          setCompanyUsers(users)
        }
      } catch (err) {
        console.error('[client-company-access] unexpected error:', err)
        setError('Wystapil nieoczekiwany blad')
        setCompanyUsers([])
      } finally {
        setIsLoading(false)
      }
    }

    fetchCompanyUsers()
  }, [activeCompany?.id])

  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
  }

  // Group users by role category
  const managementUsers = companyUsers.filter(u => getRoleCategory(u.role) === 'management')
  const accountingUsers = companyUsers.filter(u => getRoleCategory(u.role) === 'accounting')
  const employeeUsers = companyUsers.filter(u => getRoleCategory(u.role) === 'employee')

  // No active company selected
  if (!activeCompany) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dostepy firmy</h1>
          <p className="text-muted-foreground">
            Osoby majace dostep do tej firmy i ich role
          </p>
        </div>

        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Building2 className="h-16 w-16 text-muted-foreground/30 mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">
              Wybierz firme
            </h3>
            <p className="text-muted-foreground text-center max-w-md">
              Aby zobaczyc dostepy, wybierz firme w gornym menu.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dostepy firmy</h1>
          <p className="text-muted-foreground">
            Osoby majace dostep do firmy {activeCompany.name}
          </p>
        </div>
        <Card>
          <CardContent className="py-8">
            <div className="space-y-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-10 w-10 rounded-full" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-[200px]" />
                    <Skeleton className="h-3 w-[150px]" />
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Error state
  if (error) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dostepy firmy</h1>
          <p className="text-muted-foreground">
            Osoby majace dostep do firmy {activeCompany.name}
          </p>
        </div>
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    )
  }

  // No users
  if (companyUsers.length === 0) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dostepy firmy</h1>
          <p className="text-muted-foreground">
            Osoby majace dostep do firmy {activeCompany.name}
          </p>
        </div>

        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Users className="h-16 w-16 text-muted-foreground/30 mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">
              Brak przypisanych uzytkownikow
            </h3>
            <p className="text-muted-foreground text-center max-w-md">
              Ta firma nie ma jeszcze skonfigurowanych dostepow.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Render user card
  const renderUserCard = (companyUser: CompanyUser) => (
    <Card key={companyUser.id} className="hover:border-muted-foreground/30 transition-colors">
      <CardContent className="p-4">
        <div className="flex items-start gap-4">
          <Avatar className="h-12 w-12">
            <AvatarFallback className="bg-muted text-muted-foreground">
              {getInitials(companyUser.user.name)}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-semibold text-foreground truncate">
                {companyUser.user.name}
              </h3>
              <Badge variant={getRoleBadgeVariant(companyUser.role)}>
                {getRoleLabel(companyUser.role)}
              </Badge>
              {companyUser.is_primary_accountant && (
                <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200">
                  <Star className="h-3 w-3 mr-1 fill-amber-500" />
                  Glowny kontakt
                </Badge>
              )}
            </div>
            <div className="flex flex-col gap-1 mt-2 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5" />
                <span className="truncate">{companyUser.user.email}</span>
              </div>
              {companyUser.user.phone && (
                <div className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5" />
                  <span>{companyUser.user.phone}</span>
                </div>
              )}
            </div>
            {/* Notification badges */}
            <div className="flex items-center gap-2 mt-3">
              {companyUser.receives_whatsapp && (
                <Badge variant="outline" className="text-xs bg-emerald-50 text-emerald-700 border-emerald-200">
                  <MessageSquare className="h-3 w-3 mr-1" />
                  WhatsApp
                </Badge>
              )}
              {companyUser.receives_notifications && (
                <Badge variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-200">
                  <Bell className="h-3 w-3 mr-1" />
                  Powiadomienia
                </Badge>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Dostepy firmy</h1>
        <p className="text-muted-foreground">
          Osoby majace dostep do firmy {activeCompany.name} ({companyUsers.length})
        </p>
      </div>

      {/* Management users */}
      {managementUsers.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Crown className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">Zarzadzajacy firma</h2>
            <Badge variant="secondary" className="ml-auto">{managementUsers.length}</Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {managementUsers.map(renderUserCard)}
          </div>
        </div>
      )}

      {/* Accounting users */}
      {accountingUsers.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-emerald-600" />
            <h2 className="text-lg font-semibold">Ksiegowosc</h2>
            <Badge variant="secondary" className="ml-auto">{accountingUsers.length}</Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {accountingUsers.map(renderUserCard)}
          </div>
        </div>
      )}

      {/* Employee users */}
      {employeeUsers.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Briefcase className="h-5 w-5 text-muted-foreground" />
            <h2 className="text-lg font-semibold">Pracownicy</h2>
            <Badge variant="secondary" className="ml-auto">{employeeUsers.length}</Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {employeeUsers.map(renderUserCard)}
          </div>
        </div>
      )}

      {/* Info note */}
      <Alert className="mt-2">
        <Users className="h-4 w-4" />
        <AlertDescription>
          Lista uzytkownikow jest informacyjna. Aby zmienic uprawnienia, skontaktuj sie z biurem rachunkowym.
        </AlertDescription>
      </Alert>
    </div>
  )
}
