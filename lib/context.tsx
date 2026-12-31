'use client'

import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react'
import { confirmLosingWork } from '@/lib/unsaved-work'
import { usePathname } from 'next/navigation'
import { toast } from 'sonner'
import { forgetLeftDocument } from '@/lib/left-document'
import { mockUsers } from './mock-data'
import { companiesForViewMode, readViewMode, writeViewMode } from './view-mode'
import { defaultViewMode } from './auth/landing'
import { pickActiveCompany, readActiveCompanyId, writeActiveCompanyId } from './active-company'
import { takeCompanyFromUrl } from './company-link'
import { useDataStore } from './store'
import { useAuth } from './auth'
import type { Company, User, UserRole } from './types'
import { Button } from '@/components/ui/button'
import { AlertCircle, RefreshCw, Bug } from 'lucide-react'
import { MiskaLoadingScreen } from '@/components/brand/miska-loading-screen'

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
  /** persist: false = tylko na teraz (np. wejście na /client z linku), bez zmiany zapamiętanego trybu. */
  setViewMode: (mode: 'accountant' | 'client', opts?: { persist?: boolean }) => void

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

// Loading timeout in milliseconds (10 seconds)
const LOADING_TIMEOUT = 10000

// Diagnostic Loading Screen Component
function DiagnosticLoadingScreen({
  authUser,
  authLoading,
  userType,
  currentUser,
  userCompanies,
  loadingTime,
  onRetry,
  onLogout,
}: {
  authUser: User | null
  authLoading: boolean
  userType: 'accountant' | 'client' | null
  currentUser: User | null
  userCompanies: Company[]
  loadingTime: number
  onRetry: () => void
  onLogout: () => void
}) {
  const showDiagnostics = loadingTime >= LOADING_TIMEOUT

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="flex flex-col items-center gap-4 max-w-md w-full">
        {!showDiagnostics ? (
          <>
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p className="text-muted-foreground">Ladowanie danych uzytkownika...</p>
            <p className="text-xs text-muted-foreground/60">{Math.floor(loadingTime / 1000)}s...</p>
          </>
        ) : (
          <div className="w-full space-y-4">
            <div className="flex items-center gap-2 text-amber-600">
              <AlertCircle className="h-5 w-5" />
              <span className="font-medium">Ladowanie trwa dluzej niz zwykle</span>
            </div>

            <div className="bg-muted/50 rounded-lg p-4 space-y-3 text-sm">
              <h3 className="font-semibold flex items-center gap-2">
                <Bug className="h-4 w-4" />
                Panel diagnostyczny
              </h3>

              <div className="space-y-2 text-xs font-mono">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Auth loading:</span>
                  <span className={authLoading ? 'text-amber-600' : 'text-green-600'}>
                    {authLoading ? 'TAK' : 'NIE'}
                  </span>
                </div>

                <div className="flex justify-between">
                  <span className="text-muted-foreground">Auth user:</span>
                  <span className={authUser ? 'text-green-600' : 'text-red-600'}>
                    {authUser ? authUser.email : 'BRAK'}
                  </span>
                </div>

                {authUser && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">User ID:</span>
                      <span className="text-foreground truncate max-w-[150px]">{authUser.id}</span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Rola globalna:</span>
                      <span className="text-foreground">{authUser.role}</span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Typ uzytkownika:</span>
                      <span className="text-foreground">{userType || 'BRAK'}</span>
                    </div>
                  </>
                )}

                <div className="flex justify-between">
                  <span className="text-muted-foreground">Current user:</span>
                  <span className={currentUser ? 'text-green-600' : 'text-red-600'}>
                    {currentUser ? currentUser.email : 'BRAK'}
                  </span>
                </div>

                <div className="flex justify-between">
                  <span className="text-muted-foreground">Firmy:</span>
                  <span className="text-foreground">{userCompanies.length}</span>
                </div>

                <div className="flex justify-between">
                  <span className="text-muted-foreground">Czas ladowania:</span>
                  <span className="text-amber-600">{Math.floor(loadingTime / 1000)}s</span>
                </div>
              </div>

              {!authUser && !authLoading && (
                <p className="text-xs text-red-600 mt-2">
                  Brak zalogowanego uzytkownika. Sprawdz sesje lub zaloguj sie ponownie.
                </p>
              )}

              {authUser && !currentUser && (
                <p className="text-xs text-amber-600 mt-2">
                  Uzytkownik zalogowany, ale nie udalo sie zaladowac danych. Moze brak profilu w bazie?
                </p>
              )}
            </div>

            <div className="flex gap-2">
              <Button onClick={onRetry} variant="outline" className="flex-1">
                <RefreshCw className="h-4 w-4 mr-2" />
                Sprobuj ponownie
              </Button>
              <Button onClick={onLogout} variant="destructive" className="flex-1">
                Wyloguj
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function AppProvider({ children, initialUserId }: AppProviderProps) {
  const pathname = usePathname()
  useEffect(() => forgetLeftDocument(pathname), [pathname])
  // Get authenticated user from AuthProvider
  const { currentUser: authUser, userType, isLoading: authLoading, logout } = useAuth()

  // Use store's functions which include DB data - MUST be before any conditional returns
  const { getUserCompanies, loadUserCompaniesFromDb, getUserRoleInCompany } = useDataStore()

  // For database users, ALWAYS use authUser. Only fall back to mock for demo users.
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [activeCompany, setActiveCompanyState] = useState<Company | null>(null)
  const [viewMode, setViewModeState] = useState<'accountant' | 'client'>('client')

  // Loading timeout tracking
  const [loadingStartTime] = useState(() => Date.now())
  const [loadingTime, setLoadingTime] = useState(0)

  // Update loading time every second
  useEffect(() => {
    if (currentUser) return // Stop timer when user is loaded

    const interval = setInterval(() => {
      setLoadingTime(Date.now() - loadingStartTime)
    }, 1000)

    return () => clearInterval(interval)
  }, [currentUser, loadingStartTime])

  // Initialize user from auth when available
  useEffect(() => {
    if (authLoading) return // Wait for auth to load

    if (authUser) {
      // Real user from database
      setCurrentUser(authUser)
      // Tryb wybrany wcześniej przełącznikiem trybów (zapamiętany osobno dla tego konta), a bez wyboru:
      // księgowa → Panel księgowej, klient → Panel klienta. Księgowa bez własnej firmy zawsze w trybie księgowej
      // (BUG-003: wcześniej wspólny zapis trybu w przeglądarce dawał jej Panel klienta). Reguły: lib/auth/landing.ts
      setViewModeState(defaultViewMode(authUser, readViewMode(authUser.id)))
    } else if (initialUserId) {
      // Mock user for demo
      const mockUser = mockUsers.find(u => u.id === initialUserId) || mockUsers[0]
      setCurrentUser(mockUser)
    } else {
      // Fallback to first mock user
      setCurrentUser(mockUsers[0])
    }
  }, [authUser, authLoading, userType, initialUserId])

  // Dla konta z bazy lista firm jest pusta, dopóki nie przyjdzie odpowiedź serwera. Inaczej przez chwilę
  // widać stare firmy zapamiętane w przeglądarce (np. usunięte) i mogłaby zostać wybrana firma bez dostępu.
  const [dbCompaniesLoadedFor, setDbCompaniesLoadedFor] = useState<string | null>(null)
  const waitingForDbCompanies = !!authUser && !!currentUser && dbCompaniesLoadedFor !== currentUser.id

  // Get companies for current user (or empty array if no user yet)
  const allUserCompanies = currentUser && !waitingForDbCompanies ? getUserCompanies(currentUser.id) : []
  // Tryb księgowej: w „Zmień firmę” tylko firmy, w których osoba jest księgową. Gdy wybrana firma
  // nie jest wśród nich (np. przełączenie na Trybie księgowej w swojej firmie), efekt niżej od razu
  // wybiera pierwszą firmę księgowej – bez przeładowań strony.
  const userCompanies = companiesForViewMode(allUserCompanies, viewMode, authUser ? currentUser : null)

  // Get role from store (which includes DB company_users)
  const activeRole = activeCompany && currentUser ? getUserRoleInCompany(currentUser.id, activeCompany.id) : null

  // Load companies from database on mount and user change
  useEffect(() => {
    if (currentUser) {
      const userId = currentUser.id
      let done = false
      const finish = () => {
        if (done) return
        done = true
        setDbCompaniesLoadedFor(userId)
      }
      loadUserCompaniesFromDb(userId).finally(finish)
      // Zabezpieczenie: gdy serwer długo nie odpowiada, nie trzymamy ekranu ładowania w nieskończoność
      const timer = setTimeout(finish, 15000)
      return () => clearTimeout(timer)
    }
  }, [currentUser, loadUserCompaniesFromDb])

  // Initialize active company when userCompanies changes
  // Najpierw zapamiętana w przeglądarce firma (jeśli nadal jest dostęp), dopiero potem pierwsza z listy.
  // Firma z linku w powiadomieniu (?firma=<id>): odczytana raz, gdy lista firm jest już z serwera.
  // undefined = jeszcze nie sprawdzono adresu, null = brak albo już obsłużona.
  const urlCompanyRef = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (userCompanies.length > 0) {
      if (urlCompanyRef.current === undefined) {
        try {
          const { companyId, cleanUrl } = takeCompanyFromUrl(window.location.href)
          urlCompanyRef.current = companyId
          if (companyId) window.history.replaceState(window.history.state, '', cleanUrl)
        } catch {
          urlCompanyRef.current = null
        }
      }
      const wanted = urlCompanyRef.current
      if (wanted) {
        urlCompanyRef.current = null
        const target = userCompanies.find(c => c.id === wanted)
        if (target) {
          if (target !== activeCompany) setActiveCompanyState(target)
          if (currentUser) writeActiveCompanyId(currentUser.id, target.id)
          return
        }
        // Firma z powiadomienia jest moja, ale nie jako księgowej: przechodzimy do Trybu użytkownika (bez zapisu)
        const own = allUserCompanies.find(c => c.id === wanted)
        if (own) {
          setViewModeState('client')
          setActiveCompanyState(own)
          if (currentUser) writeActiveCompanyId(currentUser.id, own.id)
          return
        }
        toast.error('Nie masz dostępu do firmy, której dotyczy to powiadomienie. Poproś jej właściciela o dostęp.')
      }
    }
    if (userCompanies.length > 0 && !activeCompany) {
      setActiveCompanyState(pickActiveCompany(userCompanies, currentUser ? readActiveCompanyId(currentUser.id) : null))
    } else if (userCompanies.length > 0 && activeCompany) {
      // Check if active company is still in the list
      const stillExists = userCompanies.find(c => c.id === activeCompany.id)
      if (!stillExists) {
        setActiveCompanyState(
          pickActiveCompany(userCompanies, currentUser ? readActiveCompanyId(currentUser.id) : null),
        )
      } else if (
        stillExists !== activeCompany &&
        (stillExists.legal_form !== activeCompany.legal_form ||
          stillExists.tax_form !== activeCompany.tax_form ||
          stillExists.accounting_records !== activeCompany.accounting_records ||
          stillExists.ryczalt_rate !== activeCompany.ryczalt_rate)
      ) {
        // Po zmianie formy prawnej / opodatkowania (np. w „Moi klienci”) – świeże dane do menu i kafelków
        setActiveCompanyState(stillExists)
      }
    } else if (userCompanies.length === 0) {
      setActiveCompanyState(null)
    }
  }, [userCompanies, allUserCompanies, activeCompany, currentUser])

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
        setViewModeState('accountant')
      } else {
        setViewModeState('client')
      }
    }
  }, [authUser, currentUser, userCompanies, getUserRoleInCompany])

  // Wejście superadmina w firmę, której nie jest członkiem: dziennik z powodem zapisuje okno
  // components/nimda/support-access-dialog.tsx (regulamin § 10a).

  const setViewMode = useCallback((mode: 'accountant' | 'client', opts?: { persist?: boolean }) => {
    setViewModeState(mode)
    if (opts?.persist !== false) writeViewMode(mode)
  }, [])

  const activeIdRef = useRef<string | null>(null)
  activeIdRef.current = activeCompany?.id ?? null
  const setActiveCompany = useCallback(
    (company: Company) => {
      if (activeIdRef.current && activeIdRef.current !== company.id && !confirmLosingWork()) return
      setActiveCompanyState(company)
      if (currentUser) writeActiveCompanyId(currentUser.id, company.id)
    },
    [currentUser],
  )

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
    const handleRetry = () => {
      window.location.reload()
    }

    return (
      <DiagnosticLoadingScreen
        authUser={authUser}
        authLoading={authLoading}
        userType={userType}
        currentUser={currentUser}
        userCompanies={userCompanies}
        loadingTime={loadingTime}
        onRetry={handleRetry}
        onLogout={logout}
      />
    )
  }

  // Po odświeżeniu strony lista firm i zapamiętana firma wczytują się chwilę. W tym czasie ekran ładowania,
  // a nie komunikat „Brak aktywnej firmy” i menu bez modułów. Ten komunikat zostaje tylko dla konta,
  // które po wczytaniu naprawdę nie ma żadnej firmy.
  if (waitingForDbCompanies || (userCompanies.length > 0 && !activeCompany)) {
    return <MiskaLoadingScreen />
  }

  return (
    <AppContext.Provider
      value={{
        currentUser,
        activeCompany,
        setActiveCompany,
        userCompanies,
        activeRole: activeRole ?? null,
        viewMode,
        setViewMode,
        switchUser,
        refreshCompanies,
      }}
    >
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

/** Jak useApp, ale bez błędu poza AppProvider (np. panel superadmina) – wtedy null. */
export function useAppOptional() {
  return useContext(AppContext)
}
