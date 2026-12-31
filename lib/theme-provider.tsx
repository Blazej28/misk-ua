'use client'

import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/lib/auth'

type Theme = 'light' | 'dark' | 'system'

interface ThemeContextType {
  theme: Theme
  resolvedTheme: 'light' | 'dark'
  setTheme: (theme: Theme) => Promise<void>
  isLoading: boolean
  /** Motyw stron publicznych (Funkcje, Samouczki, strona główna…), wybierany w ich menu. */
  siteTheme: 'light' | 'dark'
  setSiteTheme: (theme: 'light' | 'dark') => void
}

const ThemeContext = createContext<ThemeContextType | null>(null)

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** Strony logowania, rejestracji i dokumenty prawne: zawsze jasne, niezależnie od motywu systemu i panelu. */
const PUBLIC_LIGHT_PREFIXES = [
  '/login',
  '/register',
  '/start',
  '/polityka-prywatnosci',
  '/regulamin',
  '/umowa-powierzenia',
]

/**
 * Strony publiczne z menu „Funkcje · Księgowi · Firmy …”: mają własny przełącznik jasny/ciemny w menu
 * (domyślnie jasny), niezależny od motywu wybranego w programie.
 */
const PUBLIC_SITE_PREFIXES = ['/welcome', '/o-nas', '/demo', '/funktsii', '/instruktsii']

/** Klucz w przeglądarce dla motywu stron publicznych (osobny od motywu programu). */
export const SITE_THEME_STORAGE = 'misk-site-theme'

export function isPublicSitePath(pathname: string | null, loggedIn: boolean): boolean {
  if (!pathname) return false
  if (pathname === '/') return !loggedIn
  return PUBLIC_SITE_PREFIXES.some(p => pathname === p || pathname.startsWith(`${p}/`))
}

export function isPublicLightPath(pathname: string | null, _loggedIn: boolean): boolean {
  if (!pathname) return false
  return PUBLIC_LIGHT_PREFIXES.some(p => pathname === p || pathname.startsWith(`${p}/`))
}

function applyTheme(theme: Theme, override: 'light' | 'dark' | null = null) {
  const resolved = override ?? (theme === 'system' ? getSystemTheme() : theme)

  if (resolved === 'dark') {
    document.documentElement.classList.add('dark')
  } else {
    document.documentElement.classList.remove('dark')
  }

  return resolved
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { currentUser } = useAuth()
  const pathname = usePathname()
  const loggedIn = !!currentUser?.id
  const forceLight = isPublicLightPath(pathname, loggedIn)
  const onSite = isPublicSitePath(pathname, loggedIn)
  const [siteTheme, setSiteThemeState] = useState<'light' | 'dark'>('light')
  const override: 'light' | 'dark' | null = forceLight ? 'light' : onSite ? siteTheme : null
  const [theme, setThemeState] = useState<Theme>('light')
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light')
  const [isLoading, setIsLoading] = useState(true)

  // Motyw stron publicznych zapisany w tej przeglądarce
  useEffect(() => {
    try {
      const v = localStorage.getItem(SITE_THEME_STORAGE)
      if (v === 'light' || v === 'dark') setSiteThemeState(v)
    } catch {
      /* brak dostępu do pamięci przeglądarki */
    }
  }, [])

  // Load theme from user preferences or localStorage
  useEffect(() => {
    const loadTheme = async () => {
      let savedTheme: Theme = 'light'

      // First check localStorage for immediate apply
      const localTheme = localStorage.getItem('theme') as Theme | null
      if (localTheme && ['light', 'dark', 'system'].includes(localTheme)) {
        savedTheme = localTheme
      }

      // If user is logged in, fetch from database
      if (currentUser?.id) {
        try {
          const response = await fetch(`/api/user/theme?userId=${currentUser.id}`)
          if (response.ok) {
            const data = await response.json()
            if (data.theme && ['light', 'dark', 'system'].includes(data.theme)) {
              savedTheme = data.theme
              localStorage.setItem('theme', savedTheme)
            }
          }
        } catch (error) {
          console.error('Failed to load theme from server:', error)
        }
      }

      setThemeState(savedTheme)
      setIsLoading(false)
    }

    loadTheme()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id])

  // Zmiana strony (np. z logowania do panelu) przełącza między wymuszonym jasnym a motywem użytkownika
  useEffect(() => {
    if (isLoading) return
    setResolvedTheme(applyTheme(theme, override))
  }, [override, theme, isLoading])

  // Listen for system theme changes
  useEffect(() => {
    if (theme !== 'system' || override) return

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')

    const handleChange = () => {
      const resolved = applyTheme('system')
      setResolvedTheme(resolved)
    }

    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [theme, override])

  const setTheme = useCallback(
    async (newTheme: Theme) => {
      setThemeState(newTheme)
      const resolved = applyTheme(newTheme, override)
      setResolvedTheme(resolved)
      localStorage.setItem('theme', newTheme)

      // Save to database if user is logged in
      if (currentUser?.id) {
        try {
          await fetch('/api/user/theme', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: currentUser.id, theme: newTheme }),
          })
        } catch (error) {
          console.error('Failed to save theme to server:', error)
        }
      }
    },
    [currentUser?.id, override],
  )

  const setSiteTheme = useCallback((next: 'light' | 'dark') => {
    setSiteThemeState(next)
    try {
      localStorage.setItem(SITE_THEME_STORAGE, next)
    } catch {
      /* brak dostępu do pamięci przeglądarki */
    }
  }, [])

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, isLoading, siteTheme, setSiteTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)
  // Return default values if not in provider (e.g., during static generation)
  if (!context) {
    return {
      theme: 'system' as Theme,
      resolvedTheme: 'light' as 'light' | 'dark',
      setTheme: async () => {},
      isLoading: false,
      siteTheme: 'light' as 'light' | 'dark',
      setSiteTheme: () => {},
    }
  }
  return context
}
