'use client'

import { useEffect, useState } from 'react'
import { Bookmark, BookmarkPlus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { viewFromSearch, MAX_VIEW_NAME, type SavedListView, type SavedViewList } from '@/lib/saved-views/core'

/**
 * Przycisk „Widoki” nad listą: zapisane zestawy filtrów (zakładka, miesiąc, status, szukaj…) jednym kliknięciem.
 * „Zapisz bieżący widok” bierze filtry z adresu strony; wybór widoku woła onApply z nową zakładką i filtrami.
 */
export function SavedViewsButton({
  list,
  allowed,
  onApply,
}: {
  list: SavedViewList
  allowed: readonly string[]
  onApply: (view: SavedListView) => void
}) {
  const [open, setOpen] = useState(false)
  const [views, setViews] = useState<SavedListView[] | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || views) return
    fetch(`/api/saved-views?list=${list}`)
      .then(r => (r.ok ? r.json() : { views: [] }))
      .then(j => setViews(j.views ?? []))
      .catch(() => setViews([]))
  }, [open, views, list])

  const save = async () => {
    const n = name.trim()
    if (!n) return
    setBusy(true)
    try {
      const { tab, query } = viewFromSearch(window.location.search, allowed)
      const r = await fetch('/api/saved-views', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ list, name: n, tab, query }),
      })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j?.view) throw new Error(j?.error || 'Nie udało się zapisać widoku')
      setViews(v => [...(v ?? []).filter(x => x.id !== j.view.id), j.view])
      setName('')
      toast.success(`Zapisano widok „${j.view.name}”`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (v: SavedListView) => {
    const r = await fetch(`/api/saved-views?id=${encodeURIComponent(v.id)}`, { method: 'DELETE' })
    if (!r.ok) return toast.error('Nie udało się usunąć widoku')
    setViews(cur => (cur ?? []).filter(x => x.id !== v.id))
    toast.success(`Usunięto widok „${v.name}”`)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 bg-background/80">
          <Bookmark className="h-4 w-4" /> Widoki
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3 p-3">
        <p className="text-sm font-semibold">Zapisane widoki</p>
        {views === null ? (
          <p className="text-sm text-muted-foreground">Wczytuję…</p>
        ) : views.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Ustaw filtry listy (miesiąc, status, szukaj) i zapisz je pod nazwą – wrócisz do nich jednym kliknięciem.
          </p>
        ) : (
          <ul className="space-y-1">
            {views.map(v => (
              <li key={v.id} className="flex items-center gap-1">
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                  onClick={() => {
                    setOpen(false)
                    onApply(v)
                  }}
                >
                  {v.name}
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0 text-muted-foreground"
                  aria-label={`Usuń widok ${v.name}`}
                  onClick={() => remove(v)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex gap-2 border-t pt-3"
          onSubmit={e => {
            e.preventDefault()
            void save()
          }}
        >
          <Input
            value={name}
            onChange={e => setName(e.target.value)}
            maxLength={MAX_VIEW_NAME}
            placeholder="Nazwa, np. Nieopłacone"
            aria-label="Nazwa widoku"
            className="h-8"
          />
          <Button type="submit" size="sm" className="h-8 shrink-0 gap-1" disabled={busy || !name.trim()}>
            <BookmarkPlus className="h-4 w-4" /> Zapisz
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          Zapisuje bieżącą zakładkę i filtry. Ta sama nazwa nadpisuje widok.
        </p>
      </PopoverContent>
    </Popover>
  )
}
