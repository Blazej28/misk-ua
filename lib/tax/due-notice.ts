import { canView, effectivePermissions } from '@/lib/team'

/** Zasady powiadomienia „podatek do zapłaty” (bez bazy, testy: tests/tax-due-notice.test.ts). */

const ACCOUNTANT_ROLES = new Set(['accountant', 'accountant_admin'])
const DAY = 86_400_000

/** Kto w firmie dostaje kwotę do zapłaty: osoby z dostępem do finansów (właściciele, administratorzy), bez księgowych. */
export function taxDueRecipients(
  rows: { user_id: string | null; role: string; permissions: string[] | null }[],
): string[] {
  const ids = rows
    .filter(
      r =>
        r.user_id &&
        !ACCOUNTANT_ROLES.has(r.role) &&
        canView(r.role, effectivePermissions(r.role, r.permissions), 'finance'),
    )
    .map(r => r.user_id as string)
  return [...new Set(ids)]
}

/** Termin dziś, jutro albo minął: na telefon idzie od razu, także w trybie spokojnym i w nocy. */
export function isTaxUrgent(dueDates: (string | null)[], today: string): boolean {
  return dueDates.some(d => !!d && Date.parse(d) - Date.parse(today) <= DAY)
}

type Notice = { id: string; metadata: unknown }
/** Pozycje, których dotyczy powiadomienie. */
export const noticeObligations = (n: Pick<Notice, 'metadata'>): string[] => {
  const ids = (n.metadata as { obligation_ids?: unknown } | null)?.obligation_ids
  return Array.isArray(ids) ? ids.map(String) : []
}

/** Powiadomienia, w których nie została już żadna pozycja do zapłaty. */
export function settledNotices(notices: Notice[], openIds: Set<string>): string[] {
  return notices
    .filter(n => {
      const ids = noticeObligations(n)
      return ids.length > 0 && !ids.some(id => openIds.has(id))
    })
    .map(n => n.id)
}

/** Dzwonek: nieprzeczytany podatek do zapłaty na górze, reszta w dotychczasowej kolejności. */
export const isUnreadTaxDue = (n: { type?: string | null; status: string }) =>
  n.type === 'tax_due' && n.status === 'unread'
export function taxDueFirst<T extends { type?: string | null; status: string }>(items: T[]): T[] {
  return [...items.filter(isUnreadTaxDue), ...items.filter(n => !isUnreadTaxDue(n))]
}
