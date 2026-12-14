/**
 * Przewijanie strony klawiaturą (strzałki, PageUp/PageDown, Home/End, spacja).
 *
 * Safari na Macu przewija klawiaturą element, w który ostatnio kliknięto. Gdy ten element (albo
 * jego przodek) jest kontenerem z `overflow: auto` – np. poziomy pasek zakładek, szeroka tabela,
 * lista z własnym suwakiem – Safari „odbija” tam strzałkę (gumka na krawędzi) i nie przekazuje
 * jej do strony. Strona stoi, choć kółko myszy działa (zgłoszenie z Panelu inwestora, 12.12).
 *
 * Zasada: jeśli od miejsca kliknięcia/fokusu w górę jest kontener, który naprawdę może przewinąć
 * się w tym kierunku – zostawiamy przeglądarce. W przeciwnym razie przewijamy dokument sami.
 * W Chrome/Firefox wynik jest taki sam jak domyślny, w Safari strona wreszcie się rusza.
 */

export type ScrollKeyDir = 'up' | 'down'

export type ScrollKeyAction = { dir: ScrollKeyDir; amount: 'line' | 'page' | 'end' }

const LINE_PX = 40

/** Klawisz → ruch pionowy; null gdy klawisz nas nie dotyczy. */
export function scrollKeyAction(e: Pick<KeyboardEvent, 'key' | 'shiftKey'>): ScrollKeyAction | null {
  switch (e.key) {
    case 'ArrowUp':
      return { dir: 'up', amount: 'line' }
    case 'ArrowDown':
      return { dir: 'down', amount: 'line' }
    case 'PageUp':
      return { dir: 'up', amount: 'page' }
    case 'PageDown':
      return { dir: 'down', amount: 'page' }
    case 'Home':
      return { dir: 'up', amount: 'end' }
    case 'End':
      return { dir: 'down', amount: 'end' }
    case ' ':
      return { dir: e.shiftKey ? 'up' : 'down', amount: 'page' }
    default:
      return null
  }
}

/** Elementy, które same obsługują klawisze (pola, menu, listy, suwaki, edytory) – nie ruszamy. */
const OWN_KEYS_SELECTOR = [
  'input',
  'textarea',
  'select',
  'option',
  'iframe',
  'video',
  'audio',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="listbox"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="grid"]',
  '[role="tree"]',
  '[role="treegrid"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="tablist"]',
  '[role="radiogroup"]',
  '[role="combobox"]',
  '[role="application"]',
  '[role="textbox"]',
  '[data-keyboard-scroll="off"]',
].join(',')

/** Spacja na przycisku/linku je „klika” – wtedy też zostawiamy przeglądarce. */
const ACTIVATES_ON_SPACE =
  'button, a[href], summary, label, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="option"], [role="menuitem"], [role="tab"], [tabindex]:not([tabindex="-1"])'

export function handlesOwnKeys(el: Element | null, key: string): boolean {
  if (!el) return false
  if (el.closest(OWN_KEYS_SELECTOR)) return true
  if (key === ' ' && el.closest(ACTIVATES_ON_SPACE)) return true
  return false
}

/** Okno modalne (Radix blokuje wtedy przewijanie strony) – przewijanie należy do okna. */
export function modalOpen(doc: Document): boolean {
  return (
    doc.body.hasAttribute('data-scroll-locked') ||
    !!doc.querySelector(
      '[aria-modal="true"], [role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
    )
  )
}

function canScrollY(el: Element, dir: ScrollKeyDir): boolean {
  const view = el.ownerDocument.defaultView
  if (!view) return false
  const oy = view.getComputedStyle(el).overflowY
  if (oy !== 'auto' && oy !== 'scroll' && oy !== 'overlay') return false
  if (el.scrollHeight - el.clientHeight < 2) return false
  return dir === 'up' ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1
}

/** Czy między elementem a dokumentem jest kontener, który przewinie się w tym kierunku? */
export function innerScrollerCanTake(start: Element | null, dir: ScrollKeyDir): boolean {
  const doc = start?.ownerDocument
  if (!start || !doc) return false
  const root = doc.scrollingElement ?? doc.documentElement
  for (let el: Element | null = start; el && el !== root && el !== doc.body; el = el.parentElement) {
    if (canScrollY(el, dir)) return true
  }
  return false
}

/** Przewija dokument; zwraca false, gdy dokument już stoi na krawędzi (wtedy nic nie blokujemy). */
export function scrollDocument(win: Window, action: ScrollKeyAction, instant: boolean): boolean {
  const root = win.document.scrollingElement ?? win.document.documentElement
  const max = root.scrollHeight - win.innerHeight
  const y = win.scrollY
  if (action.dir === 'up' ? y <= 0 : y >= max - 1) return false
  const reduce = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const behavior: ScrollBehavior = instant || reduce ? 'auto' : 'smooth'
  if (action.amount === 'end') {
    win.scrollTo({ top: action.dir === 'up' ? 0 : max, behavior })
    return true
  }
  const step = action.amount === 'line' ? LINE_PX : Math.max(LINE_PX, Math.round(win.innerHeight * 0.85))
  win.scrollBy({ top: action.dir === 'up' ? -step : step, behavior })
  return true
}
