// Wspólne dla serwera i przeglądarki: skróty w górnym pasku (4 miejsca „+”)
export const SHORTCUT_SLOTS = 4
export type NavShortcut = { href: string; title: string } | null

export function sanitizeShortcuts(raw: unknown): NavShortcut[] {
  const list = Array.isArray(raw) ? raw : []
  const out: NavShortcut[] = []
  for (let i = 0; i < SHORTCUT_SLOTS; i++) {
    const x = list[i] as { href?: unknown; title?: unknown } | null | undefined
    const href = typeof x?.href === 'string' ? x.href.trim() : ''
    const title = typeof x?.title === 'string' ? x.title.trim().slice(0, 80) : ''
    // Tylko adresy wewnątrz aplikacji
    out.push(href.startsWith('/') && !href.startsWith('//') && href.length <= 200 ? { href, title: title || href } : null)
  }
  return out
}

