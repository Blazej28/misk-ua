/** Skróty klawiszowe programu (okno „Skróty klawiszowe” pod klawiszem „?”). */

export type ShortcutAction = 'help' | 'next-company' | 'prev-company' | null

type KeyLike = Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>

export function shortcutAction(e: KeyLike): ShortcutAction {
  if (e.ctrlKey || e.metaKey) return null
  if (e.altKey && !e.shiftKey && e.key === 'ArrowDown') return 'next-company'
  if (e.altKey && !e.shiftKey && e.key === 'ArrowUp') return 'prev-company'
  if (!e.altKey && e.key === '?') return 'help'
  return null
}

/** Pole, w którym się pisze – tam „?” jest zwykłym znakiem. */
export function isTypingTarget(el: Element | null): boolean {
  if (!el) return false
  if (el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="combobox"]'))
    return true
  return false
}

/** Następna / poprzednia firma w kolejności alfabetycznej (jak lista firm u góry), z zawinięciem. */
export function neighbourCompany<T extends { id: string; name: string }>(
  companies: T[],
  currentId: string | null | undefined,
  dir: 1 | -1,
): T | null {
  if (companies.length < 2) return null
  const sorted = [...companies].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const i = sorted.findIndex(c => c.id === currentId)
  if (i < 0) return sorted[0]
  return sorted[(i + dir + sorted.length) % sorted.length]
}

export const SHORTCUTS: { keys: string[]; text: string; accountantOnly?: boolean }[] = [
  { keys: ['Alt', '↓'], text: 'Następny klient (w kolejności alfabetycznej)', accountantOnly: true },
  { keys: ['Alt', '↑'], text: 'Poprzedni klient', accountantOnly: true },
  { keys: ['Ctrl', 'K'], text: 'Szukaj: firmy, ekrany i faktury (numer, NIP, kontrahent)' },
  { keys: ['Ctrl', 'Z'], text: 'Cofnij ostatnią zmianę (gdy kursor nie stoi w polu tekstowym)' },
  { keys: ['Ctrl', 'B'], text: 'Zwiń / pokaż menu boczne' },
  { keys: ['Prawy przycisk'], text: 'Menu dla miejsca pod kursorem (faktura, menu, ekran)' },
  { keys: ['?'], text: 'To okno ze skrótami' },
]
