// Wspólne dla serwera i przeglądarki: skróty w górnym pasku (od 17.12.2026: 8 miejsc, zawsze widać co najmniej 4)
export const SHORTCUT_SLOTS = 8
/** Tyle skrótów jest zawsze w pasku: puste z pierwszych miejsc wypełniają podpowiedzi (karty z menu tej osoby). */
export const SHORTCUT_MIN_VISIBLE = 4
export type NavShortcut = { href: string; title: string } | null

export function sanitizeShortcuts(raw: unknown): NavShortcut[] {
  const list = Array.isArray(raw) ? raw : []
  const out: NavShortcut[] = []
  for (let i = 0; i < SHORTCUT_SLOTS; i++) {
    const x = list[i] as { href?: unknown; title?: unknown } | null | undefined
    const saved = typeof x?.href === 'string' ? x.href.trim() : ''
    // „Użytkownicy i uprawnienia” (/users) połączone z „Dostępy firmy” 30.12.2026: zapisane skróty prowadzą dalej
    const href = saved === '/users' ? '/client/my-accountants' : saved
    const title = typeof x?.title === 'string' ? x.title.trim().slice(0, 80) : ''
    // Tylko adresy wewnątrz aplikacji
    out.push(
      href.startsWith('/') && !href.startsWith('//') && href.length <= 200 ? { href, title: title || href } : null,
    )
  }
  return out
}

/**
 * Skróty do pokazania: zapisane, a puste miejsca spośród pierwszych `SHORTCUT_MIN_VISIBLE` – podpowiedzi
 * (`suggestions`: adresy z menu tej osoby, kolejność = ważność), bez powtórek. Podpowiedź nie jest zapisywana,
 * dopóki ktoś nie wybierze w tym miejscu własnej karty.
 */
export function shortcutsWithDefaults(
  saved: NavShortcut[],
  suggestions: { href: string; title: string }[],
): { shortcut: NavShortcut; suggested: boolean }[] {
  const used = new Set(saved.filter(Boolean).map(s => s!.href))
  const pool = suggestions.filter(s => !used.has(s.href) && !!used.add(s.href))
  return saved.map((s, i) => {
    if (s || i >= SHORTCUT_MIN_VISIBLE) return { shortcut: s, suggested: false }
    const d = pool.shift()
    return d ? { shortcut: { href: d.href, title: d.title }, suggested: true } : { shortcut: null, suggested: false }
  })
}
