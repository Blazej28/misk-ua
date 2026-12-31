/**
 * Prawy przycisk myszy: co można zrobić z miejscem pod kursorem. Menu nie ma własnej listy funkcji –
 * bierze przyciski, które ten wiersz, karta albo nagłówek ekranu już pokazuje, więc działa na każdym ekranie,
 * także nowym, i nigdy nie daje niczego, czego ta osoba nie widzi na stronie.
 */

/** Wiersz tabeli, pozycja listy albo karta. Coś innego oznacz atrybutem data-context-row. */
const ROW =
  'tbody tr, li, article, [role="row"], [role="listitem"], [role="article"], [role="button"], [data-context-row]'
/** Więcej przycisków niż to = cała sekcja ekranu, nie jedna pozycja. */
const MAX_ACTIONS = 12

export interface CollectedAction {
  label: string
  run: () => void
  destructive?: boolean
}
export interface RowActions {
  /** Menu „⋯” wiersza – otwieramy je zamiast własnego */
  trigger: HTMLElement | null
  /** „Otwórz” (link albo klikalny wiersz) */
  open: (() => void) | null
  href: string | null
  actions: CollectedAction[]
}

export const cleanLabel = (s: string | null | undefined) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > 60 ? `${t.slice(0, 59)}…` : t
}

export const isDestructiveLabel = (s: string) =>
  /^(usuń|skasuj|wyrzuć|odrzuć|anuluj|delete|remove|cancel|löschen|entfernen|stornieren|удалить|отменить|видалити|скасувати)(?![\p{L}])/iu.test(
    s,
  )

/** Pola, zaznaczony tekst, obrazy i osadzone dokumenty: tam zostaje menu przeglądarki (Wklej, Kopiuj, Zapisz obraz). */
export function keepsBrowserMenu(target: Element, selection: string): boolean {
  if (selection.trim()) return true
  return !!target.closest(
    'input:not([type="checkbox"]):not([type="radio"]), textarea, select, img, video, audio, canvas, iframe, embed, object, [contenteditable=""], [contenteditable="true"], [role="menu"], [role="listbox"], [data-context-menu="browser"]',
  )
}

const visible = (el: Element) => el.getClientRects().length > 0

const labelOf = (el: HTMLElement) =>
  cleanLabel(el.getAttribute('aria-label')) || cleanLabel(el.innerText) || cleanLabel(el.getAttribute('title'))

/** Adres w programie (bez kotwic, maili i telefonów). */
export function appHref(a: Element | null): string | null {
  const h = a?.getAttribute('href') ?? ''
  return h.startsWith('/') && !h.startsWith('//') && !h.startsWith('/api/') ? h : null
}

const click = (el: HTMLElement) => () => {
  if (el.isConnected) el.click()
}

/** Przyciski i linki z kontenera, bez pól, przełączników, zwijanych list i ikon pomocy. */
function buttonsIn(box: Element, own: (el: Element) => boolean): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>('button, a[href]')].filter(el => {
    if (!own(el) || !visible(el)) return false
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return false
    if (['menu', 'listbox'].includes(el.getAttribute('aria-haspopup') ?? '')) return false
    if (['checkbox', 'switch', 'combobox', 'tab', 'radio', 'option'].includes(el.getAttribute('role') ?? ''))
      return false
    return !el.querySelector('.lucide-circle-help, .lucide-circle-question-mark, .lucide-info')
  })
}

function toActions(els: HTMLElement[]): CollectedAction[] {
  const seen = new Set<string>()
  const list = els.flatMap(el => {
    const label = labelOf(el)
    // Sam znak albo liczba (np. „2”, „×”) nic nie mówi w menu
    if (!/\p{L}{2}/u.test(label) || seen.has(label)) return []
    seen.add(label)
    return [{ label, run: click(el), destructive: isDestructiveLabel(label) }]
  })
  return [...list.filter(a => !a.destructive), ...list.filter(a => a.destructive)]
}

const isDots = (el: Element) => !!el.querySelector('.lucide-ellipsis, .lucide-ellipsis-vertical')

/** Najbliższy wiersz (pozycja, karta), z którym da się coś zrobić. */
export function rowActions(target: Element, boundary: Element): RowActions | null {
  for (let row = target.closest(ROW); row && boundary.contains(row); row = row.parentElement?.closest(ROW) ?? null) {
    const current = row
    const own = (el: Element) => el.parentElement?.closest(ROW) === current
    const menus = [...row.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]')].filter(
      el => own(el) && visible(el) && !(el as HTMLButtonElement).disabled,
    )
    const trigger = menus.find(isDots) ?? (menus.length === 1 ? menus[0] : null)
    const els = buttonsIn(row, own)
    if (els.length > MAX_ACTIONS) return null
    // Pierwszy zwykły link (numer, nazwa) otwiera pozycję; link wyglądający jak przycisk ma własną nazwę
    const main = els.find(el => appHref(el) && el.dataset.slot !== 'button' && !el.getAttribute('aria-label'))
    const href = appHref(main ?? null)
    const rest = els.filter(el => el !== main && !(href && el.getAttribute('href') === href))
    const clickable = row.matches('.cursor-pointer, [role="button"]')
    const open = main ? click(main) : clickable ? click(row as HTMLElement) : null
    const actions = toActions(rest)
    if (trigger || open || actions.length) return { trigger, open, href, actions }
  }
  return null
}

/** Przyciski z nagłówka ekranu (obok tytułu), np. „Wystaw fakturę”, „Dodaj”. */
export function pageActions(root: Element): CollectedAction[] {
  const h1 = [...root.querySelectorAll('h1')].find(visible)
  let box = h1?.parentElement ?? null
  for (let i = 0; box && box !== root && i < 4; i++, box = box.parentElement) {
    const els = buttonsIn(box, el => !el.closest('table, li, article, nav'))
    if (els.length > MAX_ACTIONS) return []
    const actions = toActions(els)
    if (actions.length) return actions
  }
  return []
}

/** Krótki tekst dokładnie pod kursorem (numer faktury, NIP, kwota) do „Kopiuj”. */
export function textAt(target: Element): string | null {
  if (target.closest('button')) return null
  const t = ((target as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim()
  return t.length > 1 && t.length <= 60 ? t : null
}
