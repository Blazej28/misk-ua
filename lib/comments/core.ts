/**
 * Komentarze przy fakturach i dokumentach. Dwie zakładki:
 * - „Z klientem” (client) – widzą wszyscy z dostępem do faktury/dokumentu,
 * - „Wewnętrzne” (internal) – tylko biuro rachunkowe: księgowe firmy i superadmin; klient ich nie widzi.
 */
export type CommentTarget = 'ksef' | 'sale' | 'document'
export type CommentVisibility = 'client' | 'internal'

export const COMMENT_TARGETS: CommentTarget[] = ['ksef', 'sale', 'document']
export const COMMENT_TABLE: Record<CommentTarget, string> = { ksef: 'ksef_imported_invoices', sale: 'sales_invoices', document: 'documents' }

export const VISIBILITY_LABELS: Record<CommentVisibility, string> = { client: 'Z klientem', internal: 'Wewnętrzne' }

/** Kto widzi komentarze wewnętrzne: superadmin, konto księgowe albo rola „Księgowa” w tej firmie. */
export function canSeeInternal(globalRole: string | null | undefined, companyRole: string | null | undefined, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true
  if (globalRole === 'accountant' || globalRole === 'accountant_admin') return true
  return companyRole === 'accountant'
}

export function isCommentTarget(v: unknown): v is CommentTarget {
  return typeof v === 'string' && (COMMENT_TARGETS as string[]).includes(v)
}

export interface CommentCounts {
  client: number
  internal: number
}
