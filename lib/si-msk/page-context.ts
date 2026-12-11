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
