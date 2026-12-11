'use client'

import { useNavModel } from '@/components/nav/use-nav-model'
import type { MiskaScreen } from '@/lib/si-msk/assistant-actions-core'

/**
 * Ekrany, które MiSKa może otworzyć: dokładnie to menu, które ta osoba widzi (tryb, rola, moduły, forma firmy),
 * z tego samego modelu co menu boczne. Serwer i tak przyjmuje tylko adresy wewnątrz aplikacji.
 */
export function useMiskaScreens(): MiskaScreen[] {
  const nav = useNavModel()
  type G = { title: string; items: { title: string; href: string }[] }
  const groups: G[] =
    nav.viewMode === 'accountant'
      ? [{ title: '', items: nav.accountantTopItems }, ...nav.accountantNavGroups]
      : [{ title: '', items: nav.visibleTopItems }, ...nav.clientNavGroups]
  groups.push({ title: '', items: nav.managementNavItems })
  const seen = new Set<string>()
  const out: MiskaScreen[] = []
  for (const g of groups) {
    for (const i of g.items) {
      if (seen.has(i.href)) continue
      seen.add(i.href)
      out.push(g.title ? { title: i.title, href: i.href, group: g.title } : { title: i.title, href: i.href })
    }
  }
  return out
}
