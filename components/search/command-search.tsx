'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Building2, FileText, LayoutList } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { useApp } from '@/lib/context'
import { useNavModel } from '@/components/nav/use-nav-model'
import { APP_LOCALE } from '@/lib/country'
import { matchesAll, nipQuery, uniqueScreens, type InvoiceHit, type ScreenEntry } from '@/lib/search/core'

/** Ctrl+K (Cmd+K na Macu) – działa też w polu tekstowym, jak w innych programach. */
export function isSearchShortcut(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>) {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k'
}

/**
 * Wyszukiwarka Ctrl+K (od 16.12.2026): firmy (nazwa, NIP), ekrany z menu i faktury we wszystkich firmach
 * (numer, numer KSeF, NIP lub nazwa kontrahenta). Wybór faktury z innej firmy najpierw przełącza firmę.
 */
export function CommandSearch() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !isSearchShortcut(e)) return
      e.preventDefault()
      setOpen(o => !o)
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('misk:open-search', onOpen)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('misk:open-search', onOpen)
    }
  }, [])
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="overflow-hidden p-0 sm:max-w-xl" showCloseButton={false}>
        <DialogHeader className="sr-only">
          <DialogTitle>Szukaj</DialogTitle>
          <DialogDescription>Firmy, ekrany i faktury</DialogDescription>
        </DialogHeader>
        {open && <SearchPanel onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function SearchPanel({ onDone }: { onDone: () => void }) {
  const router = useRouter()
  const { userCompanies, activeCompany, setActiveCompany } = useApp()
  const nav = useNavModel()
  const [q, setQ] = useState('')
  const [invoices, setInvoices] = useState<InvoiceHit[]>([])
  const [loading, setLoading] = useState(false)

  const screens = useMemo<ScreenEntry[]>(() => {
    const list: ScreenEntry[] = []
    if (nav.viewMode === 'accountant') {
      if (nav.panelV2) {
        list.push(...nav.v2.office.map(i => ({ title: i.title, href: i.href, section: 'Panel biura' })))
        for (const s of [...nav.v2.main, ...nav.v2.more])
          list.push(...s.items.map(i => ({ title: i.title, href: i.href, section: s.title })))
      }
      list.push(...nav.accountantTopItems.map(i => ({ title: i.title, href: i.href })))
      for (const g of nav.accountantNavGroups)
        list.push(...g.items.map(i => ({ title: i.title, href: i.href, section: g.title })))
    } else {
      list.push(...nav.clientNavItems.map(i => ({ title: i.title, href: i.href })))
      for (const g of nav.clientNavGroups)
        list.push(...g.items.map(i => ({ title: i.title, href: i.href, section: g.title })))
    }
    list.push(...nav.managementNavItems.map(i => ({ title: i.title, href: i.href })))
    return uniqueScreens(list)
  }, [nav])

  const query = q.trim()
  const nip = nipQuery(query)
  const companies = useMemo(() => {
    const sorted = [...userCompanies].sort((a, b) => a.name.localeCompare(b.name, APP_LOCALE))
    if (!query) return sorted.slice(0, 6)
    return sorted
      .filter(c => matchesAll(c.name, query) || (nip && (c.nip ?? '').replace(/\D/g, '').includes(nip)))
      .slice(0, 8)
  }, [userCompanies, query, nip])
  const screenHits = useMemo(
    () => (query ? screens.filter(s => matchesAll(`${s.title} ${s.section ?? ''}`, query)).slice(0, 8) : []),
    [screens, query],
  )

  useEffect(() => {
    if (query.length < 3) {
      setInvoices([])
      return
    }
    let cancelled = false
    setLoading(true)
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : { invoices: [] }))
        .then((d: { invoices?: InvoiceHit[] }) => !cancelled && setInvoices(d.invoices ?? []))
        .catch(() => !cancelled && setInvoices([]))
        .finally(() => !cancelled && setLoading(false))
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [query])

  const companyName = (id: string) => userCompanies.find(c => c.id === id)?.name ?? ''
  const switchTo = (id: string) => {
    if (activeCompany?.id === id) return
    const c = userCompanies.find(x => x.id === id)
    if (!c) return
    setActiveCompany(c)
    toast(`Pracujesz w firmie: ${c.name}`, { duration: 1800 })
  }
  const go = (href: string, companyId?: string) => {
    if (companyId) switchTo(companyId)
    onDone()
    router.push(href)
  }
  const money = (n: number | null, cur: string | null) =>
    n == null
      ? ''
      : `${n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur ?? ''}`.trim()

  return (
    <Command shouldFilter={false} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-xs">
      <CommandInput
        value={q}
        onValueChange={setQ}
        placeholder="Szukaj firmy, ekranu, faktury (numer, NIP, kontrahent)…"
      />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>
          {loading ? 'Szukam…' : query.length < 3 ? 'Wpisz co najmniej 3 znaki.' : 'Nic nie znaleziono.'}
        </CommandEmpty>
        {companies.length > 0 && (
          <CommandGroup heading={query ? 'Firmy' : 'Firmy (Alt+↓ / Alt+↑ – następna / poprzednia)'}>
            {companies.map(c => (
              <CommandItem
                key={c.id}
                value={`firma-${c.id}`}
                onSelect={() => {
                  switchTo(c.id)
                  onDone()
                }}
              >
                <Building2 className="text-muted-foreground" />
                <span className="truncate">{c.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">
                  {c.id === activeCompany?.id ? 'wybrana' : c.nip ? `NIP ${c.nip}` : ''}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {screenHits.length > 0 && (
          <CommandGroup heading="Ekrany">
            {screenHits.map(s => (
              <CommandItem key={s.href} value={`ekran-${s.href}`} onSelect={() => go(s.href)}>
                <LayoutList className="text-muted-foreground" />
                <span className="truncate">{s.title}</span>
                {s.section && <span className="ml-auto text-xs text-muted-foreground">{s.section}</span>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {invoices.length > 0 && (
          <CommandGroup heading="Faktury">
            {invoices.map(i => (
              <CommandItem
                key={`${i.source}-${i.id}`}
                value={`faktura-${i.source}-${i.id}`}
                onSelect={() => go(i.source === 'sales' ? `/invoices/${i.id}` : `/ksef/${i.id}`, i.company_id)}
              >
                <FileText className="text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block truncate">
                    {i.number ?? 'bez numeru'} · {i.counterparty ?? ''}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {i.direction === 'sale' ? 'Sprzedaż' : 'Zakup'}
                    {i.issue_date ? ` · ${i.issue_date}` : ''}
                    {userCompanies.length > 1 ? ` · ${companyName(i.company_id)}` : ''}
                  </span>
                </span>
                <span className="ml-auto shrink-0 text-xs">{money(i.gross, i.currency)}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  )
}
