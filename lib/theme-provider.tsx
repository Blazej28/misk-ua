'use client'

import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { useAuth } from '@/lib/auth'

type Theme = 'light' | 'dark' | 'system'

interface ThemeContextType {
  theme: Theme
  resolvedTheme: 'light' | 'dark'
  setTheme: (theme: Theme) => Promise<void>
  isLoading: boolean
}

const ThemeContext = createContext<ThemeContextType | null>(null)

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyTheme(theme: Theme) {
  const resolved = theme === 'system' ? getSystemTheme() : theme
  
  if (resolved === 'dark') {
    document.documentElement.classList.add('dark')
  } else {
    document.documentElement.classList.remove('dark')
  }
  
  return resolved
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { currentUser } = useAuth()
  const [theme, setThemeState] = useState<Theme>('system')
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light')
  const [isLoading, setIsLoading] = useState(true)
  
  // Load theme from user preferences or localStorage
  useEffect(() => {
    const loadTheme = async () => {
      let savedTheme: Theme = 'system'
      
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
      const resolved = applyTheme(savedTheme)
      setResolvedTheme(resolved)
      setIsLoading(false)
    }
    
    loadTheme()
  }, [currentUser?.id])
  
  // Listen for system theme changes
  useEffect(() => {
    if (theme !== 'system') return
    
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    
    const handleChange = () => {
      const resolved = applyTheme('system')
      setResolvedTheme(resolved)
    }
    
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [theme])
  
  const setTheme = useCallback(async (newTheme: Theme) => {
    setThemeState(newTheme)
    const resolved = applyTheme(newTheme)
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
  }, [currentUser?.id])
  
  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, isLoading }}>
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
      isLoading: false
    }
  }
  return context
}
