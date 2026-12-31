/**
 * Menu „⋯” wiersza otwarte prawym przyciskiem myszy: to samo menu, tylko przy kursorze.
 * Radix ustawia menu przy przycisku (getBoundingClientRect), więc na czas otwarcia przycisk „udaje” punkt kursora.
 * components/ui/dropdown-menu.tsx odbiera punkt i dokłada pozycje wiersza („Otwórz w nowej karcie”, „Kopiuj”).
 */
export interface MenuPoint {
  x: number
  y: number
  trigger: HTMLElement
  /** Adres wiersza do „Otwórz w nowej karcie” */
  href?: string | null
  /** Tekst pod kursorem do „Kopiuj” */
  copy?: string | null
}

let pending: MenuPoint | null = null

/** Punkt kursora dla menu, które się właśnie otwiera (jednorazowo); null = zwykłe kliknięcie. */
export function takeMenuPoint(): MenuPoint | null {
  const p = pending
  pending = null
  return p
}

export function anchorAtPoint(p: MenuPoint) {
  p.trigger.getBoundingClientRect = () => new DOMRect(p.x, p.y, 0, 0)
}

export function releaseAnchor(p: MenuPoint) {
  // Usuwa własną metodę elementu – wraca ta z prototypu
  delete (p.trigger as { getBoundingClientRect?: unknown }).getBoundingClientRect
}

export function openMenuAt(p: MenuPoint): boolean {
  pending = p
  p.trigger.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }),
  )
  const opened = pending === null
  pending = null
  return opened
}
