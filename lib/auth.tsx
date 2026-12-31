'use client'

import { sameFlags } from '@/lib/feature-flags/core'
import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { mockUsers, getUserCompanies } from './mock-data'
import type { User } from './types'
import { disablePush } from './push/client'
import { installSessionExpiryHandler, isPublicPage, loginUrlFor } from './auth/session-expiry'
import { bindViewModeUser } from './view-mode'
import { clearAnnex1Drafts } from '@/lib/hr/legalization/annex1-drafts'
import { clearAllAnalyses } from './file-analysis/saved'
import { resetSessionMemory } from './session-reset'
import { defaultViewMode } from './auth/landing'

/**
 * Logowanie SuperKsięgowej.
 *
 * - Konta z bazy: hasło sprawdza serwer (/api/auth/login, bcrypt), który ustawia
 *   podpisane ciasteczko HttpOnly. Hash hasła nie trafia do przeglądarki.
 * - Konta demo (mock-data) i hasło 12345678 działają tylko, gdy
 *   NEXT_PUBLIC_DEMO_MODE=true.
 * - "Zapamiętaj mnie": sesja przeglądarki / 1 dzień / 30 dni.
 */

export type RememberOption = 'session' | '1d' | '30d'

export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true'
const DEMO_PASSWORD = '12345678'

const LS_USER = 'auth_user_id'
const LS_SOURCE = 'auth_user_source'
const LS_EXPIRES = 'auth_expires_at'

/** Wynik logowania; przy drugim kroku (2FA / klucz dostępu) serwer podaje dostępne sposoby i opcje dla urządzenia. */
export interface LoginResult {
  success: boolean
  error?: string
  code?: string
  methods?: { totp: boolean; passkey: boolean }
  passkeyOptions?: unknown
}

interface AuthContextType {
  isAuthenticated: boolean
  isLoading: boolean
  currentUser: User | null
  userType: 'accountant' | 'client' | null
  login: (
    email: string,
    password: string,
    remember?: RememberOption,
    code?: string,
    passkey?: unknown,
  ) => Promise<LoginResult>
  logout: () => void
  clearSession: () => void
  /** Ponownie czyta sesję z serwera (np. po „Zostań księgową tej firmy”), żeby przełącznik trybów od razu się zmienił. */
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | null>(null)

function storage(remember: RememberOption): Storage {
  return remember === 'session' ? window.sessionStorage : window.localStorage
}

function readStored(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function clearStored() {
  try {
    for (const s of [window.localStorage, window.sessionStorage]) {
      s.removeItem(LS_USER)
      s.removeItem(LS_SOURCE)
      s.removeItem(LS_EXPIRES)
    }
  } catch {
    /* prywatne okno */
  }
}

function toUser(u: Partial<User> & { id: string; avatar?: string | null; has_companies?: boolean }): User {
  return {
    has_companies: u.has_companies,
    company_accountant: u.company_accountant,
    accountant_company_ids: u.accountant_company_ids,
    client_companies: u.client_companies,
    has_personal: u.has_personal,
    is_demo: u.is_demo,
    features: u.features,
    protocol_writer: u.protocol_writer,
    investor: u.investor,
    service_operator: u.service_operator,
    service_company_id: u.service_company_id ?? null,
    preview_by: u.preview_by ?? null,
    superAdminNeeds2fa: u.superAdminNeeds2fa === true,
    id: u.id,
    email: u.email ?? '',
    name: u.name ?? '',
    role: u.role as User['role'],
    phone: u.phone,
    avatar: u.avatar,
    created_at: u.created_at ?? '',
    updated_at: u.updated_at ?? '',
  } as User
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      const source = readStored(LS_SOURCE)
      const savedId = readStored(LS_USER)
      const expires = Number(readStored(LS_EXPIRES) ?? 0)

      if (source === 'mock' && savedId && DEMO_MODE && (!expires || expires > Date.now())) {
        const user = mockUsers.find(u => u.id === savedId)
        if (user) {
          bindViewModeUser(user.id)
          setCurrentUser(user)
        }
        setIsLoading(false)
        return
      }

      // Konto z bazy: źródłem prawdy jest ciasteczko sesji na serwerze
      try {
        const res = await fetch('/api/auth/session', { cache: 'no-store' })
        if (res.ok) {
          const { user } = await res.json()
          if (user) {
            bindViewModeUser(user.id)
            setCurrentUser(toUser(user))
            setIsLoading(false)
            return
          }
        }
      } catch {
        /* offline */
      }
      if (savedId) clearStored()
      setIsLoading(false)
    }
    load()
  }, [])

  // Wygasła sesja: automatycznie na logowanie i z powrotem na tę samą stronę (lib/auth/session-expiry.ts)
  const userRef = useRef<User | null>(null)
  userRef.current = currentUser
  useEffect(
    () =>
      installSessionExpiryHandler({
        isActive: () => !!userRef.current && readStored(LS_SOURCE) !== 'mock',
        onExpired: () => {
          clearStored()
          const { pathname, search } = window.location
          if (isPublicPage(pathname)) {
            setCurrentUser(null)
            return
          }
          window.location.replace(loginUrlFor(pathname, search, true))
        },
      }),
    [],
  )

  // Historia logowań: dopóki aplikacja jest otwarta i widoczna, co 2 min odświeżamy czas sesji
  const heartbeatUserId = currentUser?.id ?? null
  useEffect(() => {
    if (!heartbeatUserId || readStored(LS_SOURCE) === 'mock') return
    let last = 0
    const beat = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return
      last = Date.now()
      fetch('/api/auth/heartbeat', { method: 'POST', cache: 'no-store' }).catch(() => undefined)
    }
    beat()
    const timer = window.setInterval(beat, 120_000)
    document.addEventListener('visibilitychange', beat)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', beat)
    }
  }, [heartbeatUserId])

  // Typ konta do diagnostyki: tryb startowy bez zapamiętanego wyboru (lib/auth/landing.ts)
  const userType = currentUser ? defaultViewMode(currentUser, null) : null

  const login = useCallback(
    async (
      email: string,
      password: string,
      remember: RememberOption = 'session',
      code?: string,
      passkey?: unknown,
    ): Promise<LoginResult> => {
      const cleanEmail = email.trim().toLowerCase()
      let serverError: Omit<LoginResult, 'success'> | null = null

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password,
            remember,
            ...(code ? { code } : {}),
            ...(passkey ? { passkey } : {}),
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok && data.user) {
          const user = toUser(data.user)
          clearStored()
          const s = storage(remember)
          s.setItem(LS_USER, user.id)
          s.setItem(LS_SOURCE, 'database')
          s.setItem(LS_EXPIRES, String(data.expiresAt ?? ''))
          bindViewModeUser(user.id)
          setCurrentUser(user)
          return { success: true }
        }
        // Serwer niedostępny (np. wstrzymany hosting, błąd 5xx, odpowiedź nie-JSON): nie udajemy złego hasła
        serverError = {
          error:
            data.error ??
            (res.status === 401 || res.status === 400
              ? undefined
              : `Сервер тимчасово недоступний. Спробуйте за кілька хвилин. (${res.status})`),
          code: data.code,
          ...(data.methods ? { methods: data.methods } : {}),
          ...(data.passkey_options ? { passkeyOptions: data.passkey_options } : {}),
        }
        if (
          res.status === 429 ||
          data.code === 'no_company' ||
          data.code === 'weak_password' ||
          data.code === 'totp_required' ||
          data.code === 'totp_invalid' ||
          data.code === 'passkey_unavailable'
        ) {
          return { success: false, ...serverError }
        }
      } catch {
        serverError = { error: 'Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.' }
      }

      // Konta demonstracyjne (tylko w trybie demo)
      if (DEMO_MODE) {
        const mockUser = mockUsers.find(u => u.email.toLowerCase() === cleanEmail)
        if (mockUser && mockUser.role !== 'super_admin' && password === DEMO_PASSWORD) {
          if (getUserCompanies(mockUser.id).length === 0) {
            return { success: false, error: 'Użytkownik nie ma dostępu do żadnej firmy' }
          }
          clearStored()
          const s = storage(remember)
          s.setItem(LS_USER, mockUser.id)
          s.setItem(LS_SOURCE, 'mock')
          const ttl = remember === '30d' ? 30 : remember === '1d' ? 1 : 0.5
          s.setItem(LS_EXPIRES, String(Date.now() + ttl * 86400000))
          bindViewModeUser(mockUser.id)
          setCurrentUser(mockUser)
          return { success: true }
        }
      }

      return { success: false, error: serverError?.error || 'Nieprawidłowy e-mail lub hasło', code: serverError?.code }
    },
    [],
  )

  // Nowa rola (np. Księgowa obok Właściciela/Administratora) zmienia tryby dostępne w przełączniku.
  // Podmieniamy tylko flagi z sesji, i tylko gdy się zmieniły, żeby nie przeładowywać panelu bez potrzeby.
  const refreshUser = useCallback(async () => {
    if (readStored(LS_SOURCE) === 'mock') return
    try {
      const res = await fetch('/api/auth/session', { cache: 'no-store' })
      if (!res.ok) return
      const { user } = await res.json()
      if (!user) return
      const fresh = toUser(user)
      bindViewModeUser(fresh.id)
      setCurrentUser(prev =>
        prev &&
        prev.id === fresh.id &&
        prev.company_accountant === fresh.company_accountant &&
        (prev.accountant_company_ids ?? []).join(',') === (fresh.accountant_company_ids ?? []).join(',') &&
        prev.client_companies === fresh.client_companies &&
        prev.has_companies === fresh.has_companies &&
        prev.protocol_writer === fresh.protocol_writer &&
        prev.investor === fresh.investor &&
        prev.service_operator === fresh.service_operator &&
        prev.service_company_id === fresh.service_company_id &&
        prev.superAdminNeeds2fa === fresh.superAdminNeeds2fa &&
        prev.role === fresh.role &&
        sameFlags(prev.features, fresh.features)
          ? prev
          : fresh,
      )
    } catch {
      /* offline: przełącznik zmieni się po odświeżeniu strony */
    }
  }, [])

  const clearSession = useCallback(() => {
    setCurrentUser(null)
    bindViewModeUser(null)
    clearStored()
    clearAllAnalyses()
    clearAnnex1Drafts()
    resetSessionMemory()
    fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
  }, [])

  const logout = useCallback(() => {
    // najpierw odpinamy powiadomienia tej przeglądarki (potrzebna jeszcze sesja), potem wylogowanie
    setCurrentUser(null)
    bindViewModeUser(null)
    clearStored()
    clearAllAnalyses()
    clearAnnex1Drafts()
    resetSessionMemory()
    // Najwyżej 1,5 s na odpięcie powiadomień, żeby wylogowanie nie czekało na wolny serwer push
    Promise.race([disablePush(), new Promise(r => setTimeout(r, 1500))])
      .catch(() => undefined)
      .then(() => fetch('/api/auth/logout', { method: 'POST' }))
      .catch(() => undefined)
      // Pełne przeładowanie: w pamięci karty nie zostaje nic po poprzedniej osobie (audyt SEC-20)
      .finally(() => {
        if (window.location.pathname === '/login') window.location.reload()
        else window.location.assign('/login')
      })
  }, [])

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: !!currentUser,
        isLoading,
        currentUser,
        userType,
        login,
        logout,
        clearSession,
        refreshUser,
      }}
    >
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
