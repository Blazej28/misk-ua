import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { monthRange } from '@/lib/months'
import { attributeRevenue, type ClientRevenue, type RevenueInvoice } from './client-revenue-core'

const COLS =
  'id, number, kind, net_pln, sale_date, issue_date, buyer_nip, corrected_invoice_id, service_client_id, service_months'

/** Wystawione faktury biura `office` dla klientów za miesiąc (bez szkiców, anulowanych i proform), z korektami. */
export async function officeRevenue(
  office: string,
  clients: { id: string; nip: string | null }[],
  month: string,
): Promise<Record<string, ClientRevenue>> {
  if (!clients.length) return {}
  const db = createServiceRoleClient()
  const { from, to } = monthRange(month)
  // Powiązane z tym miesiącem obsługi albo – bez powiązania – z datą sprzedaży (a bez niej wystawienia) w tym miesiącu
  const direct = await allRows(
    db
      .from('sales_invoices')
      .select(COLS)
      .eq('company_id', office)
      .eq('status', 'issued')
      .neq('kind', 'PRO')
      .or(
        `service_months.cs.{${month}},` +
          `and(service_months.is.null,sale_date.gte.${from},sale_date.lte.${to}),` +
          `and(service_months.is.null,sale_date.is.null,issue_date.gte.${from},issue_date.lte.${to})`,
      ),
  )
  const all = new Map<string, RevenueInvoice>()
  const add = (r: { data: unknown; error: { message: string } | null }) => {
    if (r.error) throw new Error(`Faktury biura: ${r.error.message}`)
    const fresh = (r.data as RevenueInvoice[]).filter(i => !all.has(i.id))
    for (const i of fresh) all.set(i.id, i)
    return fresh.map(i => i.id)
  }
  let next = add(direct)
  // Korekty tych faktur wystawione w innych miesiącach, potem korekty korekt
  while (next.length)
    next = add(
      await rowsIn(next, part =>
        db
          .from('sales_invoices')
          .select(COLS)
          .eq('company_id', office)
          .eq('status', 'issued')
          .in('corrected_invoice_id', part),
      ),
    )
  return attributeRevenue(clients, [...all.values()], month)
}
