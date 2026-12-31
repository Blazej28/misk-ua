import { menuTab } from '@/lib/modules/tabs'
import { moduleForPath, moduleLabel, type ModuleKey } from '@/lib/modules'

/** Co wysłać do /api/company-modules/moje, żeby schować albo przywrócić pozycję menu tylko tej osobie. */
export interface MenuHide {
  key: string
  label: string
  body: (hide: boolean) => { tabs: Record<string, boolean> } | { hidden: Record<string, boolean> }
}

const path = (href: string) => href.split('?')[0].split('#')[0]

const tabHide = (href: string, label: string): MenuHide => ({
  key: href,
  label,
  body: hide => ({ tabs: { [href]: hide } }),
})
const moduleHide = (m: ModuleKey): MenuHide => ({
  key: m,
  label: moduleLabel(m),
  body: hide => ({ hidden: { [m]: hide } }),
})

/**
 * Pozycja menu, którą można schować: pojedyncza zakładka albo cały moduł. Rdzeń programu (faktury, dokumenty,
 * bank, podatki, Wiadomości) nie jest ani jednym, ani drugim – wtedy null, jak w Ustawieniach programu.
 */
export function hideFor(href: string): MenuHide | null {
  const p = path(href)
  const tab = menuTab(p)
  if (tab) return tabHide(tab.href, tab.label)
  const m = moduleForPath(p)
  return m ? moduleHide(m) : null
}

/** Pozycje do schowania z listy adresów, bez powtórzeń (kilka ekranów jednego modułu = jedna pozycja). */
export function hidesFor(hrefs: string[]): MenuHide[] {
  const out = new Map<string, MenuHide>()
  for (const h of hrefs) {
    const x = hideFor(h)
    if (x && !out.has(x.key)) out.set(x.key, x)
  }
  return [...out.values()]
}

/** To, co osoba sama schowała (schowane przez Właściciela dla całej firmy przywraca tylko on, w Ustawieniach). */
export function restoresFor(hiddenTabs: string[] = [], hiddenModules: ModuleKey[] = []): MenuHide[] {
  return [
    ...hiddenTabs.flatMap(h => {
      const t = menuTab(h)
      return t ? [tabHide(t.href, t.label)] : []
    }),
    ...hiddenModules.map(moduleHide),
  ]
}
