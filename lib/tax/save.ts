import { createServiceRoleClient } from '@/lib/supabase/server'
import { matchTaxPayments, notifyTaxDue, recomputeObligations } from './payments'
import { withEffectiveDue } from './due-dates'
import { safeErrorText } from '@/lib/security/safe-error'

/** Numer rachunku do porównania: same cyfry, bez „PL” i spacji. */
const accountKey = (v: string | null | undefined) => String(v ?? '').replace(/\D/g, '')

export interface CleanItem {
  tax_type: string
  amount: number
  due_date: string | null
  account_number: string | null
  notes: string | null
}

/**
 * Zapisuje zobowiązania okresu (upsert po typie). send=true: zatwierdza i wysyła klientowi,
 * zamyka miesiąc (status „Podatki do zapłaty”), wysyła powiadomienie i dopasowuje przelewy z wyciągu.
 */
export async function saveObligations(opts: {
  companyId: string
  month: string
  items: CleanItem[]
  send: boolean
  userId: string
}) {
  const { companyId, month, send, userId } = opts
  // Podatek lub składka z terminem w dzień wolny → następny dzień roboczy, tak samo na każdym ekranie (UX-06)
  const items = withEffectiveDue(opts.items)
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const { data: existing, error: existingErr } = await supabase
    .from('tax_obligations')
    .select('id, tax_type, amount, due_date, account_number, sent_at')
    .eq('company_id', companyId)
    .eq('month', month)
  if (existingErr) return { error: safeErrorText(existingErr.message) }
  const saved: {
    id: string
    month: string
    tax_type: string
    amount: number
    due_date: string | null
    changed: boolean
  }[] = []
  for (const it of items) {
    const prev = (existing ?? []).find(e => e.tax_type === it.tax_type)
    const sendFields = send
      ? { approved: true, approved_by: userId, approved_at: now, sent_at: now, sent_by: userId }
      : {}
    // Zmiana samego rachunku do zapłaty też idzie do klienta jako nowe powiadomienie (S-01)
    const changed =
      !prev ||
      !prev.sent_at ||
      Number(prev.amount) !== it.amount ||
      (prev.due_date ?? null) !== it.due_date ||
      accountKey(prev.account_number) !== accountKey(it.account_number)
    if (prev) {
      const { error } = await supabase
        .from('tax_obligations')
        .update({ ...it, ...sendFields, updated_at: now })
        .eq('id', prev.id)
      if (error) return { error: safeErrorText(error.message) }
      saved.push({ id: prev.id, month, ...it, changed })
    } else {
      const { data, error } = await supabase
        .from('tax_obligations')
        .insert({
          company_id: companyId,
          month,
          ...it,
          ...sendFields,
          status: 'pending',
          paid_amount: 0,
          created_by_user_id: userId,
        })
        .select('id')
        .single()
      if (error) return { error: safeErrorText(error.message) }
      saved.push({ id: data.id, month, ...it, changed })
    }
  }

  let matched = 0
  if (send) {
    // Miesiąc zamknięty przez księgową: podatki do zapłaty (rozliczenie z wyciągu zmieni go na „Miesiąc zamknięty”)
    await supabase
      .from('monthly_checklists')
      .update({ month_status: 'podatki_do_zaplaty', updated_at: now })
      .eq('company_id', companyId)
      .eq('month', month)
      .neq('month_status', 'miesiac_zamkniety')
  }
  // Status po zmianie kwoty (np. nadpłata zamienia się w zapłatę częściową)
  // Kwoty są już zapisane i wysłane: awaria przeliczenia nie może zabrać klientowi powiadomienia
  await recomputeObligations(saved.map(s => s.id)).catch(e =>
    console.error('[zobowiązania] przeliczenie statusu:', (e as Error).message),
  )
  if (send) {
    await notifyTaxDue(
      companyId,
      saved.filter(s => s.changed && s.amount > 0),
    ).catch(() => null)
    const r = await matchTaxPayments(companyId).catch(() => null)
    matched = r?.linked.length ?? 0
  }
  return { saved, matched }
}
