import type { MailAddress } from './types'

/**
 * Podpowiedzi adresów w Poczcie (pole „Do”, DW, UDW): czyste funkcje bez bazy – normalizacja, odsiew adresów
 * automatów i kolejność podpowiedzi. Zapis i odczyt: lib/mail/contacts.ts.
 */
export interface ContactSuggestion {
  email: string
  name: string | null
  /** Ile razy osoba pisała na ten adres. */
  sent: number
}

const VALID = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/
/** Adresy, na które nikt nie odpisuje (automaty, powiadomienia). */
const AUTOMATED =
  /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|mailer[-_.]?daemon|postmaster|bounces?|notifications?|powiadomienia|nie[-_.]?odpowiadaj)([+-_.].*)?@/i

export const normalizeEmail = (v: string | null | undefined): string | null => {
  const e = String(v ?? '')
    .trim()
    .toLowerCase()
  return e && e.length <= 254 && VALID.test(e) ? e : null
}

const cleanName = (v: string | null | undefined): string | null => {
  const n = String(v ?? '')
    .replace(/["<>\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return n || null
}

/** Adresy do zapamiętania: poprawne, bez duplikatów, bez własnych adresów osoby i (przy odebranych) bez automatów. */
export function contactRows(
  addrs: (MailAddress | null | undefined)[],
  opts: { exclude?: (string | null | undefined)[]; skipAutomated?: boolean } = {},
): { email: string; name: string | null }[] {
  const skip = new Set((opts.exclude ?? []).map(e => normalizeEmail(e)).filter(Boolean))
  const out = new Map<string, { email: string; name: string | null }>()
  for (const a of addrs) {
    const email = normalizeEmail(a?.address)
    if (!email || skip.has(email)) continue
    if (opts.skipAutomated && AUTOMATED.test(email)) continue
    const name = cleanName(a?.name)
    const prev = out.get(email)
    if (!prev || (!prev.name && name))
      out.set(email, { email, name: name && name.toLowerCase() !== email ? name : null })
  }
  return [...out.values()].slice(0, 200)
}

/** Czy adres pasuje do wpisanego fragmentu (początek adresu, domeny albo któregoś słowa nazwy, bez wielkości liter i ogonków). */
export function contactMatches(c: { email: string; name: string | null }, q: string): boolean {
  const fold = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ł/g, 'l')
  const f = fold(q.trim())
  if (!f) return true
  const email = fold(c.email)
  const [local, domain = ''] = email.split('@')
  if (email.startsWith(f) || domain.startsWith(f) || local.split(/[._-]/).some(p => p.startsWith(f))) return true
  const name = fold(c.name ?? '')
  return !!name && (name.startsWith(f) || name.split(/\s+/).some(p => p.startsWith(f)))
}

/** Łączy podpowiedzi z kilku źródeł: najpierw adresy, na które osoba pisała (częściej = wyżej), potem reszta wg kolejności. */
export function mergeSuggestions(lists: ContactSuggestion[][], q: string, limit = 8): ContactSuggestion[] {
  const by = new Map<string, ContactSuggestion & { order: number }>()
  let order = 0
  for (const list of lists)
    for (const c of list) {
      const email = normalizeEmail(c.email)
      if (!email) continue
      const prev = by.get(email)
      if (!prev) by.set(email, { email, name: c.name ?? null, sent: c.sent || 0, order: order++ })
      else {
        prev.sent = Math.max(prev.sent, c.sent || 0)
        if (!prev.name && c.name) prev.name = c.name
      }
    }
  return [...by.values()]
    .filter(c => contactMatches(c, q))
    .sort((a, b) => b.sent - a.sent || a.order - b.order)
    .slice(0, limit)
    .map(({ email, name, sent }) => ({ email, name, sent }))
}

/** Ostatni (właśnie wpisywany) adres w polu z kilkoma adresami po przecinku. */
export function currentToken(value: string): { head: string; token: string } {
  const i = Math.max(value.lastIndexOf(','), value.lastIndexOf(';'))
  return { head: i >= 0 ? value.slice(0, i + 1) : '', token: value.slice(i + 1).trim() }
}

/** Wstawia wybrany adres w miejsce wpisywanego fragmentu i dodaje „, ” na następny. */
export function applySuggestion(value: string, c: { email: string; name: string | null }): string {
  const { head } = currentToken(value)
  const addr = c.name ? `${c.name.replace(/[",;<>]/g, ' ').trim()} <${c.email}>` : c.email
  return `${head ? head.trimEnd() + ' ' : ''}${addr}, `
}
