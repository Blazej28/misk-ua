'use client'

import { useApp } from '@/lib/context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Building2, Check, Users, Star, Phone, Mail } from 'lucide-react'

export default function MyCompaniesPage() {
  const { currentUser, userCompanies, activeCompany, setActiveCompany } = useApp()

  console.log('[client-my-companies] user companies', {
    userId: currentUser?.id,
    count: userCompanies.length
  })

  // Map role to Polish label
  const getRoleLabel = (role: string | undefined): string => {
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
      'hr': 'Kadry',
      'invoicer': 'Fakturzysta',
      'viewer': 'Podglad'
    }
    return roleMap[role || ''] || 'Uzytkownik'
  }

  // Get user's role in a specific company from userCompanies
  const getUserRoleInCompany = (companyId: string): string | undefined => {
    // userCompanies comes from company_users join, so we can check role there
    // For now we'll use the company data if it has role info, or default
    return undefined // Will be enhanced when we have role in company data
  }

  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
  }

  const handleSetActive = (company: typeof userCompanies[0]) => {
    setActiveCompany(company)
  }

  // Empty state - no companies
  if (userCompanies.length === 0) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Moje firmy</h1>
          <p className="text-muted-foreground">
            Firmy do ktorych masz dostep
          </p>
        </div>

        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Building2 className="h-16 w-16 text-muted-foreground/30 mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">
              Nie masz jeszcze przypisanej firmy
            </h3>
            <p className="text-muted-foreground text-center max-w-md">
              Skontaktuj sie z biurem rachunkowym, aby uzyskac dostep do swojej firmy.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Moje firmy</h1>
        <p className="text-muted-foreground">
          Firmy do ktorych masz dostep ({userCompanies.length})
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {userCompanies.map((company) => {
          const isActive = activeCompany?.id === company.id
          const role = getUserRoleInCompany(company.id)

          return (
            <Card 
              key={company.id} 
              className={`transition-all ${isActive ? 'border-primary ring-2 ring-primary/20' : 'hover:border-muted-foreground/30'}`}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-12 w-12">
                      <AvatarFallback className={`text-sm font-medium ${isActive ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                        {getInitials(company.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <CardTitle className="text-base leading-tight">{company.name}</CardTitle>
                      <CardDescription className="text-sm">
                        NIP: {company.nip}
                      </CardDescription>
                    </div>
                  </div>
                  {isActive && (
                    <Badge className="bg-primary text-primary-foreground">
                      <Check className="h-3 w-3 mr-1" />
                      Aktywna
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* Company details */}
                <div className="space-y-2 text-sm">
                  {company.address && (
                    <p className="text-muted-foreground">{company.address}</p>
                  )}
                  
                  {role && (
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Twoja rola:</span>
                      <Badge variant="outline">{getRoleLabel(role)}</Badge>
                    </div>
                  )}

                  {/* Status */}
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">Status:</span>
                    <Badge variant={company.status === 'active' ? 'default' : 'secondary'} className="capitalize">
                      {company.status === 'active' ? 'Aktywna' : company.status === 'inactive' ? 'Nieaktywna' : company.status}
                    </Badge>
                  </div>

                  {/* Contact info if available */}
                  {company.email && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Mail className="h-3.5 w-3.5" />
                      <span className="truncate">{company.email}</span>
                    </div>
                  )}
                  {company.phone && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Phone className="h-3.5 w-3.5" />
                      <span>{company.phone}</span>
                    </div>
                  )}
                </div>

                {/* Action button */}
                {!isActive && (
                  <Button 
                    variant="outline" 
                    className="w-full mt-3"
                    onClick={() => handleSetActive(company)}
                  >
                    Ustaw jako aktywna
                  </Button>
                )}
                {isActive && (
                  <div className="flex items-center justify-center gap-2 text-sm text-primary mt-3">
                    <Star className="h-4 w-4 fill-primary" />
                    <span>Aktualnie wybrana firma</span>
                  </div>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
