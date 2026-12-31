import { createServiceRoleClient } from '@/lib/supabase/server'
import { todayInPoland } from '@/lib/insurance/status'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { filterTxQuery, NO_BANK_LIMITS, type BankVisibility } from './accountant-visibility'
import { MARKETPLACE_LIKE, suggestPurchaseGroups, surePurchaseGroups, type PurchaseGroupPart } from './purchase-group'
import type { BankTx } from './matching'
import { openPurchaseInvoices } from './purchase'
import type { PurchaseInvoice } from './purchase-rank'

export interface GroupTx {
  id: string
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  title: string | null
  matched_amount: number
}

async function marketplaceTxs(companyId: string, vis: BankVisibility): Promise<GroupTx[]> {
  const like = MARKETPLACE_LIKE.flatMap(p => [`title.ilike.${p}`, `counterparty_name.ilike.${p}`]).join(',')
  const rows = await fetchAll<GroupTx>((from, to) =>
    filterTxQuery(
      createServiceRoleClient()
        .from('bank_transactions')
        .select('id, booking_date, amount, currency, counterparty_name, title, matched_amount')
        .eq('company_id', companyId)
        .eq('status', 'new')
        .lt('amount', 0)
        .or('transfer_kind.is.null,transfer_kind.eq.none')
        .is('prepaid_account_id', null)
        // Dopasowanie cofnięte przez użytkownika nie wraca jako propozycja
        .not('auto_match_blocked', 'is', true)
        .or(like)
        .order('id')
        .range(from, to),
      vis,
    ),
  )
  return rows.map(r => ({ ...r, amount: Number(r.amount), matched_amount: Number(r.matched_amount ?? 0) }))
}

/**
 * Nierozliczone płatności firmy na Allegro i innych platformach z propozycją kilku faktur zakupowych.
 * Liczone zawsze z całości (nie z jednej strony listy), więc Wyciągi i Zakupy pokazują te same propozycje.
 */
export async function marketplaceGroups(
  companyId: string,
  vis: BankVisibility,
  invoices: PurchaseInvoice[],
): Promise<{ tx: GroupTx; parts: PurchaseGroupPart[] }[]> {
  if (invoices.length < 2) return []
  const txs = await marketplaceTxs(companyId, vis)
  const groups = suggestPurchaseGroups(txs, invoices)
  return txs
    .filter(t => groups.has(t.id))
    .sort((a, b) => b.booking_date.localeCompare(a.booking_date))
    .map(tx => ({ tx, parts: groups.get(tx.id)! }))
}

/** Zestawy do połączenia bez pytania. `open` – wszystkie nierozliczone operacje firmy (bez cofniętych przez osobę). */
export async function sureMarketplaceGroups<T extends BankTx>(
  companyId: string,
  open: T[],
): Promise<[T, PurchaseGroupPart[]][]> {
  const invoices = await openPurchaseInvoices(companyId)
  if (invoices.length < 2) return []
  const txs = await marketplaceTxs(companyId, NO_BANK_LIMITS)
  const free = open.filter(t => t.status === 'new')
  const groups = surePurchaseGroups(txs, free, invoices, todayInPoland())
  return free.filter(t => groups.has(t.id)).map(t => [t, groups.get(t.id)!])
}
