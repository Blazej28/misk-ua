/** Wspólne typy modułu Poczta (skrzynki e-mail osoby: IMAP/SMTP albo Microsoft 365). */
export type MailProvider = 'imap' | 'microsoft'
export type FolderRole = 'inbox' | 'sent' | 'drafts' | 'trash' | 'junk' | 'archive'

export interface MailAddress {
  name?: string | null
  address: string
}

export interface MailFolder {
  id: string
  name: string
  role: FolderRole | null
  unread: number | null
  total: number | null
}

export interface MailListItem {
  id: string
  from: MailAddress | null
  to: MailAddress[]
  subject: string
  date: string | null
  seen: boolean
  flagged: boolean
  answered: boolean
  hasAttachments: boolean
  preview?: string | null
}

export interface MailAttachmentInfo {
  id: string
  filename: string
  contentType: string
  size: number | null
  inline: boolean
  contentId?: string | null
}

export interface MailMessage extends MailListItem {
  cc: MailAddress[]
  bcc: MailAddress[]
  replyTo: MailAddress[]
  messageId: string | null
  references: string[]
  html: string | null
  text: string | null
  attachments: MailAttachmentInfo[]
}

export interface OutgoingAttachment {
  filename: string
  contentType: string
  content: Buffer
}

export interface OutgoingMail {
  to: MailAddress[]
  cc: MailAddress[]
  bcc: MailAddress[]
  subject: string
  html: string
  text: string
  attachments: OutgoingAttachment[]
  /** Odpowiedź / przekazanie: wiadomość źródłowa. */
  source?: { folder: string; id: string; mode: 'reply' | 'replyAll' | 'forward' } | null
}

/** Wiersz tabeli mail_accounts (bez sekretów, tak jak idzie do przeglądarki). */
export interface MailAccountPublic {
  id: string
  email: string
  display_name: string | null
  label: string | null
  provider: MailProvider
  imap_host: string | null
  imap_port: number | null
  imap_secure: boolean | null
  smtp_host: string | null
  smtp_port: number | null
  smtp_secure: boolean | null
  username: string | null
  signature: string | null
  last_error: string | null
  last_used_at: string | null
  created_at: string
  /** Skrzynka prywatna (część Prywatne) – nie pokazuje się w firmowej Poczcie. */
  is_private: boolean
  /** Firma, której osobom udostępniono skrzynkę (wspólna skrzynka biura). */
  company_id: string | null
  /** owner = podłączył skrzynkę (hasło, udostępnianie); member = ma dostęp od właściciela. */
  role: 'owner' | 'member'
  owner_name: string | null
  /** Ile osób poza właścicielem ma dostęp. */
  shared_count: number
  /** Nadawca i podpis zalogowanej osoby (u współużytkownika – jego własne). */
  sender_name: string | null
  my_signature: string | null
  /** Udostępniona zalogowanej osobie tylko do podglądu (bez wysyłania, usuwania i oznaczania). */
  read_only?: boolean
  /** Firmy, w których właściciel pokazuje tę skrzynkę (Poczta innych firm jej nie pokazuje; połączenie zostaje). */
  shown_in?: string[]
}

export interface MailMemberInfo {
  user_id: string
  name: string
  email: string
  member: boolean
  /** Ma dostęp tylko do podglądu (ustawiony w Dostępach firmy). */
  read_only?: boolean
}

export class MailError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message)
  }
}
