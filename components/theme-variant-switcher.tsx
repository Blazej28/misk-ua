'use client'

import { useThemeVariant } from './theme-variant-provider'
import { themeVariants, type ThemeVariant } from '@/lib/theme-variants'
import { Palette } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface ThemeVariantSwitcherProps {
  /** Compact mode for topbar/header use */
  compact?: boolean
  /** Show label text */
  showLabel?: boolean
}

export function ThemeVariantSwitcher({ compact = false, showLabel = true }: ThemeVariantSwitcherProps) {
  const { variant, setVariant, isNimda } = useThemeVariant()
  
  // Don't show in NIMDA routes
  if (isNimda) {
    return null
  }
  
  if (compact) {
    return (
      <div className="theme-switcher-sidebar flex flex-col gap-1.5 p-2 rounded-lg bg-white/5 border border-white/10">
        <span className="theme-switcher-label text-[10px] uppercase tracking-wider text-sidebar-foreground/50 font-medium">
          Motyw testowy
        </span>
        <Select value={variant} onValueChange={(v) => setVariant(v as ThemeVariant)}>
          <SelectTrigger className="h-8 w-full text-xs bg-transparent border-white/10 text-sidebar-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {themeVariants.map((theme) => (
              <SelectItem key={theme.id} value={theme.id} className="text-xs">
                {theme.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    )
  }
  
  return (
    <div className="flex flex-col gap-1.5">
      {showLabel && (
        <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
          <Palette className="h-3.5 w-3.5" />
          Motyw testowy
        </span>
      )}
      <div className="flex gap-1 p-1 bg-muted/50 rounded-lg">
        {themeVariants.map((theme) => (
          <button
            key={theme.id}
            onClick={() => setVariant(theme.id)}
            className={`
              px-2.5 py-1.5 text-xs rounded-md transition-all
              ${variant === theme.id 
                ? 'bg-background text-foreground shadow-sm font-medium' 
                : 'text-muted-foreground hover:text-foreground hover:bg-background/50'
              }
            `}
            title={theme.description}
          >
            {theme.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Floating version for login page */
export function ThemeVariantSwitcherFloating() {
  const { variant, setVariant, isNimda } = useThemeVariant()
  
  // Don't show in NIMDA routes
  if (isNimda) {
    return null
  }
  
  return (
    <div className="fixed top-4 right-4 z-50 bg-background/95 backdrop-blur border rounded-lg shadow-lg p-3">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
          <Palette className="h-3.5 w-3.5" />
          Motyw testowy
        </span>
        <div className="flex gap-1">
          {themeVariants.map((theme) => (
            <button
              key={theme.id}
              onClick={() => setVariant(theme.id)}
              className={`
                px-2 py-1 text-xs rounded transition-all
                ${variant === theme.id 
                  ? 'bg-primary text-primary-foreground font-medium' 
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
                }
              `}
              title={theme.description}
            >
              {theme.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
