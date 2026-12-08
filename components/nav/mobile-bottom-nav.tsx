'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  Camera,
  EyeOff,
  FileText,
  HelpCircle,
  Home,
  LayoutGrid,
  Mail,
  PanelLeft,
  Pin,
  Plus,
  Receipt,
  Search,
  Sparkles,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useSidebar } from '@/components/ui/sidebar'
import { ModeSwitcher } from '@/components/mode-switcher'
import { AccountTypeSwitcher, isPersonalPath } from '@/components/personal/account-type-switcher'
import { useApp } from '@/lib/context'
import { cn } from '@/lib/utils'
import { useNavModel } from './use-nav-model'
import { PanelVersionSwitch, usePanelV2Active } from './panel-v2-nav'
import { PANEL_V1_AVAILABLE } from './use-panel-version'
import type { V2Item, V2Section } from './panel-v2'

/**
 * Nawigacja na telefonie (poniżej 768 px): dolny pasek Start / Faktury / Dodaj / MiSKA / Więcej
 * zamiast wysuwanego menu bocznego. „Więcej” to ekran z kafelkami w grupach (to samo menu co na
 * komputerze, z tymi samymi uprawnieniami i modułami), z wyszukiwarką i przypiętymi pozycjami.
 * Na koncie prywatnym zostaje dotychczasowe menu boczne (ma własną nawigację).
 */

type Tile = { title: string; icon: LucideIcon; href: string; badge?: number | null }

export const OPEN_MORE_EVENT = 'nav:open-more'
const PIN_KEY = 'nav_pinned_v1'
const DEFAULT_PINS = ['/messages', '/whatsapp', '/hr', '/invoices/offers', '/companies', '/kalendarz', '/client/documents']

/** Krótsze nazwy na kafelkach (pełna nazwa jest w podpowiedzi). */
const SHORT: Record<string, string> = {
  '/invoices/recurring': 'Cykliczne',
  '/invoices/protokoly-robot': 'Protokoły robót',
  '/invoices/offers/przetargi': 'Przetargi',
  '/invoices/price-list': 'Cennik',
  '/invoices/bank': 'Wyciągi',
  '/invoices/bank/accounts': 'Rachunki',
  '/invoices/vat': 'VAT i JPK',
  '/invoices/vat/informacje': 'VAT-UE, złe długi',
  '/client/my-accountants': 'Dostępy',
  '/hr/contracts': 'Umowy prac.',
  '/client/contracts': 'Umowy',
  '/hr/documents': 'Dok. kadrowe',
  '/hr/dokumentacja': 'BHP i badania',
  '/hr/legalizacja': 'Legalizacja',
  '/hr/attendance': 'Obecności',
  '/hr/deklaracje': 'PIT-11, PIT-4R',
  '/hr/urlopy': 'Urlopy',
  '/client/insurance': 'Polisy',
  '/client/reports': 'Zestawienia',
  '/rozliczenie': 'Rozliczenie',
  '/kalendarz': 'Terminy',
  '/tax-obligations': 'Zobowiązania',
  '/ksiegi/srodki-trwale': 'Środki trwałe i wyposażenie',
  '/ksiegowosc': 'Plan kont',
  '/ksiegowosc/rozrachunki': 'Rozrachunki',
  '/ksiegowosc/sprawozdania': 'Sprawozdania',
  '/all-documents': 'Wszystkie dok.',
  '/approvals': 'Do zatwierdz.',
}
const shortTitle = (t: Tile) => SHORT[t.href] ?? t.title

function readPins(): string[] | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(PIN_KEY) || 'null')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null
  } catch {
    return null
  }
}
function savePins(pins: string[]) {
  try {
    window.localStorage.setItem(PIN_KEY, JSON.stringify(pins))
  } catch {
    /* prywatne okno */
  }
}

export function MobileBottomNav() {
  const pathname = usePathname() || ''
  const nav = useNavModel()
  const { currentUser, viewMode, setViewMode } = useApp()
  const { setOpenMobile } = useSidebar()
  const [moreOpen, setMoreOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [focusSearch, setFocusSearch] = useState(false)

  // Zmiana strony zamyka „Więcej” i „Dodaj”
  useEffect(() => {
    setMoreOpen(false)
    setAddOpen(false)
  }, [pathname])

  // Lupa w górnym pasku otwiera „Więcej” z wyszukiwarką
  useEffect(() => {
    const open = () => {
      setFocusSearch(true)
      setMoreOpen(true)
    }
    window.addEventListener(OPEN_MORE_EVENT, open)
    return () => window.removeEventListener(OPEN_MORE_EVENT, open)
  }, [])

  const accountant = viewMode === 'accountant'
  // Panel 2.0: w „Więcej” najpierw 5 zakładek firmy, potem panel biura i pozostałe działy
  const groups: { id: string; title: string; items: Tile[] }[] = nav.panelV2
    ? [
        ...nav.v2.main.map((sec, i) => ({ id: sec.id, title: `${i + 1}. ${sec.title}`, items: sec.items })),
        { id: 'office', title: 'Panel biura – wszyscy klienci', items: nav.v2.office },
        ...nav.v2.more,
      ]
    : accountant
    ? [{ id: 'top', title: 'Biuro rachunkowe', items: nav.accountantTopItems }, ...nav.accountantNavGroups]
    : [{ id: 'top', title: 'Na skróty', items: nav.visibleTopItems }, ...nav.clientNavGroups]
  const allTiles = groups.flatMap(g => g.items)
  const has = (href: string) => allTiles.some(t => t.href === href)

  if (isPersonalPath(pathname)) return null

  const startHref = accountant ? '/' : '/client'
  const invoicesHref = has('/invoices') ? '/invoices' : null // MiSK Україна: bez KSeF
  const miskaHref = has('/si-msk') ? '/si-msk' : null
  const activeHref = accountant ? nav.activeAccountantHref : nav.activeClientHref

  const tab = (href: string) => !moreOpen && !addOpen && (href === startHref ? pathname === href : pathname === href || pathname.startsWith(href + '/'))
  const startActive = !moreOpen && !addOpen && (pathname === startHref || pathname === '/')

  const addActions: { title: string; hint: string; icon: LucideIcon; href: string }[] = [
    ...(has('/client/documents') ? [{ title: 'Zdjęcie lub plik dokumentu', hint: 'Faktura kosztowa, paragon, umowa. MiSKA odczyta dane', icon: Camera, href: '/client/documents?upload=1' }] : []),
    ...(has('/invoices') ? [{ title: 'Wystaw fakturę', hint: 'Sprzedaż, proforma, korekta', icon: Receipt, href: '/invoices/new' }] : []),
    ...(has('/invoices') ? [{ title: 'Faktura kosztowa ręcznie', hint: 'Wpisz zakup bez skanu', icon: Upload, href: '/invoices/cost' }] : []),
    ...(miskaHref ? [{ title: 'Zapytaj MiSKĘ', hint: 'Np. „Ile faktur jest po terminie?”', icon: Sparkles, href: miskaHref }] : []),
    { title: 'Nowa wiadomość', hint: 'Do księgowej lub zespołu, z plikami', icon: Mail, href: '/messages' },
  ]

  const btn = 'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 pt-1.5 text-[11px] font-medium leading-tight'
  const tabClass = (on: boolean) => cn(btn, on ? 'text-foreground font-semibold [&_svg]:text-primary' : 'text-muted-foreground')

  return (
    <>
      <nav
        aria-label="Nawigacja"
        className="fixed inset-x-0 bottom-0 z-[45] flex h-[calc(4rem+env(safe-area-inset-bottom))] items-stretch border-t border-border/70 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl print:hidden md:hidden"
      >
        {nav.panelV2 ? (
          <Suspense fallback={null}>
            <V2Tabs v2={nav.v2} hide={moreOpen || addOpen} tabClass={tabClass} />
          </Suspense>
        ) : (<>
        <Link href={startHref} className={tabClass(startActive)}>
          <Home className="h-6 w-6" />
          Start
        </Link>
        {invoicesHref ? (
          <Link href={invoicesHref} className={tabClass(tab(invoicesHref))}>
            <FileText className="h-6 w-6" />
            Faktury
          </Link>
        ) : (
          <Link href="/messages" className={tabClass(tab('/messages'))}>
            <Mail className="h-6 w-6" />
            Wiadomości
          </Link>
        )}
        <button type="button" onClick={() => { setMoreOpen(false); setAddOpen(true) }} className={cn(btn, 'text-muted-foreground')} aria-label="Dodaj">
          <span className="-mt-6 flex h-[52px] w-[52px] items-center justify-center rounded-[18px] bg-[linear-gradient(135deg,oklch(0.62_0.13_170),oklch(0.32_0.10_262))] text-white shadow-[0_8px_20px_-6px_oklch(0.32_0.10_262/0.6)] ring-4 ring-background">
            <Plus className="h-7 w-7" />
          </span>
          Dodaj
        </button>
        {miskaHref ? (
          <Link href={miskaHref} className={tabClass(tab(miskaHref))}>
            <Sparkles className="h-6 w-6" />
            MiSKA
          </Link>
        ) : (
          <Link href="/messages" className={tabClass(tab('/messages'))}>
            <span className="relative">
              <Mail className="h-6 w-6" />
              {nav.messageBadge ? <span className="absolute -right-2 -top-1 rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{nav.messageBadge}</span> : null}
            </span>
            Wiadomości
          </Link>
        )}
        </>)}
        <button type="button" onClick={() => { setFocusSearch(false); setMoreOpen(o => !o) }} className={tabClass(moreOpen)} aria-expanded={moreOpen}>
          <LayoutGrid className="h-6 w-6" />
          Więcej
        </button>
      </nav>

      {moreOpen && (
        <MoreScreen
          groups={groups}
          activeHref={activeHref}
          hidden={nav.hiddenModuleItems}
          formHidden={nav.hiddenScopeItems}
          management={nav.managementNavItems}
          autoFocus={focusSearch}
          onClose={() => setMoreOpen(false)}
          onClassicMenu={() => { setMoreOpen(false); setOpenMobile(true) }}
          modeSwitcher={
            <ModeSwitcher role={currentUser?.role} companyAccountant={currentUser?.company_accountant} protocolWriter={currentUser?.protocol_writer} current={viewMode} onSelect={setViewMode} />
          }
          versionSwitch={PANEL_V1_AVAILABLE && accountant ? <PanelVersionSwitch version={nav.panelVersion} onChange={nav.setPanelVersion} /> : null}
        />
      )}

      <Sheet open={addOpen} onOpenChange={setAddOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-3 md:hidden">
          <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-muted-foreground/25" />
          <SheetHeader className="p-0 text-left">
            <SheetTitle className="text-lg">Dodaj</SheetTitle>
            <SheetDescription className="sr-only">Szybkie dodawanie dokumentów, faktur i wiadomości</SheetDescription>
          </SheetHeader>
          <div className="mt-1 divide-y divide-border/60">
            {addActions.map(a => (
              <Link
                key={a.title}
                href={a.href}
                onClick={e => {
                  setAddOpen(false)
                  // Ta sama strona: Next nie przeładuje jej, więc okno dodawania otwieramy zdarzeniem
                  if (a.href.startsWith('/client/documents') && pathname === '/client/documents') {
                    e.preventDefault()
                    window.dispatchEvent(new Event('documents:upload'))
                  }
                }}
                className="flex items-center gap-3.5 py-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <a.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold">{a.title}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{a.hint}</span>
                </span>
              </Link>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}

function MoreScreen({
  groups,
  activeHref,
  hidden,
  formHidden,
  management,
  autoFocus,
  onClose,
  onClassicMenu,
  modeSwitcher,
  versionSwitch,
}: {
  groups: { id: string; title: string; items: Tile[] }[]
  activeHref?: string
  hidden: Tile[]
  formHidden: Tile[]
  management: Tile[]
  autoFocus: boolean
  onClose: () => void
  onClassicMenu: () => void
  modeSwitcher: React.ReactNode
  versionSwitch?: React.ReactNode
}) {
  const [query, setQuery] = useState('')
  const [editPins, setEditPins] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [showFormHidden, setShowFormHidden] = useState(false)
  const [pins, setPins] = useState<string[]>(DEFAULT_PINS)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const saved = readPins()
    if (saved) setPins(saved)
  }, [])
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])
  // Bez przewijania strony pod spodem
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const all = useMemo(() => {
    const seen = new Set<string>()
    return [...groups.flatMap(g => g.items), ...management].filter(t => (seen.has(t.href) ? false : (seen.add(t.href), true)))
  }, [groups, management])
  const pinned = pins.map(h => all.find(t => t.href === h)).filter((t): t is Tile => !!t).slice(0, 8)
  const togglePin = (href: string) => {
    const next = pins.includes(href) ? pins.filter(h => h !== href) : [...pins, href]
    setPins(next)
    savePins(next)
  }

  const q = query.trim().toLowerCase()
  const results = q ? all.filter(t => t.title.toLowerCase().includes(q) || shortTitle(t).toLowerCase().includes(q)) : []

  const tile = (t: Tile, dark = false) => {
    const isPinned = pins.includes(t.href)
    const content = (
      <>
        <span className="relative">
          <t.icon className={cn('h-6 w-6', dark ? 'text-emerald-300' : 'text-primary')} />
          {t.badge ? <span className="absolute -right-2.5 -top-1.5 rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{t.badge}</span> : null}
        </span>
        <span className="line-clamp-2 text-center text-[12px] font-medium leading-tight">{shortTitle(t)}</span>
        {editPins && (
          <span className={cn('absolute right-1.5 top-1.5 rounded-full p-0.5', isPinned ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
            <Pin className="h-3 w-3" />
          </span>
        )}
      </>
    )
    const cls = cn(
      'relative flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-1.5 py-2.5 transition-colors active:scale-[0.97]',
      dark
        ? 'border-transparent bg-[oklch(0.25_0.07_262)] text-white'
        : t.href === activeHref
        ? 'border-primary/50 bg-primary/10'
        : 'border-border/70 bg-card',
    )
    return editPins ? (
      <button key={t.href} type="button" title={t.title} onClick={() => togglePin(t.href)} className={cls}>
        {content}
      </button>
    ) : (
      <Link key={t.href} href={t.href} title={t.title} onClick={onClose} className={cls}>
        {content}
      </Link>
    )
  }

  const label = 'mb-2 mt-5 px-0.5 text-[11.5px] font-bold uppercase tracking-[0.1em] text-muted-foreground'

  return (
    <div
      role="dialog"
      aria-label="Więcej"
      className="fixed inset-x-0 top-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-[44] overflow-y-auto overscroll-contain bg-background px-4 pb-6 pt-[calc(0.75rem+env(safe-area-inset-top))] print:hidden md:hidden"
    >
      <div className="sticky top-0 z-10 -mx-4 flex items-center gap-2 bg-background/95 px-4 pb-2 pt-1 backdrop-blur">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Szukaj w menu…"
            className="h-12 w-full rounded-2xl border border-border/80 bg-card pl-11 pr-3 text-[16px] outline-none focus:border-primary/60"
          />
        </div>
        <button type="button" onClick={onClose} aria-label="Zamknij" className="flex h-12 w-12 items-center justify-center rounded-2xl text-muted-foreground">
          <X className="h-6 w-6" />
        </button>
      </div>

      {q ? (
        <>
          <div className={label}>Wyniki</div>
          {results.length ? <div className="grid grid-cols-4 gap-2">{results.map(t => tile(t))}</div> : <p className="py-8 text-center text-sm text-muted-foreground">Nic nie znaleziono</p>}
        </>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <AccountTypeSwitcher />
            <div className="min-w-0 flex-1 rounded-xl bg-sidebar text-sidebar-foreground">{modeSwitcher}</div>
          </div>
          {versionSwitch && <div className="mt-2 rounded-xl bg-sidebar p-1 text-sidebar-foreground">{versionSwitch}</div>}

          <div className="flex items-center justify-between">
            <div className={label}>Przypięte</div>
            <button type="button" onClick={() => setEditPins(e => !e)} className="mt-3 rounded-lg px-2 py-1 text-[13px] font-semibold text-primary">
              {editPins ? 'Gotowe' : 'Zmień'}
            </button>
          </div>
          {editPins && <p className="-mt-1 mb-2 text-[12.5px] text-muted-foreground">Dotknij kafelka poniżej, żeby go przypiąć lub odpiąć.</p>}
          {pinned.length ? (
            <div className="grid grid-cols-4 gap-2">{pinned.map(t => tile(t, true))}</div>
          ) : (
            <p className="text-[13px] text-muted-foreground">Brak przypiętych. Dotknij „Zmień”, żeby dodać.</p>
          )}

          {groups.map(g => (
            <section key={g.id}>
              <div className={label}>{g.title}</div>
              <div className="grid grid-cols-4 gap-2">{g.items.map(t => tile(t))}</div>
            </section>
          ))}

          {management.length > 0 && (
            <section>
              <div className={label}>Zarządzanie</div>
              <div className="grid grid-cols-4 gap-2">{management.map(t => tile(t))}</div>
            </section>
          )}

          {hidden.length > 0 && (
            <div className="mt-5 rounded-2xl border border-dashed border-border p-3">
              <button type="button" onClick={() => setShowHidden(s => !s)} className="flex w-full items-center gap-2 text-[13px] text-muted-foreground">
                <EyeOff className="h-4 w-4" />
                <span className="flex-1 text-left">Wyłączone moduły ({hidden.length})</span>
                <span className="font-semibold text-primary">{showHidden ? 'Ukryj' : 'Pokaż'}</span>
              </button>
              {showHidden && (
                <>
                  <ul className="mt-2 space-y-1 text-[13px] text-muted-foreground">
                    {hidden.map(t => (
                      <li key={t.href} className="flex items-center gap-2"><t.icon className="h-4 w-4" />{t.title}</li>
                    ))}
                  </ul>
                  <Link href="/settings" onClick={onClose} className="mt-2 inline-block text-[13px] font-semibold text-primary">Włącz w ustawieniach</Link>
                </>
              )}
            </div>
          )}

          {formHidden.length > 0 && (
            <div className="mt-3 rounded-2xl border border-dashed border-border p-3">
              <button type="button" onClick={() => setShowFormHidden(s => !s)} className="flex w-full items-center gap-2 text-[13px] text-muted-foreground">
                <EyeOff className="h-4 w-4" />
                <span className="flex-1 text-left">Nie dotyczy tej firmy ({formHidden.length})</span>
                <span className="font-semibold text-primary">{showFormHidden ? 'Ukryj' : 'Pokaż'}</span>
              </button>
              {showFormHidden && (
                <>
                  <ul className="mt-2 space-y-1 text-[13px] text-muted-foreground">
                    {formHidden.map(t => (
                      <li key={t.href}>
                        <Link href={t.href} onClick={onClose} className="flex items-center gap-2 hover:text-foreground"><t.icon className="h-4 w-4" />{t.title}</Link>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[12px] text-muted-foreground">Menu pokazuje działy księgowości pasujące do formy prawnej, opodatkowania i VAT firmy. Zmienisz je w danych firmy.</p>
                </>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted-foreground">
            <Link href="/help" onClick={onClose} className="flex items-center gap-1.5"><HelpCircle className="h-4 w-4" />Pomoc</Link>
            <button type="button" onClick={onClassicMenu} className="flex items-center gap-1.5"><PanelLeft className="h-4 w-4" />Klasyczne menu</button>
            <Link href="/regulamin" target="_blank">Regulamin</Link>
            <Link href="/polityka-prywatnosci" target="_blank">Prywatność</Link>
          </div>
        </>
      )}
    </div>
  )
}

/** Dolny pasek Panelu 2.0: Sprzedaż, Koszty, ZUS, Podatki (Środki trwałe i reszta w „Więcej”). */
function V2Tabs({ v2, hide, tabClass }: { v2: { office: V2Item[]; main: V2Section[]; more: V2Section[] }; hide: boolean; tabClass: (on: boolean) => string }) {
  const { mainSection } = usePanelV2Active(v2)
  const tabs = v2.main.filter(sec => sec.id !== 'srodki').slice(0, 4)
  return (
    <>
      {tabs.map(sec => (
        <Link key={sec.id} href={sec.items[0].href} className={tabClass(!hide && mainSection?.id === sec.id)}>
          <sec.icon className="h-6 w-6" />
          {sec.short}
        </Link>
      ))}
    </>
  )
}
