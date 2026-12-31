'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useNavModel } from '@/components/nav/use-nav-model'
import { buildAddActions, DOCUMENTS_UPLOAD_EVENT } from '@/components/nav/add-actions'

/**
 * „+ Nowy” w górnym pasku na komputerze (Tryb użytkownika, od 17.12.2026): te same pozycje co „+”
 * w dolnym pasku na telefonie – dokument, faktura sprzedaży, faktura kosztowa, pytanie do MiSKi, wiadomość.
 */
export function NewMenuButton({ className }: { className?: string }) {
  const pathname = usePathname() || ''
  const nav = useNavModel()
  const tiles = [...nav.visibleTopItems, ...nav.clientNavGroups.flatMap(g => g.items)]
  const has = (href: string) => tiles.some(t => t.href === href)
  const actions = buildAddActions(has, has('/si-msk') ? '/si-msk' : null)
  if (nav.viewMode !== 'client') return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className={className} title="Dodaj dokument, fakturę albo wiadomość" data-tour="new-menu">
          <Plus className="h-4 w-4" />
          Nowy
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80" data-track-nav="naglowek">
        <DropdownMenuLabel>Dodaj</DropdownMenuLabel>
        {actions.map(a => (
          <DropdownMenuItem key={a.title} asChild className="cursor-pointer gap-3 py-2">
            <Link
              href={a.href}
              onClick={e => {
                // Ta sama strona: Next nie przeładuje jej, więc okno dodawania otwieramy zdarzeniem
                if (a.href.startsWith('/client/documents') && pathname === '/client/documents') {
                  e.preventDefault()
                  window.dispatchEvent(new Event(DOCUMENTS_UPLOAD_EVENT))
                }
              }}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <a.icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{a.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{a.hint}</span>
              </span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
