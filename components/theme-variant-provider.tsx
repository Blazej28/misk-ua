'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { 
  type ThemeVariant, 
  THEME_STORAGE_KEY, 
  getThemeVariant, 
  setThemeVariant as saveThemeVariant,
  getThemeClass 
} from '@/lib/theme-variants'

interface ThemeVariantContextValue {
  variant: ThemeVariant
  setVariant: (variant: ThemeVariant) => void
  isNimda: boolean
}

const ThemeVariantContext = createContext<ThemeVariantContextValue | null>(null)

export function useThemeVariant() {
  const context = useContext(ThemeVariantContext)
  // Return default values if not in provider (e.g., during static generation)
  if (!context) {
    return {
      variant: 'current' as ThemeVariant,
      setVariant: () => {},
      isNimda: false
    }
  }
  return context
}

interface ThemeVariantProviderProps {
  children: ReactNode
}

export function ThemeVariantProvider({ children }: ThemeVariantProviderProps) {
  const [variant, setVariantState] = useState<ThemeVariant>('current')
  const [mounted, setMounted] = useState(false)
  const pathname = usePathname()
  
  // Check if we're in NIMDA routes
  const isNimda = pathname?.startsWith('/nimda') ?? false
  
  // Load theme from localStorage on mount
  useEffect(() => {
    setMounted(true)
    const stored = getThemeVariant()
    setVariantState(stored)
  }, [])
  
  // Apply theme class to document
  useEffect(() => {
    if (!mounted) return
    
    // For NIMDA, always use current theme
    const effectiveVariant = isNimda ? 'current' : variant
    
    // Remove all theme classes
    document.documentElement.classList.remove(
      'theme-current',
      'theme-premium-navy-gold',
      'theme-modern-blue-teal',
      'theme-elegant-green-navy'
    )
    
    // Add the current theme class
    document.documentElement.classList.add(getThemeClass(effectiveVariant))
  }, [variant, isNimda, mounted])
  
  const setVariant = (newVariant: ThemeVariant) => {
    setVariantState(newVariant)
    saveThemeVariant(newVariant)
  }
  
  // Prevent hydration mismatch by not rendering until mounted
  if (!mounted) {
    return <>{children}</>
  }
  
  return (
    <ThemeVariantContext.Provider value={{ variant, setVariant, isNimda }}>
      {children}
    </ThemeVariantContext.Provider>
  )
}
