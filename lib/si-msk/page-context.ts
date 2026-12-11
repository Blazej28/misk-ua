/**
 * Co jest otwarte na ekranie (przeglądarka): okno czatu MiSKI wysyła to z pytaniem, żeby MiSKA mogła wykonać polecenie
 * na otwartym mailu („dodaj załączniki do polisy”). Tylko temat, nadawca i nazwy załączników – bez treści maila.
 */
export interface MiskaMailContext {
  subject: string
  from: string
  attachments: { id: string; name: string }[]
}

let mail: MiskaMailContext | null = null

export function setMiskaMailContext(ctx: MiskaMailContext | null) {
  mail = ctx
}

export function miskaPageContext(): { mail?: MiskaMailContext } | null {
  return mail ? { mail } : null
}

/** Polecenie MiSKI dla Poczty (zdarzenie w oknie: Poczta zapisuje załączniki i otwiera „Co z tym zrobić?”). */
export const MISKA_MAIL_COMMAND = 'miska:mail-command'
export interface MiskaMailCommand {
  action: string
  attIds: string[]
}

/**
 * Szkic maila od MiSKi („napisz maila do …” pod dyktando): czeka w sesji karty, aż Poczta go otworzy
 * (także gdy MiSKa najpierw przenosi na /poczta). Nic nie jest wysyłane – „Wyślij” klika człowiek.
 */
export const MISKA_MAIL_DRAFT = 'miska:mail-draft'
const PENDING_MAIL_KEY = 'miska:pending-mail'
const PENDING_MAIL_TTL = 10 * 60 * 1000
export interface MiskaMailDraft {
  to: string
  subject: string
  text: string
  reply: boolean
}

export function queueMiskaMailDraft(d: MiskaMailDraft) {
  try {
    sessionStorage.setItem(PENDING_MAIL_KEY, JSON.stringify({ ...d, at: Date.now() }))
  } catch {
    /* tryb prywatny bez sessionStorage – Poczta nie dostanie szkicu */
  }
  window.dispatchEvent(new CustomEvent(MISKA_MAIL_DRAFT))
}

/** Zabiera czekający szkic (tylko raz). */
export function takeMiskaMailDraft(): MiskaMailDraft | null {
  try {
    const raw = sessionStorage.getItem(PENDING_MAIL_KEY)
    if (!raw) return null
    sessionStorage.removeItem(PENDING_MAIL_KEY)
    const d = JSON.parse(raw) as MiskaMailDraft & { at?: number }
    if (!d || typeof d.text !== 'string' || Date.now() - (d.at ?? 0) > PENDING_MAIL_TTL) return null
    return { to: String(d.to ?? ''), subject: String(d.subject ?? ''), text: d.text, reply: d.reply === true }
  } catch {
    return null
  }
}
