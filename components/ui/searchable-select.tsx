'use client'

import * as React from 'react'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { matchesSearch } from '@/lib/search-text'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command'

export interface SearchableOption {
  value: string
  label: string
  /** Dodatkowy tekst przeszukiwany obok etykiety (np. numer umowy, NIP) */
  keywords?: string
  /** Opcja widoczna zawsze, także przy wpisanym zapytaniu (wtedy pod trafieniami), np. „+ Dodaj projekt…” */
  pinned?: boolean
  /** Znaczek przed etykietą (np. kolorowa kropka kategorii), też w zamkniętym polu */
  icon?: React.ReactNode
  /** Etykieta szara (np. „Bez kategorii”) */
  muted?: boolean
  className?: string
  style?: React.CSSProperties
}

/**
 * Lista wyboru z polem wyszukiwania: szuka po dowolnym fragmencie nazwy,
 * bez rozróżniania wielkości liter i polskich znaków (jak filtr w Excelu).
 */
export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = 'Wybierz…',
  searchPlaceholder = 'Szukaj…',
  emptyText = 'Nic nie znaleziono',
  className,
  contentClassName,
  disabled = false,
  'aria-label': ariaLabel,
  onCreate,
  createLabel = 'Dodaj nowy',
  header,
}: {
  options: SearchableOption[]
  value: string
  /** query = tekst wpisany w wyszukiwarkę w chwili wyboru */
  onChange: (value: string, query: string) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  /** Klasy przycisku (rozmiar, kolory) */
  className?: string
  contentClassName?: string
  disabled?: boolean
  'aria-label'?: string
  /** Gdy podane: stały przycisk „+ …” na dole listy (zawsze widoczny, bez przewijania); dostaje wpisany tekst */
  onCreate?: (query: string) => void
  createLabel?: string
  /** Dodatkowy pasek pod polem wyszukiwania (np. filtr działów cennika) */
  header?: React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  // Podświetlona pozycja listy; po najechaniu na „+ Dodaj…” zdejmujemy ją, żeby nie świeciły się dwie naraz
  const [highlighted, setHighlighted] = React.useState('')
  const selected = options.find(o => o.value === value)

  // Przy wpisanym zapytaniu najpierw trafienia (Enter wybiera pierwsze), potem opcje stałe
  const shown = React.useMemo(() => {
    if (!query.trim()) return options
    return [
      ...options.filter(o => !o.pinned && matchesSearch([o.label, o.keywords], query)),
      ...options.filter(o => o.pinned),
    ]
  }, [options, query])
  const anyMatch = shown.some(o => !o.pinned)

  return (
    <Popover
      open={open}
      onOpenChange={o => {
        setOpen(o)
        if (!o) setQuery('')
      }}
    >
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          onClick={e => e.stopPropagation()}
          className={cn(
            'flex h-9 w-full min-w-0 items-center justify-between gap-1 rounded-md border bg-background px-2 text-left text-sm transition-colors hover:border-primary/40 hover:bg-hover focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50',
            className,
          )}
        >
          <span
            className={cn('flex min-w-0 items-center gap-2', (!selected || selected.muted) && 'text-muted-foreground')}
          >
            {selected?.icon}
            <span className="min-w-0 truncate">{selected ? selected.label : placeholder}</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={cn(
          'w-[max(var(--radix-popover-trigger-width),16rem)] max-w-[calc(100vw-2rem)] p-0',
          contentClassName,
        )}
        onClick={e => e.stopPropagation()}
      >
        <Command shouldFilter={false} value={highlighted} onValueChange={setHighlighted}>
          <CommandInput autoFocus placeholder={searchPlaceholder} value={query} onValueChange={setQuery} />
          {header}
          <CommandList>
            {!anyMatch && query.trim() && (
              <div className="py-3 text-center text-sm text-muted-foreground">{emptyText}</div>
            )}
            {shown.map(o => (
              <CommandItem
                key={o.value || '__empty__'}
                value={o.value || '__empty__'}
                className={o.className}
                style={o.style}
                onSelect={() => {
                  setOpen(false)
                  setQuery('')
                  onChange(o.value, query.trim())
                }}
              >
                <Check className={cn('h-4 w-4', o.value === value ? 'opacity-100' : 'opacity-0')} />
                {o.icon}
                <span className={cn('min-w-0 break-words', o.muted && 'text-muted-foreground')}>{o.label}</span>
              </CommandItem>
            ))}
          </CommandList>
          {onCreate && (
            <button
              type="button"
              className="flex w-full min-w-0 items-center gap-2 border-t px-3 py-2.5 text-left text-sm font-medium text-primary transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none"
              onMouseEnter={() => setHighlighted('')}
              onFocus={() => setHighlighted('')}
              onClick={() => {
                const q = query.trim()
                setOpen(false)
                setQuery('')
                onCreate(q)
              }}
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="min-w-0 truncate">
                {createLabel}
                {query.trim() ? ` „${query.trim()}”` : ''}
              </span>
            </button>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  )
}
