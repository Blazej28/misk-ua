'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Wand2 } from 'lucide-react'
import { SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { missingFeature, type MissingFeature } from '@/lib/demo/personalize'

export const WISHLIST_EVENT = 'miska:demo-wishlist'

/** Funkcje „napiszemy dla Ciebie” zapisane w firmie demo (po „Spersonalizuj demo”). */
export function useDemoWishlist(companyId: string | null): MissingFeature[] {
  const [ids, setIds] = useState<string[]>([])
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const on = () => setVersion(v => v + 1)
    window.addEventListener(WISHLIST_EVENT, on)
    return () => window.removeEventListener(WISHLIST_EVENT, on)
  }, [])
  useEffect(() => {
    if (!companyId) return setIds([])
    let alive = true
    fetch(`/api/demo/personalize?company_id=${encodeURIComponent(companyId)}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => alive && setIds(Array.isArray(d?.wishlist) ? d.wishlist : []))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [companyId, version])
  return ids.map(missingFeature).filter((f): f is MissingFeature => !!f)
}

/** Sekcja menu w firmie demo: funkcje, których program jeszcze nie ma, podświetlone jako „napiszemy dla Ciebie”. */
export function DemoWishlistNav({ companyId }: { companyId: string | null }) {
  const items = useDemoWishlist(companyId)
  const pathname = usePathname()
  const params = useSearchParams()
  if (!items.length) return null
  const active = pathname === '/dla-ciebie' ? params.get('f') : null
  return (
    <SidebarGroup>
      <SidebarGroupLabel className="px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-sidebar-primary">
        <Wand2 className="mr-1.5 h-3 w-3" /> Napiszemy dla Ciebie
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-1">
          {items.map(f => (
            <SidebarMenuItem key={f.id}>
              <SidebarMenuButton
                asChild
                isActive={active === f.id}
                className="nav-item h-auto min-h-10 border border-dashed border-sidebar-primary/45 bg-sidebar-primary/10 py-2"
              >
                <Link href={`/dla-ciebie?f=${f.id}`}>
                  <Wand2 className="h-4 w-4 shrink-0 text-sidebar-primary" />
                  <span className="flex-1 whitespace-normal leading-tight">{f.label}</span>
                  <span className="shrink-0 rounded-full bg-sidebar-primary px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-sidebar-primary-foreground">
                    wkrótce
                  </span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
