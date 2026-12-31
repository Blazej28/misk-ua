'use client'

// Nowy układ (flaga workspace_v2): menu boczne firmy i biura. Drzewo buduje workspace-v2.ts.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { Camera, ChevronRight, Pin, PinOff } from 'lucide-react'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar'
import { Badge } from '@/components/ui/badge'
import { MailNavEntry } from '@/components/mail/mail-nav-tree'
import { SelectedClientCard } from './panel-v2-nav'
import { ScanLink } from './scan-link'
import type { useNavModel } from './use-nav-model'
import { activeInSections, type WsItem, type WsSection } from './workspace-v2'

type Workspace = NonNullable<ReturnType<typeof useNavModel>['workspace']>

const chevronClass = (open: boolean) =>
  `h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`

const hrefsOf = (items: WsItem[]) => items.map(i => i.href).join(' ')

function CountBadge({ n }: { n?: number | null }) {
  return n ? (
    <Badge variant="secondary" className="min-w-[20px] justify-center bg-red-600 px-1.5 py-0.5 text-xs text-white">
      {n}
    </Badge>
  ) : null
}

/** true przez pierwsze chwile wczytywania; gdy trwa za długo (np. błąd sieci), pokazujemy menu z tym, co jest. */
function useSkeleton(loading: boolean) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    if (!loading) return
    const t = window.setTimeout(() => setLate(true), 4000)
    return () => window.clearTimeout(t)
  }, [loading])
  return loading && !late
}

export function WorkspaceSidebarNav({
  workspace,
  loading,
  search,
  hrPin,
  onPinHr,
}: {
  workspace: Workspace
  loading: boolean
  search: string
  hrPin: boolean
  onPinHr: (on: boolean) => void
}) {
  const pathname = usePathname() || ''
  const { state, setOpen: setSidebarOpen } = useSidebar()
  const skeleton = useSkeleton(loading)
  const office = workspace.kind === 'office'
  const tail = office ? workspace.settings : workspace.more
  const sections: WsSection[] = [...workspace.main, ...(office ? workspace.client : []), ...(tail ? [tail] : [])]
  const { href: activeHref, sectionId } = activeInSections(sections, pathname, search)
  const inClient = office && workspace.client.some(s => s.id === sectionId)

  // Otwarta jest sekcja bieżącej strony; inne osoba rozwija sama (do przejścia na kolejny ekran z innej sekcji)
  const [open, setOpen] = useState<string[]>(sectionId ? [sectionId] : [])
  useEffect(() => setOpen(sectionId ? [sectionId] : []), [sectionId])
  const toggle = (id: string) => {
    // Zwinięte menu (same ikony) nie ma miejsca na listę: najpierw je rozwijamy
    if (state === 'collapsed') setSidebarOpen(true)
    setOpen(prev => (prev.includes(id) && state !== 'collapsed' ? prev.filter(x => x !== id) : [...prev, id]))
    window.setTimeout(
      () => document.querySelector(`[data-ws-section="${id}"]`)?.scrollIntoView({ block: 'nearest' }),
      60,
    )
  }
  const [clientOpen, setClientOpen] = useState(inClient)
  useEffect(() => setClientOpen(inClient), [inClient])

  const itemLink = (item: WsItem) =>
    item.href === '/poczta' ? (
      <MailNavEntry key={item.href} variant="sub" title={item.title} icon={item.icon} />
    ) : (
      <SidebarMenuSubItem key={item.href}>
        <SidebarMenuSubButton
          asChild
          isActive={item.href === activeHref}
          className="nav-subitem h-auto min-h-8 py-1 [&>span:last-of-type]:whitespace-normal"
        >
          <Link href={item.href} title={item.title} aria-current={item.href === activeHref ? 'page' : undefined}>
            <item.icon className="h-4 w-4" />
            <span className="line-clamp-2 flex-1 leading-tight">{item.title}</span>
            <CountBadge n={item.badge} />
          </Link>
        </SidebarMenuSubButton>
      </SidebarMenuSubItem>
    )

  // Długa sekcja („Więcej”): podtytuł nad pierwszą pozycją każdej grupy
  const itemList = (items: WsItem[]) =>
    items.flatMap((item, i) =>
      item.group && item.group !== items[i - 1]?.group
        ? [
            <li
              key={`g-${item.group}`}
              className="flex items-center justify-between px-2 pb-0.5 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-sidebar-foreground/60 first:pt-0.5"
            >
              {item.group}
              {item.group === 'Kadry i płace' && (
                <button
                  type="button"
                  onClick={() => onPinHr(true)}
                  title="Pokaż Kadry w głównym menu"
                  aria-label="Przypnij Kadry do głównego menu"
                  className="rounded p-1 hover:bg-white/10 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
              )}
            </li>,
            itemLink(item),
          ]
        : [itemLink(item)],
    )

  const sectionRow = (s: WsSection) => {
    const active = s.id === sectionId
    const isOpen = open.includes(s.id)
    // „Więcej” i „Ustawienia” nie są ekranem: klik tylko rozwija listę
    const listOnly = s === tail
    const expandable = listOnly || s.items.length > 1
    const badge = s.items.reduce((n, i) => n + (i.badge ?? 0), 0)
    const body: ReactNode = (
      <>
        <s.icon className="h-4 w-4" />
        <span className="line-clamp-2 flex-1 whitespace-normal leading-tight">{s.title}</span>
        {!isOpen && <CountBadge n={badge} />}
        {listOnly && <ChevronRight className={chevronClass(isOpen)} />}
      </>
    )
    return (
      <SidebarMenuItem key={s.id} data-ws-section={s.id} data-nav-hrefs={hrefsOf(s.items)}>
        <SidebarMenuButton
          asChild={!listOnly}
          tooltip={s.title}
          isActive={active && (s.items.length === 1 || (!isOpen && !listOnly))}
          data-has-active={active || (listOnly && isOpen) ? 'true' : undefined}
          className={`nav-item nav-group font-semibold ${!listOnly && (expandable || s.id === 'ws-docs') ? 'pr-9' : ''}`}
          {...(listOnly && {
            type: 'button' as const,
            onClick: () => toggle(s.id),
            'aria-expanded': isOpen,
            'data-nav-toggle': '',
          })}
        >
          {listOnly ? (
            body
          ) : (
            <Link
              href={s.items[0].href}
              title={s.title}
              aria-current={activeHref === s.items[0].href ? 'page' : undefined}
            >
              {body}
            </Link>
          )}
        </SidebarMenuButton>
        {!listOnly && expandable && (
          <SidebarMenuAction
            data-nav-toggle=""
            aria-label={`${s.title}: pokaż listę`}
            aria-expanded={isOpen}
            onClick={() => toggle(s.id)}
            className="top-2 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <ChevronRight className={chevronClass(isOpen)} />
          </SidebarMenuAction>
        )}
        {!expandable && s.id === 'ws-docs' && workspace.kind === 'firm' && (
          <SidebarMenuAction asChild className="top-2 text-white/70 hover:bg-white/10 hover:text-white">
            <ScanLink title="Skanuj albo dodaj dokument" aria-label="Skanuj albo dodaj dokument">
              <Camera />
            </ScanLink>
          </SidebarMenuAction>
        )}
        {expandable && isOpen && (
          <SidebarMenuSub className="nav-sub">
            {itemList(s.items)}
            {s.id === 'ws-hr' && hrPin && (
              <li>
                <button
                  type="button"
                  onClick={() => onPinHr(false)}
                  className="flex min-h-8 items-center gap-2 rounded-md px-2 text-[12px] text-sidebar-foreground/60 hover:text-sidebar-foreground"
                >
                  <PinOff className="h-3.5 w-3.5" />
                  Przenieś do „Więcej”
                </button>
              </li>
            )}
          </SidebarMenuSub>
        )}
      </SidebarMenuItem>
    )
  }

  if (skeleton)
    return (
      <SidebarGroup aria-busy="true" aria-label="Wczytuję menu">
        <SidebarMenu className="gap-1">
          {[0, 1, 2, 3, 4, 5, 6].map(i => (
            <SidebarMenuItem key={i} className="h-10 px-3 py-3">
              <div className="h-4 w-3/4 animate-pulse rounded bg-white/10 motion-reduce:animate-none" />
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroup>
    )

  if (!office)
    return (
      <SidebarGroup>
        <SidebarGroupContent>
          <SidebarMenu className="gap-1" data-ws-menu="firm">
            {workspace.main.map(sectionRow)}
            {tail && sectionRow(tail)}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    )

  return (
    <>
      <SidebarGroup className="pb-0">
        <SidebarGroupContent>
          {/* data-nav-group="office": krok samouczka „Panel biura” */}
          <SidebarMenu className="gap-1" data-ws-menu="office" data-nav-group="office">
            {workspace.main.map(sectionRow)}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
      <SidebarGroup data-nav-hrefs={hrefsOf(workspace.client.flatMap(s => s.items))} data-ws-menu="client">
        <button
          type="button"
          data-nav-toggle=""
          aria-expanded={clientOpen}
          onClick={() => setClientOpen(o => !o)}
          className="mb-1 flex min-h-8 w-full items-center rounded-md px-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground/65 outline-hidden hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:hidden"
        >
          <span className="flex-1 text-left">Wybrany klient</span>
          <ChevronRight className={chevronClass(clientOpen)} />
        </button>
        <SidebarGroupContent>
          <div className="group-data-[collapsible=icon]:hidden">
            <SelectedClientCard />
          </div>
          {clientOpen && <SidebarMenu className="gap-1">{workspace.client.map(sectionRow)}</SidebarMenu>}
          {tail && <SidebarMenu className="mt-1 gap-1">{sectionRow(tail)}</SidebarMenu>}
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  )
}
