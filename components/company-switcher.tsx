'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Building2,
  ChevronDown,
  Check,
  Eye,
  FlaskConical,
  Plus,
  Rocket,
  Search,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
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
import { openTestAccount } from '@/lib/demo/test-account'
import { openPreviewAsDialog } from '@/components/nimda/preview-as'
import { displayCompanyName } from '@/lib/company/display-name'
import { usePersonal } from '@/lib/personal/use-personal'
import { isPersonalPath } from '@/components/personal/account-type-switcher'
import { PRIVATE_ACCOUNT_ENABLED } from '@/lib/country/ua/pl-only'
import { CreatePersonalDialog } from '@/components/personal/create-personal-dialog'
import { CompanyLogo, useCompanyLogos } from '@/components/company/company-logo'
import { isPlatformProgramPath } from '@/lib/platform/misk-company'

/**
 * Jedna lista u góry: firmy + konto prywatne (imię i nazwisko – własny PIT, „Moje podatki”).
 * Zastępuje dawny osobny przełącznik „Firma / Prywatne”.
 */

export function CompanySwitcher() {
  const { activeCompany, setActiveCompany, userCompanies, activeRole, viewMode, currentUser } = useApp()
  const { currentUser: authUser } = useAuth()
  const pathname = usePathname()
  const router = useRouter()
  const personal = isPersonalPath(pathname)
  const { account, ready } = usePersonal()
  const [createOpen, setCreateOpen] = useState(false)
  // Konto prywatne na liście: w Trybie użytkownika (w Trybie księgowej lista to klienci) i zawsze w części prywatnej
  const showPersonal = (ready || !!account) && (viewMode !== 'accountant' || personal)
  const personalName =
    [account?.first_name, account?.last_name].filter(Boolean).join(' ') || currentUser?.name || 'Konto prywatne'
  const isSuperAdmin = authUser?.role === 'super_admin'
  // W „Widoku jako użytkownik” konto to oglądana osoba, ale przełączanie osób zostaje
  const canViewAs = isSuperAdmin || !!authUser?.preview_by
  const [searchQuery, setSearchQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const logos = useCompanyLogos(currentUser?.id)
  const activeLogo = !personal && activeCompany ? logos[activeCompany.id] : undefined

  // Filter companies by name or NIP
  // Każda firma tylko raz, nawet gdy w pamięci przeglądarki trafiła się podwójnie
  const filteredCompanies = userCompanies.filter((company, index) => {
    if (userCompanies.findIndex(c => c.id === company.id) !== index) return false
    const query = searchQuery.toLowerCase()
    return company.name.toLowerCase().includes(query) || (company.nip || '').toLowerCase().includes(query)
  })
  // Firma „MiSK” (sprawy programu i panel superadmina) zawsze na górze listy
  filteredCompanies.sort((a, b) => Number(!!b.is_platform) - Number(!!a.is_platform))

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
    // Firma „MiSK” nie ma księgowości: start w „Klienci i biura” (menu programu w jasnym panelu)
    if (company.is_platform) router.push('/misk/obsluga')
    // Z konta prywatnego albo z ekranów firmy „MiSK” (/misk/…) wybór firmy wraca do panelu tej firmy –
    // inaczej nagłówek pokazywał nową firmę, a strona dalej dane programu MiSK
    else if (personal || isPlatformProgramPath(pathname)) router.push(viewMode === 'client' ? '/client' : '/')
  }

  const handleSelectPersonal = () => {
    setIsOpen(false)
    setSearchQuery('')
    if (personal) return
    if (!PRIVATE_ACCOUNT_ENABLED) return
    if (account) router.push('/prywatne')
    else setCreateOpen(true)
  }

  return (
    <>
      <DropdownMenu open={isOpen} onOpenChange={handleOpenChange}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            data-tour="company-switcher"
            className="h-10 min-w-0 gap-2 rounded-xl px-2 hover:bg-muted max-md:min-w-[140px] max-md:flex-1 max-md:shrink max-md:justify-start max-md:bg-muted/60 md:h-9 md:px-2.5"
          >
            {/* Logo firmy stoi tutaj (od 23.12.2026), a nie w menu bocznym; bez logo – ikona budynku */}
            {activeLogo && activeCompany ? (
              <CompanyLogo
                src={activeLogo}
                company={activeCompany}
                className="h-8 min-w-8 max-w-[4.5rem] p-0.5 md:max-w-[7rem]"
              />
            ) : (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary dark:bg-primary/20">
                {personal ? <UserRound className="h-3.5 w-3.5" /> : <Building2 className="h-3.5 w-3.5" />}
              </span>
            )}
            <span
              className="min-w-0 truncate font-medium max-md:flex-1 max-md:text-left md:max-w-[140px] xl:max-w-[220px]"
              title={personal ? `${personalName} – konto prywatne` : activeCompany?.name}
            >
              {personal ? personalName : activeCompany ? displayCompanyName(activeCompany.name) : 'Wybierz firmę'}
            </span>
            {!personal && activeCompany?.superadmin_access && (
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
        <DropdownMenuContent align="start" className="w-[min(26rem,calc(100vw-1rem))]">
          <DropdownMenuLabel>{showPersonal ? 'Firma lub konto prywatne' : 'Zmień firmę'}</DropdownMenuLabel>
          <DropdownMenuSeparator />

          {/* Search Input */}
          <div className="px-2 pb-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Szukaj po nazwie lub NIP..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="pl-8 h-9 text-sm"
                onClick={e => e.stopPropagation()}
                onKeyDown={e => e.stopPropagation()}
              />
            </div>
          </div>

          {/* Superadmin: firma testowa z fikcyjnymi danymi, bez powodu wejścia i wpisu w dzienniku */}
          {isSuperAdmin && (
            <>
              <DropdownMenuItem
                className="cursor-pointer"
                onClick={() => {
                  toast.info('Otwieram testową firmę…')
                  void openTestAccount().then(r => {
                    if (!r.opened && r.error) toast.error(r.error)
                  })
                }}
              >
                <FlaskConical className="mr-2 h-4 w-4 text-primary" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">Testowa firma</span>
                  <span className="text-xs text-muted-foreground">Wszystkie moduły, fikcyjne dane</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}

          {/* Firmy jako lista: nazwa i NIP (decyzja właściciela 30.12.2026, wcześniej kafelki z logo) */}
          {filteredCompanies.length === 0 ? (
            <div className="px-2 py-3 text-center text-sm text-muted-foreground">Nie znaleziono firmy</div>
          ) : (
            <div className="max-h-[min(22rem,45dvh)] overflow-y-auto">
              {filteredCompanies.map(company => {
                const selected = !personal && activeCompany?.id === company.id
                return (
                  <DropdownMenuItem
                    key={company.id}
                    onClick={() => handleSelectCompany(company)}
                    aria-current={selected || undefined}
                    className="flex cursor-pointer items-center justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate font-medium" title={company.name}>
                          {displayCompanyName(company.name)}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {company.is_platform
                            ? 'Program: klienci, pakiety, faktury, poczta'
                            : company.nip
                              ? `NIP: ${company.nip}`
                              : 'Brak NIP'}
                          {!company.is_platform && company.superadmin_access && (
                            <span className="text-amber-700 dark:text-amber-400"> · superadmin</span>
                          )}
                        </span>
                      </div>
                    </div>
                    {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                  </DropdownMenuItem>
                )
              })}
            </div>
          )}

          {/* Konto prywatne (własny PIT, „Moje podatki”) na tej samej liście co firmy */}
          {showPersonal && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Prywatnie</DropdownMenuLabel>
              <DropdownMenuItem
                onClick={handleSelectPersonal}
                className="flex cursor-pointer items-center justify-between"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{account ? personalName : 'Załóż konto prywatne'}</span>
                    <span className="text-xs text-muted-foreground">
                      {account ? 'Moje podatki i finanse (PIT)' : 'Własny PIT i finanse prywatne'}
                    </span>
                  </div>
                </div>
                {personal ? (
                  <Check className="h-4 w-4 text-primary" />
                ) : (
                  !account && (
                    <span className="rounded bg-primary/15 px-1 text-[9px] font-semibold uppercase text-primary">
                      nowe
                    </span>
                  )
                )}
              </DropdownMenuItem>
            </>
          )}

          <DropdownMenuSeparator />
          {/* Kolejna firma (np. własna JDG obok spółki): ta sama ścieżka co „Firmy” → „Dodaj firmę” */}
          <DropdownMenuItem asChild className="cursor-pointer">
            <Link href="/companies?add=1" onClick={() => setIsOpen(false)}>
              <Plus className="mr-2 h-4 w-4" />
              Dodaj firmę
            </Link>
          </DropdownMenuItem>
          {/* Firma, której jeszcze nie ma (bez NIP): kreator „Załóż ze mną firmę” */}
          <DropdownMenuItem asChild className="cursor-pointer">
            <Link href="/zaloz-firme" onClick={() => setIsOpen(false)}>
              <Rocket className="mr-2 h-4 w-4" />
              Załóż nową firmę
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
                  {activeCompany?.superadmin_access || isSuperAdmin
                    ? 'Superadmin (pełny dostęp)'
                    : roleLabels[activeRole]}
                </span>
              </div>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <CreatePersonalDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        defaultName={currentUser?.name}
        onCreated={() => router.push('/prywatne')}
      />
    </>
  )
}
