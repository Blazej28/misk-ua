'use client'

// Panel księgowej 2.0 (beta): menu boczne z 5 głównymi zakładkami, pasek podzakładek nad treścią
// i przełącznik powrotu do panelu 1.0.
import Link from 'next/link'
import { MailNavEntry } from '@/components/mail/mail-nav-tree'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { ArrowLeftRight, Building2, ChevronRight, EyeOff, LayoutDashboard, MoreHorizontal } from 'lucide-react'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@/components/ui/sidebar'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Badge } from '@/components/ui/badge'
import { useApp } from '@/lib/context'
import { companyFormSummary } from '@/lib/tax-forms'
import { cn } from '@/lib/utils'
import { activeHrefIn, type V2Item, type V2Section } from './panel-v2'
import type { PanelVersion } from './use-panel-version'
import { useNavModel } from './use-nav-model'

type V2 = { office: V2Item[]; main: V2Section[]; more: V2Section[] }

/** Która pozycja i która zakładka pasuje do bieżącej strony. */
export function usePanelV2Active(v2: V2) {
  const pathname = usePathname() || ''
  const search = useSearchParams()?.toString() ?? ''
  const all = [...v2.office, ...v2.main.flatMap(s => s.items), ...v2.more.flatMap(s => s.items)]
  const activeHref = activeHrefIn(all, pathname, search)
  const inOffice = !!activeHref && v2.office.some(i => i.href === activeHref)
  const mainSection = v2.main.find(s => s.items.some(i => i.href === activeHref))
  const moreSection = v2.more.find(s => s.items.some(i => i.href === activeHref))
  return { activeHref, inOffice, mainSection, moreSection }
}

/** Mały przełącznik „Panel 2.0 beta ↔ panel 1.0” w menu (tylko tryb księgowej). */
export function PanelVersionSwitch({ version, onChange, className }: { version: PanelVersion; onChange: (v: PanelVersion) => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(version === '2' ? '1' : '2')}
      className={cn(
        'flex w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-left text-[12px] text-sidebar-foreground/75 transition-colors hover:bg-white/[0.09] hover:text-sidebar-foreground',
        className,
      )}
      title={version === '2' ? 'Wróć do dotychczasowego menu (Panel 1.0)' : 'Włącz nowe, prostsze menu (Panel 2.0)'}
    >
      <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
      {version === '2' ? (
        <span className="flex-1">
          <b className="font-semibold text-sidebar-foreground">Panel 2.0</b>{' '}
          <span className="rounded bg-amber-400/90 px-1 text-[10px] font-bold uppercase text-amber-950">beta</span>
          <span className="block text-[11px] text-sidebar-foreground/55">Wróć do panelu 1.0</span>
        </span>
      ) : (
        <span className="flex-1">
          <b className="font-semibold text-sidebar-foreground">Wypróbuj Panel 2.0</b>
          <span className="block text-[11px] text-sidebar-foreground/55">Prostsze menu: 5 zakładek w firmie</span>
        </span>
      )}
    </button>
  )
}

/** Menu boczne Panelu 2.0. */
export function PanelV2SidebarNav({ v2, formHidden = [] }: { v2: V2; formHidden?: V2Item[] }) {
  const { activeCompany } = useApp()
  // Działy, które nie dotyczą formy wybranej firmy (np. KPiR w spółce z o.o.) – zwinięta grupa na końcu „Więcej”
  const moreGroups: V2Section[] = formHidden.length
    ? [...v2.more, { id: 'v2-form-hidden', title: `Nie dotyczy tej firmy (${formHidden.length})`, short: 'Nie dotyczy', icon: EyeOff, items: formHidden }]
    : v2.more
  const { activeHref, inOffice, mainSection, moreSection } = usePanelV2Active(v2)
  const [officeOpen, setOfficeOpen] = useState(inOffice || !activeCompany)
  const [openMore, setOpenMore] = useState<string[]>(moreSection ? [moreSection.id] : [])
  useEffect(() => {
    if (inOffice) setOfficeOpen(true)
  }, [inOffice])
  useEffect(() => {
    if (moreSection) setOpenMore(prev => (prev.includes(moreSection.id) ? prev : [...prev, moreSection.id]))
  }, [moreSection])

  const itemLink = (item: V2Item) => item.href === '/poczta' ? (
    <MailNavEntry key={item.href} variant="sub" title={item.title} icon={item.icon} />
  ) : (
    <SidebarMenuSubItem key={item.href}>
      <SidebarMenuSubButton asChild isActive={item.href === activeHref} className="nav-subitem">
        <Link href={item.href}>
          <item.icon className="h-4 w-4" />
          <span className="flex-1 truncate">{item.title}</span>
          {item.badge ? <Badge variant="secondary" className="min-w-[20px] justify-center bg-red-600 px-1.5 py-0.5 text-xs text-white">{item.badge}</Badge> : null}
        </Link>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  )

  return (
    <>
      {/* Biuro: sprawy wszystkich klientów, zwinięte, gdy pracujesz w firmie */}
      <SidebarGroup className="pb-0">
        <SidebarMenu className="gap-1">
          <Collapsible asChild open={officeOpen} onOpenChange={setOfficeOpen}>
            <SidebarMenuItem>
              <CollapsibleTrigger asChild>
                <SidebarMenuButton className="nav-item nav-group" data-has-active={inOffice || officeOpen ? 'true' : undefined}>
                  <LayoutDashboard className="h-4 w-4" />
                  <span className="flex-1 truncate">Panel biura – wszyscy klienci</span>
                  <ChevronRight className={`h-4 w-4 shrink-0 transition-transform duration-200 ${officeOpen ? 'rotate-90' : ''}`} />
                </SidebarMenuButton>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <SidebarMenuSub className="nav-sub">{v2.office.map(itemLink)}</SidebarMenuSub>
              </CollapsibleContent>
            </SidebarMenuItem>
          </Collapsible>
        </SidebarMenu>
      </SidebarGroup>

      <SidebarGroup>
        <SidebarGroupLabel className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45">
          Pracujesz w firmie
        </SidebarGroupLabel>
        <SidebarGroupContent>
          <Link
            href="/companies"
            title="Zmień firmę"
            className="mb-2 flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 transition-colors hover:bg-white/[0.1]"
          >
            <Building2 className="h-4 w-4 shrink-0 text-sidebar-primary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-sidebar-foreground">{activeCompany?.name ?? 'Wybierz firmę'}</span>
              <span className="block truncate text-[11px] text-sidebar-foreground/55">
                {activeCompany ? companyFormSummary(activeCompany) : 'Moi klienci → wybierz firmę'}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-sidebar-foreground/45" />
          </Link>
          <SidebarMenu className="gap-1">
            {v2.main.map((section, i) => {
              const on = section.id === mainSection?.id
              return (
                <SidebarMenuItem key={section.id} data-v2-section={section.id}>
                  <SidebarMenuButton asChild isActive={on && activeHref === section.items[0].href} className="nav-item h-10 text-[14px] font-semibold" data-has-active={on ? 'true' : undefined}>
                    <Link href={section.items[0].href}>
                      <section.icon className="h-4 w-4" />
                      <span className="flex-1 truncate">{i + 1}. {section.title}</span>
                    </Link>
                  </SidebarMenuButton>
                  {/* Podzakładki widać tylko w otwartej zakładce: menu zostaje krótkie */}
                  {on && <SidebarMenuSub className="nav-sub">{section.items.map(itemLink)}</SidebarMenuSub>}
                </SidebarMenuItem>
              )
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>

      <SidebarGroup>
        <SidebarGroupLabel className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45">
          <MoreHorizontal className="mr-1 h-3.5 w-3.5" /> Więcej
        </SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu className="gap-1">
            {moreGroups.map(group => {
              const isOpen = openMore.includes(group.id)
              return (
                <Collapsible
                  key={group.id}
                  asChild
                  open={isOpen}
                  onOpenChange={open => setOpenMore(prev => (open ? [...prev, group.id] : prev.filter(g => g !== group.id)))}
                >
                  <SidebarMenuItem data-nav-group={group.id}>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton className="nav-item nav-group" data-has-active={group.id === moreSection?.id || isOpen ? 'true' : undefined}>
                        <group.icon className="h-4 w-4" />
                        <span className="flex-1 truncate">{group.title}</span>
                        <ChevronRight className={`h-4 w-4 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`} />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub className="nav-sub">{group.items.map(itemLink)}</SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              )
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  )
}

/** Pasek podzakładek nad treścią strony w otwartej zakładce Panelu 2.0 (komputer i telefon). */
export function PanelV2SectionTabs() {
  const nav = useNavModel()
  if (!nav.panelV2) return null
  return <SectionTabsInner v2={nav.v2} />
}

function SectionTabsInner({ v2 }: { v2: V2 }) {
  const { activeHref, mainSection } = usePanelV2Active(v2)
  if (!mainSection || mainSection.items.length < 2) return null
  const n = v2.main.findIndex(s => s.id === mainSection.id) + 1
  return (
    <nav aria-label={mainSection.title} className="mx-auto mb-4 max-w-7xl print:hidden" data-v2-tabs={mainSection.id}>
      <div className="mb-2 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        <mainSection.icon className="h-4 w-4 text-primary" />
        {n}. {mainSection.title}
        <span className="rounded bg-amber-100 px-1.5 text-[10px] font-bold text-amber-800 dark:bg-amber-400/20 dark:text-amber-300">Panel 2.0 beta</span>
      </div>
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {mainSection.items.map(item => {
          const on = item.href === activeHref
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors',
                on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <item.icon className="h-3.5 w-3.5" />
              {item.title}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
