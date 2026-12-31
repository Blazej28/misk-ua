'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowLeft, Eye, EyeOff, RotateCw, Search, Settings2 } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CopyItem, NewTabItem } from '@/components/ui/row-menu-items'
import { extraActions } from '@/components/context-menu/page-actions'
import { requestMailConnect } from '@/components/mail/mail-connect'
import { useApp } from '@/lib/context'
import { refreshCompanyAccess, useCompanyAccess } from '@/lib/use-company-access'
import {
  appHref,
  keepsBrowserMenu,
  pageActions,
  rowActions,
  textAt,
  type CollectedAction,
} from '@/lib/context-menu/collect'
import { hideFor, hidesFor, restoresFor, type MenuHide } from '@/lib/context-menu/menu-items'
import { openMenuAt } from '@/lib/context-menu/open-at'

interface MenuState {
  x: number
  y: number
  kind: 'row' | 'page' | 'nav' | 'link'
  title?: string
  open?: (() => void) | null
  href?: string | null
  actions: CollectedAction[]
  copy?: string | null
  /** Lewe menu: ta pozycja albo pozycje grupy do schowania */
  hide?: MenuHide | null
  hideGroup?: MenuHide[]
}

/** Menu zamyka się i oddaje fokus, dopiero potem klikamy przycisk (otwiera np. okno). */
const later = (fn: () => void) => () => void setTimeout(fn, 0)

const navHrefs = (li: Element) => {
  const listed = li.getAttribute('data-nav-hrefs')?.split(' ').filter(Boolean)
  if (listed?.length) return listed
  return [...li.querySelectorAll('a[href]')].flatMap(a => appHref(a) ?? [])
}

/**
 * Prawy przycisk myszy w całym panelu (od 30.12.2026), zależnie od miejsca: wiersz listy albo karta – jego przyciski
 * lub menu „⋯”, lewe menu – schowaj i pokaż pozycje, reszta ekranu – przyciski z nagłówka. W polach, na zaznaczonym
 * tekście, obrazach oraz z klawiszem Shift zostaje menu przeglądarki; na telefonie nic się nie zmienia.
 */
export function AppContextMenu() {
  const router = useRouter()
  const { activeCompany } = useApp()
  const access = useCompanyAccess(activeCompany?.id)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [open, setOpen] = useState(false)
  const touch = useRef(false)

  const show = useCallback((m: MenuState) => {
    setMenu(m)
    setOpen(true)
  }, [])

  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      touch.current = e.pointerType === 'touch'
    }
    // window, nie document: najpierw działają miejsca z własnym prawym klikiem (np. skróty w górnym pasku)
    const onMenu = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (!target || e.defaultPrevented || e.shiftKey || touch.current) return
      if (keepsBrowserMenu(target, window.getSelection()?.toString() ?? '')) return
      const at = { x: e.clientX, y: e.clientY }

      const side = target.closest('[data-sidebar="sidebar"]')
      if (side) {
        const row = target.closest('[data-context-row]')
        const own = row && side.contains(row) ? rowActions(target, side) : null
        if (own) {
          e.preventDefault()
          show({ ...at, kind: 'row', open: own.open, href: own.href, actions: own.actions })
          return
        }
        const li = target.closest('[data-sidebar="menu-item"], [data-sidebar="menu-sub-item"]')
        const link = target.closest('a[href]')
        const linked = appHref(link)
        const group = li?.matches('[data-sidebar="menu-item"]') ? navHrefs(li) : []
        const href = linked ?? (group.length === 1 ? group[0] : null)
        e.preventDefault()
        show({
          ...at,
          kind: 'nav',
          title: (link ?? target.closest('button'))?.textContent?.trim().slice(0, 60) || undefined,
          open: link && linked ? () => (link as HTMLElement).click() : null,
          href,
          actions: [],
          hide: href && group.length < 2 ? hideFor(href) : null,
          hideGroup: group.length > 1 ? hidesFor(group) : [],
        })
        return
      }

      const dialog = target.closest('[role="dialog"], [role="alertdialog"]')
      const main = target.closest('main')
      const root = dialog ?? main
      if (!root) return
      const row = rowActions(target, root)
      const copy = textAt(target)
      if (row?.trigger) {
        const { trigger, href } = row
        if (trigger.getAttribute('aria-expanded') === 'true' || openMenuAt({ ...at, trigger, href, copy })) {
          e.preventDefault()
          setOpen(false)
          return
        }
      }
      if (row && (row.open || row.actions.length)) {
        e.preventDefault()
        show({ ...at, kind: 'row', open: row.open, href: row.href, actions: row.actions, copy })
        return
      }
      const link = target.closest('a[href]')
      if (link) {
        const href = appHref(link)
        // Link poza program (plik, mail, inna strona): przeglądarka ma „Zapisz link jako…”
        if (!href) return
        e.preventDefault()
        show({ ...at, kind: 'link', open: () => (link as HTMLElement).click(), href, actions: [], copy })
        return
      }
      if (dialog || !main) return
      e.preventDefault()
      const own = pageActions(main)
      const extra = extraActions().filter(x => !own.some(o => o.label === x.label))
      show({ ...at, kind: 'page', actions: [...own, ...extra], copy: null })
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('contextmenu', onMenu)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('contextmenu', onMenu)
    }
  }, [show])

  const companyId = activeCompany?.id
  const setHidden = async (item: MenuHide, hide: boolean, undo = true) => {
    if (!companyId) return
    try {
      const r = await fetch('/api/company-modules/moje', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, ...item.body(hide) }),
      })
      const d = await r.json().catch(() => null)
      if (!r.ok) throw new Error(d?.error || 'Nie udało się zapisać')
      refreshCompanyAccess(companyId)
      toast.success(hide ? 'Ukryto w Twoim menu' : 'Pozycja wróciła do menu', {
        description: item.label,
        ...(undo && { action: { label: 'Cofnij', onClick: () => void setHidden(item, !hide, false) } }),
      })
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  if (!menu) return null
  const restores = menu.kind === 'nav' ? restoresFor(access?.hiddenTabs, access?.hiddenModules) : []
  const mail = menu.kind === 'nav' && menu.href?.split('?')[0] === '/poczta'
  const top = !!menu.open || !!menu.href
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden tabIndex={-1} className="fixed h-0 w-0" style={{ left: menu.x, top: menu.y }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        // Nowe miejsce = nowe menu; bez klucza zostawałoby w poprzednim punkcie
        key={`${menu.x}:${menu.y}`}
        side="right"
        align="start"
        sideOffset={2}
        className="w-64"
        aria-label="Menu pod prawym przyciskiem"
        onCloseAutoFocus={e => e.preventDefault()}
        onContextMenu={e => e.preventDefault()}
      >
        {menu.title && (
          <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
            {menu.title}
          </DropdownMenuLabel>
        )}
        {menu.open && (
          <DropdownMenuItem onSelect={later(menu.open)}>
            <Eye /> Otwórz
          </DropdownMenuItem>
        )}
        {menu.href && <NewTabItem href={menu.href} />}
        {top && menu.actions.length > 0 && <DropdownMenuSeparator />}
        {menu.actions.map((a, i) => (
          <DropdownMenuItem
            key={a.label}
            variant={a.destructive ? 'destructive' : 'default'}
            className={a.destructive && i > 0 && !menu.actions[i - 1].destructive ? 'mt-1 border-t' : undefined}
            onSelect={later(a.run)}
          >
            {a.label}
          </DropdownMenuItem>
        ))}
        {menu.copy && (
          <>
            {(top || menu.actions.length > 0) && <DropdownMenuSeparator />}
            <CopyItem text={menu.copy} />
          </>
        )}

        {menu.kind === 'nav' && (
          <>
            {mail && (
              <DropdownMenuItem
                onSelect={later(() =>
                  window.location.pathname === '/poczta' ? requestMailConnect() : router.push('/poczta?podlacz=1'),
                )}
              >
                Podłącz skrzynkę
              </DropdownMenuItem>
            )}
            {(top || mail) && <DropdownMenuSeparator />}
            {menu.hide && (
              <DropdownMenuItem onSelect={() => void setHidden(menu.hide!, true)}>
                <EyeOff /> <span>Ukryj w moim menu</span>
              </DropdownMenuItem>
            )}
            {!!menu.hideGroup?.length && (
              <HideSub label="Ukryj w moim menu" hide items={menu.hideGroup} onPick={x => void setHidden(x, true)} />
            )}
            {restores.length > 0 && (
              <HideSub label="Pokaż ukryte" items={restores} onPick={x => void setHidden(x, false)} />
            )}
            <DropdownMenuItem onSelect={() => router.push('/settings/program#moje-zakladki')}>
              <Settings2 /> Ustawienia menu
            </DropdownMenuItem>
          </>
        )}

        {menu.kind === 'page' && (
          <>
            {menu.actions.length > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={() => router.back()}>
              <ArrowLeft /> Wstecz
            </DropdownMenuItem>
            {/* Ekran z własnym „Odśwież” (np. Poczta) ma je już wyżej */}
            {!menu.actions.some(a => a.label === 'Odśwież') && (
              <DropdownMenuItem onSelect={() => window.location.reload()}>
                <RotateCw /> Odśwież
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={later(() => window.dispatchEvent(new Event('misk:open-search')))}>
              <Search /> Szukaj w programie
            </DropdownMenuItem>
            <p className="px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
              Menu przeglądarki: Shift + prawy przycisk
            </p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function HideSub({
  label,
  hide,
  items,
  onPick,
}: {
  label: string
  hide?: boolean
  items: MenuHide[]
  onPick: (item: MenuHide) => void
}) {
  const Icon = hide ? EyeOff : Eye
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Icon className="size-4" /> {label}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-w-72">
        {items.map(x => (
          <DropdownMenuItem key={x.key} onSelect={() => onPick(x)}>
            {x.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
