/**
 * Kto w firmie dostaje informację o nowym protokole od protokolanta: wszyscy członkowie firmy
 * poza rolą Kadry i księgowymi (one nie zajmują się protokołami i fakturami do nich).
 * Plik bez zależności serwerowych: używany w API powiadomień i w wysyłce.
 */
export const SITE_PROTOCOL_NOTIFICATION = 'site_protocol_submitted'
export const PROTOCOL_NOTIFY_EXCLUDED_ROLES = ['hr', 'accountant', 'accountant_admin']

export const getsProtocolNotice = (role: string | null | undefined) =>
  !!role && !PROTOCOL_NOTIFY_EXCLUDED_ROLES.includes(role)
