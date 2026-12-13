/**
 * Potwierdzenie kompletu dokumentów za miesiąc przez klienta (Panel klienta → „Potwierdzam komplet dokumentów”
 * i ta sama prośba na WhatsAppie). Zapis w monthly_checklists i powiadomienie biura.
 */

import { strongestMembership } from '@/lib/auth/company-access'
import { monthLabelLower } from '@/lib/months'
import { notifyOffice } from '@/lib/office/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canView, effectivePermissions, isOwnOnlyRole } from '@/lib/team'
import { CHECKLIST_DONE_STATUSES } from './month-confirm-core'

export type MonthConfirmResult =
  | { ok: true; checklist: Record<string, unknown> }
  | { ok: false; reason: 'no_checklist' }
  | { ok: false; reason: 'error'; message: string }

/** Czy osoba może potwierdzać komplet dokumentów firmy (ten sam obszar co przycisk: Księgowość). */
export async function canConfirmMonth(companyId: string, userId: string): Promise<boolean> {
  const { data } = await createServiceRoleClient()
    .from('company_users')
    .select('role, permissions')
    .eq('company_id', companyId)
    .eq('user_id', userId)
  const m = strongestMembership((data ?? []) as { role: string; permissions: string[] | null }[])
  if (!m || isOwnOnlyRole(m.role)) return false
  return canView(m.role, effectivePermissions(m.role, m.permissions), 'accounting')
}

/** Stan listy dokumentów miesiąca: czy klient już potwierdził komplet i których pozycji brakuje. null = brak listy. */
export async function monthChecklistState(
  companyId: string,
  month: string,
): Promise<{ confirmed: boolean; open: string[] } | null> {
  const supabase = createServiceRoleClient()
  const { data: checklist } = await supabase
    .from('monthly_checklists')
    .select('id, client_confirmed_complete')
    .eq('company_id', companyId)
    .eq('month', month)
    .maybeSingle()
  if (!checklist) return null
  const { data: items } = await supabase.from('checklist_items').select('name, status').eq('checklist_id', checklist.id)
  return {
    confirmed: !!checklist.client_confirmed_complete,
    open: (items ?? []).filter(i => !CHECKLIST_DONE_STATUSES.has(i.status)).map(i => String(i.name)),
  }
}

/** Zapisuje potwierdzenie kompletu dokumentów i powiadamia biuro. */
export async function confirmMonthComplete(
  companyId: string,
  month: string,
  userId: string,
): Promise<MonthConfirmResult> {
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('monthly_checklists')
    .update({
      client_confirmed_complete: true,
      client_confirmed_at: now,
      client_confirmed_by: userId,
      month_status: 'dokumenty_przyjete',
      updated_at: now,
    })
    .eq('company_id', companyId)
    .eq('month', month)
    .select('id, month, month_status, client_confirmed_complete, client_confirmed_at')
    .maybeSingle()
  if (error) return { ok: false, reason: 'error', message: error.message }
  if (!data) return { ok: false, reason: 'no_checklist' }
  // Biuro dostaje powiadomienie (opiekun księgowy klienta albo wszystkie księgowe firmy)
  const { data: company } = await supabase.from('companies').select('name').eq('id', companyId).maybeSingle()
  await notifyOffice(companyId, {
    title: `${company?.name ?? 'Klient'}: komplet dokumentów za ${monthLabelLower(month)}`,
    body: `Klient potwierdził komplet dokumentów za ${monthLabelLower(month)}. Można zaczynać księgowanie.`,
    type: 'documents_confirmed',
    metadata: { kind: 'documents_confirmed', month, link: '/companies/statusy' },
  }).catch(() => 0)
  return { ok: true, checklist: data }
}
