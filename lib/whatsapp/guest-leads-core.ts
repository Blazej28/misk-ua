/**
 * Osoby bez konta, które pisały do MiSKi na WhatsAppie (log rozmów, ścieżka „nieznany_numer”), zgrupowane
 * po numerze – do panelu superadmina /nimda/whatsapp-bez-konta, żeby można było się do nich odezwać.
 */

export interface GuestLogRow {
  created_at: string
  phone: string | null
  question: string
  answer: string | null
  intent: string | null
}

export interface GuestLead {
  phone: string
  name: string | null
  first_at: string
  last_at: string
  messages: number
  law_questions: number
  hasAccount: boolean
  items: { at: string; kind: 'przepisy' | 'program' | 'limit' | 'inne'; question: string; answer: string | null }[]
}

/** Same cyfry numeru z kierunkowym (numer krajowy bez kierunkowego dostaje 380). */
export function leadDigits(phone: string): string {
  const d = phone.replace(/\D/g, '')
  if (d.length === 9) return `380${d}`
  return /^0\d{9}$/.test(d) ? `38${d}` : d
}

export function guestItemKind(intent: string | null): GuestLead['items'][number]['kind'] {
  if (intent === 'wa_guest_law') return 'przepisy'
  if (intent === 'wa_guest_law_limit' || intent === 'wa_guest_limit') return 'limit'
  if (intent === 'wa_guest_welcome' || intent === 'wa_guest_answer') return 'program'
  return 'inne'
}

/** Grupuje wpisy po numerze; najnowsza rozmowa pierwsza, w środku wiadomości od najstarszej. */
export function groupGuestLeads(
  rows: GuestLogRow[],
  names: Map<string, string>,
  withAccount: Set<string>,
): GuestLead[] {
  const by = new Map<string, GuestLead>()
  for (const r of rows) {
    if (!r.phone) continue
    const key = leadDigits(r.phone)
    if (!key) continue
    let l = by.get(key)
    if (!l) {
      l = {
        phone: `+${key}`,
        name: names.get(key) ?? null,
        first_at: r.created_at,
        last_at: r.created_at,
        messages: 0,
        law_questions: 0,
        hasAccount: withAccount.has(key),
        items: [],
      }
      by.set(key, l)
    }
    l.messages++
    const kind = guestItemKind(r.intent)
    if (kind === 'przepisy') l.law_questions++
    if (r.created_at < l.first_at) l.first_at = r.created_at
    if (r.created_at > l.last_at) l.last_at = r.created_at
    l.items.push({ at: r.created_at, kind, question: r.question, answer: r.answer })
  }
  const out = [...by.values()]
  for (const l of out) l.items.sort((a, b) => a.at.localeCompare(b.at))
  return out.sort((a, b) => b.last_at.localeCompare(a.last_at))
}

/** Link do rozmowy na WhatsAppie z tą osobą (otwiera się w WhatsAppie osoby, która kliknęła). */
export function leadWaHref(phone: string): string {
  return `https://wa.me/${leadDigits(phone)}`
}
