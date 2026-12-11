import type { MailAddress, MailFolder, MailListItem, MailMessage, OutgoingMail } from './types'

export const PAGE_SIZE = 40

export interface MailListPage {
  items: MailListItem[]
  total: number
  hasMore: boolean
}

export interface MailAttachmentData {
  filename: string
  contentType: string
  content: Uint8Array
}

/** Jedno połączenie ze skrzynką na czas jednego żądania (IMAP/SMTP albo Microsoft Graph). */
export interface MailSession {
  folders(): Promise<MailFolder[]>
  list(folder: string, page: number, q?: string | null): Promise<MailListPage>
  /** Pełna wiadomość; oznacza ją jako przeczytaną (peek = bez oznaczania, np. wczytanie z wyprzedzeniem). */
  get(folder: string, id: string, peek?: boolean): Promise<MailMessage>
  attachment(folder: string, id: string, attachmentId: string): Promise<MailAttachmentData>
  setFlags(folder: string, id: string, flags: { seen?: boolean; flagged?: boolean }): Promise<void>
  /** Do kosza; w koszu – usunięcie na stałe. */
  remove(folder: string, id: string): Promise<'trash' | 'deleted'>
  send(mail: OutgoingMail, from: MailAddress): Promise<void>
  close(): Promise<void>
  /** Połączenie wzięte z puli (bez ponownego logowania). */
  reused?: boolean
  /** Połączenie nie nadaje się do ponownego użycia (błąd w trakcie). */
  markBroken?(): void
}
