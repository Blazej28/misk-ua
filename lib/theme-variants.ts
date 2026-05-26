/**
 * Theme variants for testing different color schemes
 * This is a developer/testing feature to compare UI designs
 */

export type ThemeVariant =
  | "current"
  | "premium-navy-gold"
  | "modern-blue-teal"
  | "elegant-green-navy"

export const THEME_STORAGE_KEY = "superksiegowa-theme-variant"

export const themeVariants: {
  id: ThemeVariant
  label: string
  description: string
}[] = [
  {
    id: "current",
    label: "Aktualna",
    description: "Obecna kolorystyka aplikacji"
  },
  {
    id: "premium-navy-gold",
    label: "Opcja 1",
    description: "Granat + złoto + krem"
  },
  {
    id: "modern-blue-teal",
    label: "Opcja 2",
    description: "Niebieski + turkus + biały"
  },
  {
    id: "elegant-green-navy",
    label: "Opcja 3",
    description: "Zieleń + granat + złamana biel"
  }
]

export function getThemeVariant(): ThemeVariant {
  if (typeof window === 'undefined') return 'current'
  const stored = localStorage.getItem(THEME_STORAGE_KEY)
  if (stored && themeVariants.some(t => t.id === stored)) {
    return stored as ThemeVariant
  }
  return 'current'
}

export function setThemeVariant(variant: ThemeVariant): void {
  if (typeof window === 'undefined') return
  localStorage.setItem(THEME_STORAGE_KEY, variant)
}

export function getThemeClass(variant: ThemeVariant): string {
  return `theme-${variant}`
}
