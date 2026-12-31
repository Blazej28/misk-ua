import { bankVisibility } from '@/lib/bank/accountant-visibility'
import { summarizeMoney, type AccountSumIn, type MoneySummary } from '@/lib/bank/money-summary'
import type { createServiceRoleClient } from '@/lib/supabase/server'

type Db = ReturnType<typeof createServiceRoleClient>

/** Salda rachunków firmy widoczne dla tej osoby: z banku albo z operacji w MiSK. */
export async function loadMoney(
  db: Db,
  companyId: string,
  access: Parameters<typeof bankVisibility>[1],
): Promise<{ data: MoneySummary; error: null } | { data: null; error: { message: string } }> {
  const [acc, bal, sums, vis] = await Promise.all([
    db
      .from('company_bank_accounts')
      .select('id, name, bank_name, currency, kind, status, opening_balance, opening_balance_date')
      .eq('company_id', companyId)
      .order('created_at'),
    db
      .from('bank_connection_accounts')
      .select('bank_account_id, balance_amount, balance_at')
      .eq('company_id', companyId)
      .not('bank_account_id', 'is', null)
      .not('balance_amount', 'is', null),
    db.rpc('misk_bank_account_sums', { p_company: companyId }),
    bankVisibility(companyId, access),
  ])
  if (acc.error) return { data: null, error: acc.error }
  // Bez funkcji z migracji 426 (jeszcze nie wykonana) kafel pokazuje tylko salda z banku
  return {
    data: summarizeMoney(
      (acc.data ?? []).filter(a => vis.sees(a.id)),
      (bal.data ?? []).filter(b => vis.sees(b.bank_account_id)),
      sums.error ? [] : ((sums.data ?? []) as AccountSumIn[]),
    ),
    error: null,
  }
}
