'use client'

import { Check, Languages } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { UI_LANGUAGES } from '@/lib/i18n/core'
import { useLanguage } from '@/components/language-provider'

/** Wybór języka programu (menu, przyciski, komunikaty). Dokumenty zostają w swoim języku. */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { lang, setLang } = useLanguage()
  const current = UI_LANGUAGES.find(l => l.code === lang) ?? UI_LANGUAGES[0]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          title="Język programu"
          className={`gap-1.5 rounded-xl px-2 text-muted-foreground hover:text-foreground ${className ?? ''}`}
        >
          <Languages className="h-[18px] w-[18px]" />
          <span className="text-xs font-semibold" data-no-i18n>
            {current.short}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>Język programu</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {UI_LANGUAGES.map(l => (
          <DropdownMenuItem key={l.code} className="cursor-pointer" onClick={() => setLang(l.code)}>
            <span className="w-7 text-xs font-semibold text-muted-foreground" data-no-i18n>
              {l.short}
            </span>
            <span className="flex-1" data-no-i18n>
              {l.label}
            </span>
            {l.code === lang && <Check className="h-4 w-4" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
