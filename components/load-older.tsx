'use client'

import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Pod listą, która pokazuje tylko najnowsze pozycje: ile widać, ile jest i przycisk po starsze. */
export function LoadOlder({
  shown,
  total,
  what,
  busy,
  onMore,
}: {
  shown: number
  /** null = są dalsze pozycje, ale bez dokładnej liczby */
  total: number | null
  /** Czego dotyczy liczba, gdy lista grupuje pozycje (np. wiadomości w rozmowach) */
  what?: string
  busy?: boolean
  onMore: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 py-3 text-sm text-muted-foreground">
      <span>
        {total === null ? `Pokazano ${shown} najnowszych${what ? ` ${what}` : ''}` : `Pokazano ${shown} z ${total}`}
      </span>
      <Button variant="outline" size="sm" onClick={onMore} disabled={busy}>
        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Wczytaj starsze
      </Button>
    </div>
  )
}
