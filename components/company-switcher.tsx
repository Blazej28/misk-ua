'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Building2, ChevronDown, Check, Eye, Plus, Search, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useApp } from '@/lib/context'
import { roleLabels } from '@/lib/mock-data'
import { useAuth } from '@/lib/auth'
import { openPreviewAsDialog } from '@/components/nimda/preview-as'
import { displayCompanyName } from '@/lib/company/display-name'

export function CompanySwitcher() {
  const { activeCompany, setActiveCompany, userCompanies, activeRole, viewMode } = useApp()
  const { currentUser: authUser } = useAuth()
  const isSuperAdmin = authUser?.role === 'super_admin'
  // W „Widoku jako użytkownik” konto to oglądana osoba, ale przełączanie osób zostaje
  const canViewAs = isSuperAdmin || !!authUser?.preview_by
  const [searchQuery, setSearchQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  
  // Filter companies by name or NIP
  // Każda firma tylko raz, nawet gdy w pamięci przeglądarki trafiła się podwójnie
  const filteredCompanies = userCompanies.filter((company, index) => {
    if (userCompanies.findIndex(c => c.id === company.id) !== index) return false
    const query = searchQuery.toLowerCase()
    return (
      company.name.toLowerCase().includes(query) ||
      company.nip.toLowerCase().includes(query)
    )
  })
  
  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    if (!open) {
      setSearchQuery('')
    }
  }
  
  const handleSelectCompany = (company: typeof activeCompany) => {
    if (!company) return
    setActiveCompany(company)
    setIsOpen(false)
    setSearchQuery('')
  }
  
  return (
    <DropdownMenu open={isOpen} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-10 min-w-0 gap-2 rounded-xl px-2 hover:bg-muted max-md:flex-1 max-md:shrink max-md:justify-start max-md:bg-muted/60 md:h-9 md:px-2.5">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary dark:bg-primary/20"><Building2 className="h-3.5 w-3.5" /></span>
          <span className="min-w-0 truncate font-medium max-md:flex-1 max-md:text-left md:max-w-[140px] xl:max-w-[220px]" title={activeCompany?.name}>
            {activeCompany ? displayCompanyName(activeCompany.name) : 'Wybierz firmę'}
          </span>
          {activeCompany?.superadmin_access && (
            <span
              className="flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300"
              title="Nie jesteś członkiem tej firmy. Widzisz ją i edytujesz jako superadmin, a wejście jest zapisane w dzienniku."
            >
              <ShieldCheck className="h-3 w-3" />
              <span className="hidden xl:inline">Tryb superadmina</span>
            </span>
          )}
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel>Zmień firmę</DropdownMenuLabel>
        <DropdownMenuSeparator />
        
        {/* Search Input */}
        <div className="px-2 pb-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Szukaj po nazwie lub NIP..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 h-9 text-sm"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            />
          </div>
        </div>
        
        {/* Companies List */}
        <div className="max-h-48 overflow-y-auto">
          {filteredCompanies.length === 0 ? (
            <div className="px-2 py-3 text-sm text-muted-foreground text-center">
              Nie znaleziono firmy
            </div>
          ) : (
            filteredCompanies.map((company) => (
              <DropdownMenuItem
                key={company.id}
                onClick={() => handleSelectCompany(company)}
                className="flex items-center justify-between cursor-pointer"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-medium truncate" title={company.name}>{displayCompanyName(company.name)}</span>
                  <span className="text-xs text-muted-foreground">
                    NIP: {company.nip}
                    {company.superadmin_access && <span className="ml-1.5 text-amber-600 dark:text-amber-400">· superadmin</span>}
                  </span>
                </div>
                {activeCompany && company.id === activeCompany.id && (
                  <Check className="h-4 w-4 text-primary" />
                )}
              </DropdownMenuItem>
            ))
          )}
        </div>
        
        <DropdownMenuSeparator />
        {/* Kolejna firma (np. własna JDG obok spółki): ta sama ścieżka co „Firmy” → „Dodaj firmę” */}
        <DropdownMenuItem asChild className="cursor-pointer">
          <Link href="/companies?add=1" onClick={() => setIsOpen(false)}>
            <Plus className="mr-2 h-4 w-4" />
            Dodaj firmę
          </Link>
        </DropdownMenuItem>
        {/* Tryb księgowej: własna firma księgowej (Właściciel), dostępna potem w Trybie użytkownika */}
        {viewMode === 'accountant' && (
          <DropdownMenuItem asChild className="cursor-pointer">
            <Link href="/companies?add=own" onClick={() => setIsOpen(false)}>
              <Plus className="mr-2 h-4 w-4" />
              Dodaj własną firmę
            </Link>
          </DropdownMenuItem>
        )}

        {/* Superadmin: osoby tej firmy z ich uprawnieniami i cały program „jako” wybrana osoba */}
        {canViewAs && (
          <DropdownMenuItem
            className="cursor-pointer"
            onClick={() => {
              setIsOpen(false)
              openPreviewAsDialog()
            }}
          >
            <Eye className="mr-2 h-4 w-4" />
            Widok jako użytkownik…
          </DropdownMenuItem>
        )}

        {activeRole && (
          <>
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              Twoja rola:{' '}
              <span className="font-medium text-foreground">
                {activeCompany?.superadmin_access || isSuperAdmin ? 'Superadmin (pełny dostęp)' : roleLabels[activeRole]}
              </span>
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
