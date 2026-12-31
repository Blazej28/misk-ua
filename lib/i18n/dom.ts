import { translateText, type Dict } from './core'

/**
 * Tłumaczenie gotowej strony w przeglądarce.
 *
 * Zmieniamy tylko treść istniejących węzłów tekstowych i atrybuty (placeholder, title,
 * aria-label), nigdy strukturę DOM, więc React dalej poprawnie aktualizuje stronę.
 * Dla każdego węzła pamiętamy polski oryginał, żeby dało się wrócić do polskiego
 * albo przełączyć na inny język bez przeładowania.
 */

const ATTRS = ['placeholder', 'title', 'aria-label'] as const
const SKIP_SELECTOR =
  '[data-no-i18n],[translate="no"],script,style,noscript,code,pre,[contenteditable="true"],.invoice-sheet'

interface NodeState {
  pl: string
  shown: string
}

export class DomTranslator {
  private dict: Dict = {}
  private texts = new WeakMap<Text, NodeState>()
  private attrs = new WeakMap<Element, Record<string, NodeState>>()
  private observer: MutationObserver | null = null
  private skipCache = new WeakMap<Element, boolean>()
  private applying = false

  constructor(private onMissing: (key: string) => void) {}

  setDict(dict: Dict) {
    this.dict = dict
  }

  start(root: HTMLElement = document.body) {
    this.stop()
    this.translateTree(root)
    this.observer = new MutationObserver(muts => this.onMutations(muts))
    this.observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRS],
    })
  }

  stop() {
    this.observer?.disconnect()
    this.observer = null
  }

  /** Przywraca polskie napisy na całej stronie. */
  restore(root: HTMLElement = document.body) {
    this.stop()
    this.applying = true
    try {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n as Text
        const st = this.texts.get(t)
        if (st && t.nodeValue === st.shown) t.nodeValue = st.pl
        this.texts.delete(t)
      }
      root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(el => {
        const st = this.attrs.get(el)
        if (!st) return
        for (const [a, s] of Object.entries(st)) if (el.getAttribute(a) === s.shown) el.setAttribute(a, s.pl)
        this.attrs.delete(el)
      })
    } finally {
      this.applying = false
    }
  }

  /** Ponowne przejście po stronie (np. po dociągnięciu nowych tłumaczeń). */
  refresh(root: HTMLElement = document.body) {
    this.translateTree(root)
  }

  private skipped(el: Element | null): boolean {
    if (!el) return false
    const cached = this.skipCache.get(el)
    if (cached !== undefined) return cached
    const v = !!el.closest(SKIP_SELECTOR)
    this.skipCache.set(el, v)
    return v
  }

  private onMutations(muts: MutationRecord[]) {
    if (this.applying) return
    this.applying = true
    try {
      for (const m of muts) {
        if (m.type === 'characterData') this.translateTextNode(m.target as Text)
        else if (m.type === 'attributes') this.translateAttr(m.target as Element, m.attributeName!)
        else m.addedNodes.forEach(n => this.translateNode(n))
      }
    } finally {
      this.applying = false
    }
  }

  private translateTree(root: Node) {
    const was = this.applying
    this.applying = true
    try {
      this.translateNode(root)
    } finally {
      this.applying = was
    }
  }

  private translateNode(n: Node) {
    if (n.nodeType === Node.TEXT_NODE) {
      this.translateTextNode(n as Text)
      return
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return
    const el = n as Element
    if (this.skipped(el)) return
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: node =>
        node.nodeType === Node.ELEMENT_NODE && (node as Element).matches(SKIP_SELECTOR)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT,
    })
    for (let cur: Node | null = walker.currentNode; cur; cur = walker.nextNode()) {
      if (cur.nodeType === Node.TEXT_NODE) this.translateTextNode(cur as Text, true)
      else for (const a of ATTRS) if ((cur as Element).hasAttribute(a)) this.translateAttr(cur as Element, a, true)
    }
  }

  private translateTextNode(t: Text, checked = false) {
    const value = t.nodeValue ?? ''
    if (!value.trim()) return
    // Treść pola tekstowego pisze użytkownik; tłumaczymy tylko jego podpowiedź (placeholder)
    if (t.parentElement?.tagName === 'TEXTAREA') return
    if (!checked && this.skipped(t.parentElement)) return
    const st = this.texts.get(t)
    // Węzeł już przetłumaczony i nie zmieniony przez Reacta
    let pl = value
    if (st && value === st.shown) pl = st.pl
    const tr = translateText(pl, this.dict, this.onMissing)
    if (tr === null) {
      if (st && value === st.shown) t.nodeValue = st.pl
      this.texts.delete(t)
      return
    }
    this.texts.set(t, { pl, shown: tr })
    if (value !== tr) t.nodeValue = tr
  }

  private translateAttr(el: Element, a: string, checked = false) {
    if (!checked && this.skipped(el)) return
    const value = el.getAttribute(a)
    if (!value || !value.trim()) return
    const all = this.attrs.get(el) ?? {}
    const st = all[a]
    let pl = value
    if (st && value === st.shown) pl = st.pl
    const tr = translateText(pl, this.dict, this.onMissing)
    if (tr === null) return
    all[a] = { pl, shown: tr }
    this.attrs.set(el, all)
    if (value !== tr) el.setAttribute(a, tr)
  }
}
