import { MAIL_LOCALE, MT } from '@/lib/mail/texts'
import type { MailAddress } from '@/lib/mail/types'
import { type MailAccountPublic, type MailFolder } from '@/components/mail/mail-api'

/** Poczta: nadawca, daty i rozmiary do wyświetlania (bez Reacta). */

export const addr = (a: MailAddress | null | undefined) => (a ? a.name || a.address : MT.unknownSender)
export const addrFull = (a: MailAddress) => (a.name ? `${a.name} <${a.address}>` : a.address)
export const addrList = (l: MailAddress[]) => l.map(addrFull).join(', ')

export const longDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(MAIL_LOCALE, { dateStyle: 'medium', timeStyle: 'short' }) : ''
export const sizeLabel = (n: number | null) =>
  n == null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`

export const NO_ACCOUNTS: MailAccountPublic[] = []
export const NO_FOLDERS: MailFolder[] = []
