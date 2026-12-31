'use client'

// Górny pasek: 4 miejsca na skróty do ulubionych kart („+ Dodaj skrót do karty”).
// Puste miejsce → wybór karty z menu; pełne → przycisk z ikoną i nazwą. Przytrzymanie (telefon) albo ołówek (komputer) → zmiana/usunięcie.
import Link from 'next/link'
import { SETTINGS_V2 } from '@/components/nav/settings-version'
import { useEffect, useRef, useState } from 'react'
import { Check, Pencil, Plus, Search, Star, Trash2, type LucideIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useApp } from '@/lib/context'
import { matchesSearch } from '@/lib/search-text'
import { SHORTCUT_SLOTS, setShortcut, useNavShortcuts, type NavShortcut } from '@/lib/nav-shortcuts'
import { shortcutsWithDefaults } from '@/lib/nav-shortcuts-core'
import { useNavModel } from './use-nav-model'

/** Otwiera okno „Skróty do kart” (np. z menu konta). */
export const OPEN_SHORTCUTS_EVENT = 'nav:open-shortcuts'

type Item = { title: string; icon: LucideIcon; href: string }
type Group = { id: string; title: string; items: Item[] }

function useShortcutCatalog() {
  const nav = useNavModel()
  const raw: Group[] =
    nav.viewMode === 'accountant'
      ? [{ id: 'top', title: 'Najczęściej używane', items: nav.accountantTopItems }, ...nav.accountantNavGroups]
      : [{ id: 'top', title: 'Najczęściej używane', items: nav.visibleTopItems }, ...nav.clientNavGroups]
  raw.push({ id: 'mgmt', title: SETTINGS_V2 ? 'Ustawienia' : 'Zarządzanie', items: nav.managementNavItems })
  const seen = new Set<string>()
  const groups: Group[] = raw
    .map(g => ({
      id: g.id,
      title: g.title,
      items: g.items
        .filter(i => !seen.has(i.href) && !!seen.add(i.href))
        .map(({ title, icon, href }) => ({ title, icon, href })),
    }))
    .filter(g => g.items.length > 0)
  const byHref = new Map(groups.flatMap(g => g.items).map(i => [i.href, i]))
  const activeHref = nav.viewMode === 'accountant' ? nav.activeAccountantHref : nav.activeClientHref
  const preferred =
    nav.viewMode === 'accountant'
      ? ['/', '/companies', '/ksef', '/rozliczenie', '/kalendarz']
      : ['/invoices/new', '/ksef', '/invoices?tab=sales', '/invoices/bank/accounts', '/documents']
  const suggestions = [
    ...preferred.map(h => byHref.get(h)).filter((i): i is Item => !!i),
    ...(groups[0]?.items ?? []),
  ].map(({ href, title }) => ({ href, title }))
  return { groups, byHref, pathname: nav.pathname, activeHref, suggestions }
}

const isActive = (pathname: string, href: string) =>
  pathname === href || (href !== '/' && pathname.startsWith(href + '/'))

/** Osiem miejsc na skróty (co najmniej 4 zawsze w pasku). `variant="bar"` – w pasku (komputer), `"strip"` – pasek pod nagłówkiem (telefon). */
export function HeaderShortcuts({ variant, className }: { variant: 'bar' | 'strip'; className?: string }) {
  const { currentUser } = useApp()
  const shortcuts = useNavShortcuts(currentUser?.id)
  const catalog = useShortcutCatalog()
  const [editSlot, setEditSlot] = useState<number | null>(null)

  // Okno otwiera też menu konta („Skróty do kart”); słucha tylko jeden wariant, żeby nie było dwóch okien
  useEffect(() => {
    if (variant !== 'bar') return
    const open = () =>
      setEditSlot(
        Math.max(
          0,
          shortcuts.findIndex(s => !s),
        ),
      )
    window.addEventListener(OPEN_SHORTCUTS_EVENT, open)
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, open)
  }, [variant, shortcuts])

  if (!currentUser?.id) return null

  // Zawsze co najmniej 4 skróty: puste z pierwszych miejsc wypełniają podpowiedzi z menu tej osoby (17.12.2026)
  const display = shortcutsWithDefaults(shortcuts, catalog.suggestions)
  const firstEmpty = display.findIndex(x => !x.shortcut)

  return (
    <>
      {/* Pasek: zapisane skróty + jeden „+” (zamiast kilku pustych kółek); co się nie mieści, przechodzi do ukrytego
          drugiego wiersza – bez przycinania przycisku w połowie */}
      <div
        className={cn(
          variant === 'bar' ? 'flex h-9 flex-wrap items-center gap-1.5 overflow-hidden' : 'grid grid-cols-4 gap-1.5',
          className,
        )}
      >
        {display.map(({ shortcut: s, suggested }, i) =>
          !s && i !== firstEmpty ? null : (
            <ShortcutTile
              key={i}
              variant={variant}
              shortcut={s}
              suggested={suggested}
              item={s ? catalog.byHref.get(s.href) : undefined}
              active={!!s && isActive(catalog.pathname, s.href)}
              onEdit={() => setEditSlot(i)}
            />
          ),
        )}
      </div>
      {editSlot !== null && (
        <ShortcutPicker
          slot={editSlot}
          onSlot={setEditSlot}
          shortcuts={shortcuts}
          catalog={catalog}
          onClose={() => setEditSlot(null)}
        />
      )}
    </>
  )
}

function ShortcutTile({
  variant,
  shortcut,
  suggested = false,
  item,
  active,
  onEdit,
}: {
  variant: 'bar' | 'strip'
  shortcut: NavShortcut
  suggested?: boolean
  item?: Item
  active: boolean
  onEdit: () => void
}) {
  // Telefon: przytrzymanie skrótu otwiera zmianę (iPhone nie zgłasza menu kontekstowego)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressed = useRef(false)
  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  const base = variant === 'bar' ? 'h-9 rounded-xl 2xl:max-w-[150px]' : 'h-10 min-w-0 rounded-lg'

  if (!shortcut) {
    return (
      <button
        type="button"
        onClick={onEdit}
        title="Dodaj skrót do karty"
        aria-label="Dodaj skrót do karty"
        className={cn(
          base,
          'flex shrink-0 items-center justify-center border border-dashed border-border text-muted-foreground transition-colors hover:border-primary/60 hover:bg-primary/5 hover:text-primary',
          variant === 'bar' ? 'w-9' : 'w-full gap-1 text-[11px] font-medium',
        )}
      >
        <Plus className="h-4 w-4 shrink-0" />
        {variant === 'strip' && <span className="truncate">Dodaj skrót</span>}
      </button>
    )
  }

  const Icon = item?.icon ?? Star
  const title = item?.title ?? shortcut.title
  return (
    <div className={cn('group relative min-w-0', variant === 'bar' && 'shrink-0')}>
      <Link
        href={shortcut.href}
        title={suggested ? `${title} (podpowiedź – ołówek albo prawy klik zmienia skrót)` : `${title} (skrót)`}
        onPointerDown={() => {
          longPressed.current = false
          clear()
          timer.current = setTimeout(() => {
            longPressed.current = true
            onEdit()
          }, 550)
        }}
        onPointerUp={clear}
        onPointerLeave={clear}
        onPointerCancel={clear}
        onContextMenu={e => {
          e.preventDefault()
          clear()
          if (!longPressed.current) onEdit()
        }}
        onClick={e => {
          if (longPressed.current) {
            e.preventDefault()
            longPressed.current = false
          }
        }}
        className={cn(
          base,
          'flex items-center gap-1.5 border px-2 text-sm font-medium transition-colors select-none [-webkit-touch-callout:none]',
          active
            ? 'border-primary/40 bg-primary/10 text-primary'
            : 'border-border/80 bg-muted/50 text-foreground hover:bg-muted',
          variant === 'bar' ? 'justify-center max-2xl:w-9 max-2xl:px-0' : 'w-full justify-center text-[11px]',
        )}
      >
        <Icon className="h-4 w-4 shrink-0" />
        <span className={cn('truncate', variant === 'bar' && 'max-2xl:hidden')}>{title}</span>
      </Link>
      {variant === 'bar' && (
        <button
          type="button"
          onClick={onEdit}
          title="Zmień skrót"
          aria-label={`Zmień skrót: ${title}`}
          className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm hover:text-foreground group-hover:flex focus-visible:flex"
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}
    </div>
  )
}

function ShortcutPicker({
  slot,
  onSlot,
  shortcuts,
  catalog,
  onClose,
}: {
  slot: number
  onSlot: (i: number) => void
  shortcuts: NavShortcut[]
  catalog: ReturnType<typeof useShortcutCatalog>
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const current = shortcuts[slot]
  const usedElsewhere = new Map(shortcuts.map((s, i) => [s?.href, i] as const).filter(([h, i]) => h && i !== slot))
  const choose = (item: Item) => {
    // Ta sama karta w innym miejscu: przenosimy ją tutaj, żeby nie było dwóch takich samych skrótów
    const other = usedElsewhere.get(item.href)
    if (other !== undefined) setShortcut(other, null)
    setShortcut(slot, { href: item.href, title: item.title })
    onClose()
  }
  const here = catalog.activeHref ? catalog.byHref.get(catalog.activeHref) : undefined
  const groups = catalog.groups
    .map(g => ({ ...g, items: g.items.filter(i => !q.trim() || matchesSearch([i.title, g.title], q)) }))
    .filter(g => g.items.length > 0)

  return (
    <Dialog
      open
      onOpenChange={o => {
        if (!o) onClose()
      }}
    >
      <DialogContent className="flex max-h-[85dvh] flex-col gap-3 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Skróty do kart</DialogTitle>
          <DialogDescription>
            Wybierz kartę, do której często wchodzisz. Skrót pojawi się na górze ekranu, bez przewijania menu.
          </DialogDescription>
        </DialogHeader>

        {/* Osiem miejsc (pierwsze 4 zawsze widać): wybierz, które zmieniasz */}
        <div className="grid grid-cols-4 gap-1.5">
          {Array.from({ length: SHORTCUT_SLOTS }, (_, i) => {
            const s = shortcuts[i]
            const it = s ? catalog.byHref.get(s.href) : undefined
            const Icon = s ? (it?.icon ?? Star) : Plus
            return (
              <button
                key={i}
                type="button"
                onClick={() => onSlot(i)}
                className={cn(
                  'flex h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-1 text-[11px] transition-colors',
                  i === slot
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground hover:bg-muted',
                  !s && 'border-dashed',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="w-full truncate text-center">{s ? (it?.title ?? s.title) : `Miejsce ${i + 1}`}</span>
              </button>
            )
          })}
        </div>

        {current && (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
            <span className="min-w-0 truncate">
              Teraz: <b>{catalog.byHref.get(current.href)?.title ?? current.title}</b>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="shrink-0 text-red-600 hover:text-red-600"
              onClick={() => {
                setShortcut(slot, null)
                onClose()
              }}
            >
              <Trash2 className="mr-1 h-4 w-4" />
              Usuń skrót
            </Button>
          </div>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Szukaj karty…"
            aria-label="Szukaj karty"
            className="pl-9"
          />
        </div>

        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {here && !q.trim() && (
            <button
              type="button"
              onClick={() => choose(here)}
              className="mb-2 flex w-full items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-left text-sm hover:bg-primary/10"
            >
              <here.icon className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                Ta karta: <b>{here.title}</b>
              </span>
            </button>
          )}
          {groups.map(g => (
            <div key={g.id} className="mb-2">
              <div className="px-1 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {g.title}
              </div>
              {g.items.map(i => {
                const chosen = current?.href === i.href
                const other = usedElsewhere.get(i.href)
                return (
                  <button
                    key={i.href}
                    type="button"
                    onClick={() => choose(i)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted',
                      chosen && 'bg-primary/10 text-primary',
                    )}
                  >
                    <i.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{i.title}</span>
                    {other !== undefined && (
                      <span className="shrink-0 text-[11px] text-muted-foreground">w miejscu {other + 1}</span>
                    )}
                    {chosen && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                )
              })}
            </div>
          ))}
          {groups.length === 0 && (
            <p className="px-1 py-4 text-center text-sm text-muted-foreground">Nie ma takiej karty w menu.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
